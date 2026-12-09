// ============================================================
// Goa SolarTrack Admin — Domain Models & Shared Utilities
// Mirrors mobile schema in src/types/solar.ts & CareScreen.tsx
// ============================================================

export interface SystemProfile {
  id: string;
  consumerNumber: string;
  systemName: string;
  capacityKw: number;
  location: string;
  taluka?: string;
  tariffCategory: string;
  installationDate: string; // YYYY-MM-DD
  panelCount?: number;
  inverterMake?: string;
  inverterModel?: string;
  lastCleanedDate?: string; // YYYY-MM-DD
  settlementRateInr?: number;
  settlementPolicyId?: string;
  systemCostInr?: number;
  updatedAt?: number;
}

export type BillSource = 'manual' | 'ocr_confirmed' | 'canonical_fixture';

export interface SolarBill {
  id: string;
  consumerNumber?: string;
  period: string;
  periodStart: string;
  periodEnd: string;
  billingDays: number;
  tariffCategory: string;

  generationKwh: number | null;
  importKwh: number;
  exportKwh: number;

  openingCreditKwh: number;
  availableCreditKwh: number;
  adjustedCreditKwh: number;
  netBilledImportKwh: number;
  closingCreditKwh: number;

  directSolarUseKwh: number | null;
  estimatedTotalConsumptionKwh: number | null;

  billAmount: number;
  billNumber?: string;
  dueDate?: string;
  demandCharges?: number;
  energyCharges?: number;
  fppca?: number;
  electricityDuty?: number;
  publicLightingDuty?: number;
  rebate?: number;
  otherCharges?: number;

  adjustedMismatch?: boolean;
  closingMismatch?: boolean;
  needsReview?: boolean;

  notes?: string;
  source: BillSource;
  parserVersion?: string;
  calculationVersion?: string;
  sourceDocId?: string;
  createdAt: number;
  updatedAt?: number;
}

export interface CleaningEvent {
  id: string;
  consumerNumber?: string;
  date: string; // YYYY-MM-DD
  notes?: string;
  provider?: string;
  cost?: number;
  photoRef?: string;
  skipped?: boolean;
  createdAt: number;
}

export interface AdminRecord {
  id: string;
  email: string;
  role: 'admin';
  note?: string;
  active: boolean;
  addedAt: number;
  addedBy?: string;
}

export interface CareTaskScheduleItem {
  id: string;
  title: string;
  providerTag: string;
  frequencyDays: number;
  lastCompletedDate: string | null;
  nextDueDateStr: string;
  diffDays: number;
  dueSeverity: 'normal' | 'soon' | 'overdue';
}

export interface ConsumerSummary {
  profile: SystemProfile;
  bills: SolarBill[];
  cleanings: CleaningEvent[];
  careSchedule: CareTaskScheduleItem[];
  overdueCareCount: number;
  totalGenerationKwh: number;
  totalImportKwh: number;
  totalExportKwh: number;
  totalBillAmountInr: number;
  latestPeriod: string | null;
  latestClosingCreditKwh: number | null;
  flaggedBillCount: number;
}

export interface FlatBillRow {
  consumerNumber: string;
  systemName: string;
  bill: SolarBill;
}

export interface FlatCleaningRow {
  consumerNumber: string;
  systemName: string;
  event: CleaningEvent;
}

export type PendingBillStatus = 'pending' | 'added' | 'dismissed';

export interface PendingBillDiagnostics {
  isPdf?: boolean;
  isEncrypted?: boolean;
  isScannedOrImageOnly?: boolean;
  isGoaElectricityBill?: boolean;
  fieldsDetected?: number;
  textExtractionLength?: number;
  warnings?: string[];
  error?: string;
}

export interface PendingBillPartialData {
  consumerNumber?: string;
  consumerName?: string;
  periodLabel?: string;
  billingMonth?: number;
  billingYear?: number;
  billDate?: string;
  dueDate?: string;
  importKwh?: number;
  exportKwh?: number;
  netPayableInr?: number;
  fixedChargesInr?: number;
  energyChargesInr?: number;
  bankedUnitsEndOfMonth?: number;
}

export interface PendingBillUpload {
  id: string;
  consumerNumber: string;
  consumerName?: string;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  fileBase64?: string;
  chunkCount: number;
  failureReason: string;
  diagnostics?: PendingBillDiagnostics;
  extractedTextSample?: string;
  partialData?: PendingBillPartialData;
  status: PendingBillStatus;
  createdAt: number;
  updatedAt: number;
  resolvedAt?: number;
  resolvedBillId?: string;
}

export const CARE_TASK_DEFINITIONS = [
  { id: 'task-clean', title: 'Clean solar panels', providerTag: 'Panel wash', frequencyDays: 30, defaultInitialDays: 24 },
  { id: 'task-inverter', title: 'Check inverter', providerTag: 'Inverter check', frequencyDays: 60, defaultInitialDays: 14 },
  { id: 'task-roof', title: 'Visual roof inspection', providerTag: 'Roof inspection', frequencyDays: 180, defaultInitialDays: 60 },
] as const;

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Recursively strips `undefined` properties before writing to Firestore while keeping `null`.
 */
export function cleanForFirestore<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      if (value !== null && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Date)) {
        result[key] = cleanForFirestore(value as Record<string, unknown>);
      } else {
        result[key] = value;
      }
    }
  }
  return result;
}

function parseYmd(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function formatYmd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function deduplicateCleanings(events: CleaningEvent[]): CleaningEvent[] {
  const map = new Map<string, CleaningEvent>();
  for (const e of events) {
    if (!e?.date) continue;
    const key = `${e.date.trim()}_${(e.provider || 'Self-cleaned').trim().toLowerCase()}`;
    const existing = map.get(key);
    if (!existing || (e.createdAt ?? 0) >= (existing.createdAt ?? 0)) {
      map.set(key, e);
    }
  }
  return Array.from(map.values()).sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
}

export function calculateCareSchedule(
  cleanings: CleaningEvent[],
  lastCleanedDate?: string | null
): CareTaskScheduleItem[] {
  const sorted = deduplicateCleanings(cleanings);
  const todayMidnight = new Date().setHours(0, 0, 0, 0);

  return CARE_TASK_DEFINITIONS.map((task) => {
    let lastCompletedDate: string | null = null;
    if (task.id === 'task-clean') {
      const cleanEvt = sorted.find(
        (e) => !e.skipped && e.provider !== 'Inverter check' && e.provider !== 'Roof inspection'
      );
      lastCompletedDate = cleanEvt?.date || lastCleanedDate || null;
    } else {
      const matchEvt = sorted.find((e) => e.provider === task.providerTag);
      lastCompletedDate = matchEvt?.date || null;
    }

    const nextDueDate = lastCompletedDate
      ? new Date(parseYmd(lastCompletedDate).getTime() + task.frequencyDays * 86400000)
      : new Date(Date.now() + task.defaultInitialDays * 86400000);

    const diffDays = Math.round((nextDueDate.getTime() - todayMidnight) / 86400000);
    const dueSeverity: 'normal' | 'soon' | 'overdue' =
      diffDays < 0 ? 'overdue' : diffDays <= 7 ? 'soon' : 'normal';

    return {
      id: task.id,
      title: task.title,
      providerTag: task.providerTag,
      frequencyDays: task.frequencyDays,
      lastCompletedDate,
      nextDueDateStr: formatYmd(nextDueDate),
      diffDays,
      dueSeverity,
    };
  });
}

/**
 * Computes consistent net-metering energy bank derived fields when editing/creating bills.
 */
export function computeDerivedBillFields(input: {
  generationKwh: number | null;
  importKwh: number;
  exportKwh: number;
  openingCreditKwh: number;
  adjustedCreditKwh: number;
  closingCreditKwh?: number;
}): {
  availableCreditKwh: number;
  adjustedCreditKwh: number;
  netBilledImportKwh: number;
  closingCreditKwh: number;
  directSolarUseKwh: number | null;
  estimatedTotalConsumptionKwh: number | null;
} {
  const availableCreditKwh = round2(Math.max(0, input.openingCreditKwh) + Math.max(0, input.exportKwh));
  const adjustedCreditKwh = round2(Math.max(0, input.adjustedCreditKwh));
  const netBilledImportKwh = round2(Math.max(0, input.importKwh - adjustedCreditKwh));
  const closingCreditKwh =
    input.closingCreditKwh !== undefined && Number.isFinite(input.closingCreditKwh)
      ? round2(Math.max(0, input.closingCreditKwh))
      : round2(Math.max(0, availableCreditKwh - adjustedCreditKwh));
  const directSolarUseKwh =
    input.generationKwh !== null && Number.isFinite(input.generationKwh)
      ? round2(Math.max(0, input.generationKwh - input.exportKwh))
      : null;
  const estimatedTotalConsumptionKwh =
    directSolarUseKwh !== null ? round2(directSolarUseKwh + Math.max(0, input.importKwh)) : null;

  return {
    availableCreditKwh,
    adjustedCreditKwh,
    netBilledImportKwh,
    closingCreditKwh,
    directSolarUseKwh,
    estimatedTotalConsumptionKwh,
  };
}

export function formatInr(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || Number.isNaN(amount)) return '—';
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}

export function formatDateTime(epochMs: number | undefined | null): string {
  if (!epochMs) return '—';
  return new Date(epochMs).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function toCsvCell(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function downloadFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}
