// ============================================================
// Bills Screen — Beautiful, Modern Monthly Electricity Bills
// Matches reference mockup: Summary banner, Year filter & 3-column energy cards
// ============================================================
import React, { useState, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SolarBill } from '../types/solar';
import { Divider, LedgerRow, InfoNote } from '../components/ui/UIKit';
import { COLORS, SPACING, RADIUS, FONT, SHADOW } from '../constants/theme';
import { deduplicateBills } from '../services/solarStorage';
import { assessBillAnomaly, BillAnomalyAssessment } from '../domain/billAnomaly';
import { formatToDDMMYYYY } from '../components/ui/DatePickerModal';

interface BillsScreenProps {
  bills: SolarBill[];
  onAddBill: () => void;
  onDeleteBill: (id: string) => Promise<void>;
}

export const BillsScreen: React.FC<BillsScreenProps> = ({
  bills,
  onAddBill: _onAddBill,
  onDeleteBill,
}) => {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [selectedYear, setSelectedYear] = useState<string | null>(null);

  // Deduplicate bills by month/period (prefer user bill over canonical fixture, and newer over older)
  const uniqueBills = useMemo(() => {
    return deduplicateBills(bills);
  }, [bills]);

  // Anomaly / Load breach detection per bill relative to chronological prior bills
  const anomalyByBillId = useMemo(() => {
    const map = new Map<string, BillAnomalyAssessment>();
    for (let i = 0; i < uniqueBills.length; i++) {
      const b = uniqueBills[i];
      map.set(b.id, assessBillAnomaly(b, uniqueBills.slice(i + 1)));
    }
    return map;
  }, [uniqueBills]);

  // Extract unique years from bill periods
  const availableYears = useMemo(() => {
    const set = new Set<string>();
    uniqueBills.forEach((b) => {
      // Period is either "August 2026", "Aug 2026", or "2026-08"
      const match = b.period.match(/\b(20\d\d)\b/);
      if (match) {
        set.add(match[1]);
      } else if (b.periodStart) {
        const startYear = b.periodStart.slice(0, 4);
        if (startYear.startsWith('20')) set.add(startYear);
      }
    });
    return Array.from(set).sort((a, b) => Number(b) - Number(a));
  }, [uniqueBills]);

  // Current filtered year (default to latest year available)
  const activeYear = selectedYear || (availableYears.length > 0 ? availableYears[0] : null);

  // Filter bills by active year
  const filteredBills = useMemo(() => {
    if (!activeYear || activeYear === 'All') return uniqueBills;
    return uniqueBills.filter((b) => {
      if (b.period.includes(activeYear)) return true;
      if (b.periodStart && b.periodStart.startsWith(activeYear)) return true;
      return false;
    });
  }, [uniqueBills, activeYear]);

  // Summary figures
  const latestBill = uniqueBills.length > 0 ? uniqueBills[0] : null;
  const earliestBill = uniqueBills.length > 0 ? uniqueBills[uniqueBills.length - 1] : null;
  const totalAmount = useMemo(() => {
    return filteredBills.reduce((sum, b) => sum + (b.billAmount || 0), 0);
  }, [filteredBills]);
  const dateRangeText =
    uniqueBills.length > 1 && earliestBill && latestBill
      ? `${earliestBill.period} – ${latestBill.period}`
      : latestBill
      ? latestBill.period
      : 'No bills yet';

  const toggle = (id: string) =>
    setExpandedId((prev) => (prev === id ? null : id));

  const handleYearPress = () => {
    if (availableYears.length <= 1) return;
    const options = [...availableYears, 'All'];
    const nextIdx = (options.indexOf(activeYear || 'All') + 1) % options.length;
    setSelectedYear(options[nextIdx]);
  };

  const confirmDelete = (bill: SolarBill) => {
    if (Platform.OS === 'web') {
      if (
        typeof window !== 'undefined' &&
        window.confirm(`Remove the record for ${bill.period}? This cannot be undone.`)
      ) {
        onDeleteBill(bill.id);
      }
      return;
    }
    Alert.alert(
      'Delete Bill',
      `Remove the record for ${bill.period}? This cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await onDeleteBill(bill.id);
            } catch (err: any) {
              Alert.alert('Delete Failed', err?.message ?? 'Could not delete bill.');
            }
          },
        },
      ]
    );
  };

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      {/* ── Screen Header ── */}
      {/* <View style={styles.headerRow}>
        <View style={styles.headerIconBox}>
          <Ionicons name="document-text" size={22} color="#EA580C" />
        </View>
        <View style={styles.headerTextCol}>
          <Text style={styles.screenTitle}>Bills</Text>
          <Text style={styles.screenSub}>Your monthly electricity bills</Text>
        </View>
      </View> */}

      {/* ── Top Summary Banner Card ── */}
      <View style={styles.summaryCard}>
        <View style={styles.summaryLeftCol}>
          <View style={styles.summaryIconBox}>
            <Ionicons name="stats-chart" size={22} color="#EA580C" />
          </View>
          <View style={styles.summaryTextCol}>
            <Text style={styles.summaryTitle}>
              {uniqueBills.length} bill{uniqueBills.length === 1 ? '' : 's'} recorded
            </Text>
            <Text style={styles.summarySub}>{dateRangeText}</Text>
          </View>
        </View>

        <View style={styles.summaryDivider} />

        <View style={styles.summaryRightCol}>
          <Text style={styles.latestLabel}>Total amount</Text>
          <Text style={styles.latestAmount}>
            ₹{Math.round(totalAmount).toLocaleString('en-IN')}
          </Text>
          <Text style={styles.latestPeriod}>
            {uniqueBills.length > 0 ? (activeYear && activeYear !== 'All' ? `${activeYear} bills` : 'all bills') : '—'}
          </Text>
        </View>
      </View>

      {/* ── Year Filter Row ── */}
      {availableYears.length > 0 && (
        <View style={styles.filterRow}>
          <Text style={styles.filterLabel}>Year</Text>
          <TouchableOpacity
            id="btn-year-dropdown"
            style={styles.yearDropdownBtn}
            onPress={handleYearPress}
            activeOpacity={0.7}
          >
            <Text style={styles.yearDropdownText}>{activeYear || 'All'}</Text>
            <Ionicons name="chevron-down" size={14} color="#64748B" />
          </TouchableOpacity>
        </View>
      )}

      {/* ── Empty State ── */}
      {uniqueBills.length === 0 && (
        <View style={styles.emptyState}>
          <View style={styles.emptyIconWrap}>
            <Ionicons name="document-text-outline" size={32} color="#EA580C" />
          </View>
          <Text style={styles.emptyTitle}>No bills recorded yet</Text>
          <Text style={styles.emptySub}>
            Use the &apos;+ Add Bill&apos; button in the header to enter your first monthly Goa electricity bill.
          </Text>
        </View>
      )}

      {/* ── Bill Cards List ── */}
      {filteredBills.map((bill) => {
        const expanded = expandedId === bill.id;
        const anomaly = anomalyByBillId.get(bill.id);
        const isAlert = Boolean(anomaly?.isAlert);
        const readInterval =
          bill.periodStart && bill.periodEnd
            ? `${formatToDDMMYYYY(bill.periodStart)} – ${formatToDDMMYYYY(bill.periodEnd)}`
            : null;

        const genFormatted =
          bill.generationKwh !== null && bill.generationKwh !== undefined
            ? `${bill.generationKwh}`
            : '—';

        const totalHomeConsumption =
          bill.estimatedTotalConsumptionKwh !== null &&
          bill.estimatedTotalConsumptionKwh !== undefined &&
          bill.estimatedTotalConsumptionKwh > 0
            ? Math.round(bill.estimatedTotalConsumptionKwh)
            : Math.round(
                (bill.directSolarUseKwh ??
                  (bill.generationKwh !== null && bill.generationKwh !== undefined
                    ? Math.max(0, bill.generationKwh - (bill.exportKwh || 0))
                    : 0)) + (bill.importKwh || 0)
              );

        return (
          <TouchableOpacity
            key={bill.id}
            id={`btn-expand-bill-${bill.id}`}
            activeOpacity={0.8}
            onPress={() => toggle(bill.id)}
            style={[
              styles.billCard,
              isAlert && styles.billCardAlert,
              expanded && (isAlert ? styles.billCardAlertExpanded : styles.billCardExpanded),
            ]}
          >
            {/* Top Row: Calendar Icon, Period, Read Interval & Amount Pill */}
            <View style={styles.billTopRow}>
              <View style={[styles.calIconBox, isAlert && styles.calIconBoxAlert]}>
                <Ionicons
                  name={isAlert && anomaly ? anomaly.iconName : 'calendar-outline'}
                  size={18}
                  color={isAlert ? '#DC2626' : '#2563EB'}
                />
              </View>

              <View style={styles.billTitleCol}>
                <View style={styles.titleWithBadge}>
                  <Text style={styles.billPeriodTitle}>{bill.period}</Text>
                  {isAlert && anomaly && (
                    <View style={styles.anomalyTagPill}>
                      <Text style={styles.anomalyTagText}>{anomaly.shortTag}</Text>
                    </View>
                  )}
                  {bill.needsReview && (
                    <View style={styles.warningPill}>
                      <Ionicons name="alert-circle" size={12} color={COLORS.danger} />
                    </View>
                  )}
                </View>
                <Text style={styles.billDatesSubtitle} numberOfLines={1}>
                  {readInterval
                    ? `${readInterval} (${bill.billingDays || 30}d)`
                    : `Due: ${bill.dueDate ? formatToDDMMYYYY(bill.dueDate) : '—'}`}
                </Text>
              </View>

              <View style={[styles.amountPill, isAlert && styles.amountPillAlert]}>
                <Text style={[styles.amountPillText, isAlert && styles.amountPillTextAlert]}>
                  ₹{Math.round(bill.billAmount).toLocaleString('en-IN')}
                </Text>
                <Ionicons
                  name={expanded ? 'chevron-up' : 'chevron-down'}
                  size={14}
                  color={isAlert ? '#DC2626' : '#64748B'}
                />
              </View>
            </View>

            {/* Load breach / Spike Highlight Strip */}
            {isAlert && anomaly && (
              <View style={styles.anomalyBanner}>
                <Ionicons
                  name={anomaly.iconName}
                  size={14}
                  color="#DC2626"
                  style={styles.anomalyBannerIcon}
                />
                <View style={{ flex: 1 }}>
                  <Text style={styles.anomalyBannerTitle}>{anomaly.title}</Text>
                  <Text style={styles.anomalyBannerDetail}>{anomaly.detail}</Text>
                </View>
              </View>
            )}

            {/* 3-Column Metrics Strip: Solar gen, Home consumed, Banked */}
            <View style={styles.metricsStrip}>
              {/* Col 1: Solar Generated */}
              <View style={styles.metricCol}>
                <View style={styles.metricValRow}>
                  <Ionicons name="sunny-outline" size={17} color="#EA580C" style={styles.iconMargin} />
                  <Text style={styles.metricValOrange}>
                    {genFormatted} <Text style={styles.metricUnitOrange}>kWh</Text>
                  </Text>
                </View>
                <Text style={styles.metricLabel}>Solar generated</Text>
              </View>

              {/* Col 2: Total Home Consumption */}
              <View style={styles.metricCol}>
                <View style={styles.metricValRow}>
                  <Ionicons name="home-outline" size={16} color="#059669" style={styles.iconMargin} />
                  <Text style={styles.metricValDark}>
                    {totalHomeConsumption} <Text style={styles.metricUnitMuted}>kWh</Text>
                  </Text>
                </View>
                <Text style={styles.metricLabel}>Home consumed</Text>
              </View>

              {/* Col 3: Banked Units */}
              <View style={styles.metricCol}>
                <View style={styles.metricValRow}>
                  <Ionicons name="business-outline" size={17} color="#16A34A" style={styles.iconMargin} />
                  <Text style={styles.metricValGreen}>
                    {bill.closingCreditKwh} <Text style={styles.metricUnitGreen}>kWh</Text>
                  </Text>
                </View>
                <Text style={styles.metricLabel}>Banked units</Text>
              </View>
            </View>

            {/* ── Expanded Detail Drawer ── */}
            {expanded && (
              <View style={styles.expandedDrawer}>
                <Text style={styles.expandedSection}>METER READING & INTERVAL</Text>
                {readInterval ? (
                  <LedgerRow label="Meter Read Period" value={readInterval} />
                ) : null}
                <LedgerRow label="Billing Days" value={`${bill.billingDays || 30} days`} />
                {bill.dueDate && <LedgerRow label="Payment Due Date" value={formatToDDMMYYYY(bill.dueDate)} />}

                <Divider style={{ marginVertical: SPACING.xs + 2 }} />
                <Text style={styles.expandedSection}>ENERGY LEDGER (KWH)</Text>
                <LedgerRow label="Opening Bank Balance" value={`${bill.openingCreditKwh} kWh`} />
                <LedgerRow label="+ Current Export" value={`${bill.exportKwh} kWh`} valueColor={COLORS.export} />
                <LedgerRow label="Available Credit" value={`${bill.availableCreditKwh} kWh`} />
                <LedgerRow label="− Credit Used (Adjusted)" value={`${bill.adjustedCreditKwh} kWh`} valueColor={COLORS.import} />
                <LedgerRow label="= Closing Banked Credit" value={`${bill.closingCreditKwh} kWh`} valueColor={COLORS.success} />
                <LedgerRow label="Net Billed Grid Import" value={`${bill.netBilledImportKwh} kWh`} />
                {bill.directSolarUseKwh !== null && (
                  <LedgerRow
                    label="Direct Solar Use (est.)"
                    value={`${bill.directSolarUseKwh} kWh`}
                    valueColor={COLORS.directUse}
                  />
                )}

                <Divider style={{ marginVertical: SPACING.xs + 2 }} />
                <Text style={styles.expandedSection}>BILL COMPONENTS (INR)</Text>
                {bill.demandCharges !== undefined && (
                  <LedgerRow
                    label="Demand / Fixed Charge"
                    value={`₹${bill.demandCharges.toFixed(2)}`}
                    valueColor={anomaly?.demandChangePct !== null && anomaly?.demandChangePct !== undefined && anomaly.demandChangePct >= 35 ? COLORS.danger : COLORS.text}
                  />
                )}
                {bill.sanctionedLoadKw !== undefined && (
                  <LedgerRow label="Sanctioned Load Limit" value={`${bill.sanctionedLoadKw.toFixed(2)} kW`} />
                )}
                {bill.recordedDemandKw !== undefined && (
                  <LedgerRow
                    label="Recorded Max Demand (MD)"
                    value={
                      bill.sanctionedLoadKw !== undefined && bill.recordedDemandKw > bill.sanctionedLoadKw
                        ? `${bill.recordedDemandKw.toFixed(2)} kW (Breached)`
                        : `${bill.recordedDemandKw.toFixed(2)} kW`
                    }
                    valueColor={
                      bill.sanctionedLoadKw !== undefined && bill.recordedDemandKw > bill.sanctionedLoadKw
                        ? COLORS.danger
                        : COLORS.text
                    }
                  />
                )}
                {bill.billedDemandKw !== undefined && (
                  <LedgerRow label="Billed Demand Quantity" value={`${bill.billedDemandKw.toFixed(2)} kW`} />
                )}
                {bill.penalDemandCharges !== undefined && bill.penalDemandCharges > 0 && (
                  <LedgerRow
                    label="Demand Penalty Charges"
                    value={`₹${bill.penalDemandCharges.toFixed(2)}`}
                    valueColor={COLORS.danger}
                  />
                )}
                {bill.fppca !== undefined && (
                  <LedgerRow label="FPPCA Charge" value={`₹${bill.fppca.toFixed(2)}`} />
                )}
                {bill.rebate !== undefined && bill.rebate !== 0 && (
                  <LedgerRow label="Prompt Rebate" value={`₹${bill.rebate.toFixed(2)}`} valueColor={COLORS.success} />
                )}
                <LedgerRow label="Total Amount Payable" value={`₹${bill.billAmount.toFixed(2)}`} valueColor={COLORS.text} />

                {isAlert && anomaly && (
                  <InfoNote
                    text={`⚠️ ${anomaly.title}: ${anomaly.detail}`}
                    color={COLORS.danger}
                    style={{ marginTop: SPACING.xs + 2 }}
                  />
                )}

                {bill.needsReview && (
                  <InfoNote
                    text="⚠️ Mismatch detected between bill-stated and calculated values. Preserved as-is per PRD §6.1."
                    color={COLORS.danger}
                    style={{ marginTop: SPACING.xs + 2 }}
                  />
                )}

                {bill.notes ? (
                  <Text style={styles.noteText}>📝 {bill.notes}</Text>
                ) : null}

                <TouchableOpacity
                  id={`btn-delete-bill-${bill.id}`}
                  style={styles.deleteBtn}
                  onPress={() => confirmDelete(bill)}
                  activeOpacity={0.7}
                >
                  <Ionicons name="trash-outline" size={13} color={COLORS.danger} />
                  <Text style={styles.deleteBtnText}>Remove this bill</Text>
                </TouchableOpacity>
              </View>
            )}
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  content: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 40,
  },

  // ── Header ──
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 16,
  },
  headerIconBox: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerTextCol: {
    flex: 1,
  },
  screenTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: '#0F172A',
    letterSpacing: -0.3,
  },
  screenSub: {
    fontSize: 13,
    color: '#64748B',
    marginTop: 2,
  },

  // ── Top Summary Banner Card ──
  summaryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFDF9',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#FED7AA',
    paddingHorizontal: 16,
    paddingVertical: 14,
    marginBottom: 16,
    ...SHADOW.card,
  },
  summaryLeftCol: {
    flex: 1.4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  summaryIconBox: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: '#FFF7ED',
    justifyContent: 'center',
    alignItems: 'center',
  },
  summaryTextCol: {
    flex: 1,
  },
  summaryTitle: {
    fontSize: 15.5,
    fontWeight: '700',
    color: '#0F172A',
    letterSpacing: -0.2,
  },
  summarySub: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 2,
  },
  summaryDivider: {
    width: 1,
    height: 38,
    backgroundColor: '#F1F5F9',
    marginHorizontal: 12,
  },
  summaryRightCol: {
    flex: 0.9,
    alignItems: 'flex-end',
  },
  latestLabel: {
    fontSize: 11,
    color: '#94A3B8',
    fontWeight: '500',
    textAlign: 'right',
  },
  latestAmount: {
    fontSize: 19,
    fontWeight: '700',
    color: '#0F172A',
    marginTop: 1,
    letterSpacing: -0.3,
    textAlign: 'right',
  },
  latestPeriod: {
    fontSize: 11.5,
    color: '#64748B',
    marginTop: 1,
    textAlign: 'right',
  },

  // ── Year Filter Row ──
  filterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 8,
    marginBottom: 14,
    paddingHorizontal: 2,
  },
  filterLabel: {
    fontSize: 13.5,
    fontWeight: '600',
    color: '#0F172A',
  },
  yearDropdownBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  yearDropdownText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#0F172A',
  },

  // ── Bill Card ──
  billCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
    marginBottom: 12,
    ...SHADOW.card,
  },
  billCardExpanded: {
    borderColor: '#CBD5E1',
  },
  billCardAlert: {
    borderColor: '#FCA5A5',
    borderWidth: 1.5,
    backgroundColor: '#FFFDFD',
  },
  billCardAlertExpanded: {
    borderColor: '#EF4444',
  },
  billTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  calIconBox: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: '#EFF6FF',
    justifyContent: 'center',
    alignItems: 'center',
  },
  calIconBoxAlert: {
    backgroundColor: '#FEE2E2',
  },
  billTitleCol: {
    flex: 1,
    marginLeft: 10,
    paddingRight: 6,
  },
  titleWithBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  anomalyTagPill: {
    backgroundColor: '#FEE2E2',
    borderRadius: 8,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  anomalyTagText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#DC2626',
  },
  anomalyBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginTop: 10,
  },
  anomalyBannerIcon: {
    marginTop: 1,
  },
  anomalyBannerTitle: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#991B1B',
  },
  anomalyBannerDetail: {
    fontSize: 11,
    color: '#B91C1C',
    marginTop: 1,
    lineHeight: 15,
  },
  billPeriodTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0F172A',
    letterSpacing: -0.2,
  },
  warningPill: {
    padding: 2,
  },
  billDatesSubtitle: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 2,
  },
  amountPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#F1F5F9',
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  amountPillAlert: {
    backgroundColor: '#FEE2E2',
  },
  amountPillText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A',
  },
  amountPillTextAlert: {
    color: '#DC2626',
  },

  // ── Metrics Strip (3 Columns) ──
  metricsStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginTop: 12,
  },
  metricCol: {
    flex: 1,
  },
  arrowCol: {
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  metricValRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  iconMargin: {
    marginRight: 4,
  },
  metricValOrange: {
    fontSize: 14,
    fontWeight: '700',
    color: '#EA580C',
  },
  metricUnitOrange: {
    fontSize: 11,
    fontWeight: '500',
    color: '#EA580C',
  },
  metricValDark: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A',
  },
  metricUnitMuted: {
    fontSize: 11,
    fontWeight: '400',
    color: '#64748B',
  },
  metricValGreen: {
    fontSize: 14,
    fontWeight: '700',
    color: '#16A34A',
  },
  metricUnitGreen: {
    fontSize: 11,
    fontWeight: '500',
    color: '#16A34A',
  },
  metricLabel: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2,
  },

  // ── Expanded Drawer ──
  expandedDrawer: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  expandedSection: {
    fontSize: 10,
    fontWeight: FONT.bold,
    color: COLORS.textMuted,
    letterSpacing: 0.5,
    marginBottom: SPACING.xs,
    marginTop: SPACING.xs,
  },
  noteText: {
    fontSize: 12,
    color: COLORS.textSub,
    fontStyle: 'italic',
    marginTop: SPACING.xs,
  },
  deleteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    marginTop: SPACING.md,
    paddingVertical: 9,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: '#FECACA',
    backgroundColor: '#FEF2F2',
  },
  deleteBtnText: {
    fontSize: 12,
    fontWeight: FONT.semi,
    color: COLORS.danger,
  },

  // ── Empty State ──
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: SPACING.xxl,
    paddingHorizontal: SPACING.lg,
  },
  emptyIconWrap: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#FFF7ED',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.md,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: FONT.bold,
    color: COLORS.text,
    marginBottom: SPACING.xs,
  },
  emptySub: {
    fontSize: 13,
    color: COLORS.textSub,
    textAlign: 'center',
    lineHeight: 18,
  },
});
