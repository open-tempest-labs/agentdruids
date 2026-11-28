/**
 * Session Synthesis Persistence Tests
 *
 * The synthesized report — the coordinator's assembled narrative — was written
 * only to report.md on local disk. session_publications stored a file:// pointer,
 * not the content, and persistSession dropped the SessionRecord's `synthesis`
 * field entirely: there is no synthesis column, and it was not folded into
 * metadata. So losing the file lost the finished output, and unlike the per-agent
 * contributions it cannot be reconstructed from the database.
 *
 * WorldTreeQueryService.getSession already reads synthesis from
 * metadata['synthesis']; the writer simply never put it there. These tests pin
 * the merge that now does, keeping it DB-free (#116) by exercising the pure
 * helper rather than persistSession, which issues a query.
 */

import { mergeSynthesisIntoMetadata } from '../../src/services/SessionPublicationService';

describe('mergeSynthesisIntoMetadata', () => {
  it('stores the synthesis under the key getSession reads', () => {
    const out = mergeSynthesisIntoMetadata({}, 'the assembled campaign');
    expect(out['synthesis']).toBe('the assembled campaign');
  });

  it('preserves the caller\'s own metadata keys alongside it', () => {
    const out = mergeSynthesisIntoMetadata(
      { workflowMode: 'text', mode: 'natural_language' },
      'report text'
    );
    expect(out).toEqual({
      workflowMode: 'text',
      mode: 'natural_language',
      synthesis: 'report text',
    });
  });

  it('adds no synthesis key when there is none to store', () => {
    // A session that genuinely produced no synthesis must not be recorded as
    // having an empty one — null is distinct from "".
    expect('synthesis' in mergeSynthesisIntoMetadata({ a: 1 }, null)).toBe(false);
    expect('synthesis' in mergeSynthesisIntoMetadata({ a: 1 }, undefined)).toBe(false);
  });

  it('stores an explicitly empty synthesis if one is given', () => {
    // "" is a value the coordinator produced; only null/undefined mean "none".
    expect(mergeSynthesisIntoMetadata({}, '')['synthesis']).toBe('');
  });

  it('tolerates null or undefined metadata', () => {
    expect(mergeSynthesisIntoMetadata(null, 's')).toEqual({ synthesis: 's' });
    expect(mergeSynthesisIntoMetadata(undefined, 's')).toEqual({ synthesis: 's' });
    expect(mergeSynthesisIntoMetadata(null, null)).toEqual({});
  });

  it('does not mutate the caller\'s metadata object', () => {
    const original = { workflowMode: 'diagram' };
    const out = mergeSynthesisIntoMetadata(original, 'report');
    expect(original).toEqual({ workflowMode: 'diagram' });
    expect(out).not.toBe(original);
  });

  it('overwrites a stale synthesis on re-persist', () => {
    // performCoordination persists twice (before and after synthesis). The
    // second write must replace the first, not keep both or append.
    const first = mergeSynthesisIntoMetadata({ mode: 'x' }, 'draft synthesis');
    const second = mergeSynthesisIntoMetadata(first, 'final synthesis');
    expect(second['synthesis']).toBe('final synthesis');
    expect(second['mode']).toBe('x');
  });

  it('round-trips: what getSession extracts matches what was stored', () => {
    // getSession does: typeof metadata.synthesis === 'string' ? it : null.
    const stored = mergeSynthesisIntoMetadata({ workflowMode: 'text' }, 'the report');
    const readBack = typeof stored['synthesis'] === 'string' ? stored['synthesis'] : null;
    expect(readBack).toBe('the report');

    const none = mergeSynthesisIntoMetadata({ workflowMode: 'text' }, null);
    const readNone = typeof none['synthesis'] === 'string' ? none['synthesis'] : null;
    expect(readNone).toBeNull();
  });
});
