import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Platform,
  Share,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  ChevronLeft,
  RotateCcw,
  Sparkles,
  ShieldCheck,
  Smartphone,
  Cpu,
  Lock,
  BatteryCharging,
  Key,
  Info,
  ShieldAlert,
  Users,
  Download,
} from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { colors, radii, shadows } from '../src/theme/tokens';
import { usePrototypeStore } from '../src/store/usePrototypeStore';
import { getPlatformServices } from '../src/platform/PlatformServices';
import RhythmDeviceModule, { getRhythmNativeModuleDiagnostics } from '../modules/rhythm-device';
import { AndroidAccessibilityDisclosure } from '../src/components/AndroidAccessibilityDisclosure';
import { ExpoGoDevBanner } from '../src/components/ExpoGoDevBanner';
import { deriveNativePolicyReadiness } from '../src/domain/rhythm/nativePolicyReadiness';
import {
  formatRoutineResearchExportCsv,
  formatRoutineResearchExportJson,
} from '../src/platform/export/ResearchExportService';
import { LocalInsightsRepository } from '../src/domain/insights/LocalInsightsRepository';

export default function SettingsScreen() {
  const router = useRouter();
  const requestProtectedMutation = usePrototypeStore((s) => s.requestProtectedMutation);
  const rhythmState = usePrototypeStore((s) => s.rhythmState);
  const setDemoSwitcherVisible = usePrototypeStore((s) => s.setDemoSwitcherVisible);
  const permissionState = usePrototypeStore((s) => s.permissionState);
  const checkPermissions = usePrototypeStore((s) => s.checkPermissions);
  const requestUsagePermission = usePrototypeStore((s) => s.requestUsagePermission);
  const accountability = usePrototypeStore((s) => s.accountability);
  const selectIosRiskGroupApps = usePrototypeStore((s) => s.selectIosRiskGroupApps);

  const [showDisclosureModal, setShowDisclosureModal] = useState(false);
  const [isSelectingApps, setIsSelectingApps] = useState(false);
  const [diagnostics, setDiagnostics] = useState<any>(null);
  const [moduleDiagnostics, setModuleDiagnostics] = useState<any>(null);
  const [syncDiagnostics, setSyncDiagnostics] = useState<any>(null);
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const apps = usePrototypeStore((s) => s.apps);
  const riskGroups = usePrototypeStore((s) => s.riskGroups);
  const routineWindows = usePrototypeStore((s) => s.routineWindows);
  const activeRestorativeGates = usePrototypeStore((s) => s.activeRestorativeGates);
  const morningMeditation = usePrototypeStore((s) => s.morningMeditation);
  const dailyAttentionExchange = usePrototypeStore((s) => s.dailyAttentionExchange);

  const collectDiagnostics = async () => {
    const moduleDiag = getRhythmNativeModuleDiagnostics();
    const syncProvider = getPlatformServices().nativeRhythm;
    const syncDiag = syncProvider.getLastSyncDiagnostics ? syncProvider.getLastSyncDiagnostics() : null;
    let enforcement: any = null;
    if (Platform.OS === 'android' && RhythmDeviceModule.getEnforcementDiagnostics) {
      try {
        enforcement = await RhythmDeviceModule.getEnforcementDiagnostics();
      } catch {
        // Non-fatal
      }
    }
    return { moduleDiag, syncDiag, enforcement };
  };

  const fetchDiagnostics = async () => {
    const { moduleDiag, syncDiag, enforcement } = await collectDiagnostics();
    setModuleDiagnostics(moduleDiag);
    if (syncDiag) setSyncDiagnostics(syncDiag);
    if (enforcement) setDiagnostics(enforcement);
  };

  useEffect(() => {
    checkPermissions();
    let cancelled = false;
    collectDiagnostics()
      .then(({ moduleDiag, syncDiag, enforcement }) => {
        if (cancelled) return;
        setModuleDiagnostics(moduleDiag);
        if (syncDiag) setSyncDiagnostics(syncDiag);
        if (enforcement) setDiagnostics(enforcement);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [checkPermissions]);

  // Projection-consistency invariant: JS holding Risk apps while native holds
  // none means the native policy is out of sync — never "healthy enforced".
  const jsRiskAppCount = apps.filter((a) => a.classification === 'risk').length;
  const nativeRiskPackageCount = typeof diagnostics?.riskPackageCount === 'number' ? diagnostics.riskPackageCount : null;
  const nativePolicyHealthy =
    nativeRiskPackageCount === null ? null : jsRiskAppCount === 0 || nativeRiskPackageCount > 0;
  const policyReadiness = deriveNativePolicyReadiness({
    moduleAvailable:
      typeof moduleDiagnostics?.available === 'boolean' ? moduleDiagnostics.available : null,
    serviceRunning:
      typeof diagnostics?.serviceRunning === 'boolean' ? diagnostics.serviceRunning : null,
    restrictionAuthorization: permissionState.restrictionAuthorization,
    restrictionCapability: permissionState.restrictionCapability,
    sync: syncDiagnostics ?? null,
    projectionMismatch:
      nativePolicyHealthy === false ? true : nativePolicyHealthy === true ? false : null,
  });
  const readinessColor =
    policyReadiness.status === 'ready'
      ? colors.forest
      : policyReadiness.status === 'check-status'
        ? colors.textMuted
        : colors.amberDark;
  const serviceColor =
    policyReadiness.serviceDisplay === 'Service available'
      ? colors.forest
      : policyReadiness.serviceDisplay === 'Unavailable'
        ? colors.coralDark
        : colors.textMuted;
  const capabilityColor =
    policyReadiness.capabilityDisplay === 'Available'
      ? colors.forest
      : policyReadiness.capabilityDisplay === 'Unavailable'
        ? colors.coralDark
        : colors.textMuted;
  const authorizationColor =
    policyReadiness.authorizationDisplay === 'Authorized'
      ? colors.forest
      : policyReadiness.authorizationDisplay === 'Denied'
        ? colors.coralDark
        : colors.textMuted;
  const syncAcknowledged =
    syncDiagnostics?.success === true &&
    typeof syncDiagnostics?.updatedAt === 'number' &&
    syncDiagnostics.updatedAt > 0;

  const requestRestriction = async () => {
    const { permissions } = getPlatformServices();
    await permissions.requestRestrictionAccess();
    await checkPermissions();
  };

  const handleRestrictionPress = () => {
    if (Platform.OS === 'android') {
      setShowDisclosureModal(true);
    } else {
      requestRestriction();
    }
  };

  const handleConfirmAndroidConsent = async () => {
    setShowDisclosureModal(false);
    await requestRestriction();
  };

  const handleSelectIosApps = async () => {
    try {
      setIsSelectingApps(true);
      await selectIosRiskGroupApps('social');
      await checkPermissions();
    } catch {
      // User cancelled or unsupported
    } finally {
      setIsSelectingApps(false);
    }
  };

  const handleResetLocalState = async () => {
    await requestProtectedMutation({
      operation: 'reset-local-state',
      summary: 'Reset all Rhythmic Routine local settings and accountability protection',
      payload: {},
    });
  };

  const handleResearchExport = async (format: 'json' | 'csv') => {
    try {
      setExportStatus('Preparing export…');
      const { storage } = getPlatformServices();
      const repo = new LocalInsightsRepository(storage, routineWindows);
      const dailySummaries = await repo.getRecentDailySummaries(90);
      const input = {
        appVersion: '1.4.1',
        attentionDayId: dailyAttentionExchange?.attentionDayId,
        riskGroups,
        dailySummaries,
        activeRestorativeGates,
        morningMeditation,
      };
      const content =
        format === 'json'
          ? formatRoutineResearchExportJson(input)
          : formatRoutineResearchExportCsv(input);
      await Share.share({
        title: `rhythmic-routine-export-${format.toUpperCase()}`,
        message: content,
      });
      setExportStatus(`Exported ${dailySummaries.length} day(s) as ${format.toUpperCase()}.`);
    } catch {
      setExportStatus('Export cancelled or unavailable.');
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.circleBtn}
          onPress={() => router.back()}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <ChevronLeft size={22} color={colors.forestDark} strokeWidth={2.3} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Settings & Native Engine</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <ExpoGoDevBanner />

        {/* Pass 03 Release Architecture Banner */}
        <View style={styles.card}>
          <View style={styles.cardHeaderRow}>
            <View style={styles.iconCircle}>
              <Cpu size={22} color={colors.forest} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.cardTitle}>Release Candidate: Native Rhythm Engine</Text>
              <Text style={styles.cardSub}>Local-First SQLite & Multi-Cooldown State</Text>
            </View>
          </View>
          <Text style={styles.cardText}>
            Operates on a pure TypeScript Rhythm Engine, multi-group concurrent cooldowns,
            continuous Risk Group session accounting, SQLite persistence, and truthful platform capability reporting.
          </Text>
        </View>

        {/* Accountability Protection */}
        <View style={styles.card}>
          <View style={styles.cardHeaderRow}>
            <View style={[styles.iconCircle, { backgroundColor: accountability?.enabled ? '#E8F5E9' : '#F4EFE6' }]}>
              <Users size={22} color={accountability?.enabled ? colors.forest : colors.forestDark} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.cardTitle}>Accountability Protection</Text>
              <Text style={styles.cardSub}>
                {accountability?.enabled
                  ? (accountability.partners.filter((p) => p.enabled).length === 1
                      ? 'On · Protected by 1 partner'
                      : `On · Protected by ${accountability.partners.filter((p) => p.enabled).length} partners`)
                  : ((accountability?.partners?.length ?? 0) === 1
                      ? 'Off · 1 partner configured'
                      : (accountability?.partners?.length ?? 0) > 1
                      ? `Off · ${accountability?.partners?.length} partners configured`
                      : 'Off · No partner configured')}
              </Text>
            </View>
          </View>
          <Text style={styles.cardText}>
            Require trusted partner approval to modify routine windows, risk group allowances, or delete protected groups.
          </Text>
          <TouchableOpacity
            style={[styles.permissionBtn, { marginTop: 12 }]}
            activeOpacity={0.8}
            onPress={() => router.push('/accountability')}
          >
            <Text style={styles.permissionBtnText}>Manage Accountability</Text>
          </TouchableOpacity>
        </View>

        {/* Device Permissions & Authorization */}
        <View style={styles.card}>
          <Text style={styles.sectionHeader}>Platform Authorization & Enforcement</Text>

          <View style={styles.checkItem}>
            <Key size={18} color={permissionState.usageAccess === 'granted' ? colors.forest : colors.amberDark} />
            <View style={{ flex: 1 }}>
              <Text style={styles.checkTitle}>Usage Access Observation</Text>
              <Text style={styles.checkText}>Status: {permissionState.usageAccess.toUpperCase()}</Text>
            </View>
          </View>

          <View style={styles.checkItem}>
            <Lock size={18} color={authorizationColor} />
            <View style={{ flex: 1 }}>
              <Text style={styles.checkTitle}>Screen Time & Shielding Authorization</Text>
              <Text style={[styles.checkText, { color: authorizationColor }]}>
                Native authorization: {policyReadiness.authorizationDisplay}
              </Text>
            </View>
          </View>

          <View style={styles.checkItem}>
            <Info size={18} color={capabilityColor} />
            <View style={{ flex: 1 }}>
              <Text style={styles.checkTitle}>Restriction Capability (native service)</Text>
              <Text style={[styles.checkText, { color: serviceColor }]}>
                Native service: {policyReadiness.serviceDisplay}
              </Text>
              <Text style={[styles.checkText, { color: capabilityColor }]}>
                Native capability: {policyReadiness.capabilityDisplay}
              </Text>
              <Text style={[styles.checkText, { color: readinessColor, fontWeight: '600' }]}>
                Policy readiness: {policyReadiness.label}
              </Text>
            </View>
          </View>

          {permissionState.usageAccess !== 'granted' && (
            <TouchableOpacity
              style={styles.permissionBtn}
              activeOpacity={0.8}
              onPress={requestUsagePermission}
            >
              <Text style={styles.permissionBtnText}>Configure System Usage Access</Text>
            </TouchableOpacity>
          )}

          {permissionState.restrictionAuthorization !== 'granted' && (
            <TouchableOpacity
              style={[styles.permissionBtn, { marginTop: 8 }]}
              activeOpacity={0.8}
              onPress={handleRestrictionPress}
            >
              <Text style={styles.permissionBtnText}>
                {Platform.OS === 'ios' ? 'Request Family Controls Permission' : 'Configure Accessibility Intervention'}
              </Text>
            </TouchableOpacity>
          )}

          {Platform.OS === 'ios' && permissionState.restrictionAuthorization === 'granted' && (
            <TouchableOpacity
              style={[styles.permissionBtn, { marginTop: 8 }]}
              activeOpacity={0.8}
              onPress={handleSelectIosApps}
            >
              <Text style={styles.permissionBtnText}>
                {isSelectingApps ? 'Opening Picker...' : 'Select Protected Apps (FamilyActivityPicker)'}
              </Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Android Privacy Disclosure */}
        {Platform.OS === 'android' && (
          <View style={styles.disclosureCard}>
            <View style={styles.disclosureHeader}>
              <ShieldAlert size={18} color={colors.forestDark} />
              <Text style={styles.disclosureTitle}>Privacy Notice (Android Accessibility)</Text>
            </View>
            <Text style={styles.disclosureText}>
              Rhythmic-Routine is not an accessibility tool for people with disabilities. We use Android&#39;s Window State Change observation solely to present the mindful Touch Grass intervention when a restricted app is opened during an active cooldown or buffer window. We never read screen text, passwords, or personal content.
            </Text>
          </View>
        )}

        {/* Boundary Integrity & Battery Discipline */}
        <View style={styles.card}>
          <Text style={styles.sectionHeader}>Engine Architecture & Battery Discipline</Text>

          <View style={styles.checkItem}>
            <ShieldCheck size={18} color={colors.forest} />
            <Text style={styles.checkText}>Pure RhythmEngine state machine active</Text>
          </View>

          <View style={styles.checkItem}>
            <BatteryCharging size={18} color={colors.forest} />
            <Text style={styles.checkText}>Bounded 15s sampling & clock reconciliation (no battery drain)</Text>
          </View>

          <View style={styles.checkItem}>
            <ShieldCheck size={18} color={colors.forest} />
            <Text style={styles.checkText}>SQLite Native Persistence (Zero backend / Zero cloud auth)</Text>
          </View>

          <View style={styles.checkItem}>
            <ShieldCheck size={18} color={colors.forest} />
            <Text style={styles.checkText}>Current active engine state: {rhythmState}</Text>
          </View>
        </View>

        {/* Local Research Data Export */}
        <View style={styles.card}>
          <View style={styles.cardHeaderRow}>
            <View style={styles.iconCircle}>
              <Download size={20} color={colors.forest} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.cardTitle}>Research Data Export</Text>
              <Text style={styles.cardSub}>Local-first JSON / CSV (no partner credentials)</Text>
            </View>
          </View>
          <Text style={styles.cardText}>
            Share up to 90 days of daily rhythm summaries, risk group parameters, and gate metadata for personal tracking or TER-RES-RHY-2027-001 research.
          </Text>
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
            <TouchableOpacity
              style={[styles.permissionBtn, { flex: 1, marginTop: 0 }]}
              activeOpacity={0.8}
              onPress={() => handleResearchExport('json')}
            >
              <Text style={styles.permissionBtnText}>Export JSON</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.permissionBtn, { flex: 1, marginTop: 0, backgroundColor: colors.forestDark }]}
              activeOpacity={0.8}
              onPress={() => handleResearchExport('csv')}
            >
              <Text style={styles.permissionBtnText}>Export CSV</Text>
            </TouchableOpacity>
          </View>
          {exportStatus ? (
            <Text style={[styles.checkText, { marginTop: 8 }]}>{exportStatus}</Text>
          ) : null}
        </View>

        {/* Prototype Actions */}
        <View style={styles.card}>
          <Text style={styles.sectionHeader}>Quick Actions</Text>

          {(Platform.OS === 'web' || __DEV__) && (
            <TouchableOpacity
              style={styles.actionRow}
              onPress={() => setDemoSwitcherVisible(true)}
            >
              <Sparkles size={18} color={colors.forest} />
              <Text style={styles.actionText}>Open Rhythm State Switcher</Text>
            </TouchableOpacity>
          )}

          <TouchableOpacity
            style={styles.actionRow}
            onPress={() => router.push('/onboarding')}
          >
            <Smartphone size={18} color={colors.forest} />
            <Text style={styles.actionText}>View Onboarding Presentation</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.actionRow, styles.resetRow]}
            onPress={handleResetLocalState}
          >
            <RotateCcw size={18} color={colors.coralDark} />
            <Text style={[styles.actionText, { color: colors.coralDark }]}>
              Reset Local Storage & Engine State
            </Text>
          </TouchableOpacity>
        </View>

        {/* Experimental Android Diagnostics */}
        {Platform.OS === 'android' && diagnostics && (
          <View style={styles.card}>
            <View style={styles.cardHeaderRow}>
              <View style={[styles.iconCircle, { backgroundColor: '#F4EFE6' }]}>
                <Cpu size={18} color={colors.forest} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.cardTitle}>Experimental Diagnostics</Text>
                <Text style={styles.cardSub}>Native enforcement technical state</Text>
              </View>
              <TouchableOpacity
                onPress={fetchDiagnostics}
                style={styles.diagRefreshBtn}
                accessibilityLabel="Refresh diagnostics"
              >
                <RotateCcw size={14} color={colors.forest} />
              </TouchableOpacity>
            </View>

            <View style={styles.diagGrid}>
              <View style={styles.diagRow}>
                <Text style={styles.diagLabel}>Native Module</Text>
                <Text style={[styles.diagValue, { color: moduleDiagnostics?.available ? colors.forest : colors.coralDark }]}>
                  {moduleDiagnostics?.available ? 'AVAILABLE' : `FALLBACK${moduleDiagnostics?.loadError ? ' — ' + moduleDiagnostics.loadError : ''}`}
                </Text>
              </View>
              <View style={styles.diagRow}>
                <Text style={styles.diagLabel}>Native Authorization</Text>
                <Text style={[styles.diagValue, { color: authorizationColor }]}>
                  {policyReadiness.authorizationDisplay}
                </Text>
              </View>
              <View style={styles.diagRow}>
                <Text style={styles.diagLabel}>Native Service</Text>
                <Text style={[styles.diagValue, { color: serviceColor }]}>
                  {policyReadiness.serviceDisplay}
                </Text>
              </View>
              <View style={styles.diagRow}>
                <Text style={styles.diagLabel}>Native Capability</Text>
                <Text style={[styles.diagValue, { color: capabilityColor }]}>
                  {policyReadiness.capabilityDisplay}
                </Text>
              </View>
              <View style={styles.diagRow}>
                <Text style={styles.diagLabel}>Enforcement Readiness</Text>
                <Text style={[styles.diagValue, { color: readinessColor }]}>
                  {policyReadiness.label.toUpperCase()}
                </Text>
              </View>
              <Text style={styles.diagNote}>{policyReadiness.detail}</Text>
              <View style={styles.diagRow}>
                <Text style={styles.diagLabel}>Native Risk Policies</Text>
                <Text style={styles.diagValue}>{diagnostics?.riskPolicyCount ?? '—'}</Text>
              </View>
              <View style={styles.diagRow}>
                <Text style={styles.diagLabel}>Native Risk Packages</Text>
                <Text style={styles.diagValue}>{diagnostics?.riskPackageCount ?? '—'}</Text>
              </View>
              {nativePolicyHealthy === false && (
                <View style={styles.diagRow}>
                  <Text style={styles.diagLabel}>Native policy out of sync</Text>
                  <Text style={[styles.diagValue, { color: colors.coralDark }]}>
                    {jsRiskAppCount} JS Risk app(s) · {nativeRiskPackageCount} native
                  </Text>
                </View>
              )}
              {syncDiagnostics && (
                <View style={styles.diagRow}>
                  <Text style={styles.diagLabel}>Native Policy Sync</Text>
                  <Text style={[styles.diagValue, { color: syncAcknowledged ? colors.forest : colors.coralDark }]}>
                    {syncAcknowledged
                      ? 'ACKNOWLEDGED'
                      : syncDiagnostics.success
                        ? 'NOT CONFIRMED'
                        : `FAILED${syncDiagnostics.failedStage ? ' @ ' + syncDiagnostics.failedStage : ''}${syncDiagnostics.error ? ' — ' + syncDiagnostics.error : ''}`}
                  </Text>
                </View>
              )}
              {Array.isArray(diagnostics?.riskPackageSample) && diagnostics.riskPackageSample.length > 0 && (
                <View style={styles.diagRow}>
                  <Text style={styles.diagLabel}>Risk Package Sample</Text>
                  <Text style={styles.diagValue}>{diagnostics.riskPackageSample.join(', ')}</Text>
                </View>
              )}
              <View style={styles.diagRow}>
                <Text style={styles.diagLabel}>Last Foreground</Text>
                <Text style={styles.diagValue}>{diagnostics?.lastForegroundPackage ?? '—'}</Text>
              </View>
              <View style={styles.diagRow}>
                <Text style={styles.diagLabel}>Last Intervention</Text>
                <Text style={styles.diagValue}>{diagnostics?.lastInterventionPackage ?? '—'}</Text>
              </View>
              <View style={styles.diagRow}>
                <Text style={styles.diagLabel}>Daily Cooldown Ordinal</Text>
                <Text style={styles.diagValue}>{diagnostics?.dailyCooldownOrdinal ?? '—'}</Text>
              </View>
              <View style={styles.diagRow}>
                <Text style={styles.diagLabel}>Enforcement Service Running</Text>
                <Text style={[styles.diagValue, { color: diagnostics.serviceRunning ? colors.forest : colors.textMuted }]}>
                  {diagnostics.serviceRunning ? 'Active' : 'Inactive'}
                </Text>
              </View>
              <View style={styles.diagRow}>
                <Text style={styles.diagLabel}>Restricted Apps Now</Text>
                <Text style={styles.diagValue}>{diagnostics.baseRestrictedPackageCount}</Text>
              </View>
              <View style={styles.diagRow}>
                <Text style={styles.diagLabel}>Active Leases</Text>
                <Text style={styles.diagValue}>{diagnostics.activeLeaseCount}</Text>
              </View>
              <View style={styles.diagRow}>
                <Text style={styles.diagLabel}>Touch Grass Overlay</Text>
                <Text style={styles.diagValue}>{diagnostics.overlayVisible ? 'Visible' : 'Idle'}</Text>
              </View>
              {diagnostics.lastInterventionPackage && (
                <View style={styles.diagRow}>
                  <Text style={styles.diagLabel}>Last Intervention</Text>
                  <Text style={styles.diagValuePackage} numberOfLines={1}>
                    {diagnostics.lastInterventionPackage}
                  </Text>
                </View>
              )}
            </View>
          </View>
        )}

        {/* Philosophy Card */}
        <View style={styles.philosophyCard}>
          <Text style={styles.philTitle}>Rhythmic-Routine Philosophy</Text>
          <Text style={styles.philQuote}>
            “Use your phone. Just don’t live in it.”
          </Text>
          <Text style={styles.philBody}>
            Built with calm nature palettes, generous curves, and gentle recovery breaks instead of
            daily quota punishments.
          </Text>
        </View>
      </ScrollView>

      {/* Affirmative Consent Disclosure Modal (Android) */}
      <AndroidAccessibilityDisclosure
        visible={showDisclosureModal}
        onCancel={() => setShowDisclosureModal(false)}
        onConfirm={handleConfirmAndroidConsent}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 10,
  },
  circleBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E8E3D7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 18,
    fontFamily: 'serif',
    fontWeight: '700',
    color: colors.forestDark,
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingBottom: 36,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: radii.xxl,
    padding: 18,
    borderWidth: 1,
    borderColor: '#EFEAE0',
    marginBottom: 14,
    ...shadows.card,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 10,
  },
  iconCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.sageLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
  },
  cardSub: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  cardText: {
    fontSize: 13,
    color: colors.textSecondary,
    lineHeight: 19,
  },
  sectionHeader: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
    marginBottom: 12,
  },
  checkItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 12,
  },
  checkTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.text,
  },
  checkText: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  permissionBtn: {
    backgroundColor: colors.forest,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: radii.xl,
    alignItems: 'center',
    marginTop: 4,
  },
  permissionBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 13,
  },
  disclosureCard: {
    backgroundColor: '#F7F3EB',
    borderRadius: radii.xl,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E8E0D2',
    marginBottom: 14,
  },
  disclosureHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 6,
  },
  disclosureTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.forestDark,
  },
  disclosureText: {
    fontSize: 12,
    color: colors.textSecondary,
    lineHeight: 18,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 14,
    backgroundColor: '#FAF8F4',
    borderRadius: radii.lg,
    marginBottom: 8,
    gap: 10,
  },
  actionText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
  },
  resetRow: {
    backgroundColor: colors.coralLight,
  },
  philosophyCard: {
    backgroundColor: '#FAF5EA',
    borderRadius: radii.xl,
    padding: 18,
    borderWidth: 1,
    borderColor: '#EFE2CC',
    alignItems: 'center',
  },
  philTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.forest,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  philQuote: {
    fontSize: 18,
    fontFamily: 'serif',
    fontWeight: '700',
    color: colors.forestDark,
    marginVertical: 6,
    textAlign: 'center',
  },
  philBody: {
    fontSize: 12,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 18,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: radii.xxl,
    padding: 22,
    width: '100%',
    maxWidth: 380,
    ...shadows.card,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 12,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.forestDark,
    flex: 1,
  },
  modalBody: {
    fontSize: 13,
    color: colors.text,
    lineHeight: 19,
    marginBottom: 12,
  },
  bulletList: {
    gap: 8,
    marginBottom: 18,
  },
  bulletItem: {
    fontSize: 12,
    color: colors.textSecondary,
    lineHeight: 17,
  },
  confirmConsentBtn: {
    backgroundColor: colors.forest,
    paddingVertical: 14,
    borderRadius: radii.xl,
    alignItems: 'center',
    marginBottom: 8,
  },
  confirmConsentText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 14,
  },
  cancelConsentBtn: {
    paddingVertical: 10,
    alignItems: 'center',
  },
  cancelConsentText: {
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '600',
  },
  diagRefreshBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#F4EFE6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  diagGrid: {
    marginTop: 14,
    gap: 8,
  },
  diagRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  diagLabel: {
    fontSize: 13,
    color: colors.textSecondary,
  },
  diagValue: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.text,
  },
  diagValuePackage: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.forestDark,
    maxWidth: 160,
  },
  diagNote: {
    fontSize: 12,
    color: colors.textSecondary,
    lineHeight: 17,
    marginBottom: 2,
  },
});
