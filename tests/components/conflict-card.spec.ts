import { TestBed } from '@angular/core/testing';

import { ConflictCard } from '@components/conflict-card/conflict-card';
import { Sync } from '@core/sync';

import { useDeviceLanguage } from '../helpers/language';
import { guest, T1 } from '../helpers/sync';

import type { ConflictRecord } from '@core/local-db';
import type { FieldConflict } from '@shared/sync';

const RSVP: FieldConflict = { field: 'rsvp', mine: 'confirmed', server: 'declined', serverBy: 'Guest B', serverAt: T1 };

const record = (conflict: FieldConflict, overrides: Partial<ConflictRecord> = {}): ConflictRecord => ({
  opId: 'op-1',
  target: 'guest',
  docId: 'g1',
  action: 'patch',
  fields: { [conflict.field]: conflict.mine },
  conflicts: [conflict],
  serverDoc: guest('g1', { name: 'Guest D' }),
  choices: {},
  at: T1,
  ...overrides,
});

function render(language: string, conflict: FieldConflict, overrides: Partial<ConflictRecord> = {}) {
  useDeviceLanguage(language);
  const sync = { resolveConflict: vi.fn().mockResolvedValue(undefined) };
  TestBed.configureTestingModule({ providers: [{ provide: Sync, useValue: sync }] });
  const fixture = TestBed.createComponent(ConflictCard);
  fixture.componentRef.setInput('record', record(conflict, overrides));
  fixture.componentRef.setInput('conflict', conflict);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const text = (selector: string) => el.querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim();
  return { sync, el, text };
}

describe('ConflictCard', () => {
  it('shows the doc, the field, both versions and who made the other one, in Portuguese', () => {
    const { el, text } = render('pt-BR', RSVP);
    expect(text('h3')).toBe('Guest D · presença');
    expect(el.textContent).toContain('Outra pessoa mudou o mesmo campo enquanto você estava offline.');
    expect(text('[data-testid="conflict-mine"]')).toBe('Confirmado');
    expect(text('[data-testid="conflict-theirs"]')).toBe('Não vai');
    expect(el.textContent).toContain('Sua versão');
    expect(el.textContent).toContain('Versão de Guest B');
    expect([...el.querySelectorAll('button')].map(b => b.textContent?.trim())).toEqual([
      'Manter a minha',
      'Usar a outra versão',
    ]);
  });

  it('speaks English on an English device', () => {
    const { el, text } = render('en-US', { ...RSVP, field: 'dietary', mine: 'Vegetarian', server: null });
    expect(text('h3')).toBe('Guest D · dietary needs');
    expect(text('[data-testid="conflict-theirs"]')).toBe('(empty)');
    expect(el.textContent).toContain('Version by Guest B');
    expect([...el.querySelectorAll('button')].map(b => b.textContent?.trim())).toEqual([
      'Keep mine',
      'Use the other version',
    ]);
  });

  it('formats lists, booleans and unknown fields, and names a doc without a name by its kind', () => {
    const { text } = render('en-US', { ...RSVP, field: 'customFlag', mine: true, server: [1, 2] }, { serverDoc: null });
    expect(text('h3')).toBe('Guest · customFlag');
    expect(text('[data-testid="conflict-mine"]')).toBe('Yes');
    expect(text('[data-testid="conflict-theirs"]')).toBe('1 and 2');
  });

  it('outlines the kept version in forced colours, where its ring is dropped', () => {
    const { el } = render('en-US', RSVP);
    const [mine, theirs] = ['mine', 'theirs'].map(
      side => el.querySelector(`[data-testid="conflict-${side}"]`)?.parentElement
    );
    expect(mine?.className).toContain('forced-colors:outline-2');
    expect(theirs?.className).not.toContain('forced-colors:outline-2');
  });

  it('sends the choice to the sync', () => {
    const { sync, el } = render('pt-BR', RSVP);
    const [keepMine, useTheirs] = el.querySelectorAll('button');
    keepMine.click();
    useTheirs.click();
    expect(sync.resolveConflict.mock.calls).toEqual([
      ['op-1', 'rsvp', 'mine'],
      ['op-1', 'rsvp', 'theirs'],
    ]);
  });
});
