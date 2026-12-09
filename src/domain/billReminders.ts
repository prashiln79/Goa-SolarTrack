// ============================================================
// GOA SOLARTRACKER — Monthly Bill Reminder Schedule Domain
// Computes exact start-of-month (1st, 9:00 AM) and month-end
// (last calendar day, 6:00 PM) bill upload reminder triggers.
// ============================================================

import type { SolarBill } from '../types/solar';

export const BILL_REMINDER_START_HOUR = 9;
export const BILL_REMINDER_START_MINUTE = 0;
export const BILL_REMINDER_END_HOUR = 18;
export const BILL_REMINDER_END_MINUTE = 0;
export const DEFAULT_BILL_REMINDER_MONTHS_AHEAD = 12;
export const BILL_NOTIFICATION_PREFIX = 'bill_reminder_';

export type BillReminderType = 'bill_reminder_start' | 'bill_reminder_end';

export interface ScheduledBillReminder {
  identifier: string;
  type: BillReminderType;
  triggerDate: Date;
  targetPeriodLabel: string;
  targetYear: number;
  targetMonthIndex: number;
  title: string;
  body: string;
}

export interface NextBillReminderSummary {
  nextStartReminder: ScheduledBillReminder | null;
  nextEndReminder: ScheduledBillReminder | null;
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const;

const MONTH_SHORT_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
] as const;

const MONTH_SHORT_MAP: Record<string, number> = {
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  sep: 8,
  oct: 9,
  nov: 10,
  dec: 11,
};

/**
 * Returns local Date for the 1st of the given month at 9:00 AM.
 */
export function getMonthStartDate(
  year: number,
  monthIndex: number,
  hour: number = BILL_REMINDER_START_HOUR,
  minute: number = BILL_REMINDER_START_MINUTE
): Date {
  return new Date(year, monthIndex, 1, hour, minute, 0, 0);
}

/**
 * Returns local Date for the exact last calendar day of the month (28/29/30/31) at 6:00 PM.
 */
export function getMonthEndDate(
  year: number,
  monthIndex: number,
  hour: number = BILL_REMINDER_END_HOUR,
  minute: number = BILL_REMINDER_END_MINUTE
): Date {
  // Day 0 of (monthIndex + 1) resolves to the final day of monthIndex
  return new Date(year, monthIndex + 1, 0, hour, minute, 0, 0);
}

/**
 * Formats a human-readable month label such as "December 2026".
 */
export function formatMonthPeriodLabel(year: number, monthIndex: number): string {
  const safeIndex = ((monthIndex % 12) + 12) % 12;
  return `${MONTH_NAMES[safeIndex]} ${year}`;
}

/**
 * Formats a reminder Date cleanly for Android UI display, e.g. "31 Dec, 6:00 PM".
 */
export function formatReminderTriggerDate(date: Date): string {
  const day = date.getDate();
  const mon = MONTH_SHORT_NAMES[date.getMonth()];
  const hours24 = date.getHours();
  const minutes = String(date.getMinutes()).padStart(2, '0');
  const ampm = hours24 >= 12 ? 'PM' : 'AM';
  const hours12 = hours24 % 12 || 12;
  return `${day} ${mon}, ${hours12}:${minutes} ${ampm}`;
}

/**
 * Extracts year and 0-based monthIndex from a SolarBill's period or periodStart.
 */
export function extractBillYearMonth(
  bill: Pick<SolarBill, 'period' | 'periodStart'>
): { year: number; monthIndex: number } | null {
  const period = (bill.period || '').trim().toLowerCase();

  // Handle "August 2026", "Aug 2026", "Aug-26", "August, 2026"
  const nameMatch = period.match(/^([a-z]+)[\s,/-]+(\d{2,4})$/);
  if (nameMatch) {
    const monKey = nameMatch[1].slice(0, 3);
    const monthIndex = MONTH_SHORT_MAP[monKey];
    if (monthIndex !== undefined) {
      const rawYear = nameMatch[2];
      const year = rawYear.length === 2 ? Number(`20${rawYear}`) : Number(rawYear);
      if (year >= 2000 && year <= 2100) {
        return { year, monthIndex };
      }
    }
  }

  // Handle numeric "2026-08" or "2026/08"
  const isoMatch = period.match(/^(\d{4})[-/](\d{1,2})$/);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const monthNum = Number(isoMatch[2]);
    if (year >= 2000 && year <= 2100 && monthNum >= 1 && monthNum <= 12) {
      return { year, monthIndex: monthNum - 1 };
    }
  }

  // Fallback to periodStart ("YYYY-MM-DD")
  const startMatch = (bill.periodStart || '').trim().match(/^(\d{4})-(\d{2})/);
  if (startMatch) {
    const year = Number(startMatch[1]);
    const monthNum = Number(startMatch[2]);
    if (year >= 2000 && year <= 2100 && monthNum >= 1 && monthNum <= 12) {
      return { year, monthIndex: monthNum - 1 };
    }
  }

  return null;
}

/**
 * Returns true if the bills list already contains a recorded bill for the given month/year.
 * Canonical demo fixtures are ignored unless includeCanonical is true.
 */
export function hasBillForMonth(
  bills: Pick<SolarBill, 'period' | 'periodStart' | 'source'>[],
  year: number,
  monthIndex: number,
  includeCanonical: boolean = false
): boolean {
  for (const bill of bills) {
    if (!includeCanonical && bill.source === 'canonical_fixture') {
      continue;
    }
    const parsed = extractBillYearMonth(bill);
    if (parsed && parsed.year === year && parsed.monthIndex === monthIndex) {
      return true;
    }
  }
  return false;
}

/**
 * Generates chronological start-of-month and month-end bill reminder schedules
 * strictly in the future relative to `now`, skipping months whose real bill is already recorded.
 */
export function buildBillReminderSchedule(
  bills: Pick<SolarBill, 'period' | 'periodStart' | 'source'>[],
  now: Date = new Date(),
  monthsAhead: number = DEFAULT_BILL_REMINDER_MONTHS_AHEAD
): ScheduledBillReminder[] {
  const nowTime = now.getTime();
  const safeHorizon = Math.max(1, Math.min(24, Math.floor(monthsAhead)));
  const scheduled: ScheduledBillReminder[] = [];

  for (let offset = 0; offset <= safeHorizon; offset++) {
    const monthCursor = new Date(now.getFullYear(), now.getMonth() + offset, 1);
    const year = monthCursor.getFullYear();
    const monthIndex = monthCursor.getMonth();
    const mm = String(monthIndex + 1).padStart(2, '0');

    // 1. Start-of-month reminder (1st of month at 9:00 AM) -> prompts to add previous month's bill
    const startDate = getMonthStartDate(year, monthIndex);
    if (startDate.getTime() > nowTime) {
      const prevCursor = new Date(year, monthIndex - 1, 1);
      const prevYear = prevCursor.getFullYear();
      const prevMonthIndex = prevCursor.getMonth();

      if (!hasBillForMonth(bills, prevYear, prevMonthIndex)) {
        const targetPeriodLabel = formatMonthPeriodLabel(prevYear, prevMonthIndex);
        scheduled.push({
          identifier: `${BILL_NOTIFICATION_PREFIX}start_${year}_${mm}`,
          type: 'bill_reminder_start',
          triggerDate: startDate,
          targetPeriodLabel,
          targetYear: prevYear,
          targetMonthIndex: prevMonthIndex,
          title: 'Start of Month — Add Solar Bill 📄',
          body: `New month! Add your ${targetPeriodLabel} electricity bill to keep solar tracking up to date.`,
        });
      }
    }

    // 2. Month-end reminder (Last day of month at 6:00 PM) -> prompts to log closing month bill
    const endDate = getMonthEndDate(year, monthIndex);
    if (endDate.getTime() > nowTime) {
      if (!hasBillForMonth(bills, year, monthIndex)) {
        const targetPeriodLabel = formatMonthPeriodLabel(year, monthIndex);
        scheduled.push({
          identifier: `${BILL_NOTIFICATION_PREFIX}end_${year}_${mm}`,
          type: 'bill_reminder_end',
          triggerDate: endDate,
          targetPeriodLabel,
          targetYear: year,
          targetMonthIndex: monthIndex,
          title: 'Month End — Add Solar Bill 📊',
          body: `${targetPeriodLabel} is ending today. Remember to add your electricity bill when it arrives!`,
        });
      }
    }
  }

  scheduled.sort((a, b) => a.triggerDate.getTime() - b.triggerDate.getTime());
  return scheduled;
}

/**
 * Returns the next upcoming start-of-month and month-end bill reminders for UI display.
 */
export function getNextBillReminderSummary(
  bills: Pick<SolarBill, 'period' | 'periodStart' | 'source'>[],
  now: Date = new Date()
): NextBillReminderSummary {
  const upcoming = buildBillReminderSchedule(bills, now, 3);
  return {
    nextStartReminder: upcoming.find((r) => r.type === 'bill_reminder_start') ?? null,
    nextEndReminder: upcoming.find((r) => r.type === 'bill_reminder_end') ?? null,
  };
}
