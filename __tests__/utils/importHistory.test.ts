// __tests__/utils/importHistory.test.ts
import { importedLine, undoPatch, suggestionRows, applySuggestionPatch, dismissSuggestionPatch, editedFields, changeLine } from '@/utils/importHistory';

const entry = (over: Record<string, unknown> = {}) => ({ atMs: Date.UTC(2026, 10, 20, 12), sentAtMs: 1, source: 'email' as const, changes: [{ field: 'departureLocalTime', from: '09:19', to: '09:49' }], ...over });

describe('importedLine', () => {
  it('says when the newest import updated it', () => {
    expect(importedLine({ importHistory: [entry()] })).toBe('Updated from your email on Nov 20');
    expect(importedLine({ importHistory: [entry({ source: 'calendar' })] })).toBe('Updated from your calendar on Nov 20');
    expect(importedLine({})).toBeNull();
  });
});

describe('undoPatch', () => {
  it('undo restores only that change and marks it undone', () => {
    const b = { importHistory: [entry(), entry({ changes: [{ field: 'seat', from: null, to: '12A' }] })] };
    const p = undoPatch(b, 1)!;
    expect(p.seat).toBeNull(); // was blank → delete
    expect(p.departureLocalTime).toBeUndefined();
    expect((p.importHistory as any[])[1].undone).toBe(true);
    expect((p.importHistory as any[])[0].undone).toBeUndefined();
  });
  it('an undone entry cannot be undone again', () => {
    expect(undoPatch({ importHistory: [entry({ undone: true })] }, 0)).toBeNull();
  });
});

describe('suggestions', () => {
  const b = { importSuggestions: { departureLocalTime: '09:49', checkOut: '2026-11-27' } };
  it('lists them with labels', () => {
    expect(suggestionRows(b)).toEqual([
      { field: 'departureLocalTime', label: 'departure', value: '09:49' },
      { field: 'checkOut', label: 'check-out', value: 'Nov 27' },
    ]);
  });
  it('Use it writes the value and drops the suggestion', () => {
    expect(applySuggestionPatch(b, 'departureLocalTime')).toEqual({ departureLocalTime: '09:49', importSuggestions: { checkOut: '2026-11-27' } });
  });
  it('dismiss drops it only', () => {
    expect(dismissSuggestionPatch(b, 'checkOut')).toEqual({ importSuggestions: { departureLocalTime: '09:49' } });
  });
});

describe('editedFields', () => {
  it('names the fields the person changed, including ones they cleared', () => {
    expect(editedFields({ seat: '12A', time: '19:00', address: 'x' }, { seat: '14C', time: '19:00', address: '' }, ['seat', 'time', 'address']))
      .toEqual(['seat', 'address']);
  });
});

describe('changeLine', () => {
  it('reads like the notice', () => {
    expect(changeLine({ field: 'departureLocalTime', from: '09:19', to: '09:49' })).toBe('Departure 09:19 → 09:49');
    expect(changeLine({ field: 'seat', from: null, to: '12A' })).toBe('Added seat 12A');
  });
});
