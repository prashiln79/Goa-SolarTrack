// ============================================================
// Unit Tests for Monthly Bill Reminder Schedule Domain Logic
// ============================================================

import {
  BILL_REMINDER_START_HOUR,
  BILL_REMINDER_END_HOUR,
  getMonthStartDate,
  getMonthEndDate,
  extractBillYearMonth,
  hasBillForMonth,
  buildBillReminderSchedule,
  getNextBillReminderSummary,
  formatReminderTriggerDate,
} from '../src/domain/billReminders.ts';

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (condition) {
    console.log(`  ✅ PASS: ${message}`);
    passed++;
  } else {
    console.error(`  ❌ FAIL: ${message}`);
    failed++;
  }
}

function assertEqual(actual, expected, message) {
  if (actual === expected) {
    console.log(`  ✅ PASS: ${message} (got ${JSON.stringify(actual)})`);
    passed++;
  } else {
    console.error(`  ❌ FAIL: ${message} (expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)})`);
    failed++;
  }
}

console.log('====================================================');
console.log('🧪 RUNNING BILL REMINDER SCHEDULE UNIT TESTS');
console.log('====================================================\n');

// 1. Month Start & End Date Computation
console.log('▶ Test Suite 1: Calendar Month Boundary Dates');
const decStart = getMonthStartDate(2026, 11);
assertEqual(decStart.getFullYear(), 2026, 'Dec start year');
assertEqual(decStart.getMonth(), 11, 'Dec start month index');
assertEqual(decStart.getDate(), 1, 'Dec start day is 1');
assertEqual(decStart.getHours(), BILL_REMINDER_START_HOUR, 'Start hour is 9 AM');

const decEnd = getMonthEndDate(2026, 11);
assertEqual(decEnd.getDate(), 31, 'Dec end day is 31');
assertEqual(decEnd.getHours(), BILL_REMINDER_END_HOUR, 'End hour is 6 PM');

const aprEnd = getMonthEndDate(2027, 3);
assertEqual(aprEnd.getDate(), 30, 'April end day is 30');

const febNonLeapEnd = getMonthEndDate(2027, 1);
assertEqual(febNonLeapEnd.getDate(), 28, 'Feb 2027 (non-leap) end day is 28');

const febLeapEnd = getMonthEndDate(2028, 1);
assertEqual(febLeapEnd.getDate(), 29, 'Feb 2028 (leap year) end day is 29');

assertEqual(formatReminderTriggerDate(decEnd), '31 Dec, 6:00 PM', 'Formats Dec 31 6:00 PM cleanly');
assertEqual(formatReminderTriggerDate(getMonthStartDate(2027, 0)), '1 Jan, 9:00 AM', 'Formats Jan 1 9:00 AM cleanly');

// 2. Period Parsing & Matching
console.log('\n▶ Test Suite 2: Bill Period Matching');
assertEqual(
  JSON.stringify(extractBillYearMonth({ period: 'December 2026', periodStart: '2026-12-01' })),
  JSON.stringify({ year: 2026, monthIndex: 11 }),
  'Parses "December 2026"'
);
assertEqual(
  JSON.stringify(extractBillYearMonth({ period: 'Aug 2026', periodStart: '' })),
  JSON.stringify({ year: 2026, monthIndex: 7 }),
  'Parses "Aug 2026"'
);
assertEqual(
  JSON.stringify(extractBillYearMonth({ period: '2027-02', periodStart: '' })),
  JSON.stringify({ year: 2027, monthIndex: 1 }),
  'Parses "2027-02"'
);
assertEqual(
  JSON.stringify(extractBillYearMonth({ period: '', periodStart: '2026-09-01' })),
  JSON.stringify({ year: 2026, monthIndex: 8 }),
  'Falls back to periodStart'
);

assert(
  hasBillForMonth([{ period: 'December 2026', periodStart: '2026-12-01', source: 'ocr_confirmed' }], 2026, 11),
  'Detects real bill for December 2026'
);
assert(
  !hasBillForMonth([{ period: 'December 2026', periodStart: '2026-12-01', source: 'canonical_fixture' }], 2026, 11),
  'Ignores canonical fixture by default'
);

// 3. Mid-month Schedule Generation
console.log('\n▶ Test Suite 3: Mid-Month Schedule (Dec 9, 2026 15:20)');
const midDecNow = new Date(2026, 11, 9, 15, 20, 0, 0);
const midDecSchedule = buildBillReminderSchedule([], midDecNow, 12);

assert(midDecSchedule.length >= 24, `Generates >= 24 reminders across 12 months (got ${midDecSchedule.length})`);
assert(midDecSchedule.every((r) => r.triggerDate.getTime() > midDecNow.getTime()), 'All triggers strictly in future');

const uniqueIds = new Set(midDecSchedule.map((r) => r.identifier));
assertEqual(uniqueIds.size, midDecSchedule.length, 'All reminder identifiers are unique');

assertEqual(midDecSchedule[0].identifier, 'bill_reminder_end_2026_12', '1st upcoming is Dec 2026 month-end');
assertEqual(midDecSchedule[0].type, 'bill_reminder_end', '1st type is bill_reminder_end');
assertEqual(midDecSchedule[0].targetPeriodLabel, 'December 2026', 'Dec 31 targets December 2026');
assertEqual(midDecSchedule[0].triggerDate.getDate(), 31, 'Dec month-end fires on 31st');

assertEqual(midDecSchedule[1].identifier, 'bill_reminder_start_2027_01', '2nd upcoming is Jan 2027 start-of-month');
assertEqual(midDecSchedule[1].type, 'bill_reminder_start', '2nd type is bill_reminder_start');
assertEqual(midDecSchedule[1].targetPeriodLabel, 'December 2026', 'Jan 1 start-of-month targets December 2026');
assertEqual(midDecSchedule[1].triggerDate.getDate(), 1, 'Jan start-of-month fires on 1st');

// Verify strict chronological order
let isSorted = true;
for (let i = 1; i < midDecSchedule.length; i++) {
  if (midDecSchedule[i].triggerDate.getTime() <= midDecSchedule[i - 1].triggerDate.getTime()) {
    isSorted = false;
    break;
  }
}
assert(isSorted, 'Schedule is strictly chronologically ascending');

// 4. Skips Months Already Recorded
console.log('\n▶ Test Suite 4: Skips Months With Existing Real Bills');
const scheduleWithDecBill = buildBillReminderSchedule(
  [{ period: 'December 2026', periodStart: '2026-12-01', source: 'ocr_confirmed' }],
  midDecNow,
  3
);
assert(
  !scheduleWithDecBill.some((r) => r.identifier === 'bill_reminder_end_2026_12'),
  'Skips Dec 2026 month-end when Dec 2026 bill already exists'
);
assert(
  !scheduleWithDecBill.some((r) => r.identifier === 'bill_reminder_start_2027_01'),
  'Skips Jan 1 start-of-month reminder for Dec 2026 when Dec 2026 bill already exists'
);
assertEqual(scheduleWithDecBill[0].identifier, 'bill_reminder_end_2027_01', 'Next reminder advances to Jan 2027 month-end');

// 5. Same-Day Morning/Evening Cutoff Safety (Never Fires Past Triggers on App Open)
console.log('\n▶ Test Suite 5: Same-Day Boundary Timing Safety');
const jan1Before9 = new Date(2027, 0, 1, 8, 30, 0, 0);
const schedBefore9 = buildBillReminderSchedule([], jan1Before9, 1);
assertEqual(schedBefore9[0].identifier, 'bill_reminder_start_2027_01', 'Jan 1 at 8:30 AM schedules Jan 1 9:00 AM');

const jan1After9 = new Date(2027, 0, 1, 9, 5, 0, 0);
const schedAfter9 = buildBillReminderSchedule([], jan1After9, 1);
assert(
  !schedAfter9.some((r) => r.identifier === 'bill_reminder_start_2027_01'),
  'Jan 1 at 9:05 AM does NOT schedule past 9:00 AM trigger'
);
assertEqual(schedAfter9[0].identifier, 'bill_reminder_end_2027_01', 'Jan 1 at 9:05 AM moves next to Jan 31');

const dec31Afternoon = new Date(2026, 11, 31, 15, 0, 0, 0);
const schedDec31Afternoon = buildBillReminderSchedule([], dec31Afternoon, 1);
assertEqual(schedDec31Afternoon[0].identifier, 'bill_reminder_end_2026_12', 'Dec 31 at 3:00 PM schedules Dec 31 6:00 PM');

const dec31Night = new Date(2026, 11, 31, 19, 0, 0, 0);
const schedDec31Night = buildBillReminderSchedule([], dec31Night, 1);
assertEqual(schedDec31Night[0].identifier, 'bill_reminder_start_2027_01', 'Dec 31 at 7:00 PM skips 6:00 PM and schedules Jan 1');

// 6. Summary helper
console.log('\n▶ Test Suite 6: UI Summary Helper');
const summary = getNextBillReminderSummary([], midDecNow);
assertEqual(summary.nextEndReminder?.identifier, 'bill_reminder_end_2026_12', 'Summary picks Dec 31 as next month-end');
assertEqual(summary.nextStartReminder?.identifier, 'bill_reminder_start_2027_01', 'Summary picks Jan 1 as next start-of-month');

console.log('\n====================================================');
console.log(`🏁 BILL REMINDER TEST RESULTS: ${passed} PASSED, ${failed} FAILED`);
console.log('====================================================');

if (failed > 0) {
  process.exit(1);
}
