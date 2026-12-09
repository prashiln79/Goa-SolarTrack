// ============================================================
// GOA SOLARTRACKER — Firebase + Local Storage Repository
// Proper nested Firestore hierarchy:
//   solar/{consumerNumber}               -> Profile document
//   solar/{consumerNumber}/bills/{id}    -> Monthly bills subcollection
//   solar/{consumerNumber}/cleanings/{id}-> Maintenance subcollection
// ============================================================

import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  collection,
  doc,
  getDocs,
  setDoc,
  deleteDoc,
  getDoc,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../config/firebase';
import {
  SolarBill,
  CleaningEvent,
  SystemProfile,
  SyncStatus,
  PendingBillUpload,
  PendingBillDiagnostics,
  PendingBillPartialData,
} from '../types/solar';
import { CANONICAL_AUGUST_2026_BILL } from '../domain/energyAccounting';

export type { SyncStatus } from '../types/solar';

function withTimeout<T>(promise: Promise<T>, ms = 3000): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error('Network timeout')), ms)
    ),
  ]);
}

// ── Active Consumer Number State ─────────────────────────────
const STORAGE_KEY_ACTIVE_CONSUMER = '@goa_solar_active_consumer_number';

let _activeConsumerNumber: string | null = null;

export function setActiveConsumerNumber(consumerNumber: string | null) {
  _activeConsumerNumber = consumerNumber ? consumerNumber.trim() : null;
}

export function getActiveConsumerNumber(): string | null {
  return _activeConsumerNumber;
}

export async function loadStoredConsumerNumber(): Promise<string | null> {
  try {
    const stored = await AsyncStorage.getItem(STORAGE_KEY_ACTIVE_CONSUMER);
    if (stored && stored.trim().length > 0) {
      _activeConsumerNumber = stored.trim();
      return _activeConsumerNumber;
    }
  } catch (e) {
    console.error('Error loading stored consumer number:', e);
  }
  return null;
}

export async function saveActiveConsumerNumber(consumerNumber: string): Promise<void> {
  const clean = consumerNumber.trim();
  _activeConsumerNumber = clean;
  await AsyncStorage.setItem(STORAGE_KEY_ACTIVE_CONSUMER, clean);
}

export async function clearActiveConsumerNumber(): Promise<void> {
  _activeConsumerNumber = null;
  await AsyncStorage.removeItem(STORAGE_KEY_ACTIVE_CONSUMER);
}

// ── Keys helper ──────────────────────────────────────────────
function getKeys(consumerNumber: string) {
  const clean = consumerNumber.trim();
  return {
    BILLS: `@goa_solar_bills_${clean}`,
    CLEANINGS: `@goa_solar_cleanings_${clean}`,
    PROFILE: `@goa_solar_profile_${clean}`,
  };
}

// ── Firestore Sanitizer ──────────────────────────────────────
export function cleanForFirestore<T extends Record<string, any>>(obj: T): Record<string, any> {
  const result: Record<string, any> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      if (value !== null && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Date)) {
        result[key] = cleanForFirestore(value);
      } else {
        result[key] = value;
      }
    }
  }
  return result;
}

// ── Profile Factory ──────────────────────────────────────────
export function createDefaultProfile(
  consumerNumber: string,
  initialData?: Partial<SystemProfile>
): SystemProfile {
  const clean = consumerNumber.trim();
  return {
    id: clean,
    consumerNumber: clean,
    systemName: initialData?.systemName || (clean ? `Consumer ${clean}` : 'My Solar Rooftop'),
    capacityKw: initialData?.capacityKw !== undefined ? Number(initialData.capacityKw) : 5.0,
    location: initialData?.location || 'Goa, India',
    taluka: initialData?.taluka || '',
    tariffCategory: initialData?.tariffCategory || 'LTDS-II-SOLAR',
    installationDate: initialData?.installationDate || new Date().toISOString().split('T')[0],
    panelCount: initialData?.panelCount,
    inverterMake: initialData?.inverterMake,
    inverterModel: initialData?.inverterModel,
    lastCleanedDate: initialData?.lastCleanedDate,
    settlementRateInr: initialData?.settlementRateInr !== undefined ? Number(initialData.settlementRateInr) : 3.50,
    systemCostInr: initialData?.systemCostInr !== undefined ? Number(initialData.systemCostInr) : undefined,
    updatedAt: initialData?.updatedAt ?? 0,
  };
}

// ── Sync Status Pub/Sub ──────────────────────────────────────
let _syncStatus: SyncStatus = {
  isFirestoreConnected: false,
  lastSyncedAt: null,
  message: 'Initialising…',
};
const _listeners: ((s: SyncStatus) => void)[] = [];

export function subscribeToSyncStatus(
  listener: (s: SyncStatus) => void
): () => void {
  _listeners.push(listener);
  listener(_syncStatus);
  return () => {
    const i = _listeners.indexOf(listener);
    if (i > -1) _listeners.splice(i, 1);
  };
}

function setSyncStatus(partial: Partial<SyncStatus>) {
  _syncStatus = { ..._syncStatus, ...partial };
  _listeners.forEach((l) => l(_syncStatus));
}

// ── Firestore Health Check ───────────────────────────────────
export async function testFirestoreConnection(): Promise<SyncStatus> {
  try {
    const ping = doc(db, 'solar', 'ping');
    await withTimeout(setDoc(ping, { ts: Date.now(), platform: 'expo-rn' }, { merge: true }), 2500);
    const status: SyncStatus = {
      isFirestoreConnected: true,
      lastSyncedAt: new Date(),
      message: 'Cloud sync active',
    };
    setSyncStatus(status);
    return status;
  } catch (err: any) {
    const msg =
      err?.code === 'permission-denied'
        ? 'Offline mode — using local storage'
        : 'Offline mode — local records active';
    const status: SyncStatus = {
      isFirestoreConnected: false,
      lastSyncedAt: new Date(),
      message: msg,
    };
    setSyncStatus(status);
    return status;
  }
}

// ── Bill Month Normalizer & Deduplication ───────────────────────
export function getMonthPeriodKey(b: SolarBill): string {
  const parts = (b.period || '').trim().toLowerCase().split(/\s+/);
  if (parts.length >= 2) {
    const month = parts[0].slice(0, 3);
    const year = parts[1].replace(/[^0-9]/g, '');
    const fullYear = year.length === 2 ? `20${year}` : year;
    return `${fullYear}-${month}`;
  }
  if (b.periodStart && /^\d{4}-\d{2}/.test(b.periodStart)) {
    return b.periodStart.slice(0, 7).toLowerCase();
  }
  return (b.period || '').trim().toLowerCase();
}

export function deduplicateBills(bills: SolarBill[]): SolarBill[] {
  const map = new Map<string, SolarBill>();
  for (const b of bills) {
    const key = getMonthPeriodKey(b);
    const existing = map.get(key);
    if (!existing) {
      map.set(key, b);
    } else {
      // If one is canonical demo fixture and the other is a real user bill, prefer the real bill
      if (existing.source === 'canonical_fixture' && b.source !== 'canonical_fixture') {
        map.set(key, b);
      } else if (b.source === 'canonical_fixture' && existing.source !== 'canonical_fixture') {
        // Keep existing user bill
      } else if ((b.createdAt ?? 0) >= (existing.createdAt ?? 0)) {
        // Otherwise keep the newer bill
        map.set(key, b);
      }
    }
  }
  return Array.from(map.values()).sort(
    (a, b) => new Date(b.periodStart).getTime() - new Date(a.periodStart).getTime()
  );
}

// ── Cleaning Event Deduplication ────────────────────────────────
export function deduplicateCleaningEvents(events: CleaningEvent[]): CleaningEvent[] {
  const map = new Map<string, CleaningEvent>();
  for (const e of events) {
    if (!e || !e.date) continue;
    const normDate = e.date.trim();
    const normProvider = (e.provider || 'Self-cleaned').trim().toLowerCase();
    const key = `${normDate}_${normProvider}`;
    const existing = map.get(key);
    if (!existing) {
      map.set(key, e);
    } else {
      // Keep newer or more complete event
      if ((e.createdAt ?? 0) >= (existing.createdAt ?? 0)) {
        map.set(key, e);
      }
    }
  }
  return Array.from(map.values()).sort(
    (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
  );
}

// ── Instant Local Cache Getters (< 15ms) ─────────────────────

export async function getLocalBills(consumerNumber?: string): Promise<SolarBill[]> {
  const cNum = consumerNumber ?? _activeConsumerNumber ?? 'primary';
  const keys = getKeys(cNum);
  try {
    const raw = await AsyncStorage.getItem(keys.BILLS);
    if (raw) return deduplicateBills(JSON.parse(raw) as SolarBill[]);
  } catch (_) {}
  try {
    const legacy = await AsyncStorage.getItem('@goa_solar_bills_v2');
    if (legacy) {
      const arr = JSON.parse(legacy);
      if (Array.isArray(arr) && arr.length > 0) return deduplicateBills(arr as SolarBill[]);
    }
  } catch (_) {}
  return [];
}

export async function getLocalCleaningEvents(consumerNumber?: string): Promise<CleaningEvent[]> {
  const cNum = consumerNumber ?? _activeConsumerNumber ?? 'primary';
  const keys = getKeys(cNum);
  try {
    const raw = await AsyncStorage.getItem(keys.CLEANINGS);
    if (raw) return deduplicateCleaningEvents(JSON.parse(raw) as CleaningEvent[]);
  } catch (_) {}
  try {
    const legacy = await AsyncStorage.getItem('@goa_solar_cleanings_v2');
    if (legacy) {
      const arr = JSON.parse(legacy);
      if (Array.isArray(arr) && arr.length > 0) return deduplicateCleaningEvents(arr as CleaningEvent[]);
    }
  } catch (_) {}
  return [];
}

export async function getLocalSystemProfile(consumerNumber?: string): Promise<SystemProfile | null> {
  const cNum = consumerNumber ?? _activeConsumerNumber ?? 'primary';
  const keys = getKeys(cNum);
  try {
    const raw = await AsyncStorage.getItem(keys.PROFILE);
    if (raw) return JSON.parse(raw) as SystemProfile;
  } catch (_) {}
  return null;
}

// ── Bills (Subcollection: solar/{consumerNumber}/bills) ───────

export async function getBills(consumerNumber?: string): Promise<SolarBill[]> {
  const cNum = consumerNumber ?? _activeConsumerNumber ?? 'primary';
  const keys = getKeys(cNum);

  // 1. Try Firestore subcollection: solar/{cNum}/bills
  try {
    const billsCol = collection(db, 'solar', cNum, 'bills');
    const snap = await withTimeout(getDocs(billsCol), 3500);
    let bills = snap.docs
      .map((d) => d.data() as SolarBill)
      .sort((a, b) => new Date(b.periodStart).getTime() - new Date(a.periodStart).getTime());

    // Fallback: check legacy flat doc names if subcollection is empty
    if (bills.length === 0) {
      try {
        const flatSnap = await withTimeout(getDocs(collection(db, 'solar')), 2500);
        const legacy = flatSnap.docs
          .filter(
            (d) =>
              d.id.startsWith(`${cNum}_bill_`) ||
              (d.id.startsWith('bill_') && (!d.data().consumerNumber || d.data().consumerNumber === cNum))
          )
          .map((d) => d.data() as SolarBill);

        if (legacy.length > 0) {
          bills = legacy.sort((a, b) => new Date(b.periodStart).getTime() - new Date(a.periodStart).getTime());
          // Auto-migrate legacy into subcollection
          for (const b of legacy) {
            await setDoc(doc(db, 'solar', cNum, 'bills', b.id), cleanForFirestore(b));
          }
        }
      } catch (_) {}
    }

    if (bills.length > 0) {
      const unique = deduplicateBills(bills);
      await AsyncStorage.setItem(keys.BILLS, JSON.stringify(unique));
      setSyncStatus({
        isFirestoreConnected: true,
        lastSyncedAt: new Date(),
        message: `Synced ${unique.length} bills`,
      });
      return unique;
    }
  } catch (err: any) {
    console.warn('[Firestore getBills]', err?.message ?? err);
  }

  // 2. Fallback: local cache for this consumer
  return getLocalBills(cNum);
}

export function validateAndSanitizeBill(bill: SolarBill): SolarBill {
  const sanitizeNum = (v: number | null | undefined, def: number, max: number, min = 0): number => {
    if (v === null || v === undefined || !Number.isFinite(v) || isNaN(v)) return def;
    return Math.max(min, Math.min(max, Number(v.toFixed(2))));
  };
  const sanitizeOptionalNum = (v: number | null | undefined, max: number, min = 0): number | undefined => {
    if (v === null || v === undefined || !Number.isFinite(v) || isNaN(v)) return undefined;
    return Math.max(min, Math.min(max, Number(v.toFixed(2))));
  };

  const importKwh = sanitizeNum(bill.importKwh, 0, 100000, 0);
  const exportKwh = sanitizeNum(bill.exportKwh, 0, 100000, 0);
  const openingCreditKwh = sanitizeNum(bill.openingCreditKwh, 0, 100000, 0);
  const generationKwh =
    bill.generationKwh !== null && bill.generationKwh !== undefined
      ? sanitizeNum(bill.generationKwh, 0, 100000, 0)
      : null;
  const billAmount = sanitizeNum(bill.billAmount, 0, 1000000, 0);
  const billingDays = Math.max(1, Math.min(120, Math.round(bill.billingDays || 30)));

  return {
    ...bill,
    billingDays,
    importKwh,
    exportKwh,
    openingCreditKwh,
    generationKwh,
    billAmount,
    adjustedCreditKwh: sanitizeNum(bill.adjustedCreditKwh, 0, 100000, 0),
    closingCreditKwh: sanitizeNum(bill.closingCreditKwh, 0, 100000, 0),
    availableCreditKwh: sanitizeNum(bill.availableCreditKwh, 0, 200000, 0),
    netBilledImportKwh: sanitizeNum(bill.netBilledImportKwh, 0, 100000, 0),
    directSolarUseKwh:
      bill.directSolarUseKwh !== null && bill.directSolarUseKwh !== undefined
        ? sanitizeNum(bill.directSolarUseKwh, 0, 100000, 0)
        : null,
    demandCharges: sanitizeOptionalNum(bill.demandCharges, 100000, 0),
    fppca: sanitizeOptionalNum(bill.fppca, 100000, 0),
    rebate: sanitizeOptionalNum(bill.rebate, 50000, -50000),
  };
}

export async function saveBill(bill: SolarBill, consumerNumber?: string): Promise<void> {
  const cNum = consumerNumber ?? bill.consumerNumber ?? _activeConsumerNumber ?? 'primary';

  const sanitized = validateAndSanitizeBill(bill);
  const billWithConsumer: SolarBill = {
    ...sanitized,
    consumerNumber: cNum,
  };

  // Update local cache
  const keys = getKeys(cNum);
  const current = await getBills(cNum);

  // If a canonical demo fixture exists for the same period, clean it up
  const billMonthKey = getMonthPeriodKey(billWithConsumer);
  const canonicalToDelete = current.find(
    (b) => b.id.startsWith('canonical-') && b.id !== bill.id && getMonthPeriodKey(b) === billMonthKey
  );
  if (canonicalToDelete) {
    try {
      await deleteDoc(doc(db, 'solar', cNum, 'bills', canonicalToDelete.id));
    } catch (_) {}
  }

  const filtered = current.filter(
    (b) => b.id !== bill.id && (!canonicalToDelete || b.id !== canonicalToDelete.id)
  );
  const updated = deduplicateBills([billWithConsumer, ...filtered]);
  await AsyncStorage.setItem(keys.BILLS, JSON.stringify(updated));

  // Push to Firestore subcollection: solar/{consumerNumber}/bills/{bill.id}
  try {
    const cleaned = cleanForFirestore(billWithConsumer);
    await setDoc(doc(db, 'solar', cNum, 'bills', bill.id), cleaned);
    setSyncStatus({
      isFirestoreConnected: true,
      lastSyncedAt: new Date(),
      message: 'Bill saved & synced',
    });
  } catch (err: any) {
    console.error(`[Cloud saveBill error]:`, err);
    const isPermission = err?.code === 'permission-denied';
    setSyncStatus({
      isFirestoreConnected: false,
      message: 'Bill saved locally on device',
    });
    if (isPermission) {
      throw new Error(
        'Unable to sync with remote storage. Your bill has been saved locally on this device.'
      );
    }
    throw err;
  }
}

export async function deleteBill(billId: string, consumerNumber?: string): Promise<void> {
  const cNum = consumerNumber ?? _activeConsumerNumber ?? 'primary';

  // 1. Remove from local cache
  const keys = getKeys(cNum);
  const current = await getBills(cNum);
  const updated = current.filter((b) => b.id !== billId);
  await AsyncStorage.setItem(keys.BILLS, JSON.stringify(updated));

  try {
    const legacy = await AsyncStorage.getItem('@goa_solar_bills_v2');
    if (legacy) {
      const arr = JSON.parse(legacy);
      if (Array.isArray(arr)) {
        await AsyncStorage.setItem(
          '@goa_solar_bills_v2',
          JSON.stringify(arr.filter((b: any) => b.id !== billId))
        );
      }
    }
  } catch (_) {}

  // 2. Delete from Firestore subcollection: solar/{consumerNumber}/bills/{billId}
  try {
    await deleteDoc(doc(db, 'solar', cNum, 'bills', billId));

    // Also delete any legacy flat docs
    await deleteDoc(doc(db, 'solar', `${cNum}_bill_${billId}`));
    await deleteDoc(doc(db, 'solar', `bill_${billId}`));
    await deleteDoc(doc(db, 'solar', billId));

    setSyncStatus({ lastSyncedAt: new Date(), message: 'Bill removed' });
  } catch (err: any) {
    console.error('Delete error from Firestore:', err);
  }
}

// ── Cleaning Events (Subcollection: solar/{consumerNumber}/cleanings) ─

export async function getCleaningEvents(consumerNumber?: string): Promise<CleaningEvent[]> {
  const cNum = consumerNumber ?? _activeConsumerNumber ?? 'primary';
  const keys = getKeys(cNum);

  try {
    const col = collection(db, 'solar', cNum, 'cleanings');
    const snap = await withTimeout(getDocs(col), 3500);
    const evts = snap.docs
      .map((d) => d.data() as CleaningEvent)
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

    if (evts.length > 0) {
      const unique = deduplicateCleaningEvents(evts);
      await AsyncStorage.setItem(keys.CLEANINGS, JSON.stringify(unique));
      return unique;
    }
  } catch (_) {}

  return getLocalCleaningEvents(cNum);
}

export async function saveCleaningEvent(event: CleaningEvent, consumerNumber?: string): Promise<void> {
  const cNum = consumerNumber ?? event.consumerNumber ?? _activeConsumerNumber ?? 'primary';

  const eventWithConsumer: CleaningEvent = {
    ...event,
    consumerNumber: cNum,
  };

  const keys = getKeys(cNum);
  const current = await getCleaningEvents(cNum);
  const normDate = eventWithConsumer.date.trim();
  const normProvider = (eventWithConsumer.provider || 'Self-cleaned').trim().toLowerCase();
  const filtered = current.filter(
    (e) =>
      e.id !== eventWithConsumer.id &&
      !(
        e.date.trim() === normDate &&
        (e.provider || 'Self-cleaned').trim().toLowerCase() === normProvider
      )
  );
  const updated = deduplicateCleaningEvents([eventWithConsumer, ...filtered]);
  await AsyncStorage.setItem(keys.CLEANINGS, JSON.stringify(updated));

  // Also update lastCleanedDate on profile without erasing other profile fields
  const profile = (await getLocalSystemProfile(cNum)) || (await getSystemProfile(cNum));
  if (profile && (!profile.lastCleanedDate || event.date > profile.lastCleanedDate)) {
    await saveSystemProfile({ ...profile, lastCleanedDate: event.date }, cNum);
  }

  try {
    await setDoc(doc(db, 'solar', cNum, 'cleanings', event.id), cleanForFirestore(eventWithConsumer));
  } catch (err) {
    console.error('Save cleaning error:', err);
  }
}

export async function deleteCleaningEvent(eventId: string, consumerNumber?: string): Promise<void> {
  const cNum = consumerNumber ?? _activeConsumerNumber ?? 'primary';

  // 1. Remove from local cache
  const keys = getKeys(cNum);
  const current = await getCleaningEvents(cNum);
  const updated = current.filter((e) => e.id !== eventId);
  await AsyncStorage.setItem(keys.CLEANINGS, JSON.stringify(updated));

  try {
    const legacy = await AsyncStorage.getItem('@goa_solar_cleanings_v2');
    if (legacy) {
      const arr = JSON.parse(legacy);
      if (Array.isArray(arr)) {
        await AsyncStorage.setItem(
          '@goa_solar_cleanings_v2',
          JSON.stringify(arr.filter((e: any) => e.id !== eventId))
        );
      }
    }
  } catch (_) {}

  // Recalculate lastCleanedDate on profile
  const remainingCleans = updated.filter((e) => !e.skipped);
  const latestDate =
    remainingCleans.length > 0
      ? remainingCleans.reduce((max, e) => (e.date > max ? e.date : max), remainingCleans[0].date)
      : undefined;

  const profile = (await getLocalSystemProfile(cNum)) || (await getSystemProfile(cNum));
  if (profile) {
    await saveSystemProfile({ ...profile, lastCleanedDate: latestDate }, cNum);
  }

  // 2. Delete from Firestore subcollection: solar/{consumerNumber}/cleanings/{eventId}
  try {
    await deleteDoc(doc(db, 'solar', cNum, 'cleanings', eventId));
    setSyncStatus({ lastSyncedAt: new Date(), message: 'Maintenance record removed' });
  } catch (err: any) {
    console.error('Delete cleaning error from Firestore:', err);
  }
}

// ── System Profile (Document: solar/{consumerNumber}) ─────────

export async function getSystemProfile(consumerNumber?: string): Promise<SystemProfile | null> {
  const cNum = (consumerNumber && consumerNumber.trim())
    || (_activeConsumerNumber && _activeConsumerNumber.trim())
    || 'primary';
  const keys = getKeys(cNum);

  // Load existing local cache first
  const localProfile = await getLocalSystemProfile(cNum);

  // 1. Try Firestore: solar/{cNum}
  try {
    const d = await withTimeout(getDoc(doc(db, 'solar', cNum)), 3500);
    if (d.exists()) {
      const remote = d.data() as SystemProfile;

      const localTime = localProfile?.updatedAt ?? 0;
      const remoteTime = remote.updatedAt ?? 0;

      // Robust investment cost resolution: never overwrite a valid local custom cost with empty/0 remote
      const remoteCost = (remote.systemCostInr !== undefined && remote.systemCostInr !== null && !isNaN(Number(remote.systemCostInr)) && Number(remote.systemCostInr) > 0)
        ? Number(remote.systemCostInr)
        : undefined;
      const localCost = (localProfile?.systemCostInr !== undefined && localProfile.systemCostInr !== null && !isNaN(Number(localProfile.systemCostInr)) && Number(localProfile.systemCostInr) > 0)
        ? Number(localProfile.systemCostInr)
        : undefined;

      let resolvedCost: number | undefined;
      if (remoteTime > localTime && remoteCost !== undefined) {
        resolvedCost = remoteCost;
      } else {
        resolvedCost = localCost !== undefined ? localCost : remoteCost;
      }

      let resolved: SystemProfile;
      if (localTime > remoteTime && localProfile && localTime > 0) {
        // Local is strictly newer: preserve local customizations and push update to Firestore
        resolved = {
          ...remote,
          ...localProfile,
          id: cNum,
          consumerNumber: cNum,
          capacityKw: Number(localProfile.capacityKw) || Number(remote.capacityKw) || 5.0,
          systemCostInr: resolvedCost,
          updatedAt: localTime,
        };
        setDoc(doc(db, 'solar', cNum), cleanForFirestore(resolved), { merge: true }).catch(() => {});
      } else {
        // Remote from Firebase is the source of truth!
        resolved = {
          ...(localProfile || {}),
          ...remote,
          id: cNum,
          consumerNumber: cNum,
          capacityKw: Number(remote.capacityKw) || Number(localProfile?.capacityKw) || 5.0,
          systemCostInr: resolvedCost,
          updatedAt: Math.max(remoteTime, localTime),
        };
        // If local had a custom cost that remote lacked, sync it to Firestore
        if (localCost !== undefined && remoteCost === undefined) {
          setDoc(doc(db, 'solar', cNum), cleanForFirestore(resolved), { merge: true }).catch(() => {});
        }
      }

      await AsyncStorage.setItem(keys.PROFILE, JSON.stringify(resolved));
      return resolved;
    }
  } catch (err) {
    console.warn('Error reading system profile from Firestore:', err);
  }

  // Also check legacy doc solar/{cNum}_profile
  try {
    const legacyDoc = await withTimeout(getDoc(doc(db, 'solar', `${cNum}_profile`)), 2500);
    if (legacyDoc.exists()) {
      const p = legacyDoc.data() as SystemProfile;
      const merged: SystemProfile = {
        ...(localProfile || {}),
        ...p,
        id: cNum,
        consumerNumber: cNum,
        systemCostInr: p.systemCostInr ?? localProfile?.systemCostInr,
        capacityKw: Number(p.capacityKw) || Number(localProfile?.capacityKw) || 5.0,
        updatedAt: p.updatedAt ?? Date.now(),
      };
      await setDoc(doc(db, 'solar', cNum), cleanForFirestore(merged), { merge: true });
      await AsyncStorage.setItem(keys.PROFILE, JSON.stringify(merged));
      return merged;
    }
  } catch (_) {}

  // 2. Fallback: Local Cache (if user saved profile previously while offline)
  if (localProfile) {
    return localProfile;
  }

  // 3. First time user: return default profile
  return null;
}

export async function saveSystemProfile(profile: SystemProfile, consumerNumber?: string): Promise<void> {
  const cNum = (consumerNumber && consumerNumber.trim())
    || (profile.consumerNumber && profile.consumerNumber.trim())
    || (_activeConsumerNumber && _activeConsumerNumber.trim())
    || 'primary';

  // Merge with existing local profile to guarantee no fields are dropped
  const existingLocal = await getLocalSystemProfile(cNum);

  // Prevent undefined or missing systemCostInr from accidentally wiping out existing cost
  const resolvedCost = (profile.systemCostInr !== undefined && profile.systemCostInr !== null && !isNaN(Number(profile.systemCostInr)) && Number(profile.systemCostInr) > 0)
    ? Number(profile.systemCostInr)
    : (existingLocal?.systemCostInr !== undefined && existingLocal.systemCostInr !== null && !isNaN(Number(existingLocal.systemCostInr)) && Number(existingLocal.systemCostInr) > 0)
      ? Number(existingLocal.systemCostInr)
      : undefined;

  const profileWithConsumer: SystemProfile = {
    ...(existingLocal || {}),
    ...profile,
    id: cNum,
    consumerNumber: cNum,
    capacityKw: Number(profile.capacityKw) || Number(existingLocal?.capacityKw) || 5.0,
    systemCostInr: resolvedCost,
    updatedAt: Math.max(Date.now(), (existingLocal?.updatedAt ?? 0) + 1),
  };

  const keys = getKeys(cNum);
  await AsyncStorage.setItem(keys.PROFILE, JSON.stringify(profileWithConsumer));

  try {
    await setDoc(doc(db, 'solar', cNum), cleanForFirestore(profileWithConsumer), { merge: true });
    setSyncStatus({
      isFirestoreConnected: true,
      lastSyncedAt: new Date(),
      message: 'Profile saved & synced with cloud',
    });
  } catch (err: any) {
    console.error('Profile save error:', err);
    throw err;
  }
}

// ── Pending Manual Bill Uploads (Admin Fallback) ────────────
const PENDING_UPLOAD_INLINE_LIMIT = 600_000;
const PENDING_UPLOAD_CHUNK_SIZE = 550_000;
const PENDING_UPLOAD_MAX_BASE64_LENGTH = 8_400_000; // ~6 MB raw file

export interface SavePendingBillUploadInput {
  consumerNumber: string;
  consumerName?: string;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  base64Data: string;
  failureReason: string;
  diagnostics?: PendingBillDiagnostics;
  extractedTextSample?: string;
  partialData?: PendingBillPartialData;
}

export async function savePendingBillUpload(
  input: SavePendingBillUploadInput
): Promise<PendingBillUpload> {
  const cleanConsumer =
    (input.consumerNumber || _activeConsumerNumber || 'unknown').trim() || 'unknown';
  const base64 = input.base64Data.replace(/\s+/g, '');

  if (!base64) {
    throw new Error('Selected file could not be read for upload.');
  }
  if (base64.length > PENDING_UPLOAD_MAX_BASE64_LENGTH) {
    throw new Error('Bill file exceeds the 6 MB upload limit. Please choose a smaller PDF or image.');
  }

  const now = Date.now();
  const uploadId = `pending_${now}_${Math.random().toString(36).slice(2, 8)}`;
  const useChunks = base64.length > PENDING_UPLOAD_INLINE_LIMIT;

  const chunks: string[] = [];
  if (useChunks) {
    for (let offset = 0; offset < base64.length; offset += PENDING_UPLOAD_CHUNK_SIZE) {
      chunks.push(base64.slice(offset, offset + PENDING_UPLOAD_CHUNK_SIZE));
    }
  }

  const record: PendingBillUpload = {
    id: uploadId,
    consumerNumber: cleanConsumer,
    consumerName: input.consumerName?.trim() || undefined,
    fileName: input.fileName,
    mimeType: input.mimeType || 'application/octet-stream',
    fileSizeBytes: input.fileSizeBytes,
    fileBase64: useChunks ? undefined : base64,
    chunkCount: chunks.length,
    failureReason: input.failureReason,
    diagnostics: input.diagnostics,
    extractedTextSample: input.extractedTextSample
      ? input.extractedTextSample.slice(0, 4000)
      : undefined,
    partialData: input.partialData,
    status: 'pending',
    createdAt: now,
    updatedAt: now,
  };

  if (useChunks) {
    const CHUNKS_PER_BATCH = 4;
    for (let start = 0; start < chunks.length; start += CHUNKS_PER_BATCH) {
      const batch = writeBatch(db);
      const end = Math.min(start + CHUNKS_PER_BATCH, chunks.length);
      for (let i = start; i < end; i++) {
        const chunkRef = doc(
          db,
          'pending_bill_uploads',
          uploadId,
          'chunks',
          String(i).padStart(4, '0')
        );
        batch.set(chunkRef, { index: i, data: chunks[i] });
      }
      await withTimeout(batch.commit(), 25000);
    }
  }

  const uploadRef = doc(db, 'pending_bill_uploads', uploadId);
  await withTimeout(setDoc(uploadRef, cleanForFirestore(record)), 20000);
  return record;
}

// ── Developer / Test Fixture Seed ─────────────────────────────
export async function seedCanonicalData(consumerNumber?: string): Promise<void> {
  const cNum = consumerNumber ?? _activeConsumerNumber ?? 'primary';
  await saveBill({ ...CANONICAL_AUGUST_2026_BILL, consumerNumber: cNum, createdAt: Date.now() }, cNum);
}
