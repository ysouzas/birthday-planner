import { TestBed } from '@angular/core/testing';

import { Announcer } from '@core/announcer';
import { Identity } from '@core/identity';
import { Sync } from '@core/sync';
import { Trash } from '@pages/trash/trash';

import { textOf } from '../helpers/dom';
import { apiError, GRANTED, setUpHttp } from '../helpers/http';
import { useDeviceLanguage } from '../helpers/language';

import type { HttpTestingController } from '@angular/common/http/testing';
import type { ComponentFixture } from '@angular/core/testing';
import type { TrashItem } from '@shared/sync';
import type { MockInstance } from 'vitest';

const TRASH = '/api/trash';
const NOW = Date.parse('2030-06-01T12:00:00Z');
const HOUR = 3_600_000;
const at = (hoursFromNow: number): string => new Date(NOW + hoursFromNow * HOUR).toISOString();

const GUEST: TrashItem = {
  undoId: 'u1',
  target: 'guest',
  docId: 'g1',
  label: 'Convidado A',
  deletedAt: at(-2),
  deletedBy: 'Guest B',
  expiresAt: at(7 * 24 - 2),
};
const TASK: TrashItem = {
  undoId: 'u2',
  target: 'task',
  docId: 't1',
  label: 'Tarefa A',
  deletedAt: at(-6 * 24),
  deletedBy: 'Guest A',
  expiresAt: at(20),
};

let backend: HttpTestingController;
let fixture: ComponentFixture<Trash>;
let syncNow: MockInstance<Sync['syncNow']>;

const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
const byTestId = (id: string): HTMLElement | null => el().querySelector<HTMLElement>(`[data-testid="${id}"]`);
const rows = (): HTMLElement[] => [...el().querySelectorAll<HTMLElement>('[data-undo]')];
const buttonIn = (root: HTMLElement | null, label: string): HTMLButtonElement => {
  const found = [...(root?.querySelectorAll('button') ?? [])].find(b => textOf(b) === label);
  if (!found) {
    throw new Error(`No button ${label}`);
  }
  return found;
};

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await new Promise(resolve => setTimeout(resolve, 0));
    fixture.detectChanges();
  }
}

async function render(items: TrashItem[], role: 'admin' | 'user' = 'user', language = 'pt-BR'): Promise<void> {
  useDeviceLanguage(language);
  TestBed.inject(Identity).signIn({ ...GRANTED, role });
  fixture = TestBed.createComponent(Trash);
  fixture.detectChanges();
  backend.expectOne({ method: 'GET', url: TRASH }).flush(items);
  await settle();
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  backend = setUpHttp();
  syncNow = vi.spyOn(TestBed.inject(Sync), 'syncNow').mockResolvedValue();
});

afterEach(() => {
  backend.verify();
  vi.useRealTimers();
});

describe('Trash', () => {
  it('lists each entry with its kind, who deleted it, when, and when it goes (pt)', async () => {
    await render([GUEST, TASK]);
    expect(textOf(el())).toContain('Lixeira');
    expect(textOf(el())).toContain('O que foi excluído fica aqui por 7 dias.');
    const [guest, task] = rows();
    expect(textOf(guest)).toContain('Convidado A');
    expect(textOf(guest)).toContain('Convidado');
    expect(textOf(guest)).toContain('Excluído por Guest B · há 2 horas');
    expect(textOf(guest)).toContain('some em 7 dias');
    expect(textOf(task)).toContain('Tarefa');
    expect(textOf(task)).toContain('some em 1 dia');
  });

  it('in English, and says when it is empty', async () => {
    await render([], 'user', 'en-US');
    expect(textOf(el())).toContain('Trash');
    expect(textOf(byTestId('trash-list'))).toContain('The trash is empty.');
  });

  it('restores an entry, drops it from the list, announces it, keeps the focus and syncs', async () => {
    await render([GUEST, TASK]);
    const announce = vi.spyOn(TestBed.inject(Announcer), 'announce');
    const restore = buttonIn(rows()[0], 'Restaurar');
    expect(restore.getAttribute('aria-label')).toBe('Restaurar Convidado A');
    restore.focus();
    restore.click();
    fixture.detectChanges();
    // Busy: still focusable (aria-disabled), never disabled, and a second tap sends nothing.
    expect(restore.disabled).toBe(false);
    expect(restore.getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(restore);
    restore.click();
    backend.expectOne({ method: 'POST', url: `${TRASH}/u1/restore` }).flush({ target: 'guest', doc: { id: 'g1' } });
    await settle();
    expect(rows()).toHaveLength(1);
    expect(announce).toHaveBeenCalledWith('Restaurado: Convidado A.');
    expect(document.activeElement).toBe(el().querySelector('h1'));
    // The styled list keeps its list semantics in Safari.
    expect(byTestId('trash-list')?.getAttribute('role')).toBe('list');
    expect(syncNow).toHaveBeenCalledOnce();
  });

  it('an entry already gone shows the reason and the list is fetched again', async () => {
    await render([GUEST]);
    buttonIn(rows()[0], 'Restaurar').click();
    backend.expectOne(`${TRASH}/u1/restore`).flush(...apiError(404, 'trash-not-found'));
    await settle();
    expect(rows()[0].querySelector('[role="alert"]')?.textContent).toContain('Este item não está mais na lixeira');
    backend.expectOne({ method: 'GET', url: TRASH }).flush([]);
    await settle();
    expect(syncNow).not.toHaveBeenCalled();
  });

  it('a user device cannot empty the trash', async () => {
    await render([GUEST]);
    expect(byTestId('trash-empty')).toBeNull();
  });

  it('an admin empties it after a confirmation, and the focus waits on the title', async () => {
    await render([GUEST, TASK], 'admin');
    const announce = vi.spyOn(TestBed.inject(Announcer), 'announce');
    const trigger = buttonIn(byTestId('trash-empty'), 'Esvaziar lixeira');
    trigger.click();
    fixture.detectChanges();
    const confirm = el().querySelector<HTMLElement>('app-confirm-row');
    expect(textOf(confirm)).toContain('Esvaziar a lixeira? 2 itens deixam de poder ser restaurados.');
    backend.expectNone({ method: 'DELETE' });

    buttonIn(confirm, 'Esvaziar lixeira').click();
    backend.expectOne({ method: 'DELETE', url: TRASH }).flush({ deleted: 2 });
    await settle();
    expect(textOf(byTestId('trash-list'))).toContain('A lixeira está vazia.');
    expect(announce).toHaveBeenCalledWith('Lixeira esvaziada.');
    expect(document.activeElement).toBe(el().querySelector('h1'));
  });

  it('shows a failed load translated, with a retry', async () => {
    useDeviceLanguage('pt-BR');
    TestBed.inject(Identity).signIn(GRANTED);
    fixture = TestBed.createComponent(Trash);
    fixture.detectChanges();
    backend.expectOne(TRASH).error(new ProgressEvent('error'));
    await settle();
    const error = byTestId('trash-error');
    expect(error?.textContent).toContain('Sem conexão.');
    buttonIn(error, 'Tentar de novo').click();
    backend.expectOne(TRASH).flush([GUEST]);
    await settle();
    expect(rows()).toHaveLength(1);
  });
});
