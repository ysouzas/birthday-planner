import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';

import { POLL_MIN_MS } from '@core/access-flow';
import { ANNOUNCE_DELAY_MS, Announcer } from '@core/announcer';
import { ACCESS_REQUEST_KEY, Identity, IDENTITY_KEY } from '@core/identity';
import { sha256Hex } from '@core/request-secret';
import { Access } from '@pages/access/access';

import { useDeviceLanguage } from '../helpers/language';
import { apiError, GRANTED, setUpHttp } from '../helpers/http';

import type { ComponentFixture } from '@angular/core/testing';
import type { HttpTestingController, TestRequest } from '@angular/common/http/testing';
import type { AccessRequestInput } from '@shared/auth';
import type { PendingRequest } from '@core/identity';
import type { MockInstance } from 'vitest';

const BOOTSTRAP = '/api/auth/bootstrap';
const REQUESTS = '/api/auth/requests';
const STATUS = '/api/auth/requests/status';
const inFuture = (): string => new Date(Date.now() + 15 * 60_000).toISOString();

let backend: HttpTestingController;
let fixture: ComponentFixture<Access>;
let navigate: MockInstance<Router['navigateByUrl']>;
/** Captured before the fake timers: a real macrotask lets crypto.subtle and fetch-free answers settle. */
const realSetTimeout = globalThis.setTimeout;

/** Lets real async work (crypto.subtle, signal forms submit) finish; timers stay fake. */
async function until<T>(check: () => T): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return check();
    } catch (e) {
      if (i > 200) {
        throw e;
      }
      await new Promise(resolve => realSetTimeout(resolve, 0));
      fixture.detectChanges();
    }
  }
}

const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
const text = (): string => el().textContent ?? '';
const query = <T extends Element>(selector: string): T => {
  const found = el().querySelector<T>(selector);
  if (!found) {
    throw new Error(`No ${selector}`);
  }
  return found;
};
const button = (label: string): HTMLButtonElement => {
  const found = [...el().querySelectorAll('button')].find(b => b.textContent?.trim() === label);
  if (!found) {
    throw new Error(`No button "${label}"`);
  }
  return found;
};

function type(selector: string, value: string): void {
  const input = query<HTMLInputElement>(selector);
  input.value = value;
  input.dispatchEvent(new Event('input'));
  fixture.detectChanges();
}

function submitForm(): void {
  query<HTMLFormElement>('form').dispatchEvent(new Event('submit', { cancelable: true }));
}

async function render(bootstrapOpen = false): Promise<void> {
  fixture = TestBed.createComponent(Access);
  fixture.detectChanges();
  backend.expectOne(BOOTSTRAP).flush({ open: bootstrapOpen });
  for (let i = 0; i < 3; i++) {
    await new Promise(resolve => realSetTimeout(resolve, 0));
    fixture.detectChanges();
  }
}

async function flushStatus(body: object): Promise<TestRequest> {
  const req = await until(() => backend.expectOne(STATUS));
  req.flush(body);
  return req;
}

/** Fills the form and asks for access; answers with code ABCDEFGH. */
async function askForAccess(): Promise<AccessRequestInput> {
  type('#access-name', '  Guest   A ');
  type('#access-device', 'iPhone');
  submitForm();
  const req = await until(() => backend.expectOne(REQUESTS));
  req.flush({ requestId: 'r1', code: 'ABCDEFGH', expiresAt: inFuture() });
  await until(() => query('[data-testid="access-code"]'));
  return req.request.body as AccessRequestInput;
}

function setHidden(hidden: boolean): void {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(hidden ? 'hidden' : 'visible');
  document.dispatchEvent(new Event('visibilitychange'));
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  useDeviceLanguage('en-US');
  backend = setUpHttp();
  navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
});

afterEach(() => {
  backend.verify();
  vi.useRealTimers();
});

describe('Access · asking for access', () => {
  it('sends only the SHA-256 of a fresh secret, shows the code, polls and signs in when approved', async () => {
    await render();
    const body = await askForAccess();

    expect(body.name).toBe('Guest A');
    expect(body.deviceLabel).toBe('iPhone');
    expect(body.requestSecretHash).toMatch(/^[0-9a-f]{64}$/);
    expect(query('[data-testid="access-code"]').textContent).toBe('ABCD-EFGH');
    expect(query('[data-testid="request-id"]').textContent).toBe('r1');
    expect(query('[role="status"]').textContent).toContain('Waiting for approval');

    vi.advanceTimersByTime(POLL_MIN_MS);
    const first = await flushStatus({ status: 'pending' });
    const secret = (first.request.body as { requestSecret: string }).requestSecret;
    expect(await sha256Hex(secret)).toBe(body.requestSecretHash);
    expect(JSON.stringify(body)).not.toContain(secret);

    vi.advanceTimersByTime(POLL_MIN_MS);
    await flushStatus({ status: 'approved', granted: GRANTED });

    await until(() => expect(navigate).toHaveBeenCalledWith('/'));
    expect(TestBed.inject(Identity).token()).toBe(GRANTED.token);
    expect(JSON.parse(localStorage.getItem(IDENTITY_KEY) ?? 'null')).toEqual(GRANTED);
    expect(localStorage.getItem(ACCESS_REQUEST_KEY)).toBeNull();
  });

  it('shows the reason when rejected and offers to ask again', async () => {
    await render();
    await askForAccess();
    vi.advanceTimersByTime(POLL_MIN_MS);
    await flushStatus({ status: 'rejected' });

    await until(() => expect(text()).toContain('Request declined'));
    // The reason is read out by the shared announcer (the view appears whole, its focus reads the title).
    const announcer = TestBed.inject(Announcer);
    vi.advanceTimersByTime(ANNOUNCE_DELAY_MS);
    expect(announcer.message()).toBe('Whoever runs the app declined this request. Check with them and ask again.');
    expect(localStorage.getItem(ACCESS_REQUEST_KEY)).toBeNull();
    button('Ask again').click();
    fixture.detectChanges();
    expect(text()).toContain('Ask for access');
    expect(query<HTMLInputElement>('#access-name').value).toContain('Guest');
    vi.advanceTimersByTime(60_000);
    backend.expectNone(STATUS);
  });

  it('cancels the request and goes back to the form', async () => {
    await render();
    await askForAccess();
    button('Cancel request').click();
    fixture.detectChanges();
    expect(text()).toContain('Ask for access');
    expect(localStorage.getItem(ACCESS_REQUEST_KEY)).toBeNull();
    vi.advanceTimersByTime(60_000);
    backend.expectNone(STATUS);
  });

  it('checks the fields before calling the API and links the errors to them', async () => {
    await render();
    type('#access-name', '   ');
    submitForm();
    await until(() => query('#access-name-error'));
    expect(query('#access-name-error').textContent).toContain('Enter your name');
    expect(query('#access-name').getAttribute('aria-describedby')).toBe('access-name-error');
    expect(query('#access-name').getAttribute('aria-invalid')).toBe('true');
    await until(() => expect(document.activeElement).toBe(query('#access-name')));
    backend.expectNone(REQUESTS);
  });

  it('marks the required fields, starts them valid and reads a field error out after leaving it', async () => {
    await render();
    expect(query('[data-testid="required-note"]').textContent).toContain('Fields marked * are required.');
    expect(query('label[for="access-name"] [aria-hidden="true"]').textContent).toBe('*');
    expect(query('#access-name').getAttribute('aria-invalid')).toBe('false');
    const announcer = TestBed.inject(Announcer);

    type('#access-name', '  ');
    query('#access-name').dispatchEvent(new Event('blur'));
    fixture.detectChanges();
    expect(query('#access-name').getAttribute('aria-invalid')).toBe('true');
    expect(announcer.message()).toBe('');
    vi.advanceTimersByTime(ANNOUNCE_DELAY_MS);
    expect(announcer.message()).toBe('Your name: Enter your name');
    expect(el().querySelector('[role="alert"]')).toBeNull();

    type('#access-name', 'Guest A');
    query('#access-name').dispatchEvent(new Event('blur'));
    expect(announcer.message()).toBe('');
  });

  it('keeps the form clear of the side safe areas in landscape', async () => {
    await render();
    const frame = query('main').className;
    expect(frame).toContain('pl-[max(env(safe-area-inset-left),1.5rem)]');
    expect(frame).toContain('pr-[max(env(safe-area-inset-right),1.5rem)]');
  });

  it('gives the device name an identifier keyboard whose return key sends the request', async () => {
    await render();
    const device = query('#access-device');
    expect(device.getAttribute('enterkeyhint')).toBe('send');
    expect(device.getAttribute('autocapitalize')).toBe('none');
    expect(device.getAttribute('autocorrect')).toBe('off');
    expect(device.getAttribute('spellcheck')).toBe('false');
  });

  it('focuses the device name when only it is missing', async () => {
    await render();
    type('#access-name', 'Guest A');
    type('#access-device', ' ');
    submitForm();
    await until(() => expect(document.activeElement).toBe(query('#access-device')));
    backend.expectNone(REQUESTS);
  });

  it('shows a translated API error', async () => {
    await render();
    type('#access-name', 'Guest A');
    submitForm();
    (await until(() => backend.expectOne(REQUESTS))).flush(...apiError(429, 'rate-limited'));
    await until(() => query('[role="alert"]'));
    expect(query('[role="alert"]').textContent).toContain('Too many attempts');
  });
});

describe('Access · iPhone tip', () => {
  const IPHONE =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1';

  it('asks iPhone users to install first, until they close the tip', async () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(IPHONE);
    await render();
    expect(text()).toContain('Add to Home Screen');
    query<HTMLButtonElement>('button[aria-label="Close tip"]').click();
    fixture.detectChanges();
    expect(text()).not.toContain('Add to Home Screen');
  });

  it('does not show it elsewhere', async () => {
    await render();
    expect(text()).not.toContain('Add to Home Screen');
  });
});

describe('Access · waiting', () => {
  const pending: PendingRequest = {
    requestId: 'r1',
    code: 'ABCDEFGH',
    expiresAt: '',
    requestSecret: 'secret',
    name: 'Guest A',
    deviceLabel: 'iPhone',
  };

  it('keeps waiting on the same code after a reload', async () => {
    localStorage.setItem(ACCESS_REQUEST_KEY, JSON.stringify({ ...pending, expiresAt: inFuture() }));
    await render();
    expect(query('[data-testid="access-code"]').textContent).toBe('ABCD-EFGH');
    vi.advanceTimersByTime(0);
    const req = await flushStatus({ status: 'pending' });
    expect(req.request.body).toEqual({ requestSecret: 'secret' });
  });

  it('pauses polling while the tab is hidden and checks at once when it is back', async () => {
    localStorage.setItem(ACCESS_REQUEST_KEY, JSON.stringify({ ...pending, expiresAt: inFuture() }));
    await render();
    vi.advanceTimersByTime(0);
    await flushStatus({ status: 'pending' });

    setHidden(true);
    vi.advanceTimersByTime(60_000);
    backend.expectNone(STATUS);

    setHidden(false);
    vi.advanceTimersByTime(0);
    await flushStatus({ status: 'pending' });
  });

  it('backs off after failed calls and says it keeps trying', async () => {
    localStorage.setItem(ACCESS_REQUEST_KEY, JSON.stringify({ ...pending, expiresAt: inFuture() }));
    await render();
    vi.advanceTimersByTime(0);
    (await until(() => backend.expectOne(STATUS))).flush(null, { status: 0, statusText: 'Unknown Error' });
    await until(() => expect(text()).toContain('Trying again'));

    vi.advanceTimersByTime(POLL_MIN_MS);
    backend.expectNone(STATUS); // doubled to 6 s
    vi.advanceTimersByTime(POLL_MIN_MS);
    await flushStatus({ status: 'pending' });
  });

  it('ends an expired request without calling the API', async () => {
    localStorage.setItem(ACCESS_REQUEST_KEY, JSON.stringify({ ...pending, expiresAt: '2000-01-01T00:00:00Z' }));
    await render();
    vi.advanceTimersByTime(0);
    await until(() => expect(text()).toContain('The code expired'));
    backend.expectNone(STATUS);
  });
});

describe('Access · first admin', () => {
  it('hides "I am the administrator" while there is an admin', async () => {
    await render(false);
    expect(() => button('I am the administrator')).toThrow();
  });

  it('signs in as admin with the key, which is never stored', async () => {
    await render(true);
    button('I am the administrator').click();
    fixture.detectChanges();
    const key = query<HTMLInputElement>('#access-admin-key');
    // The device name is no longer the last field: its return key moves on to the key.
    expect(query('#access-device').getAttribute('enterkeyhint')).toBe('next');
    expect(key.type).toBe('password');
    expect(key.getAttribute('autocomplete')).toBe('off');

    type('#access-name', 'Owner');
    type('#access-device', 'Mac');
    type('#access-admin-key', 'the-admin-key-0123456789abcdefghij');
    submitForm();
    const req = await until(() => backend.expectOne(BOOTSTRAP));
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({
      name: 'Owner',
      deviceLabel: 'Mac',
      adminKey: 'the-admin-key-0123456789abcdefghij',
    });
    req.flush({ ...GRANTED, name: 'Owner', role: 'admin' });

    await until(() => expect(navigate).toHaveBeenCalledWith('/'));
    expect(TestBed.inject(Identity).isAdmin()).toBe(true);
    expect(Object.values(localStorage).join()).not.toContain('the-admin-key');
  });

  it('shows a wrong key under the key field and clears it', async () => {
    await render(true);
    button('I am the administrator').click();
    fixture.detectChanges();
    type('#access-name', 'Owner');
    type('#access-admin-key', 'wrong');
    submitForm();
    (await until(() => backend.expectOne(BOOTSTRAP))).flush(...apiError(403, 'invalid-admin-key'));

    await until(() => query('#access-admin-key-error'));
    expect(query('#access-admin-key-error').textContent).toContain('Wrong administrator key');
    expect(query<HTMLInputElement>('#access-admin-key').value).toBe('');
  });
});
