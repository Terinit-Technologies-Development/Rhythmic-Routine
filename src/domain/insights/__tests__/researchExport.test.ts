import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildRoutineResearchExport,
  formatRoutineResearchExportCsv,
  formatRoutineResearchExportJson,
} from '../../../platform/export/ResearchExportService';

describe('ResearchExportService', () => {
  const sampleInput = {
    appVersion: '1.4.1',
    attentionDayId: 'ad-20261223-0730',
    exportedAt: 1798050000000,
    riskGroups: [
      {
        id: 'social',
        name: 'Social, Feeds',
        icon: '📱',
        color: '#4E7A5A',
        allowanceMinutes: 30,
        cooldownMinutes: 90,
        recoveryActivity: { id: 'walk', title: 'Walk', subtitle: '', iconEmoji: '🚶' },
      } as any,
    ],
    dailySummaries: [
      {
        dateKey: '2026-12-23',
        scheduledRoutineMinutes: 120,
        observedProtectedMinutes: 95,
        riskUsageSecondsByGroup: { social: 1500 },
        sessionCountByGroup: { social: 3 },
        cooldownCountByGroup: { social: 1 },
        cooldownMinutesByGroup: { social: 90 },
        accessLeaseCount: 0,
        longestRiskSessionSeconds: 600,
        firstRiskAppUseTime: '09:15',
        finalRiskAppUseTime: '18:40',
      },
    ],
  };

  it('builds privacy-safe JSON payload with schemaVersion 1', () => {
    const payload = buildRoutineResearchExport(sampleInput);
    assert.equal(payload.schemaVersion, 1);
    assert.equal(payload.app, 'rhythmic-routine');
    assert.equal(payload.appVersion, '1.4.1');
    assert.equal(payload.dailySummaries.length, 1);
    const parsed = JSON.parse(formatRoutineResearchExportJson(sampleInput));
    assert.equal(parsed.attentionDayId, 'ad-20261223-0730');
    assert.equal(parsed.riskGroups[0].allowanceMinutes, 30);
  });

  it('formats CSV with proper escaping and header row', () => {
    const csv = formatRoutineResearchExportCsv(sampleInput);
    const lines = csv.split('\n');
    assert.equal(lines.length, 2);
    assert.match(lines[0], /^date_key,scheduled_routine_minutes,/);
    assert.match(lines[1], /^2026-12-23,120,95,1500,3,1,90,0,600,09:15,18:40,"\{""social"":1500\}"$/);
  });
});
