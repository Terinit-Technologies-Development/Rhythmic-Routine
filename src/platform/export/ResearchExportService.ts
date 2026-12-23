import { DailyRhythmSummary } from '../../domain/insights/types';
import { RiskGroup } from '../../types/domain';
import { MorningMeditationRuntimeState } from '../../domain/rhythm/types';
import { ActiveRestorativeGate } from '../../domain/rhythm/restorativeGate';

export interface ResearchExportInput {
  appVersion: string;
  attentionDayId?: string;
  riskGroups: RiskGroup[];
  dailySummaries: DailyRhythmSummary[];
  activeRestorativeGates?: Record<string, ActiveRestorativeGate>;
  morningMeditation?: MorningMeditationRuntimeState;
  exportedAt?: number;
}

export interface RoutineResearchExportPayload {
  schemaVersion: 1;
  app: 'rhythmic-routine';
  appVersion: string;
  exportedAt: number;
  attentionDayId: string | null;
  riskGroups: {
    id: string;
    name: string;
    allowanceMinutes: number;
    cooldownMinutes: number;
    appCount: number;
  }[];
  dailySummaries: DailyRhythmSummary[];
  restorativeGates: {
    gateId: string;
    groupId: string;
    attentionDayId: string;
    dailyCooldownOrdinal: number;
    requirementKind: string;
    selectedProvider: string | null;
    status: string;
    createdAt: number;
    cooldownEndsAt: number;
  }[];
  morningMeditation: {
    attentionDayId: string;
    requiredQualifiedSeconds: number;
    satisfied: boolean;
    satisfiedAt: number | null;
  } | null;
  notes: string;
}

function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(raw)) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

/**
 * Builds a privacy-preserving JSON research export for TER-RES-RHY-2027-001.
 * Excludes accountability partner credentials, password verifiers, and raw app logs.
 */
export function buildRoutineResearchExport(
  input: ResearchExportInput
): RoutineResearchExportPayload {
  const exportedAt = input.exportedAt ?? Date.now();
  const gates = Object.values(input.activeRestorativeGates ?? {}).map((gate) => ({
    gateId: gate.gateId,
    groupId: gate.groupId,
    attentionDayId: gate.attentionDayId,
    dailyCooldownOrdinal: gate.dailyCooldownOrdinal,
    requirementKind: gate.requirementKind,
    selectedProvider: gate.selectedProvider ?? null,
    status: gate.status,
    createdAt: gate.createdAt,
    cooldownEndsAt: gate.cooldownEndsAt,
  }));

  const req = input.morningMeditation?.requirement;
  const morning = req
    ? {
        attentionDayId: req.attentionDayId,
        requiredQualifiedSeconds: req.requiredQualifiedSeconds,
        satisfied: req.satisfiedAt !== undefined && req.satisfiedAt !== null,
        satisfiedAt: req.satisfiedAt ?? null,
      }
    : null;

  return {
    schemaVersion: 1,
    app: 'rhythmic-routine',
    appVersion: input.appVersion,
    exportedAt,
    attentionDayId: input.attentionDayId ?? null,
    riskGroups: input.riskGroups.map((g) => ({
      id: g.id,
      name: g.name,
      allowanceMinutes: g.allowanceMinutes ?? 0,
      cooldownMinutes: g.cooldownMinutes,
      appCount: Array.isArray((g as any).appIds) ? (g as any).appIds.length : 0,
    })),
    dailySummaries: input.dailySummaries,
    restorativeGates: gates,
    morningMeditation: morning,
    notes:
      'Local-first export. Screen time is not a direct measure of attention. No partner credentials or raw usage event logs included.',
  };
}

export function formatRoutineResearchExportJson(input: ResearchExportInput): string {
  return JSON.stringify(buildRoutineResearchExport(input), null, 2);
}

export function formatRoutineResearchExportCsv(input: ResearchExportInput): string {
  const payload = buildRoutineResearchExport(input);
  const header = [
    'date_key',
    'scheduled_routine_minutes',
    'observed_protected_minutes',
    'total_risk_usage_seconds',
    'total_sessions',
    'total_cooldowns',
    'total_cooldown_minutes',
    'access_lease_count',
    'longest_risk_session_seconds',
    'first_risk_app_use_time',
    'final_risk_app_use_time',
    'risk_usage_by_group_json',
  ];

  const rows = payload.dailySummaries.map((s) => {
    const totalRiskSeconds = Object.values(s.riskUsageSecondsByGroup ?? {}).reduce((a, b) => a + b, 0);
    const totalSessions = Object.values(s.sessionCountByGroup ?? {}).reduce((a, b) => a + b, 0);
    const totalCooldowns = Object.values(s.cooldownCountByGroup ?? {}).reduce((a, b) => a + b, 0);
    const totalCooldownMinutes = Object.values(s.cooldownMinutesByGroup ?? {}).reduce((a, b) => a + b, 0);
    return [
      s.dateKey,
      s.scheduledRoutineMinutes,
      s.observedProtectedMinutes,
      totalRiskSeconds,
      totalSessions,
      totalCooldowns,
      totalCooldownMinutes,
      s.accessLeaseCount,
      s.longestRiskSessionSeconds,
      s.firstRiskAppUseTime ?? '',
      s.finalRiskAppUseTime ?? '',
      JSON.stringify(s.riskUsageSecondsByGroup ?? {}),
    ].map(escapeCsvCell).join(',');
  });

  return [header.join(','), ...rows].join('\n');
}
