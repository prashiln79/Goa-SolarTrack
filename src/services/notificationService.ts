// ============================================================
// Notification Service for Android
// Handles permissions, channels, preferences & scheduled local reminders
// ============================================================

import * as Notifications from 'expo-notifications';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import type { SolarBill } from '../types/solar';
import {
  BILL_NOTIFICATION_PREFIX,
  buildBillReminderSchedule,
  ScheduledBillReminder,
} from '../domain/billReminders';

const REMINDERS_PREF_KEY = '@solar_care_reminders_enabled';
const BILL_REMINDERS_PREF_KEY = '@solar_bill_reminders_enabled';
const NOTIFICATION_PERM_ASKED_KEY = '@solar_notification_perm_asked';

const CHANNEL_ID = 'solar_care_channel';
const BILL_CHANNEL_ID = 'solar_bill_channel';
const CARE_NOTIFICATION_PREFIX = 'care_reminder_';

// Serialize notification scheduling writes so overlapping syncs never race
let notificationSyncQueue: Promise<void> = Promise.resolve();

function enqueueNotificationSync<T>(task: () => Promise<T>): Promise<T> {
  const run = notificationSyncQueue.then(task, task);
  notificationSyncQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

// ── Set foreground presentation behavior ─────────────────────
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

// ── Setup Android Notification Channels ──────────────────────
export async function setupNotificationChannelAsync(): Promise<void> {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
      name: 'Solar Care Reminders',
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#D97706',
      description: 'Reminders for solar panel cleaning, inverter checks, and roof inspections',
      showBadge: true,
    });
  }
}

export async function setupBillNotificationChannelAsync(): Promise<void> {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(BILL_CHANNEL_ID, {
      name: 'Monthly Bill Reminders',
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#D97706',
      description: 'Start-of-month and month-end reminders to add your electricity bill',
      showBadge: true,
    });
  }
}

// ── Notification Permissions ─────────────────────────────────
export async function requestNotificationPermissionAsync(): Promise<boolean> {
  try {
    const settings = await Notifications.getPermissionsAsync();
    if (settings.granted) {
      return true;
    }
    const requested = await Notifications.requestPermissionsAsync();
    return requested.granted;
  } catch (err) {
    console.warn('Failed to request notification permission:', err);
    return false;
  }
}

export async function getNotificationPermissionStatusAsync(): Promise<boolean> {
  try {
    const settings = await Notifications.getPermissionsAsync();
    return settings.granted;
  } catch {
    return false;
  }
}

/**
 * Prompts once on first Android 13+ launch if permission status is still undetermined.
 */
export async function ensureNotificationPermissionAsync(): Promise<boolean> {
  try {
    const settings = await Notifications.getPermissionsAsync();
    if (settings.granted) {
      return true;
    }
    const alreadyAsked = await AsyncStorage.getItem(NOTIFICATION_PERM_ASKED_KEY);
    if (alreadyAsked === 'true' || !settings.canAskAgain) {
      return false;
    }
    await AsyncStorage.setItem(NOTIFICATION_PERM_ASKED_KEY, 'true');
    const requested = await Notifications.requestPermissionsAsync();
    return requested.granted;
  } catch (err) {
    console.warn('Failed to verify notification permission:', err);
    return false;
  }
}

// ── Local Storage Preferences ────────────────────────────────
export async function getRemindersEnabledAsync(): Promise<boolean> {
  try {
    const val = await AsyncStorage.getItem(REMINDERS_PREF_KEY);
    return val === null ? true : val === 'true';
  } catch {
    return true;
  }
}

export async function setRemindersEnabledAsync(enabled: boolean): Promise<void> {
  try {
    await AsyncStorage.setItem(REMINDERS_PREF_KEY, enabled ? 'true' : 'false');
  } catch (e) {
    console.warn('Failed to save reminder preference:', e);
  }
}

export async function getBillRemindersEnabledAsync(): Promise<boolean> {
  try {
    const val = await AsyncStorage.getItem(BILL_REMINDERS_PREF_KEY);
    return val === null ? true : val === 'true';
  } catch {
    return true;
  }
}

export async function setBillRemindersEnabledAsync(enabled: boolean): Promise<void> {
  try {
    await AsyncStorage.setItem(BILL_REMINDERS_PREF_KEY, enabled ? 'true' : 'false');
  } catch (e) {
    console.warn('Failed to save bill reminder preference:', e);
  }
}

// ── Scoped Cancellation Helpers ──────────────────────────────
function isBillReminderRequest(req: Notifications.NotificationRequest): boolean {
  const data = req.content?.data as Record<string, unknown> | undefined;
  return (
    req.identifier.startsWith(BILL_NOTIFICATION_PREFIX) ||
    data?.category === 'bill_reminder'
  );
}

function isCareReminderRequest(req: Notifications.NotificationRequest): boolean {
  if (isBillReminderRequest(req)) return false;
  const data = req.content?.data as Record<string, unknown> | undefined;
  return (
    req.identifier.startsWith(CARE_NOTIFICATION_PREFIX) ||
    data?.category === 'care_reminder' ||
    Boolean(data?.taskId)
  );
}

async function cancelScheduledNotificationsMatchingAsync(
  shouldCancel: (request: Notifications.NotificationRequest) => boolean
): Promise<void> {
  try {
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    for (const req of scheduled) {
      if (shouldCancel(req)) {
        await Notifications.cancelScheduledNotificationAsync(req.identifier);
      }
    }
  } catch (e) {
    console.warn('Failed to cancel scheduled notifications:', e);
  }
}

export async function cancelAllCareNotificationsAsync(): Promise<void> {
  await enqueueNotificationSync(async () => {
    await cancelScheduledNotificationsMatchingAsync(isCareReminderRequest);
  });
}

export async function cancelAllBillNotificationsAsync(): Promise<void> {
  await enqueueNotificationSync(async () => {
    await cancelScheduledNotificationsMatchingAsync(isBillReminderRequest);
  });
}

// ── Instant Test / Confirmation Notifications ────────────────
export async function sendInstantTestNotificationAsync(): Promise<void> {
  try {
    await setupNotificationChannelAsync();
    await Notifications.scheduleNotificationAsync({
      content: {
        title: 'Solar Reminders Active ☀️',
        body: 'You will receive gentle alerts before your panels or inverter require attention.',
      },
      trigger: {
        channelId: CHANNEL_ID,
      },
    });
  } catch (err) {
    console.warn('Failed to send test notification:', err);
  }
}

export async function sendInstantTestBillNotificationAsync(): Promise<boolean> {
  try {
    const granted = await requestNotificationPermissionAsync();
    if (!granted) {
      return false;
    }
    await setupBillNotificationChannelAsync();
    await Notifications.scheduleNotificationAsync({
      content: {
        title: 'Monthly Bill Reminder 📄',
        body: 'Start-of-month & month-end alerts are active. Tap here to add your EDG solar bill.',
        data: {
          category: 'bill_reminder',
          type: 'bill_reminder_start',
          action: 'add_bill',
        },
      },
      trigger: {
        channelId: BILL_CHANNEL_ID,
      },
    });
    return true;
  } catch (err) {
    console.warn('Failed to send test bill notification:', err);
    return false;
  }
}

// ── Sync Scheduled Care Tasks ────────────────────────────────
export interface ScheduleTaskInput {
  id: string;
  title: string;
  description: string;
  dueDate: Date;
}

export async function syncCareNotificationsAsync(tasks: ScheduleTaskInput[]): Promise<void> {
  await enqueueNotificationSync(async () => {
    const isEnabled = await getRemindersEnabledAsync();
    if (!isEnabled) {
      await cancelScheduledNotificationsMatchingAsync(isCareReminderRequest);
      return;
    }

    const hasPerm = await getNotificationPermissionStatusAsync();
    if (!hasPerm) return;

    await setupNotificationChannelAsync();
    // Clear existing care reminders without disturbing bill reminders
    await cancelScheduledNotificationsMatchingAsync(isCareReminderRequest);

    const now = Date.now();

    for (const task of tasks) {
      // 1) 3 days before due at 9:00 AM
      const threeDaysBefore = new Date(task.dueDate.getTime() - 3 * 86400000);
      threeDaysBefore.setHours(9, 0, 0, 0);

      if (threeDaysBefore.getTime() > now) {
        await Notifications.scheduleNotificationAsync({
          identifier: `${CARE_NOTIFICATION_PREFIX}${task.id}_3d`,
          content: {
            title: 'Solar Care Reminder ☀️',
            body: `${task.title} is due in 3 days. Clean panels keep generation high!`,
            data: { category: 'care_reminder', taskId: task.id },
          },
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.DATE,
            date: threeDaysBefore,
            channelId: CHANNEL_ID,
          },
        });
      }

      // 2) On the due date at 9:00 AM
      const onDueDate = new Date(task.dueDate.getTime());
      onDueDate.setHours(9, 0, 0, 0);

      if (onDueDate.getTime() > now) {
        await Notifications.scheduleNotificationAsync({
          identifier: `${CARE_NOTIFICATION_PREFIX}${task.id}_due`,
          content: {
            title: 'Solar Care Due Today ☀️',
            body: `${task.title} is scheduled for today. Tap to mark as completed.`,
            data: { category: 'care_reminder', taskId: task.id },
          },
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.DATE,
            date: onDueDate,
            channelId: CHANNEL_ID,
          },
        });
      }
    }
  });
}

// ── Sync Scheduled Start-of-Month & Month-End Bill Reminders ─
export interface SyncBillNotificationsOptions {
  requestPermissionOnFirstRun?: boolean;
  monthsAhead?: number;
}

export interface SyncBillNotificationsResult {
  scheduledCount: number;
  reminders: ScheduledBillReminder[];
}

export async function syncBillNotificationsAsync(
  bills: Pick<SolarBill, 'period' | 'periodStart' | 'source'>[],
  options: SyncBillNotificationsOptions = {}
): Promise<SyncBillNotificationsResult> {
  return enqueueNotificationSync(async () => {
    const isEnabled = await getBillRemindersEnabledAsync();
    if (!isEnabled) {
      await cancelScheduledNotificationsMatchingAsync(isBillReminderRequest);
      return { scheduledCount: 0, reminders: [] };
    }

    const hasPerm = options.requestPermissionOnFirstRun
      ? await ensureNotificationPermissionAsync()
      : await getNotificationPermissionStatusAsync();
    if (!hasPerm) {
      return { scheduledCount: 0, reminders: [] };
    }

    await setupBillNotificationChannelAsync();
    await cancelScheduledNotificationsMatchingAsync(isBillReminderRequest);

    const reminders = buildBillReminderSchedule(bills, new Date(), options.monthsAhead);

    for (const reminder of reminders) {
      await Notifications.scheduleNotificationAsync({
        identifier: reminder.identifier,
        content: {
          title: reminder.title,
          body: reminder.body,
          data: {
            category: 'bill_reminder',
            type: reminder.type,
            action: 'add_bill',
            periodLabel: reminder.targetPeriodLabel,
          },
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: reminder.triggerDate,
          channelId: BILL_CHANNEL_ID,
        },
      });
    }

    return { scheduledCount: reminders.length, reminders };
  });
}

// ── App Icon Badge Management ─────────────────────────────────
const OVERDUE_NOTIFICATION_ID = 'solar_care_overdue_alert';

/**
 * Updates the app launcher icon badge count on Android without triggering
 * any banner or pop-up notifications.
 *
 * Supported directly on OEM launchers (Samsung One UI, Xiaomi HyperOS/MIUI, Asus, Huawei, OnePlus, etc.).
 * Passing 0 clears the launcher badge count.
 */
export async function updateAppBadgeCountAsync(count: number): Promise<boolean> {
  try {
    const safeCount = Math.max(0, Math.floor(count || 0));
    await Notifications.setBadgeCountAsync(safeCount);
    // Dismiss any previously posted overdue notification so it does not linger in the shade
    try {
      await Notifications.dismissNotificationAsync(OVERDUE_NOTIFICATION_ID);
    } catch {}
    return true;
  } catch (err) {
    console.debug('Failed to set app icon badge count:', err);
    return false;
  }
}

// ── Notification Tap Listener ─────────────────────────────────
export interface NotificationTapHandlers {
  onTapCare?: () => void;
  onTapBill?: () => void;
}

/**
 * Listens for notification taps (including cold starts) and routes to Care or Add Bill.
 */
export function addNotificationResponseListener(
  handlersOrOnTapCare: NotificationTapHandlers | (() => void)
) {
  const handlers: NotificationTapHandlers =
    typeof handlersOrOnTapCare === 'function'
      ? { onTapCare: handlersOrOnTapCare }
      : handlersOrOnTapCare;

  const handledIdentifiers = new Set<string>();

  const handleResponse = (response: Notifications.NotificationResponse | null | undefined) => {
    if (!response) return;
    const reqId = response.notification?.request?.identifier;
    if (reqId && handledIdentifiers.has(reqId)) return;

    const data = response.notification?.request?.content?.data as Record<string, unknown> | undefined;
    if (!data) return;

    const isBillTap =
      data.category === 'bill_reminder' ||
      data.type === 'bill_reminder_start' ||
      data.type === 'bill_reminder_end' ||
      data.action === 'add_bill';

    const isCareTap =
      !isBillTap &&
      (data.category === 'care_reminder' || data.type === 'overdue_care' || Boolean(data.taskId));

    if (isBillTap || isCareTap) {
      if (reqId) handledIdentifiers.add(reqId);
      if (isBillTap) {
        handlers.onTapBill?.();
      } else {
        handlers.onTapCare?.();
      }
      try {
        Notifications.clearLastNotificationResponse();
      } catch {}
    }
  };

  // Catch taps that launched the app from a closed state
  try {
    handleResponse(Notifications.getLastNotificationResponse());
  } catch {}

  return Notifications.addNotificationResponseReceivedListener(handleResponse);
}
