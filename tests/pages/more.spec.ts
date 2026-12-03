import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';

import { REQUESTS_POLL_MS } from '@core/admin-state';
import { AppUpdate } from '@core/app-update';
import { DataExport } from '@core/data-export';
import { Identity } from '@core/identity';
import { More } from '@pages/more/more';

import { apiError, GRANTED, setUpHttp } from '../helpers/http';
import { useDeviceLanguage } from '../helpers/language';

import type { HttpTestingController } from '@angular/common/http/testing';
import type { ComponentFixture } from '@angular/core/testing';
import type { UpdateCheck } from '@core/app-update';
import type { AccessRequestInfo, ActivityEntry, DeviceInfo } from '@shared/auth';
import type { TrashItem } from '@shared/sync';
import type { MockInstance } from 'vitest';

const REQUESTS = '/api/auth/requests';
const TRASH = '/api/trash';
const DEVICES = '/api/auth/devices';
const NOW = Date.parse('2030-06-01T12:00:00Z');
const minutesAgo = (n: number): string => new Date(NOW - n * 60_000).toISOString();

const REQUEST: AccessRequestInfo = {
  requestId: 'r1',
  name: 'Guest B',
  deviceLabel: 'iPhone',
  code: 'ABCDEFGH',
  createdAt: minutesAgo(2),
  expiresAt: minutesAgo(-13),
  ip: '203.0.113.7',
};

const THIS_DEVICE: DeviceInfo = {
  name: 'Guest A',
  deviceId: 'device-1',
  label: 'iPhone',
  role: 'admin',
  createdAt: minutesAgo(60 * 24 * 3),
  approvedBy: 'Guest A',
  current: true,
};

const OTHER_DEVICE: DeviceInfo = {
  name: 'Guest A',
  deviceId: 'device-2',
  label: 'Desktop',
  role: 'admin',
  createdAt: minutesAgo(60 * 24 * 3),
  approvedBy: 'Guest A',
  lastSeenAt: minutesAgo(60 * 24),
};

@Component({ template: '' })
class Blank {}

let backend: HttpTestingController;
let fixture: ComponentFixture<More>;
let navigate: MockInstance<Router['navigateByUrl']>;
const realSetTimeout = globalThis.setTimeout;

const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
const text = (): string => el().textContent ?? '';
const section = (id: string): HTMLElement => {
  const found = el().querySelector<HTMLElement>(`[data-testid="${id}"]`);
  if (!found) {
    throw new Error(`No section ${id}`);
  }
  return found;
};
const button = (label: string, root: HTMLElement = el()): HTMLButtonElement => {
  const found = [...root.querySelectorAll('button')].find(b => b.textContent?.trim() === label);
  if (!found) {
    throw new Error(`No button "${label}"`);
  }
  return found;
};

/** Lets promises settle with real macrotasks while the polling timers stay fake. */
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await new Promise(resolve => realSetTimeout(resolve, 0));
    fixture.detectChanges();
  }
}

/** Every Mais shows the trash count: answers its GET. */
function flushTrash(items: TrashItem[] = []): void {
  backend.expectOne({ method: 'GET', url: TRASH }).flush(items);
}

function signIn(role: 'admin' | 'user'): void {
  TestBed.inject(Identity).signIn({ ...GRANTED, role });
}

/** Opens the page as an admin, answering the first requests and devices calls. */
async function renderAdmin(
  requests: AccessRequestInfo[] = [REQUEST],
  devices: DeviceInfo[] = [THIS_DEVICE, OTHER_DEVICE]
): Promise<void> {
  signIn('admin');
  fixture = TestBed.createComponent(More);
  fixture.detectChanges();
  await settle();
  flushTrash();
  backend.expectOne(DEVICES).flush(devices);
  vi.advanceTimersByTime(0);
  backend.expectOne({ method: 'GET', url: REQUESTS }).flush(requests);
  await settle();
}

function setHidden(hidden: boolean): void {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(hidden ? 'hidden' : 'visible');
  document.dispatchEvent(new Event('visibilitychange'));
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  vi.setSystemTime(NOW);
  backend = setUpHttp([{ path: 'access', component: Blank }]);
  navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
});

afterEach(() => {
  backend.verify();
  vi.useRealTimers();
});

describe('More · access requests', () => {
  beforeEach(() => useDeviceLanguage('pt-BR'));

  it('shows each request with its device, how long ago and the code to compare', async () => {
    await renderAdmin();
    const requests = section('requests');
    expect(requests.textContent).toContain('Pedidos de acesso');
    expect(requests.textContent).toContain('Guest B');
    expect(requests.textContent).toContain('iPhone · há 2 minutos');
    expect(requests.querySelector('[data-testid="request-code"]')?.textContent).toBe('ABCD-EFGH');
    expect(requests.textContent).toContain('Confira se o código é o mesmo que aparece no aparelho da pessoa.');
    expect(requests.querySelector('[role="status"]')?.textContent).toContain('1 pedido de acesso aguardando.');
    expect(el().querySelector('[data-testid="who"]')?.textContent).toContain('Guest A · Admin');
  });

  it('approves as user with the role in the body and drops the card', async () => {
    await renderAdmin();
    button('Aprovar como usuário').click();
    const req = backend.expectOne(`${REQUESTS}/r1/approve`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ role: 'user' });
    req.flush(null, { status: 204, statusText: 'No Content' });
    await settle();
    expect(section('requests').textContent).not.toContain('Guest B');
    expect(section('requests').textContent).toContain('Nenhum pedido agora.');
  });

  it('declines a request', async () => {
    await renderAdmin();
    button('Recusar').click();
    const req = backend.expectOne(`${REQUESTS}/r1/reject`);
    expect(req.request.method).toBe('POST');
    req.flush(null, { status: 204, statusText: 'No Content' });
    await settle();
    expect(section('requests').textContent).not.toContain('Guest B');
  });

  it('asks before approving as admin, and cancel sends nothing', async () => {
    await renderAdmin();
    const trigger = button('Aprovar como admin');
    trigger.click();
    fixture.detectChanges();
    await settle();
    const confirm = el().querySelector<HTMLElement>('app-confirm-row');
    expect(confirm?.textContent).toContain('Aprovar Guest B como admin?');
    expect(document.activeElement).toBe(confirm);
    backend.expectNone(`${REQUESTS}/r1/approve`);

    button('Cancelar', confirm ?? undefined).click();
    fixture.detectChanges();
    expect(el().querySelector('app-confirm-row')).toBeNull();
    expect(document.activeElement).toBe(trigger);

    button('Aprovar como admin').click();
    fixture.detectChanges();
    button('Aprovar como admin', el().querySelector<HTMLElement>('app-confirm-row') ?? undefined).click();
    const req = backend.expectOne(`${REQUESTS}/r1/approve`);
    expect(req.request.body).toEqual({ role: 'admin' });
    req.flush(null, { status: 204, statusText: 'No Content' });
    await settle();
  });

  it('polls every 5 s while visible and pauses while the tab is hidden', async () => {
    await renderAdmin([]);
    expect(section('requests').textContent).toContain('Nenhum pedido agora.');

    vi.advanceTimersByTime(REQUESTS_POLL_MS);
    backend.expectOne(REQUESTS).flush([REQUEST]);
    await settle();
    expect(section('requests').textContent).toContain('Guest B');

    setHidden(true);
    vi.advanceTimersByTime(REQUESTS_POLL_MS * 10);
    backend.expectNone(REQUESTS);

    setHidden(false);
    vi.advanceTimersByTime(0);
    backend.expectOne(REQUESTS).flush([REQUEST]);
    backend.expectOne(DEVICES).flush([THIS_DEVICE, OTHER_DEVICE]);
    await settle();
  });

  it('shows a translated error when an approval fails', async () => {
    await renderAdmin();
    button('Aprovar como usuário').click();
    backend.expectOne(`${REQUESTS}/r1/approve`).flush(...apiError(404, 'request-not-found'));
    await settle();
    expect(section('requests').querySelector('[role="alert"]')?.textContent).toContain(
      'Pedido de acesso não encontrado ou já resolvido'
    );
    backend.expectOne(REQUESTS).flush([]); // fetched again: it was handled elsewhere
    await settle();
  });
});

describe('More · devices', () => {
  beforeEach(() => useDeviceLanguage('en-US'));

  it('lists the devices, marks this one and says when each was seen', async () => {
    await renderAdmin();
    const rows = [...section('devices').querySelectorAll('li')];
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('Guest A · iPhone');
    expect(rows[0].textContent).toContain('Admin · seen now');
    expect(rows[0].querySelector('.pill-ok')?.textContent).toContain('This device');
    expect(rows[1].textContent).toContain('Guest A · Desktop');
    expect(rows[1].textContent).toContain('seen yesterday');
    expect(rows[1].querySelector('.pill-ok')).toBeNull();
  });

  it('revokes another device after a confirmation', async () => {
    await renderAdmin();
    const row = section('devices').querySelectorAll('li')[1] as HTMLElement;
    button('Revoke', row).click();
    fixture.detectChanges();
    backend.expectNone({ method: 'DELETE' });
    const confirm = row.querySelector<HTMLElement>('app-confirm-row');
    expect(confirm?.textContent).toContain('Revoke Guest A · Desktop?');
    button('Revoke', confirm ?? undefined).click();
    const req = backend.expectOne(`${DEVICES}/device-2`);
    expect(req.request.method).toBe('DELETE');
    req.flush(null, { status: 204, statusText: 'No Content' });
    await settle();
    expect(section('devices').querySelectorAll('li')).toHaveLength(1);
    expect(TestBed.inject(Identity).signedIn()).toBe(true);
  });

  it('shows the last-admin refusal translated', async () => {
    useDeviceLanguage('pt-BR');
    await renderAdmin([], [THIS_DEVICE]);
    const row = section('devices').querySelector('li') as HTMLElement;
    button('Revogar', row).click();
    fixture.detectChanges();
    button('Revogar', row.querySelector<HTMLElement>('app-confirm-row') ?? undefined).click();
    backend.expectOne(`${DEVICES}/device-1`).flush(...apiError(409, 'last-admin'));
    await settle();
    expect(row.querySelector('[role="alert"]')?.textContent).toContain('Mantenha pelo menos um aparelho administrador');
    expect(TestBed.inject(Identity).signedIn()).toBe(true);
  });

  it('revoking this device signs it out and opens the access screen', async () => {
    await renderAdmin();
    const row = section('devices').querySelector('li') as HTMLElement;
    button('Revoke', row).click();
    fixture.detectChanges();
    const confirm = row.querySelector<HTMLElement>('app-confirm-row');
    expect(confirm?.textContent).toContain('Revoke this device?');
    button('Revoke', confirm ?? undefined).click();
    backend.expectOne(`${DEVICES}/device-1`).flush(null, { status: 204, statusText: 'No Content' });
    await settle();
    expect(TestBed.inject(Identity).signedIn()).toBe(false);
    expect(navigate).toHaveBeenCalledWith('/access');
  });

  it('changes a role after a confirmation; demoting this device closes the admin parts', async () => {
    await renderAdmin();
    const row = section('devices').querySelector('li') as HTMLElement;
    button('Make user', row).click();
    fixture.detectChanges();
    expect(row.querySelector('app-confirm-row')?.textContent).toContain('Make this device a user?');
    button('Make user', row.querySelector<HTMLElement>('app-confirm-row') ?? undefined).click();
    const req = backend.expectOne(`${DEVICES}/device-1`);
    expect(req.request.method).toBe('PATCH');
    expect(req.request.body).toEqual({ role: 'user' });
    req.flush({ ...THIS_DEVICE, role: 'user' });
    await settle();
    expect(TestBed.inject(Identity).isAdmin()).toBe(false);
    expect(el().querySelector('[data-testid="devices"]')).toBeNull();
    vi.advanceTimersByTime(REQUESTS_POLL_MS * 3);
    backend.expectNone(REQUESTS);
  });
});

describe('More · activity', () => {
  it('loads the last 50 lines when opened, refused ones in the bad tone', async () => {
    useDeviceLanguage('en-US');
    await renderAdmin();
    expect(el().querySelector('[data-testid="activity"]')).toBeNull();
    const base = { method: 'POST', path: '/api/auth/requests', ip: '', userAgent: '' };
    const entries: ActivityEntry[] = [
      {
        ...base,
        id: 'a1',
        at: minutesAgo(5),
        action: 'approveAccessRequest',
        status: 204,
        name: 'Guest A',
        deviceId: 'device-1',
        label: 'iPhone',
      },
      { ...base, id: 'a2', at: minutesAgo(90), action: 'revokeDevice', status: 403, name: '', deviceId: '', label: '' },
    ];
    const toggle = el().querySelector<HTMLButtonElement>('button[aria-controls="more-activity-list"]');
    expect(toggle?.getAttribute('aria-expanded')).toBe('false');
    expect(toggle?.textContent).toContain('Show activity');
    toggle?.click();
    backend.expectOne(req => req.url === '/api/activity' && req.params.get('limit') === '50').flush(entries);
    await settle();
    expect(toggle?.getAttribute('aria-expanded')).toBe('true');
    const rows = [...section('activity').querySelectorAll('li')];
    expect(rows[0].textContent).toContain('Approved a request');
    expect(rows[0].textContent).toContain('Guest A · iPhone · 5 minutes ago');
    expect(rows[0].querySelector('.pill-ok')?.textContent).toContain('Done');
    expect(rows[1].textContent).toContain('Device without access');
    expect(rows[1].querySelector('.pill-bad')?.textContent).toContain('Refused · 403');
  });
});

describe('More · data', () => {
  it('links to the import screen and exports the backup in two taps, each result announced', async () => {
    useDeviceLanguage('pt-BR');
    const exports = TestBed.inject(DataExport);
    const prepared = { blob: new Blob(['{}']), fileName: 'party-backup-2030-06-01.json' };
    const prepare = vi.spyOn(exports, 'prepareBackup').mockResolvedValue(prepared);
    const save = vi.spyOn(exports, 'save').mockResolvedValue({ result: 'downloaded', fileName: prepared.fileName });
    await renderAdmin();
    const link = el().querySelector<HTMLAnchorElement>('[data-testid="more-import"]');
    expect(link?.getAttribute('href')).toBe('/more/import');
    expect(link?.textContent).toContain('Importar arquivo');
    expect(text()).not.toContain('Em breve');
    expect(el().querySelector('[data-testid="more-save-backup"]')).toBeNull();

    el().querySelector<HTMLButtonElement>('[data-testid="more-backup"]')?.click();
    await settle();
    expect(prepare).toHaveBeenCalledOnce();
    expect(save).not.toHaveBeenCalled();
    expect(el().querySelector('[data-testid="data-result"]')?.textContent).toContain(
      'Backup pronto: party-backup-2030-06-01.json. Toque em Salvar backup.'
    );
    const saveButton = el().querySelector<HTMLButtonElement>('[data-testid="more-save-backup"]');
    expect(saveButton?.textContent).toContain('Salvar backup');
    expect(document.activeElement).toBe(saveButton);

    saveButton?.click();
    expect(save).toHaveBeenCalledWith(prepared); // in the tap itself, nothing awaited first
    await settle();
    expect(el().querySelector('[data-testid="data-result"]')?.textContent).toContain(
      'Arquivo baixado: party-backup-2030-06-01.json'
    );
    expect(el().querySelector('[data-testid="more-save-backup"]')).toBeNull();
  });

  it('keeps the prepared backup when the share sheet is closed', async () => {
    useDeviceLanguage('en-US');
    const exports = TestBed.inject(DataExport);
    const prepared = { blob: new Blob(['{}']), fileName: 'party-backup-2030-06-01.json' };
    vi.spyOn(exports, 'prepareBackup').mockResolvedValue(prepared);
    vi.spyOn(exports, 'save').mockResolvedValue({ result: 'cancelled', fileName: prepared.fileName });
    await renderAdmin();
    el().querySelector<HTMLButtonElement>('[data-testid="more-backup"]')?.click();
    await settle();
    el().querySelector<HTMLButtonElement>('[data-testid="more-save-backup"]')?.click();
    await settle();
    expect(el().querySelector('[data-testid="data-result"]')?.textContent).toContain('Export cancelled.');
    expect(el().querySelector('[data-testid="more-save-backup"]')).not.toBeNull();
  });

  it('builds the guests CSV, and shows a failed export translated', async () => {
    useDeviceLanguage('en-US');
    const csv = vi
      .spyOn(TestBed.inject(DataExport), 'guestsCsv')
      .mockResolvedValue({ result: 'shared', fileName: 'party-guests-2030-06-01.csv' });
    await renderAdmin();
    el().querySelector<HTMLButtonElement>('[data-testid="more-csv"]')?.click();
    await settle();
    expect(csv).toHaveBeenCalledOnce();
    expect(el().querySelector('[data-testid="data-result"]')?.textContent).toContain(
      'File shared: party-guests-2030-06-01.csv'
    );

    el().querySelector<HTMLButtonElement>('[data-testid="more-backup"]')?.click();
    backend.expectOne('/api/export').flush(...apiError(403, 'admin-only'));
    await settle();
    expect(el().querySelector('[data-testid="data-result"] .text-bad')?.textContent).toContain(
      'Only an administrator can do this'
    );
    backend.match(() => true).forEach(req => req.flush(THIS_DEVICE)); // the demotion check asks who we are
  });
});

describe('More · party', () => {
  it('every device sees the Lixeira row with how many items it holds', async () => {
    useDeviceLanguage('pt-BR');
    signIn('user');
    fixture = TestBed.createComponent(More);
    fixture.detectChanges();
    await settle();
    const item: TrashItem = {
      undoId: 'u1',
      target: 'guest',
      docId: 'g1',
      label: 'Convidado A',
      deletedAt: minutesAgo(5),
      deletedBy: 'Guest A',
      expiresAt: minutesAgo(-60 * 24 * 7),
    };
    flushTrash([item, { ...item, undoId: 'u2' }]);
    await settle();
    const link = el().querySelector<HTMLAnchorElement>('[data-testid="more-trash"]');
    expect(link?.getAttribute('href')).toBe('/more/trash');
    expect(link?.textContent).toContain('Lixeira');
    // The pill is seen, the words are read (an aria-label on a plain span is ignored).
    const count = el().querySelector('[data-testid="trash-count"]');
    expect(count?.textContent?.trim()).toBe('2');
    expect(count?.getAttribute('aria-hidden')).toBe('true');
    expect(count?.hasAttribute('aria-label')).toBe(false);
    const label = el().querySelector('[data-testid="trash-count-label"]');
    expect(label?.textContent?.trim()).toBe('2 itens na lixeira');
    expect(label?.className).toContain('sr-only');
    expect(el().querySelector('[data-testid="more-settings"]')).toBeNull();
  });

  it('an admin also gets Configurações da festa', async () => {
    useDeviceLanguage('pt-BR');
    await renderAdmin();
    const link = el().querySelector<HTMLAnchorElement>('[data-testid="more-settings"]');
    expect(link?.getAttribute('href')).toBe('/more/settings');
    expect(link?.textContent).toContain('Configurações da festa');
  });
});

describe('More · this device', () => {
  it('a user sees only the header and this device', async () => {
    useDeviceLanguage('pt-BR');
    signIn('user');
    fixture = TestBed.createComponent(More);
    fixture.detectChanges();
    await settle();
    flushTrash();
    vi.advanceTimersByTime(REQUESTS_POLL_MS * 2);
    backend.expectNone(() => true);
    expect(el().querySelector('[data-testid="who"]')?.textContent).toContain('Guest A · Usuário');
    expect(text()).not.toContain('Pedidos de acesso');
    expect(text()).not.toContain('Aparelhos');
    expect(text()).not.toContain('Atividade');
    expect(text()).not.toContain('Dados');
    expect(text()).toContain('Procurar atualização');
    expect(text()).toContain('Sair deste aparelho');
  });

  it.each<[UpdateCheck, string]>([
    ['latest', 'You already have the latest version.'],
    ['found', 'New version found.'],
    ['failed', 'Could not check right now.'],
    ['off', 'Updates only work in the published app.'],
  ])('says what the update check found: %s', async (result, message) => {
    useDeviceLanguage('en-US');
    const check = vi.spyOn(TestBed.inject(AppUpdate), 'check').mockResolvedValue(result);
    signIn('user');
    fixture = TestBed.createComponent(More);
    fixture.detectChanges();
    flushTrash();
    const region = el().querySelector('[data-testid="update-result"]');
    expect(region?.className).toContain('empty:sr-only');
    const trigger = button('Check for updates');
    trigger.focus();
    trigger.click();
    trigger.click();
    fixture.detectChanges();
    // Busy: it keeps the focus (aria-disabled), and the second tap is ignored.
    expect(trigger.getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(trigger);
    await settle();
    expect(check).toHaveBeenCalledOnce();
    // Same node as before: the region changed, it did not appear.
    expect(el().querySelector('[data-testid="update-result"]')).toBe(region);
    expect(region?.textContent).toContain(message);
  });

  it('signs out after a confirmation', async () => {
    useDeviceLanguage('en-US');
    signIn('user');
    fixture = TestBed.createComponent(More);
    fixture.detectChanges();
    flushTrash();
    button('Sign out of this device').click();
    fixture.detectChanges();
    expect(TestBed.inject(Identity).signedIn()).toBe(true);
    const confirm = el().querySelector<HTMLElement>('app-confirm-row');
    expect(confirm?.textContent).toContain('To come back you will have to ask for access again.');
    button('Sign out of this device', confirm ?? undefined).click();
    expect(TestBed.inject(Identity).signedIn()).toBe(false);
    expect(navigate).toHaveBeenCalledWith('/access');
  });
});
