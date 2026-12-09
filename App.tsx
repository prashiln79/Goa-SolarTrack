// ============================================================
// GOA SOLARTRACKER — Root Application
// PRD §4 navigation: Home | Bills | Analytics | Care | Settings
// Multi-consumer isolation with unique Consumer Number onboarding
// ============================================================
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  StyleSheet,
  View,
  TouchableOpacity,
  Text,
  StatusBar as RNStatusBar,
  ActivityIndicator,
  Alert,
} from 'react-native';
import {
  SafeAreaProvider,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';

// ── Screens ──────────────────────────────────────────────────
import { HomeScreen }      from './src/screens/HomeScreen';
import { BillsScreen }     from './src/screens/BillsScreen';
import { AnalyticsScreen } from './src/screens/AnalyticsScreen';
import { CareScreen, getOverdueCareTasksCount } from './src/screens/CareScreen';
import { SettingsScreen }  from './src/screens/SettingsScreen';

// ── Components ────────────────────────────────────────────────
import { AppHeader }               from './src/components/AppHeader';
import { AddBillModal }            from './src/components/AddBillModal';
import { AddCleaningModal }        from './src/components/AddCleaningModal';
import { ConsumerOnboardingModal } from './src/components/ConsumerOnboardingModal';

// ── Services & Domain ─────────────────────────────────────────
import {
  getBills,
  getLocalBills,
  saveBill,
  deleteBill,
  getCleaningEvents,
  getLocalCleaningEvents,
  saveCleaningEvent,
  deleteCleaningEvent,
  getSystemProfile,
  getLocalSystemProfile,
  saveSystemProfile,
  subscribeToSyncStatus,
  testFirestoreConnection,
  seedCanonicalData,
  loadStoredConsumerNumber,
  saveActiveConsumerNumber,
  getActiveConsumerNumber,
  createDefaultProfile,
  deduplicateBills,
  deduplicateCleaningEvents,
  SyncStatus,
} from './src/services/solarStorage';
import { calculateCleaningScore } from './src/domain/cleaningIntelligence';
import {
  getRemindersEnabledAsync,
  setRemindersEnabledAsync,
  getBillRemindersEnabledAsync,
  setBillRemindersEnabledAsync,
  requestNotificationPermissionAsync,
  sendInstantTestNotificationAsync,
  cancelAllCareNotificationsAsync,
  cancelAllBillNotificationsAsync,
  syncBillNotificationsAsync,
  updateAppBadgeCountAsync,
  addNotificationResponseListener,
} from './src/services/notificationService';

// ── Types ─────────────────────────────────────────────────────
import {
  SolarBill,
  CleaningEvent,
  SystemProfile,
  CareAssessment,
} from './src/types/solar';

// ── Theme ─────────────────────────────────────────────────────
import { COLORS, RADIUS, FONT, SPACING } from './src/constants/theme';

// ── Tab Config ────────────────────────────────────────────────
type Tab = 'home' | 'bills' | 'analytics' | 'care' | 'settings';

interface NavTab {
  key: Tab;
  label: string;
  icon: string;
  iconActive: string;
  color?: string;
}

const TABS: NavTab[] = [
  { key: 'home',      label: 'Home',      icon: 'sunny-outline',         iconActive: 'sunny',         color: COLORS.gold },
  { key: 'bills',     label: 'Bills',     icon: 'document-text-outline', iconActive: 'document-text', color: COLORS.gold },
  { key: 'analytics', label: 'Analytics', icon: 'bar-chart-outline',    iconActive: 'bar-chart',     color: COLORS.gold },
  { key: 'care',      label: 'Care',      icon: 'water-outline',         iconActive: 'water',         color: COLORS.gold },
  { key: 'settings',  label: 'Settings',  icon: 'settings-outline',     iconActive: 'settings',      color: COLORS.gold },
];


// ── App ───────────────────────────────────────────────────────
function MainApp() {
  const insets = useSafeAreaInsets();
  const [activeTab, setActiveTab]                     = useState<Tab>('home');
  const [consumerNumber, setConsumerNumber]           = useState<string | null>(null);
  const [isConsumerModalOpen, setIsConsumerModalOpen] = useState(false);
  const [isInitializing, setIsInitializing]           = useState(true);

  const [bills, setBills]                             = useState<SolarBill[]>([]);
  const [cleanings, setCleanings]                     = useState<CleaningEvent[]>([]);
  const [profile, setProfile]                         = useState<SystemProfile>(() =>
    createDefaultProfile('')
  );
  const [syncStatus, setSyncStatus]                   = useState<SyncStatus>({
    isFirestoreConnected: false, lastSyncedAt: null, message: 'Connecting…',
  });
  const [isRefreshing, setIsRefreshing]               = useState(false);
  const [remindersEnabled, setRemindersEnabled]       = useState(true);
  const [billRemindersEnabled, setBillRemindersEnabled] = useState(true);
  const [pendingNotificationTarget, setPendingNotificationTarget] = useState<'bill' | 'care' | null>(null);

  // ── Modal states ──
  const [isAddBillOpen, setIsAddBillOpen]             = useState(false);
  const [isAddCleanOpen, setIsAddCleanOpen]           = useState(false);

  // ── Load data for a specific consumer ──────────────────────
  const loadAll = useCallback(async (cNum?: string) => {
    const targetConsumer = (cNum && cNum.trim())
      || (consumerNumber && consumerNumber.trim())
      || getActiveConsumerNumber();
    if (!targetConsumer) {
      setBills([]);
      setCleanings([]);
      return;
    }

    try {
      const [fetchedBills, fetchedCleanings, fetchedProfile] = await Promise.all([
        getBills(targetConsumer),
        getCleaningEvents(targetConsumer),
        getSystemProfile(targetConsumer),
      ]);

      setBills(deduplicateBills(fetchedBills));
      setCleanings(deduplicateCleaningEvents(fetchedCleanings));

      if (fetchedProfile) {
        setProfile((prev) => {
          const resolvedCost = (fetchedProfile.systemCostInr !== undefined && fetchedProfile.systemCostInr !== null && !isNaN(Number(fetchedProfile.systemCostInr)) && Number(fetchedProfile.systemCostInr) > 0)
            ? Number(fetchedProfile.systemCostInr)
            : (prev.systemCostInr !== undefined && prev.systemCostInr !== null && !isNaN(Number(prev.systemCostInr)) && Number(prev.systemCostInr) > 0)
              ? Number(prev.systemCostInr)
              : undefined;

          return {
            ...prev,
            ...fetchedProfile,
            systemCostInr: resolvedCost,
          };
        });
      } else {
        setProfile((prev) =>
          prev.consumerNumber === targetConsumer && (prev.updatedAt ?? 0) > 0
            ? prev
            : createDefaultProfile(targetConsumer)
        );
      }
    } catch (err) {
      console.error('loadAll error:', err);
    }
  }, [consumerNumber]);

  // ── Initial load (Instant Local-First + Background Sync) ──
  useEffect(() => {
    const unsub = subscribeToSyncStatus(setSyncStatus);

    const bootstrap = async () => {
      try {
        getRemindersEnabledAsync().then(setRemindersEnabled).catch(() => {});
        getBillRemindersEnabledAsync().then(setBillRemindersEnabled).catch(() => {});
        const savedConsumer = await loadStoredConsumerNumber();
        if (savedConsumer) {
          setConsumerNumber(savedConsumer);

          // 1. Instant local load (< 15ms) so user never waits
          const [localBills, localCleanings, localProfile] = await Promise.all([
            getLocalBills(savedConsumer),
            getLocalCleaningEvents(savedConsumer),
            getLocalSystemProfile(savedConsumer),
          ]);

          if (localBills.length > 0) setBills(deduplicateBills(localBills));
          if (localCleanings.length > 0) setCleanings(deduplicateCleaningEvents(localCleanings));
          if (localProfile) {
            setProfile(localProfile);
          } else {
            setProfile(createDefaultProfile(savedConsumer));
          }

          // Unblock UI immediately — 0 second wait time!
          setIsInitializing(false);

          // 2. Silent background cloud sync (does not block user interaction)
          loadAll(savedConsumer)
            .then(() => testFirestoreConnection())
            .catch((err) => console.log('Background cloud sync:', err?.message));
        } else {
          // No consumer configured yet: show onboarding prompt
          setIsConsumerModalOpen(true);
          setIsInitializing(false);
          testFirestoreConnection().catch(() => {});
        }
      } catch (err) {
        console.warn('Bootstrap error:', err);
        setIsInitializing(false);
      }
    };

    bootstrap();
    return () => unsub();
  }, [loadAll]);

  // ── Connect / Switch Consumer Number ───────────────────────
  const handleConnectConsumer = async (
    cNum: string,
    profileDetails?: Partial<SystemProfile>
  ) => {
    await saveActiveConsumerNumber(cNum);
    setConsumerNumber(cNum);

    // Look up if profile already exists in Firestore or locally
    let existing = await getSystemProfile(cNum);
    if (!existing) {
      existing = createDefaultProfile(cNum, profileDetails);
      await saveSystemProfile(existing, cNum);
    }
    setProfile(existing);

    await loadAll(cNum);
    setIsConsumerModalOpen(false);
  };

  // ── Derive care assessment whenever relevant state changes ──
  const careAssessment = useMemo<CareAssessment>(() => {
    const latestBill = bills.length > 0 ? bills[0] : null;
    const lastCleanedDate =
      profile.lastCleanedDate ??
      (cleanings.length > 0 ? cleanings[0].date : undefined);

    const avgKwhPerDay =
      latestBill?.generationKwh !== null && latestBill?.generationKwh !== undefined
        ? latestBill.generationKwh / (latestBill.billingDays || 31)
        : undefined;

    const expectedKwhPerDay = (profile.capacityKw || 5.0) * 2.8; // ~2.8 kWh/kW/day Goa avg

    // Determine monsoon season (June–September)
    const month = new Date().getMonth() + 1;
    const isMonsoon = month >= 6 && month <= 9;

    return calculateCleaningScore({
      lastCleanedDate,
      isMonsoonSeason: isMonsoon,
      currentMonthAvgKwhPerDay: avgKwhPerDay,
      expectedKwhPerDay,
      monthsOfHistory: bills.length,
    });
  }, [bills, cleanings, profile]);

  // ── Count overdue Care maintenance tasks for the navigation footer badge ──
  const overdueCareCount = useMemo(() => {
    return getOverdueCareTasksCount(cleanings, profile.lastCleanedDate);
  }, [cleanings, profile.lastCleanedDate]);

  // ── Sync app launcher icon badge with overdue care count ──────
  React.useEffect(() => {
    updateAppBadgeCountAsync(overdueCareCount);
  }, [overdueCareCount]);

  // ── Sync start-of-month & month-end bill reminders ───────────
  useEffect(() => {
    if (isInitializing || !consumerNumber) return;
    syncBillNotificationsAsync(bills, { requestPermissionOnFirstRun: true }).catch((err) => {
      console.warn('Failed to sync monthly bill reminders:', err);
    });
  }, [bills, billRemindersEnabled, isInitializing, consumerNumber]);

  // ── Handle notification taps (Care alert or Add Bill alert) ───
  useEffect(() => {
    const sub = addNotificationResponseListener({
      onTapCare: () => setPendingNotificationTarget('care'),
      onTapBill: () => setPendingNotificationTarget('bill'),
    });
    return () => {
      sub?.remove();
    };
  }, []);

  useEffect(() => {
    if (isInitializing || isConsumerModalOpen || !consumerNumber || !pendingNotificationTarget) {
      return;
    }
    if (pendingNotificationTarget === 'bill') {
      setActiveTab('bills');
      setIsAddBillOpen(true);
    } else if (pendingNotificationTarget === 'care') {
      setActiveTab('care');
    }
    setPendingNotificationTarget(null);
  }, [isInitializing, isConsumerModalOpen, consumerNumber, pendingNotificationTarget]);

  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true);
    await loadAll();
    await testFirestoreConnection();
    setIsRefreshing(false);
  }, [loadAll]);

  const handleSaveBill = async (bill: SolarBill) => {
    const cNum = consumerNumber || profile.consumerNumber || getActiveConsumerNumber() || 'primary';
    await saveBill(bill, cNum);
    await loadAll(cNum);
  };

  const handleDeleteBill = async (id: string) => {
    const cNum = consumerNumber || profile.consumerNumber || getActiveConsumerNumber() || 'primary';
    await deleteBill(id, cNum);
    await loadAll(cNum);
  };

  const handleSaveCleaning = async (event: CleaningEvent) => {
    const cNum = consumerNumber || profile.consumerNumber || getActiveConsumerNumber() || 'primary';
    await saveCleaningEvent(event, cNum);
    await loadAll(cNum);
  };

  const handleDeleteCleaning = async (id: string) => {
    try {
      // Optimistic update: remove instantly from UI
      setCleanings((prev) => prev.filter((e) => e.id !== id));
      const cNum = consumerNumber || profile.consumerNumber || getActiveConsumerNumber() || 'primary';
      await deleteCleaningEvent(id, cNum);
      await loadAll(cNum);
    } catch (err: any) {
      console.error('Delete cleaning error:', err);
      Alert.alert('Delete Failed', err?.message ?? 'Could not delete maintenance record.');
      await loadAll();
    }
  };

  const handleSaveProfile = async (updated: SystemProfile) => {
    const cNum = (consumerNumber && consumerNumber.trim())
      || (updated.consumerNumber && updated.consumerNumber.trim())
      || (profile.consumerNumber && profile.consumerNumber.trim())
      || getActiveConsumerNumber()
      || 'primary';
    const resolvedCost = (updated.systemCostInr !== undefined && updated.systemCostInr !== null && !isNaN(Number(updated.systemCostInr)) && Number(updated.systemCostInr) > 0)
      ? Number(updated.systemCostInr)
      : profile.systemCostInr;
    const profileToSave: SystemProfile = {
      ...profile,
      ...updated,
      id: cNum,
      consumerNumber: cNum,
      capacityKw: Number(updated.capacityKw) || Number(profile.capacityKw) || 5.0,
      systemCostInr: resolvedCost,
      updatedAt: Date.now(),
    };
    await saveSystemProfile(profileToSave, cNum);
    setProfile(profileToSave);
  };

  const handleSeedCanonical = async () => {
    await seedCanonicalData();
    await loadAll();
  };

  const handleNotificationPress = useCallback(async () => {
    const [careEnabled, billEnabled] = await Promise.all([
      getRemindersEnabledAsync(),
      getBillRemindersEnabledAsync(),
    ]);
    const isEnabled = careEnabled || billEnabled;
    Alert.alert(
      'Notifications 🔔',
      isEnabled
        ? 'Monthly bill reminders (1st & month-end) and solar maintenance alerts are active.'
        : 'Monthly bill and solar maintenance notifications are currently stopped.',
      [
        {
          text: 'Show notification',
          onPress: async () => {
            const granted = await requestNotificationPermissionAsync();
            if (!granted) {
              Alert.alert(
                'Permission Required',
                'Please grant notification permission for Goa SolarTrack in your Android system settings.'
              );
              return;
            }
            await sendInstantTestNotificationAsync();
            Alert.alert(
              'Notification Dispatched 🔔',
              'A test notification has been sent to your Android notification tray.'
            );
          },
        },
        {
          text: isEnabled ? 'Stop notifications' : 'Start notifications',
          style: isEnabled ? 'destructive' : 'default',
          onPress: async () => {
            if (isEnabled) {
              await Promise.all([
                setRemindersEnabledAsync(false),
                setBillRemindersEnabledAsync(false),
              ]);
              setRemindersEnabled(false);
              setBillRemindersEnabled(false);
              await Promise.all([
                cancelAllCareNotificationsAsync(),
                cancelAllBillNotificationsAsync(),
              ]);
              Alert.alert('Notifications Stopped', 'Bill and solar maintenance notifications have been stopped.');
            } else {
              const granted = await requestNotificationPermissionAsync();
              if (!granted) {
                Alert.alert(
                  'Permission Required',
                  'Please grant notification permission for Goa SolarTrack in your Android system settings.'
                );
                return;
              }
              await Promise.all([
                setRemindersEnabledAsync(true),
                setBillRemindersEnabledAsync(true),
              ]);
              setRemindersEnabled(true);
              setBillRemindersEnabled(true);
              await syncBillNotificationsAsync(bills);
              await sendInstantTestNotificationAsync();
              Alert.alert('Notifications Started 🔔', 'Monthly bill and solar maintenance notifications are now active.');
            }
          },
        },
        { text: 'Cancel', style: 'cancel' },
      ]
    );
  }, [bills]);

  // Safe-area insets
  const topInset = Math.max(insets.top, RNStatusBar.currentHeight ?? 0);
  const bottomInset = Math.max(insets.bottom, 16);

  if (isInitializing) {
    return (
      <View style={[styles.rootContainer, styles.center]}>
        <ActivityIndicator size="large" color={COLORS.gold} />
        <Text style={{ marginTop: SPACING.md, color: COLORS.textSub, fontSize: 14 }}>
          Initializing Goa SolarTrack…
        </Text>
      </View>
    );
  }

  // ── Render ────────────────────────────────────────────────
  return (
    <View style={[styles.rootContainer, { paddingTop: topInset }]}>
      <StatusBar style="dark" />

      {/* Header */}
      <AppHeader
        profile={profile}
        syncStatus={syncStatus}
        onAddBill={() => setIsAddBillOpen(true)}
        onSettingsPress={() => setActiveTab('settings')}
        onConsumerPress={() => setIsConsumerModalOpen(true)}
        onNotificationPress={handleNotificationPress}
        remindersEnabled={remindersEnabled || billRemindersEnabled}
      />

      {/* Main content */}
      <View style={styles.screenContainer}>
        {activeTab === 'home' && (
          <HomeScreen
            bills={bills}
            profile={profile}
            careAssessment={careAssessment}
            isRefreshing={isRefreshing}
            onRefresh={handleRefresh}
            onAddBill={() => setIsAddBillOpen(true)}
            onLogClean={() => setIsAddCleanOpen(true)}
            onSeedCanonical={handleSeedCanonical}
            onNavigateBills={() => setActiveTab('bills')}
            onNavigateCare={() => setActiveTab('care')}
            onNavigateAnalytics={() => setActiveTab('analytics')}
          />
        )}
        {activeTab === 'bills' && (
          <BillsScreen
            bills={bills}
            onAddBill={() => setIsAddBillOpen(true)}
            onDeleteBill={handleDeleteBill}
          />
        )}
        {activeTab === 'analytics' && (
          <AnalyticsScreen
            bills={bills}
            profile={profile}
            cleaningEventCount={cleanings.length}
            careAssessment={careAssessment}
            onProfileSave={handleSaveProfile}
          />
        )}
        {activeTab === 'care' && (
          <CareScreen
            careAssessment={careAssessment}
            cleaningEvents={cleanings}
            profile={profile}
            onLogClean={() => setIsAddCleanOpen(true)}
            onSaveClean={handleSaveCleaning}
            onDeleteClean={handleDeleteCleaning}
            onNavigateSettings={() => setActiveTab('settings')}
          />
        )}
        {activeTab === 'settings' && (
          <SettingsScreen
            profile={profile}
            bills={bills}
            syncStatus={syncStatus}
            remindersEnabled={remindersEnabled}
            billRemindersEnabled={billRemindersEnabled}
            onNotificationPrefsChange={(careOn, billOn) => {
              setRemindersEnabled(careOn);
              setBillRemindersEnabled(billOn);
            }}
            onProfileSave={handleSaveProfile}
            onDataRefresh={loadAll}
            onSwitchConsumer={() => setIsConsumerModalOpen(true)}
          />
        )}
      </View>

      {/* Bottom Navigation */}
      <View
        style={[
          styles.tabBar,
          {
            paddingBottom: bottomInset + (insets.bottom > 0 ? 6 : SPACING.sm),
          },
        ]}
      >
        {TABS.map((tab) => {
          const isActive = activeTab === tab.key;
          const color = isActive ? (tab.color ?? COLORS.gold) : COLORS.textMuted;
          const showCareBadge = tab.key === 'care' && overdueCareCount > 0;
          return (
            <TouchableOpacity
              key={tab.key}
              id={`tab-${tab.key}`}
              style={styles.tabItem}
              onPress={() => setActiveTab(tab.key)}
              activeOpacity={0.7}
              accessibilityRole="tab"
              accessibilityState={{ selected: isActive }}
              accessibilityLabel={
                showCareBadge
                  ? `${tab.label}, ${overdueCareCount} overdue task${overdueCareCount > 1 ? 's' : ''}`
                  : tab.label
              }
            >
              <View style={styles.tabIconWrapper}>
                <Ionicons
                  name={(isActive ? tab.iconActive : tab.icon) as any}
                  size={22}
                  color={color}
                />
                {showCareBadge && (
                  <View style={styles.careBadge}>
                    <Text style={styles.careBadgeText}>
                      {overdueCareCount > 9 ? '9+' : overdueCareCount}
                    </Text>
                  </View>
                )}
              </View>
              <Text style={[styles.tabLabel, { color }]}>{tab.label}</Text>
              {isActive && (
                <View style={[styles.tabIndicator, { backgroundColor: color }]} />
              )}
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Modals */}
      <AddBillModal
        visible={isAddBillOpen}
        onClose={() => setIsAddBillOpen(false)}
        onSave={handleSaveBill}
        latestBill={bills.length > 0 ? bills[0] : null}
        profile={profile}
        existingBills={bills}
      />
      <AddCleaningModal
        visible={isAddCleanOpen}
        onClose={() => setIsAddCleanOpen(false)}
        onSave={handleSaveCleaning}
      />
      <ConsumerOnboardingModal
        visible={isConsumerModalOpen}
        canCancel={Boolean(consumerNumber)}
        currentConsumerNumber={consumerNumber}
        onClose={() => setIsConsumerModalOpen(false)}
        onConnect={handleConnectConsumer}
      />
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <MainApp />
    </SafeAreaProvider>
  );
}

// ── Styles ────────────────────────────────────────────────────
const styles = StyleSheet.create({
  rootContainer: {
    flex: 1,
    backgroundColor: COLORS.surface,
  },
  center: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  screenContainer: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: COLORS.surface,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingTop: SPACING.sm,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    gap: 3,
    position: 'relative',
    paddingBottom: 4,
  },
  tabIconWrapper: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  careBadge: {
    position: 'absolute',
    top: -4,
    right: -10,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: COLORS.danger,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 3,
    borderWidth: 1.5,
    borderColor: COLORS.surface,
  },
  careBadgeText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '700',
    textAlign: 'center',
    includeFontPadding: false,
    lineHeight: 11,
  },
  tabLabel: {
    fontSize: 10,
    fontWeight: FONT.semi,
  },
  tabIndicator: {
    position: 'absolute',
    top: -SPACING.sm,
    width: 24,
    height: 2,
    borderRadius: RADIUS.full,
  },
});
