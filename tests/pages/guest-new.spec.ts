import { TestBed } from '@angular/core/testing';

import { GuestsState } from '@core/guests-state';
import { MutationQueue } from '@core/mutation-queue';
import { GuestNew } from '@pages/guests/guest-new';

import { textOf } from '../helpers/dom';
import { seedGuests } from '../helpers/guests';
import { useDeviceLanguage } from '../helpers/language';
import { until, useFakeIndexedDb } from '../helpers/sync';

async function render(language = 'pt-BR') {
  useDeviceLanguage(language);
  const fixture = TestBed.createComponent(GuestNew);
  const created: string[] = [];
  let cancelled = 0;
  fixture.componentInstance.created.subscribe(id => created.push(id));
  fixture.componentInstance.cancelled.subscribe(() => cancelled++);
  fixture.detectChanges();
  await fixture.whenStable();
  const el = fixture.nativeElement as HTMLElement;
  const submit = async (name: string, ageGroup = 'adult') => {
    const input = el.querySelector<HTMLInputElement>('input');
    const select = el.querySelector<HTMLSelectElement>('select');
    if (!input || !select) {
      throw new Error('No fields');
    }
    input.value = name;
    select.value = ageGroup;
    el.querySelector<HTMLButtonElement>('button[type="submit"]')?.click();
    fixture.detectChanges();
    await fixture.whenStable();
  };
  return { fixture, el, created, submit, cancelled: () => cancelled };
}

describe('GuestNew', () => {
  useFakeIndexedDb();

  beforeEach(async () => {
    await seedGuests();
  });

  it('creates a pending guest with a client id, at the end of the list', async () => {
    const { created, submit } = await render();
    await submit(' Guest H ', 'infant');
    await until(() => created.length > 0);
    const [op] = TestBed.inject(MutationQueue)
      .ops()
      .map(entry => entry.op);
    expect(op.action).toBe('put');
    expect(op.docId).toBe(created[0]);
    expect(op.docId).toMatch(/^[0-9a-f-]{36}$/);
    expect(op.fields).toEqual({ order: 9, name: 'Guest H', ageGroup: 'infant', rsvp: 'pending', affinityLevels: [] });
    expect(TestBed.inject(GuestsState).get(created[0])?.name).toBe('Guest H');
  });

  it('refuses a blank name with the shared message', async () => {
    const { el, created, submit } = await render('en-US');
    await submit('   ');
    const input = el.querySelector('input');
    expect(textOf(document.getElementById(input?.getAttribute('aria-describedby') ?? ''))).toBe(
      'Missing or invalid value: Name'
    );
    expect(el.querySelector('[role="alert"]')).toBeNull();
    expect(input?.getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(input);
    expect(created).toEqual([]);
    expect(TestBed.inject(MutationQueue).ops()).toEqual([]);
  });

  it('marks the name as required and explains the mark once', async () => {
    const { el } = await render('en-US');
    expect(el.querySelector('input')?.getAttribute('aria-invalid')).toBe('false');
    expect(el.querySelector('input')?.getAttribute('autocapitalize')).toBe('words');
    expect(textOf(el.querySelector('label'))).toBe('Name *');
    expect(el.querySelector('label [aria-hidden="true"]')?.textContent).toBe('*');
    expect(textOf(el.querySelector('[data-testid="required-note"]'))).toBe('Fields marked * are required.');
  });

  it('is a named group and can be cancelled', async () => {
    const { el, cancelled } = await render('en-US');
    const host = el;
    expect(textOf(document.getElementById(host.getAttribute('aria-labelledby') ?? ''))).toBe('New guest');
    [...el.querySelectorAll<HTMLButtonElement>('button')].find(b => textOf(b) === 'Cancel')?.click();
    expect(cancelled()).toBe(1);
  });
});
