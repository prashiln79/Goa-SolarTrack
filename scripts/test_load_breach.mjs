import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseBillPdf } from '../src/services/billPdfParser.ts';
import { assessBillAnomaly } from '../src/domain/billAnomaly.ts';

let passed = 0;
let failed = 0;

function check(name, fn) {
  try {
    fn();
    console.log(`  ✅ PASS: ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ❌ FAIL: ${name} -> ${err.message}`);
    failed++;
  }
}

function makeBill(overrides) {
  return {
    id: overrides.id || 'bill-1',
    period: overrides.period || 'September 2026',
    periodStart: overrides.periodStart || '2026-09-01',
    periodEnd: overrides.periodEnd || '2026-10-01',
    billingDays: overrides.billingDays || 30,
    tariffCategory: 'LTDS-II-SOLAR',
    generationKwh: 700,
    importKwh: 240,
    exportKwh: 500,
    openingCreditKwh: 467,
    availableCreditKwh: 967,
    adjustedCreditKwh: 240,
    netBilledImportKwh: 0,
    closingCreditKwh: 727,
    directSolarUseKwh: 200,
    estimatedTotalConsumptionKwh: 440,
    billAmount: 240,
    demandCharges: 216.25,
    source: 'ocr_confirmed',
    createdAt: 1,
    ...overrides,
  };
}

console.log('====================================================');
console.log('🧪 RUNNING LOAD BREACH & BILL ANOMALY TESTS');
console.log('====================================================');

const novPdfPath = '/Users/prashilwadkar/Downloads/Nov 2026.pdf';
const curPdfPath = '/Users/prashilwadkar/Downloads/Bill For Current Month (5).PDF';

if (fs.existsSync(novPdfPath) && fs.existsSync(curPdfPath)) {
  const sepParsed = parseBillPdf(fs.readFileSync(novPdfPath).toString('latin1'));
  const octParsed = parseBillPdf(fs.readFileSync(curPdfPath).toString('latin1'));

  check('Sep 2026 PDF extracts sanctioned load 10.18 kW', () => {
    assert.equal(sepParsed.sanctionedLoadKw, 10.18);
  });
  check('Sep 2026 PDF extracts recorded demand 2.39 kW', () => {
    assert.equal(sepParsed.recordedDemandKw, 2.39);
  });
  check('Sep 2026 PDF extracts billed demand 8.65 kW', () => {
    assert.equal(sepParsed.billedDemandKw, 8.65);
  });
  check('Oct 2026 PDF extracts sanctioned load 10.18 kW', () => {
    assert.equal(octParsed.sanctionedLoadKw, 10.18);
  });
  check('Oct 2026 PDF extracts recorded demand 18.10 kW', () => {
    assert.equal(octParsed.recordedDemandKw, 18.1);
  });
  check('Oct 2026 PDF extracts demandCharges 467.58 & billAmount 582', () => {
    assert.equal(octParsed.demandCharges, 467.58);
    assert.equal(octParsed.billAmount, 582);
  });
}

const sepBill = makeBill({
  id: 'sep',
  period: 'September 2026',
  periodStart: '2026-09-01',
  periodEnd: '2026-10-01',
  billAmount: 240,
  demandCharges: 216.25,
  sanctionedLoadKw: 10.18,
  recordedDemandKw: 2.39,
  billedDemandKw: 8.65,
});

const octBreachBill = makeBill({
  id: 'oct-full',
  period: 'October 2026',
  periodStart: '2026-10-01',
  periodEnd: '2026-11-01',
  billingDays: 31,
  billAmount: 582,
  demandCharges: 467.58,
  sanctionedLoadKw: 10.18,
  recordedDemandKw: 18.1,
  billedDemandKw: 18.1,
});

check('Full Oct bill triggers load_breach instead of Normal', () => {
  const res = assessBillAnomaly(octBreachBill, [sepBill]);
  assert.equal(res.isAlert, true);
  assert.equal(res.kind, 'load_breach');
  assert.equal(res.badgeLabel, 'Load Breach');
  assert.equal(res.excessDemandKw, 7.92);
  assert.equal(res.billChangePct, 143);
  assert.equal(res.demandChangePct, 116);
});

check('Legacy saved Oct bill without kW fields still flags demand_spike (not Normal)', () => {
  const legacyOct = makeBill({
    id: 'oct-legacy',
    period: 'October 2026',
    periodStart: '2026-10-01',
    periodEnd: '2026-11-01',
    billAmount: 582,
    demandCharges: 467.58,
  });
  const res = assessBillAnomaly(legacyOct, [sepBill]);
  assert.equal(res.isAlert, true);
  assert.equal(res.kind, 'demand_spike');
  assert.equal(res.billChangePct, 143);
  assert.equal(res.demandChangePct, 116);
});

check('High historical monsoon bills do NOT mask Sep ₹240 -> Oct ₹582 doubling as Normal', () => {
  const monsoonJul = makeBill({
    id: 'jul',
    period: 'July 2026',
    periodStart: '2026-07-01',
    periodEnd: '2026-08-01',
    billAmount: 720,
    demandCharges: 216.25,
  });
  const monsoonAug = makeBill({
    id: 'aug',
    period: 'August 2026',
    periodStart: '2026-08-01',
    periodEnd: '2026-09-01',
    billAmount: 650,
    demandCharges: 216.25,
  });
  const octNoDemandField = makeBill({
    id: 'oct-nodemand',
    period: 'October 2026',
    periodStart: '2026-10-01',
    periodEnd: '2026-11-01',
    billAmount: 582,
    demandCharges: undefined,
  });
  const res = assessBillAnomaly(octNoDemandField, [sepBill, monsoonAug, monsoonJul]);
  assert.equal(res.isAlert, true);
  assert.notEqual(res.kind, 'normal');
});

check('Normal steady bill with credit reserve stays credit_banked / non-alert', () => {
  const steadyNext = makeBill({
    id: 'aug',
    period: 'August 2026',
    periodStart: '2026-08-01',
    periodEnd: '2026-09-01',
    billAmount: 249,
    demandCharges: 223.46,
    sanctionedLoadKw: 10.18,
    recordedDemandKw: 2.22,
  });
  const res = assessBillAnomaly(sepBill, [steadyNext]);
  assert.equal(res.isAlert, false);
  assert.equal(res.kind, 'credit_banked');
});

console.log(`\n🏁 LOAD BREACH TEST RESULTS: ${passed} PASSED, ${failed} FAILED`);
if (failed > 0) process.exit(1);
