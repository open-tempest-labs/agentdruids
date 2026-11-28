/**
 * Session Restore-From-DB Tests
 *
 * The coordination read path served sessions only from an in-memory map, so a
 * restart made completed sessions look deleted (#125): the list came back empty
 * and a known session id 404'd, even though the rows were in the database.
 *
 * The fix falls back to the durable record on a memory miss, mapping the DB
 * shape into the shape the UI consumes. These tests pin that mapping. They
 * exercise the pure mappers rather than the service, which reaches Postgres
 * (#116); the fallback wiring is integration-tested live.
 */

import {
  restoreSessionSummaryFromDb,
  restoreSessionFromDb,
  DbSessionRecord,
} from '../../src/services/CoordinationService';

const base: DbSessionRecord = {
  sessionId: 'session-123',
  status: 'completed',
  coordinatorAgentId: 'campaign-coordinator-druid',
  prompt: 'launch an awareness campaign',
  participantAgentIds: ['positioner-elemental', 'reddit-elemental'],
  startedAt: new Date('2026-11-28T10:00:00Z'),
  completedAt: new Date('2026-11-28T10:12:00Z'),
  metadata: { timeoutMinutes: 45, coordinationStyle: 'directive', workflowMode: 'text' },
  synthesis: 'the assembled campaign',
  contributions: [
    { agentId: 'positioner-elemental', content: 'positioning output', description: 'produce positioning' },
    { agentId: 'reddit-elemental', content: 'three reddit posts', description: 'draft reddit' },
  ],
};

describe('restoreSessionSummaryFromDb (list shape)', () => {
  it('maps the fields the list view reads', () => {
    const s = restoreSessionSummaryFromDb(base);
    expect(s).toMatchObject({
      id: 'session-123',
      coordinatorId: 'campaign-coordinator-druid',
      scenarioPrompt: 'launch an awareness campaign',
      participantIds: ['positioner-elemental', 'reddit-elemental'],
      status: 'completed',
      restoredFromDb: true,
    });
  });

  it('recovers timeoutMinutes and coordinationStyle from metadata', () => {
    // These have no columns; persist* stashes them in metadata so a restored
    // session is faithful rather than defaulted.
    const s = restoreSessionSummaryFromDb(base);
    expect(s['timeoutMinutes']).toBe(45);
    expect(s['coordinationStyle']).toBe('directive');
  });

  it('defaults the two uncolumned fields when metadata lacks them', () => {
    const s = restoreSessionSummaryFromDb({ ...base, metadata: {} });
    expect(s['timeoutMinutes']).toBe(30);
    expect(s['coordinationStyle']).toBe('collaborative');
  });

  it('accepts either prompt or scenarioPrompt as the prompt source', () => {
    expect(restoreSessionSummaryFromDb({ ...base, prompt: null, scenarioPrompt: 'via scenarioPrompt' })['scenarioPrompt'])
      .toBe('via scenarioPrompt');
  });

  it('marks the record as restored, so callers can tell it from a live one', () => {
    expect(restoreSessionSummaryFromDb(base)['restoredFromDb']).toBe(true);
  });

  it('tolerates missing participants and timestamps', () => {
    const s = restoreSessionSummaryFromDb({
      sessionId: 'x', status: 'failed', coordinatorAgentId: null,
    });
    expect(s['participantIds']).toEqual([]);
    expect(s['startedAt']).toBeNull();
    expect(s['scenarioPrompt']).toBe('');
  });
});

describe('restoreSessionFromDb (detail shape)', () => {
  it('reconstructs participantTasks from contributions', () => {
    const s = restoreSessionFromDb(base);
    const tasks = s['participantTasks'] as Array<Record<string, unknown>>;
    expect(tasks).toHaveLength(2);
    expect(tasks[0]).toEqual({
      agentId: 'positioner-elemental',
      task: 'produce positioning',
      result: 'positioning output',
      status: 'completed',
    });
  });

  it('reconstructs finalResult from synthesis and contributions', () => {
    const s = restoreSessionFromDb(base);
    const fr = s['finalResult'] as Record<string, unknown>;
    expect(fr['integratedContent']).toBe('the assembled campaign');
    expect(fr['summary']).toBe('the assembled campaign');
    expect((fr['participantContributions'] as unknown[])).toHaveLength(2);
  });

  it('reads synthesis from metadata when the top-level field is absent', () => {
    // getSession surfaces synthesis as a top-level field, but it lives in
    // metadata.synthesis; accept either so the mapper is robust to the source.
    const s = restoreSessionFromDb({
      ...base, synthesis: null, metadata: { ...base.metadata, synthesis: 'from metadata' },
    });
    expect((s['finalResult'] as Record<string, unknown>)['integratedContent']).toBe('from metadata');
  });

  it('carries the summary fields through', () => {
    const s = restoreSessionFromDb(base);
    expect(s['id']).toBe('session-123');
    expect(s['timeoutMinutes']).toBe(45);
    expect(s['restoredFromDb']).toBe(true);
  });

  it('produces an empty-but-valid shape for a session with no contributions', () => {
    const s = restoreSessionFromDb({ ...base, contributions: [], synthesis: null, metadata: {} });
    expect(s['participantTasks']).toEqual([]);
    const fr = s['finalResult'] as Record<string, unknown>;
    expect(fr['integratedContent']).toBe('');
    expect(fr['participantContributions']).toEqual([]);
  });
});
