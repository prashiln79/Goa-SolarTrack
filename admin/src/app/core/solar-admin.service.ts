import { Injectable, computed, signal } from '@angular/core';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import { firestoreDb } from './firebase.config';
import {
  CleaningEvent,
  ConsumerSummary,
  FlatBillRow,
  FlatCleaningRow,
  PendingBillStatus,
  PendingBillUpload,
  SolarBill,
  SystemProfile,
  calculateCareSchedule,
  cleanForFirestore,
  computeDerivedBillFields,
  deduplicateCleanings,
  downloadFile,
  toCsvCell,
} from './solar.models';

export interface LoadedPendingFile {
  base64: string;
  mimeType: string;
  blob: Blob;
  objectUrl: string;
}

@Injectable({ providedIn: 'root' })
export class SolarAdminService {
  readonly consumers = signal<ConsumerSummary[]>([]);
  readonly pendingUploads = signal<PendingBillUpload[]>([]);
  readonly pendingCount = computed(
    () => this.pendingUploads().filter((u) => u.status === 'pending').length
  );
  readonly loading = signal<boolean>(false);
  readonly mutating = signal<boolean>(false);
  readonly error = signal<string | null>(null);
  readonly connectionStatus = signal<{
    connected: boolean;
    lastChecked: Date | null;
    message: string;
  }>({
    connected: false,
    lastChecked: null,
    message: 'Not checked',
  });

  readonly kpis = computed(() => {
    const list = this.consumers();
    let totalCapacityKw = 0;
    let totalBills = 0;
    let totalGenerationKwh = 0;
    let totalBillAmountInr = 0;
    let totalCleanings = 0;
    let totalOverdueTasks = 0;
    let totalFlaggedBills = 0;

    for (const c of list) {
      totalCapacityKw += Number(c.profile.capacityKw) || 0;
      totalBills += c.bills.length;
      totalGenerationKwh += c.totalGenerationKwh;
      totalBillAmountInr += c.totalBillAmountInr;
      totalCleanings += c.cleanings.length;
      totalOverdueTasks += c.overdueCareCount;
      totalFlaggedBills += c.flaggedBillCount;
    }

    return {
      totalConsumers: list.length,
      totalCapacityKw: Math.round(totalCapacityKw * 100) / 100,
      totalBills,
      totalGenerationKwh: Math.round(totalGenerationKwh * 10) / 10,
      totalBillAmountInr: Math.round(totalBillAmountInr),
      totalCleanings,
      totalOverdueTasks,
      totalFlaggedBills,
    };
  });

  readonly allBills = computed<FlatBillRow[]>(() => {
    const rows: FlatBillRow[] = [];
    for (const c of this.consumers()) {
      for (const bill of c.bills) {
        rows.push({
          consumerNumber: c.profile.consumerNumber,
          systemName: c.profile.systemName || `Consumer ${c.profile.consumerNumber}`,
          bill,
        });
      }
    }
    return rows.sort((a, b) => new Date(b.bill.periodStart).getTime() - new Date(a.bill.periodStart).getTime());
  });

  readonly allCleanings = computed<FlatCleaningRow[]>(() => {
    const rows: FlatCleaningRow[] = [];
    for (const c of this.consumers()) {
      for (const event of c.cleanings) {
        rows.push({
          consumerNumber: c.profile.consumerNumber,
          systemName: c.profile.systemName || `Consumer ${c.profile.consumerNumber}`,
          event,
        });
      }
    }
    return rows.sort((a, b) => new Date(b.event.date).getTime() - new Date(a.event.date).getTime());
  });

  private isNonConsumerDocId(docId: string): boolean {
    return (
      docId === 'ping' ||
      docId.endsWith('_profile') ||
      docId.includes('_bill_') ||
      docId.startsWith('bill_')
    );
  }

  async checkConnection(): Promise<boolean> {
    try {
      await getDoc(doc(firestoreDb, 'solar', 'ping'));
      this.connectionStatus.set({
        connected: true,
        lastChecked: new Date(),
        message: 'Connected to Firestore',
      });
      return true;
    } catch (err: unknown) {
      this.connectionStatus.set({
        connected: false,
        lastChecked: new Date(),
        message: (err as { message?: string })?.message || 'Firestore connection failed',
      });
      return false;
    }
  }

  async loadAllConsumers(): Promise<ConsumerSummary[]> {
    this.loading.set(true);
    this.error.set(null);

    try {
      const rootSnap = await getDocs(collection(firestoreDb, 'solar'));
      const profileDocs = rootSnap.docs.filter((d) => !this.isNonConsumerDocId(d.id));

      const summaries = await Promise.all(
        profileDocs.map(async (docSnap) => {
          const data = docSnap.data() as Partial<SystemProfile>;
          const consumerNumber = (data.consumerNumber || docSnap.id).trim();
          const profile: SystemProfile = {
            id: data.id || consumerNumber,
            consumerNumber,
            systemName: data.systemName || `Consumer ${consumerNumber}`,
            capacityKw: Number(data.capacityKw) || 5.0,
            location: data.location || 'Goa, India',
            taluka: data.taluka,
            tariffCategory: data.tariffCategory || 'LTDS-II-SOLAR',
            installationDate: data.installationDate || new Date().toISOString().split('T')[0],
            panelCount: data.panelCount ? Number(data.panelCount) : undefined,
            inverterMake: data.inverterMake,
            inverterModel: data.inverterModel,
            lastCleanedDate: data.lastCleanedDate,
            settlementRateInr: data.settlementRateInr !== undefined ? Number(data.settlementRateInr) : 3.5,
            settlementPolicyId: data.settlementPolicyId,
            systemCostInr:
              data.systemCostInr !== undefined && Number(data.systemCostInr) > 0
                ? Number(data.systemCostInr)
                : undefined,
            updatedAt: data.updatedAt ? Number(data.updatedAt) : undefined,
          };

          const [bills, cleanings] = await Promise.all([
            this.fetchBills(consumerNumber),
            this.fetchCleanings(consumerNumber),
          ]);

          return this.buildConsumerSummary(profile, bills, cleanings);
        })
      );

      summaries.sort((a, b) => (b.profile.updatedAt ?? 0) - (a.profile.updatedAt ?? 0));
      this.consumers.set(summaries);

      // Load pending unparsed bill uploads concurrently/safely so sidebar & dashboard badges stay fresh
      await this.loadPendingUploads().catch((pendingErr) => {
        console.warn('[Pending uploads load warning]', pendingErr);
      });

      this.connectionStatus.set({
        connected: true,
        lastChecked: new Date(),
        message: `Synced ${summaries.length} consumer${summaries.length === 1 ? '' : 's'}`,
      });
      return summaries;
    } catch (err: unknown) {
      const msg = (err as { message?: string })?.message || 'Failed to load consumers from Firestore.';
      this.error.set(msg);
      this.connectionStatus.set({
        connected: false,
        lastChecked: new Date(),
        message: msg,
      });
      throw err;
    } finally {
      this.loading.set(false);
    }
  }

  async loadConsumerByNumber(consumerNumber: string): Promise<ConsumerSummary | null> {
    const cleanId = consumerNumber.trim();
    const docSnap = await getDoc(doc(firestoreDb, 'solar', cleanId));
    if (!docSnap.exists()) return null;

    const data = docSnap.data() as Partial<SystemProfile>;
    const profile: SystemProfile = {
      id: data.id || cleanId,
      consumerNumber: (data.consumerNumber || cleanId).trim(),
      systemName: data.systemName || `Consumer ${cleanId}`,
      capacityKw: Number(data.capacityKw) || 5.0,
      location: data.location || 'Goa, India',
      taluka: data.taluka,
      tariffCategory: data.tariffCategory || 'LTDS-II-SOLAR',
      installationDate: data.installationDate || new Date().toISOString().split('T')[0],
      panelCount: data.panelCount ? Number(data.panelCount) : undefined,
      inverterMake: data.inverterMake,
      inverterModel: data.inverterModel,
      lastCleanedDate: data.lastCleanedDate,
      settlementRateInr: data.settlementRateInr !== undefined ? Number(data.settlementRateInr) : 3.5,
      settlementPolicyId: data.settlementPolicyId,
      systemCostInr:
        data.systemCostInr !== undefined && Number(data.systemCostInr) > 0
          ? Number(data.systemCostInr)
          : undefined,
      updatedAt: data.updatedAt ? Number(data.updatedAt) : undefined,
    };

    const [bills, cleanings] = await Promise.all([
      this.fetchBills(cleanId),
      this.fetchCleanings(cleanId),
    ]);

    const summary = this.buildConsumerSummary(profile, bills, cleanings);
    this.upsertSummaryInSignal(summary);
    return summary;
  }

  private async fetchBills(consumerNumber: string): Promise<SolarBill[]> {
    const snap = await getDocs(collection(firestoreDb, 'solar', consumerNumber, 'bills'));
    return snap.docs
      .map((d) => ({ ...(d.data() as SolarBill), id: d.data()['id'] || d.id }))
      .sort((a, b) => new Date(b.periodStart).getTime() - new Date(a.periodStart).getTime());
  }

  private async fetchCleanings(consumerNumber: string): Promise<CleaningEvent[]> {
    const snap = await getDocs(collection(firestoreDb, 'solar', consumerNumber, 'cleanings'));
    const raw = snap.docs.map((d) => ({ ...(d.data() as CleaningEvent), id: d.data()['id'] || d.id }));
    return deduplicateCleanings(raw);
  }

  private buildConsumerSummary(
    profile: SystemProfile,
    bills: SolarBill[],
    cleanings: CleaningEvent[]
  ): ConsumerSummary {
    const careSchedule = calculateCareSchedule(cleanings, profile.lastCleanedDate);
    const overdueCareCount = careSchedule.filter((t) => t.dueSeverity === 'overdue').length;

    let totalGenerationKwh = 0;
    let totalImportKwh = 0;
    let totalExportKwh = 0;
    let totalBillAmountInr = 0;
    let flaggedBillCount = 0;

    for (const b of bills) {
      if (b.generationKwh !== null && b.generationKwh !== undefined) {
        totalGenerationKwh += Number(b.generationKwh) || 0;
      }
      totalImportKwh += Number(b.importKwh) || 0;
      totalExportKwh += Number(b.exportKwh) || 0;
      totalBillAmountInr += Number(b.billAmount) || 0;
      if (b.needsReview || b.adjustedMismatch || b.closingMismatch) {
        flaggedBillCount++;
      }
    }

    const latestBill = bills[0] ?? null;
    return {
      profile,
      bills,
      cleanings,
      careSchedule,
      overdueCareCount,
      totalGenerationKwh: Math.round(totalGenerationKwh * 10) / 10,
      totalImportKwh: Math.round(totalImportKwh * 10) / 10,
      totalExportKwh: Math.round(totalExportKwh * 10) / 10,
      totalBillAmountInr: Math.round(totalBillAmountInr),
      latestPeriod: latestBill?.period ?? null,
      latestClosingCreditKwh: latestBill ? latestBill.closingCreditKwh : null,
      flaggedBillCount,
    };
  }

  private upsertSummaryInSignal(summary: ConsumerSummary): void {
    const current = this.consumers();
    const idx = current.findIndex((c) => c.profile.consumerNumber === summary.profile.consumerNumber);
    if (idx === -1) {
      this.consumers.set([summary, ...current]);
    } else {
      const next = [...current];
      next[idx] = summary;
      this.consumers.set(next);
    }
  }

  async createConsumer(profile: SystemProfile): Promise<void> {
    const cNum = profile.consumerNumber.trim();
    if (!cNum) throw new Error('Consumer number is required.');
    this.mutating.set(true);
    try {
      const existing = await getDoc(doc(firestoreDb, 'solar', cNum));
      if (existing.exists()) {
        throw new Error(`Consumer ${cNum} already exists in Firestore.`);
      }
      const docToSave: SystemProfile = {
        ...profile,
        id: cNum,
        consumerNumber: cNum,
        updatedAt: Date.now(),
      };
      await setDoc(doc(firestoreDb, 'solar', cNum), cleanForFirestore(docToSave as unknown as Record<string, unknown>));
      await this.loadConsumerByNumber(cNum);
    } finally {
      this.mutating.set(false);
    }
  }

  async saveProfile(consumerNumber: string, profile: SystemProfile): Promise<void> {
    const cNum = consumerNumber.trim();
    this.mutating.set(true);
    try {
      const toSave: SystemProfile = {
        ...profile,
        id: cNum,
        consumerNumber: cNum,
        capacityKw: Number(profile.capacityKw) || 5.0,
        systemCostInr:
          profile.systemCostInr !== undefined && Number(profile.systemCostInr) > 0
            ? Number(profile.systemCostInr)
            : undefined,
        updatedAt: Date.now(),
      };
      await setDoc(
        doc(firestoreDb, 'solar', cNum),
        cleanForFirestore(toSave as unknown as Record<string, unknown>),
        { merge: true }
      );
      await this.loadConsumerByNumber(cNum);
    } finally {
      this.mutating.set(false);
    }
  }

  async saveBill(consumerNumber: string, rawBill: Partial<SolarBill>): Promise<string> {
    const cNum = consumerNumber.trim();
    this.mutating.set(true);
    try {
      const now = Date.now();
      const id = rawBill.id || `bill-${now}`;
      const importKwh = Number(rawBill.importKwh) || 0;
      const exportKwh = Number(rawBill.exportKwh) || 0;
      const openingCreditKwh = Number(rawBill.openingCreditKwh) || 0;
      const generationKwh =
        rawBill.generationKwh !== null && rawBill.generationKwh !== undefined && !Number.isNaN(Number(rawBill.generationKwh))
          ? Number(rawBill.generationKwh)
          : null;
      const adjustedCreditKwh =
        rawBill.adjustedCreditKwh !== undefined
          ? Number(rawBill.adjustedCreditKwh)
          : Math.min(importKwh, openingCreditKwh + exportKwh);

      const derived = computeDerivedBillFields({
        generationKwh,
        importKwh,
        exportKwh,
        openingCreditKwh,
        adjustedCreditKwh,
        closingCreditKwh: rawBill.closingCreditKwh,
      });

      const bill: SolarBill = {
        id,
        consumerNumber: cNum,
        period: (rawBill.period || '').trim(),
        periodStart: rawBill.periodStart || '',
        periodEnd: rawBill.periodEnd || '',
        billingDays: Math.max(1, Number(rawBill.billingDays) || 30),
        tariffCategory: rawBill.tariffCategory || 'LTDS-II-SOLAR',
        generationKwh,
        importKwh,
        exportKwh,
        openingCreditKwh,
        availableCreditKwh: derived.availableCreditKwh,
        adjustedCreditKwh: derived.adjustedCreditKwh,
        netBilledImportKwh: derived.netBilledImportKwh,
        closingCreditKwh: derived.closingCreditKwh,
        directSolarUseKwh: derived.directSolarUseKwh,
        estimatedTotalConsumptionKwh: derived.estimatedTotalConsumptionKwh,
        billAmount: Number(rawBill.billAmount) || 0,
        billNumber: rawBill.billNumber?.trim() || undefined,
        dueDate: rawBill.dueDate?.trim() || undefined,
        demandCharges: rawBill.demandCharges !== undefined ? Number(rawBill.demandCharges) : undefined,
        fppca: rawBill.fppca !== undefined ? Number(rawBill.fppca) : undefined,
        rebate: rawBill.rebate !== undefined ? Number(rawBill.rebate) : undefined,
        needsReview: Boolean(rawBill.needsReview),
        notes: rawBill.notes?.trim() || undefined,
        source: rawBill.source || 'manual',
        sourceDocId: rawBill.sourceDocId?.trim() || undefined,
        createdAt: rawBill.createdAt || now,
        updatedAt: now,
      };

      await setDoc(
        doc(firestoreDb, 'solar', cNum, 'bills', bill.id),
        cleanForFirestore(bill as unknown as Record<string, unknown>)
      );
      await this.loadConsumerByNumber(cNum);
      return bill.id;
    } finally {
      this.mutating.set(false);
    }
  }

  async deleteBill(consumerNumber: string, billId: string): Promise<void> {
    const cNum = consumerNumber.trim();
    this.mutating.set(true);
    try {
      await Promise.allSettled([
        deleteDoc(doc(firestoreDb, 'solar', cNum, 'bills', billId)),
        deleteDoc(doc(firestoreDb, 'solar', `${cNum}_bill_${billId}`)),
        deleteDoc(doc(firestoreDb, 'solar', `bill_${billId}`)),
      ]);
      await this.loadConsumerByNumber(cNum);
    } finally {
      this.mutating.set(false);
    }
  }

  async saveCleaningEvent(consumerNumber: string, rawEvent: Partial<CleaningEvent>): Promise<void> {
    const cNum = consumerNumber.trim();
    this.mutating.set(true);
    try {
      const now = Date.now();
      const event: CleaningEvent = {
        id: rawEvent.id || `maint-${now}`,
        consumerNumber: cNum,
        date: rawEvent.date || new Date().toISOString().split('T')[0],
        provider: rawEvent.provider?.trim() || 'Panel wash',
        notes: rawEvent.notes?.trim() || undefined,
        cost: rawEvent.cost !== undefined ? Number(rawEvent.cost) || 0 : 0,
        skipped: Boolean(rawEvent.skipped),
        createdAt: rawEvent.createdAt || now,
      };

      await setDoc(
        doc(firestoreDb, 'solar', cNum, 'cleanings', event.id),
        cleanForFirestore(event as unknown as Record<string, unknown>)
      );

      // Update lastCleanedDate cleanly if applicable
      await this.syncLatestCleaningDateToProfile(cNum);
      await this.loadConsumerByNumber(cNum);
    } finally {
      this.mutating.set(false);
    }
  }

  async deleteCleaningEvent(consumerNumber: string, eventId: string): Promise<void> {
    const cNum = consumerNumber.trim();
    this.mutating.set(true);
    try {
      await deleteDoc(doc(firestoreDb, 'solar', cNum, 'cleanings', eventId));
      await this.syncLatestCleaningDateToProfile(cNum);
      await this.loadConsumerByNumber(cNum);
    } finally {
      this.mutating.set(false);
    }
  }

  private async syncLatestCleaningDateToProfile(consumerNumber: string): Promise<void> {
    const cleanings = await this.fetchCleanings(consumerNumber);
    const active = cleanings.filter((e) => !e.skipped);
    const latestDate =
      active.length > 0
        ? active.reduce((max, e) => (e.date > max ? e.date : max), active[0].date)
        : null;

    await setDoc(
      doc(firestoreDb, 'solar', consumerNumber),
      { lastCleanedDate: latestDate, updatedAt: Date.now() },
      { merge: true }
    );
  }

  /**
   * Deletes a consumer profile document, legacy flat docs, and all bills & cleanings subcollections.
   */
  async deleteConsumerCascade(consumerNumber: string): Promise<void> {
    const cNum = consumerNumber.trim();
    if (!cNum) throw new Error('Consumer number is required.');
    this.mutating.set(true);
    try {
      const [billsSnap, cleaningsSnap, rootSnap] = await Promise.all([
        getDocs(collection(firestoreDb, 'solar', cNum, 'bills')),
        getDocs(collection(firestoreDb, 'solar', cNum, 'cleanings')),
        getDocs(collection(firestoreDb, 'solar')),
      ]);

      const matchingRootDocs = rootSnap.docs.filter((d) => {
        if (d.id === 'ping') return false;
        const docConsumer = String(d.data()?.['consumerNumber'] || '').trim();
        return (
          d.id === cNum ||
          d.id === `${cNum}_profile` ||
          d.id.startsWith(`${cNum}_bill_`) ||
          docConsumer === cNum
        );
      });

      const subDocRefs = await Promise.all(
        matchingRootDocs
          .filter((d) => d.id !== cNum && !this.isNonConsumerDocId(d.id))
          .map(async (d) => {
            const [subBills, subCleans] = await Promise.all([
              getDocs(collection(firestoreDb, 'solar', d.id, 'bills')),
              getDocs(collection(firestoreDb, 'solar', d.id, 'cleanings')),
            ]);
            return [...subBills.docs.map((x) => x.ref), ...subCleans.docs.map((x) => x.ref)];
          })
      );

      const uniqueRefs = new Map<string, ReturnType<typeof doc>>();
      for (const ref of [
        ...billsSnap.docs.map((d) => d.ref),
        ...cleaningsSnap.docs.map((d) => d.ref),
        ...subDocRefs.flat(),
        ...matchingRootDocs.map((d) => d.ref),
        doc(firestoreDb, 'solar', cNum),
      ]) {
        uniqueRefs.set(ref.path, ref);
      }

      const refs = Array.from(uniqueRefs.values());

      // Firestore batch limit is 500 ops per commit
      for (let i = 0; i < refs.length; i += 450) {
        const batch = writeBatch(firestoreDb);
        for (const ref of refs.slice(i, i + 450)) {
          batch.delete(ref);
        }
        await batch.commit();
      }

      this.consumers.set(this.consumers().filter((c) => c.profile.consumerNumber !== cNum));
    } finally {
      this.mutating.set(false);
    }
  }

  exportBackupJson(): void {
    const payload = {
      exportedAt: new Date().toISOString(),
      project: 'Goa SolarTrack',
      consumers: this.consumers().map((c) => ({
        profile: c.profile,
        bills: c.bills,
        cleanings: c.cleanings,
      })),
    };
    const stamp = new Date().toISOString().slice(0, 10);
    downloadFile(
      `goa-solartrack-backup-${stamp}.json`,
      JSON.stringify(payload, null, 2),
      'application/json'
    );
  }

  exportBillsCsv(rows: FlatBillRow[], filenamePrefix = 'goa-solartrack-bills'): void {
    const headers = [
      'Consumer Number',
      'System Name',
      'Period',
      'Period Start',
      'Period End',
      'Billing Days',
      'Generation (kWh)',
      'Import (kWh)',
      'Export (kWh)',
      'Opening Credit',
      'Adjusted Credit',
      'Closing Credit',
      'Bill Amount (INR)',
      'Bill Number',
      'Due Date',
      'Source',
      'Needs Review',
    ];
    const lines = [
      headers.map(toCsvCell).join(','),
      ...rows.map((r) =>
        [
          r.consumerNumber,
          r.systemName,
          r.bill.period,
          r.bill.periodStart,
          r.bill.periodEnd,
          r.bill.billingDays,
          r.bill.generationKwh ?? '',
          r.bill.importKwh,
          r.bill.exportKwh,
          r.bill.openingCreditKwh,
          r.bill.adjustedCreditKwh,
          r.bill.closingCreditKwh,
          r.bill.billAmount,
          r.bill.billNumber ?? '',
          r.bill.dueDate ?? '',
          r.bill.source,
          r.bill.needsReview ? 'Yes' : 'No',
        ]
          .map(toCsvCell)
          .join(',')
      ),
    ];
    const stamp = new Date().toISOString().slice(0, 10);
    downloadFile(`${filenamePrefix}-${stamp}.csv`, lines.join('\n'), 'text/csv;charset=utf-8');
  }

  // ── Pending Unparsed Bill Queue (Manual Admin Review) ────────────────────────

  async loadPendingUploads(): Promise<PendingBillUpload[]> {
    const snap = await getDocs(collection(firestoreDb, 'pending_bill_uploads'));
    const uploads: PendingBillUpload[] = snap.docs.map((d) => {
      const data = d.data() as Partial<PendingBillUpload>;
      return {
        id: data.id || d.id,
        consumerNumber: (data.consumerNumber || 'unknown').trim(),
        consumerName: data.consumerName,
        fileName: data.fileName || 'uploaded-bill',
        mimeType: data.mimeType || 'application/octet-stream',
        fileSizeBytes: Number(data.fileSizeBytes) || 0,
        fileBase64: data.fileBase64,
        chunkCount: Number(data.chunkCount) || 0,
        failureReason: data.failureReason || 'PDF parser could not extract bill readings.',
        diagnostics: data.diagnostics,
        extractedTextSample: data.extractedTextSample,
        partialData: data.partialData,
        status: data.status || 'pending',
        createdAt: Number(data.createdAt) || Date.now(),
        updatedAt: Number(data.updatedAt) || Number(data.createdAt) || Date.now(),
        resolvedAt: data.resolvedAt ? Number(data.resolvedAt) : undefined,
        resolvedBillId: data.resolvedBillId,
      };
    });

    uploads.sort((a, b) => {
      if (a.status === 'pending' && b.status !== 'pending') return -1;
      if (a.status !== 'pending' && b.status === 'pending') return 1;
      return b.createdAt - a.createdAt;
    });
    this.pendingUploads.set(uploads);
    return uploads;
  }

  async loadPendingUploadFile(upload: PendingBillUpload): Promise<LoadedPendingFile> {
    let base64 = upload.fileBase64 || '';
    if (!base64 && upload.chunkCount > 0) {
      const chunkSnap = await getDocs(
        collection(firestoreDb, 'pending_bill_uploads', upload.id, 'chunks')
      );
      const sorted = [...chunkSnap.docs].sort((a, b) => {
        const idxA = Number(a.data()['index']);
        const idxB = Number(b.data()['index']);
        if (!Number.isNaN(idxA) && !Number.isNaN(idxB)) {
          return idxA - idxB;
        }
        return a.id.localeCompare(b.id);
      });
      base64 = sorted.map((d) => String(d.data()['data'] || '')).join('');
    }

    if (!base64) {
      throw new Error('Attached file binary was not found in Firestore for this upload.');
    }

    const cleanBase64 = base64.replace(/\s+/g, '');
    const binaryStr = atob(cleanBase64);
    const bytes = new Uint8Array(binaryStr.length);
    for (let i = 0; i < binaryStr.length; i++) {
      bytes[i] = binaryStr.charCodeAt(i);
    }

    const mimeType = upload.mimeType || 'application/octet-stream';
    const blob = new Blob([bytes], { type: mimeType });
    const objectUrl = URL.createObjectURL(blob);
    return { base64: cleanBase64, mimeType, blob, objectUrl };
  }

  async downloadPendingUploadFile(upload: PendingBillUpload): Promise<void> {
    const loaded = await this.loadPendingUploadFile(upload);
    try {
      const anchor = document.createElement('a');
      anchor.href = loaded.objectUrl;
      anchor.download = upload.fileName || 'uploaded-bill';
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
    } finally {
      setTimeout(() => URL.revokeObjectURL(loaded.objectUrl), 1500);
    }
  }

  async resolvePendingUpload(
    upload: PendingBillUpload,
    targetConsumerNumber: string,
    rawBill: Partial<SolarBill>
  ): Promise<void> {
    const cNum = targetConsumerNumber.trim();
    if (!cNum || cNum.toLowerCase() === 'unknown') {
      throw new Error('Please enter a valid Consumer Number before saving this bill.');
    }

    this.mutating.set(true);
    try {
      const now = Date.now();
      // Ensure consumer profile exists so the added bill appears under Consumers
      const profileRef = doc(firestoreDb, 'solar', cNum);
      const existingSnap = await getDoc(profileRef);
      if (!existingSnap.exists()) {
        const defaultProfile: SystemProfile = {
          id: cNum,
          consumerNumber: cNum,
          systemName: upload.consumerName || `Consumer ${cNum}`,
          capacityKw: 5.0,
          location: 'Goa, India',
          tariffCategory: rawBill.tariffCategory || 'LTDS-II-SOLAR',
          installationDate: new Date().toISOString().split('T')[0],
          settlementRateInr: 3.5,
          updatedAt: now,
        };
        await setDoc(
          profileRef,
          cleanForFirestore(defaultProfile as unknown as Record<string, unknown>),
          { merge: true }
        );
      }

      const billId = await this.saveBill(cNum, {
        ...rawBill,
        consumerNumber: cNum,
        source: rawBill.source || 'manual',
        sourceDocId: upload.fileName,
        needsReview: false,
      });

      const updates: Partial<PendingBillUpload> = {
        status: 'added',
        consumerNumber: cNum,
        resolvedAt: now,
        updatedAt: now,
        resolvedBillId: billId,
      };
      await setDoc(
        doc(firestoreDb, 'pending_bill_uploads', upload.id),
        cleanForFirestore(updates as Record<string, unknown>),
        { merge: true }
      );

      this.pendingUploads.set(
        this.pendingUploads().map((item) =>
          item.id === upload.id ? { ...item, ...updates, status: 'added' } : item
        )
      );
    } finally {
      this.mutating.set(false);
    }
  }

  async updatePendingUploadStatus(uploadId: string, status: PendingBillStatus): Promise<void> {
    this.mutating.set(true);
    try {
      const now = Date.now();
      const updates: Partial<PendingBillUpload> = {
        status,
        updatedAt: now,
        ...(status !== 'pending' ? { resolvedAt: now } : {}),
      };
      await setDoc(
        doc(firestoreDb, 'pending_bill_uploads', uploadId),
        cleanForFirestore(updates as Record<string, unknown>),
        { merge: true }
      );
      this.pendingUploads.set(
        this.pendingUploads().map((item) =>
          item.id === uploadId ? { ...item, ...updates, status } : item
        )
      );
    } finally {
      this.mutating.set(false);
    }
  }

  async deletePendingUpload(uploadId: string): Promise<void> {
    this.mutating.set(true);
    try {
      const chunkSnap = await getDocs(
        collection(firestoreDb, 'pending_bill_uploads', uploadId, 'chunks')
      );
      const refs = [
        ...chunkSnap.docs.map((d) => d.ref),
        doc(firestoreDb, 'pending_bill_uploads', uploadId),
      ];
      for (let i = 0; i < refs.length; i += 450) {
        const batch = writeBatch(firestoreDb);
        for (const ref of refs.slice(i, i + 450)) {
          batch.delete(ref);
        }
        await batch.commit();
      }
      this.pendingUploads.set(this.pendingUploads().filter((item) => item.id !== uploadId));
    } finally {
      this.mutating.set(false);
    }
  }
}
