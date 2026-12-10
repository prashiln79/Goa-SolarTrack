// ============================================================
// GOA SOLARTRACKER — Bill Anomaly, Spike & Load Breach Detector
// Pure domain logic shared by HomeScreen, BillsScreen & Analytics
// ============================================================

import type { SolarBill } from '../types/solar';

export type BillAnomalyKind =
  | 'load_breach'
  | 'demand_spike'
  | 'bill_surge'
  | 'credit_banked'
  | 'normal';

export interface BillAnomalyAssessment {
  kind: BillAnomalyKind;
  isAlert: boolean;
  badgeLabel: string;
  shortTag: string;
  badgeColor: string;
  badgeBg: string;
  iconName: 'warning' | 'trending-up' | 'checkmark';
  title: string;
  detail: string;
  billChangePct: number | null;
  demandChangePct: number | null;
  excessDemandKw: number | null;
  sanctionedLoadKw: number | null;
  recordedDemandKw: number | null;
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function findPriorSanctionedLoad(bill: SolarBill, priorBills: SolarBill[]): number | null {
  if (bill.sanctionedLoadKw !== undefined && bill.sanctionedLoadKw > 0) {
    return bill.sanctionedLoadKw;
  }
  for (const prev of priorBills) {
    if (prev.sanctionedLoadKw !== undefined && prev.sanctionedLoadKw > 0) {
      return prev.sanctionedLoadKw;
    }
  }
  return null;
}

/**
 * Assesses whether a bill shows a sanctioned load breach, fixed/demand charge spike,
 * or unusual amount surge compared with the previous bill and prior history.
 *
 * `priorBills` should be ordered newest-first (i.e. `priorBills[0]` is immediately preceding).
 */
export function assessBillAnomaly(
  bill: SolarBill,
  priorBills: SolarBill[] = []
): BillAnomalyAssessment {
  const prevBill = priorBills.length > 0 ? priorBills[0] : null;

  const billDiff =
    prevBill !== null ? round2(bill.billAmount - prevBill.billAmount) : null;
  const billChangePct =
    prevBill !== null && prevBill.billAmount > 0
      ? Math.round(((bill.billAmount - prevBill.billAmount) / prevBill.billAmount) * 100)
      : prevBill !== null && bill.billAmount > 0 && prevBill.billAmount === 0
      ? 100
      : null;

  const demandDiff =
    prevBill?.demandCharges !== undefined && bill.demandCharges !== undefined
      ? round2(bill.demandCharges - prevBill.demandCharges)
      : null;
  const demandChangePct =
    prevBill?.demandCharges !== undefined &&
    prevBill.demandCharges > 0 &&
    bill.demandCharges !== undefined
      ? Math.round(
          ((bill.demandCharges - prevBill.demandCharges) / prevBill.demandCharges) * 100
        )
      : null;

  const sanctionedLoadKw = findPriorSanctionedLoad(bill, priorBills);
  const effectiveDemandKw =
    bill.recordedDemandKw !== undefined
      ? bill.recordedDemandKw
      : bill.billedDemandKw !== undefined
      ? bill.billedDemandKw
      : null;

  const excessDemandKw =
    sanctionedLoadKw !== null &&
    effectiveDemandKw !== null &&
    effectiveDemandKw > sanctionedLoadKw
      ? round2(effectiveDemandKw - sanctionedLoadKw)
      : null;

  const hasPenalDemand =
    bill.penalDemandCharges !== undefined && bill.penalDemandCharges > 0;

  const recordedDemandJumped =
    prevBill?.recordedDemandKw !== undefined &&
    bill.recordedDemandKw !== undefined &&
    prevBill.recordedDemandKw > 0 &&
    bill.recordedDemandKw >= prevBill.recordedDemandKw * 1.8 &&
    bill.recordedDemandKw > 8 &&
    demandChangePct !== null &&
    demandChangePct >= 35;

  // Compute baseline average strictly from earlier bills (never diluted by current bill)
  const priorAvgBillAmount =
    priorBills.length > 0
      ? priorBills.reduce((sum, b) => sum + (b.billAmount || 0), 0) / priorBills.length
      : null;

  const demandSpikeSummary =
    demandChangePct !== null &&
    demandChangePct >= 25 &&
    prevBill?.demandCharges !== undefined &&
    bill.demandCharges !== undefined
      ? `Demand ₹${Math.round(prevBill.demandCharges)} → ₹${Math.round(
          bill.demandCharges
        )} (+${demandChangePct}%)`
      : null;

  const billSpikeSummary =
    billChangePct !== null && billChangePct >= 25 && prevBill !== null
      ? `Bill ₹${Math.round(prevBill.billAmount)} → ₹${Math.round(
          bill.billAmount
        )} (+${billChangePct}%)`
      : null;

  // 1. Confirmed Sanctioned Load Breach
  if ((excessDemandKw !== null && excessDemandKw > 0) || hasPenalDemand || recordedDemandJumped) {
    const parts: string[] = [];
    if (excessDemandKw !== null && sanctionedLoadKw !== null && effectiveDemandKw !== null) {
      parts.push(
        `Max demand ${effectiveDemandKw.toFixed(2)} kW exceeded ${sanctionedLoadKw.toFixed(
          2
        )} kW limit (+${excessDemandKw.toFixed(2)} kW)`
      );
    } else if (hasPenalDemand) {
      parts.push(`Demand penalty of ₹${Math.round(bill.penalDemandCharges!)} charged`);
    } else if (bill.recordedDemandKw !== undefined) {
      parts.push(`Recorded max demand jumped to ${bill.recordedDemandKw.toFixed(2)} kW`);
    }
    if (demandSpikeSummary) parts.push(demandSpikeSummary);
    if (billSpikeSummary) parts.push(billSpikeSummary);

    return {
      kind: 'load_breach',
      isAlert: true,
      badgeLabel: 'Load Breach',
      shortTag: 'Load Breach',
      badgeColor: '#DC2626',
      badgeBg: '#FEF2F2',
      iconName: 'warning',
      title: 'Sanctioned Load Breach',
      detail: parts.join(' · '),
      billChangePct,
      demandChangePct,
      excessDemandKw,
      sanctionedLoadKw,
      recordedDemandKw: bill.recordedDemandKw ?? null,
    };
  }

  // 2. Implicit Demand / Load Breach Spike (even if older Firestore record lacks MD/kW fields)
  const hasDemandChargeSpike =
    demandChangePct !== null &&
    demandChangePct >= 35 &&
    demandDiff !== null &&
    demandDiff >= 75;

  const hasZeroImportBillDoubling =
    bill.netBilledImportKwh === 0 &&
    billChangePct !== null &&
    billChangePct >= 60 &&
    billDiff !== null &&
    billDiff >= 150 &&
    (bill.demandCharges === undefined || bill.demandCharges >= bill.billAmount * 0.5);

  if (hasDemandChargeSpike || hasZeroImportBillDoubling) {
    const parts: string[] = [];
    if (demandSpikeSummary) {
      parts.push(`${demandSpikeSummary} (likely load breach)`);
    } else {
      parts.push('Zero net billed kWh yet bill surged sharply (likely fixed demand / load breach)');
    }
    if (billSpikeSummary) parts.push(billSpikeSummary);

    return {
      kind: 'demand_spike',
      isAlert: true,
      badgeLabel: 'Load Spike',
      shortTag: 'Demand / Load Spike',
      badgeColor: '#DC2626',
      badgeBg: '#FEF2F2',
      iconName: 'warning',
      title: 'Fixed Demand Surge (Possible Load Breach)',
      detail: parts.join(' · '),
      billChangePct,
      demandChangePct,
      excessDemandKw,
      sanctionedLoadKw,
      recordedDemandKw: bill.recordedDemandKw ?? null,
    };
  }

  // 3. Significant Bill Amount Surge vs Previous Bill or Prior Average
  const surgedVsPrev =
    billChangePct !== null && billChangePct >= 30 && billDiff !== null && billDiff >= 100;
  const surgedVsPriorAvg =
    priorAvgBillAmount !== null &&
    priorAvgBillAmount > 0 &&
    bill.billAmount > priorAvgBillAmount * 1.25 &&
    bill.billAmount - priorAvgBillAmount >= 100;

  if (surgedVsPrev || surgedVsPriorAvg) {
    const isDoubled =
      prevBill !== null && prevBill.billAmount > 0 && bill.billAmount >= prevBill.billAmount * 1.9;
    const avgPct =
      priorAvgBillAmount !== null && priorAvgBillAmount > 0
        ? Math.round(((bill.billAmount - priorAvgBillAmount) / priorAvgBillAmount) * 100)
        : null;
    const pctLabel = billChangePct !== null ? `+${billChangePct}%` : avgPct !== null ? `+${avgPct}%` : '';

    return {
      kind: 'bill_surge',
      isAlert: true,
      badgeLabel: isDoubled ? '2x+ Bill' : `Higher ${pctLabel}`.trim(),
      shortTag: billChangePct !== null ? `Higher (${pctLabel} vs prev)` : `Higher (${pctLabel})`,
      badgeColor: '#DC2626',
      badgeBg: '#FEF2F2',
      iconName: 'trending-up',
      title: isDoubled ? 'Bill More Than Doubled' : 'Higher Than Previous Bills',
      detail:
        billSpikeSummary ||
        `Bill ₹${Math.round(bill.billAmount)} is ${pctLabel} above your prior average (₹${Math.round(
          priorAvgBillAmount ?? 0
        )})`,
      billChangePct,
      demandChangePct,
      excessDemandKw,
      sanctionedLoadKw,
      recordedDemandKw: bill.recordedDemandKw ?? null,
    };
  }

  // 4. Healthy Banked Reserve
  if (bill.closingCreditKwh > 0 && bill.billAmount <= 300) {
    return {
      kind: 'credit_banked',
      isAlert: false,
      badgeLabel: 'Credit Banked',
      shortTag: 'Credit Banked',
      badgeColor: '#D97706',
      badgeBg: '#FFFBEB',
      iconName: 'checkmark',
      title: 'Credit Banked',
      detail: `${Math.round(bill.closingCreditKwh)} kWh reserve carried forward.`,
      billChangePct,
      demandChangePct,
      excessDemandKw,
      sanctionedLoadKw,
      recordedDemandKw: bill.recordedDemandKw ?? null,
    };
  }

  // 5. Normal
  return {
    kind: 'normal',
    isAlert: false,
    badgeLabel: 'Normal',
    shortTag: 'Normal',
    badgeColor: '#059669',
    badgeBg: '#ECFDF5',
    iconName: 'checkmark',
    title: 'Normal',
    detail: 'Within your typical billing range.',
    billChangePct,
    demandChangePct,
    excessDemandKw,
    sanctionedLoadKw,
    recordedDemandKw: bill.recordedDemandKw ?? null,
  };
}
