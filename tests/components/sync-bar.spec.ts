import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { relativeTime, SyncBar } from '@components/sync-bar/sync-bar';
import { Sync } from '@core/sync';

import { useDeviceLanguage } from '../helpers/language';
import { guest, T1 } from '../helpers/sync';

import type { ConflictRecord } from '@core/local-db';
import type { RefusedOp } from '@core/mutation-queue';
import type { SyncStatus } from '@core/sync';

const NOW = Date.parse('2026-01-01T12:00:00.000Z');
const MINUTE = 60_000;

const CONFLICT: ConflictRecord = {
  opId: 'op-1',
  target: 'guest',
  docId: 'g1',
  action: 'patch',
  fields: { dietary: 'Vegetarian' },
  conflicts: [{ field: 'dietary', mine: 'Vegetarian', server: 'Gluten free', serverBy: 'Guest B', serverAt: T1 }],
  serverDoc: guest('g1', { name: 'Guest D' }),
  choices: {},
  at: T1,
};

function fakeSync() {
  return {
    status: signal<SyncStatus>('synced'),
    pendingCount: signal(0),
    lastSyncedAt: signal<string | null>(new Date(NOW - 12 * MINUTE).toISOString()),
    conflicts: signal<readonly ConflictRecord[]>([]),
    refused: signal<readonly RefusedOp[]>([]),
    persistent: signal(true),
    dismissRefused: vi.fn(),
    resolveConflict: vi.fn().mockResolvedValue(undefined),
  };
}

function render(language: string) {
  useDeviceLanguage(language);
  const sync = fakeSync();
  TestBed.configureTestingModule({ providers: [{ provide: Sync, useValue: sync }] });
  const fixture = TestBed.createComponent(SyncBar);
  const el = fixture.nativeElement as HTMLElement;
  const update = () => {
    fixture.detectChanges();
    return el;
  };
  const text = (testId: string) =>
    el.querySelector(`[data-testid="${testId}"]`)?.textContent?.replace(/\s+/g, ' ').trim();
  /** The text of each paragraph and pill inside a block. */
  const lines = (testId: string) =>
    [...el.querySelectorAll(`[data-testid="${testId}"] :is(p, span)`)].map(node => node.textContent?.trim());
  update();
  return { sync, el, update, text, lines };
}

describe('SyncBar', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(NOW);
  });

  afterEach(() => vi.useRealTimers());

  it('shows "Sincronizado" in the ok tone when everything is sent', () => {
    const { el, text } = render('pt-BR');
    expect(text('sync-pill')).toBe('Sincronizado');
    expect(el.querySelector('[data-testid="sync-pill"]')?.className).toContain('pill-ok');
    expect(text('sync-announcement')).toBe('Sincronizado');
    expect(el.querySelector('[data-testid="sync-announcement"]')?.getAttribute('role')).toBe('status');
    expect(el.querySelector('[data-testid="sync-announcement"]')?.hasAttribute('aria-live')).toBe(false);
    expect(el.querySelector('[data-testid="sync-banner"]')).toBeNull();
    expect(el.querySelector('[data-testid="sync-queue"]')).toBeNull();
  });

  it('shows the syncing and waiting states', () => {
    const { sync, el, update, text } = render('pt-BR');
    sync.status.set('syncing');
    update();
    expect(text('sync-pill')).toBe('Sincronizando');
    expect(el.querySelector('[data-testid="sync-pill"]')?.className).toContain('pill-info');
    expect(text('sync-announcement')).toBe('Sincronizado'); // the routine poll is not announced

    sync.status.set('synced');
    sync.pendingCount.set(3);
    update();
    expect(text('sync-pill')).toBe('3 alterações aguardando');
    expect(el.querySelector('[data-testid="sync-pill"]')?.className).toContain('pill-warn');
  });

  it('shows the offline banner, the queued count and the last sync in Portuguese', () => {
    const { sync, update, text, lines } = render('pt-BR');
    sync.status.set('offline');
    sync.pendingCount.set(3);
    update();
    expect(text('sync-pill')).toBe('Offline');
    expect(text('sync-banner')).toBe(
      'Sem conexão. Você pode editar. As alterações ficam salvas neste aparelho e sobem quando a internet voltar.'
    );
    expect(lines('sync-queue')).toEqual(['3 alterações aguardando', 'Última sincronização há 12 minutos', 'Fila']);
    expect(text('sync-announcement')).toBe('Offline. 3 alterações aguardando');
  });

  it('shows the same in English', () => {
    const { sync, update, text, lines } = render('en-US');
    sync.status.set('offline');
    sync.pendingCount.set(1);
    update();
    expect(text('sync-banner')).toBe(
      'No connection. You can keep editing. Changes stay saved on this device and go up when the internet is back.'
    );
    expect(lines('sync-queue')).toEqual(['1 change waiting', 'Last synced 12 minutes ago', 'Queue']);
  });

  it('says it is retrying when the server fails, and when it never synced', () => {
    const { sync, update, text, lines } = render('en-US');
    sync.status.set('error');
    sync.lastSyncedAt.set(null);
    update();
    expect(text('sync-pill')).toBe('Retrying');
    expect(text('sync-banner')).toContain('Could not sync.');
    expect(lines('sync-queue')).toEqual(['No changes waiting', 'Not synced yet']);
  });

  it('refreshes "há X" while on screen', () => {
    const { sync, update, text } = render('en-US');
    sync.status.set('offline');
    update();
    vi.advanceTimersByTime(30 * MINUTE);
    expect(update() && text('sync-queue')).toContain('42 minutes ago');
  });

  it('warns when this device cannot keep the data', () => {
    const { sync, update, text } = render('pt-BR');
    sync.persistent.set(false);
    update();
    expect(text('sync-memory-only')).toContain('as alterações valem só enquanto o app estiver aberto');
  });

  it('shows a refused change with its translated reason until dismissed', () => {
    const { sync, el, update } = render('pt-BR');
    sync.refused.set([
      { opId: 'op-2', target: 'guest', docId: 'g2', issue: { code: 'field-invalid', params: { field: 'phone' } } },
    ]);
    update();
    const alert = el.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('Uma alteração não foi aceita: Valor ausente ou inválido: phone');
    alert?.querySelector('button')?.click();
    expect(sync.dismissRefused).toHaveBeenCalledWith('op-2');
  });

  it('lists the conflicts behind the "N conflitos" button', () => {
    const { sync, el, update } = render('pt-BR');
    sync.conflicts.set([CONFLICT]);
    update();
    const toggle = el.querySelector<HTMLButtonElement>('[data-testid="sync-conflicts-toggle"]');
    expect(toggle?.textContent?.trim()).toBe('1 conflito');
    expect(toggle?.getAttribute('aria-expanded')).toBe('false');
    expect(el.querySelector('app-conflict-card')).toBeNull();

    toggle?.click();
    update();
    expect(toggle?.getAttribute('aria-expanded')).toBe('true');
    expect(el.querySelectorAll('app-conflict-card')).toHaveLength(1);
    expect(el.textContent).toContain('Campos diferentes se juntam sozinhos.');
  });
});

describe('relativeTime', () => {
  it('reads naturally in both languages', () => {
    expect(relativeTime(NOW - 10_000, NOW, 'pt-BR')).toBe('agora');
    expect(relativeTime(NOW - 12 * MINUTE, NOW, 'pt-BR')).toBe('há 12 minutos');
    expect(relativeTime(NOW - 3 * 60 * MINUTE, NOW, 'en-GB')).toBe('3 hours ago');
    expect(relativeTime(NOW - 2 * 24 * 60 * MINUTE, NOW, 'en-GB')).toBe('2 days ago');
  });
});
