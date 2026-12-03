import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { GuestsState } from '@core/guests-state';
import { MutationQueue } from '@core/mutation-queue';
import { Toasts } from '@core/toasts';
import { GuestDetail } from '@pages/guests/guest-detail';
import { GuestPanel } from '@pages/guests/guest-panel';

import { textOf } from '../helpers/dom';
import { guestList, seedGuests } from '../helpers/guests';
import { useDeviceLanguage } from '../helpers/language';
import { until, useFakeIndexedDb } from '../helpers/sync';

import type { Guest } from '@shared/models';

@Component({
  imports: [GuestPanel],
  template: '<app-guest-panel [guestId]="id()" />',
})
class Host {
  readonly id = signal('a');
}

async function renderPanel(id: string, language = 'pt-BR') {
  useDeviceLanguage(language);
  const fixture = TestBed.createComponent(Host);
  fixture.componentInstance.id.set(id);
  fixture.detectChanges();
  await fixture.whenStable();
  const el = fixture.nativeElement as HTMLElement;
  const refresh = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
  };
  return { fixture, el, refresh };
}

const radio = (el: HTMLElement, value: string): HTMLInputElement => {
  const input = el.querySelector<HTMLInputElement>(`[data-testid="rsvp"] input[value="${value}"]`);
  if (!input) {
    throw new Error(`No radio ${value}`);
  }
  return input;
};

const queuedFields = () =>
  TestBed.inject(MutationQueue)
    .ops()
    .map(({ op }) => ({ docId: op.docId, fields: op.fields }));

const deleteButton = (el: HTMLElement) =>
  [...el.querySelectorAll<HTMLButtonElement>('button')].find(
    b => textOf(b) === 'Excluir convidado'
  ) as HTMLButtonElement;

describe('GuestPanel', () => {
  useFakeIndexedDb();

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    await seedGuests();
  });

  it('shows the guest, the effective status and the facts', async () => {
    const { el } = await renderPanel('a');
    expect(textOf(el.querySelector('h2'))).toBe('Guest A');
    expect(textOf(el.querySelector('[data-testid="panel-status"]'))).toBe('Confirmado');
    const facts = textOf(el.querySelector('[data-testid="facts"]'));
    expect(facts).toContain('Filhos Child C');
    expect(facts).toContain('Mesa Automática (veja em Mesas)');
    expect(el.querySelector('app-guest-form')).not.toBeNull();
  });

  it('the RSVP quick action enqueues a one-field patch and shows at once', async () => {
    const { el, refresh } = await renderPanel('g');
    expect(radio(el, 'pending').checked).toBe(true);
    const confirm = radio(el, 'confirmed');
    confirm.click();
    await until(() => TestBed.inject(MutationQueue).ops().length > 0);
    await refresh();
    expect(queuedFields()).toEqual([{ docId: 'g', fields: { rsvp: 'confirmed' } }]);
    expect(textOf(el.querySelector('[data-testid="panel-status"]'))).toBe('Confirmado');
    expect(textOf(el.querySelector('[data-testid="pending"]'))).toContain('aguardando envio');
  });

  it('labels the quick actions with verbs, in a named group', async () => {
    const { el } = await renderPanel('g', 'en-US');
    const group = el.querySelector('[data-testid="rsvp"]');
    expect(textOf(group?.querySelector('legend'))).toBe('RSVP');
    expect([...(group?.querySelectorAll('label') ?? [])].map(textOf)).toEqual(['Confirm', 'Pending', 'Not coming']);
  });

  it('explains why a child counts as declined when the parents decline', async () => {
    const { el } = await renderPanel('f');
    expect(textOf(el.querySelector('[data-testid="panel-status"]'))).toBe('Não vai');
    expect(radio(el, 'confirmed').checked).toBe(true);
    expect(textOf(el.querySelector('[data-testid="rsvp-note"]'))).toBe('Os pais não vão, então conta como não vai.');
  });

  it('links a valid phone with tel: only', async () => {
    const { el } = await renderPanel('b');
    const link = el.querySelector<HTMLAnchorElement>('[data-testid="phone-link"]');
    expect(link?.getAttribute('href')).toBe('tel:+12025550100');
    expect(textOf(link)).toBe('Ligar para +1 202 555 0100');
  });

  it('shows a phone that does not look like one as plain text', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const odd: Guest[] = guestList().map(g => (g.id === 'b' ? { ...g, phone: 'javascript:alert(1)' } : g));
    await seedGuests(odd);
    const { el } = await renderPanel('b');
    expect(el.querySelector('[data-testid="phone-link"]')).toBeNull();
    expect(el.querySelector<HTMLInputElement>('input[type="tel"]')?.value).toBe('javascript:alert(1)');
  });

  it('deletes only after the confirmation, as one delete op', async () => {
    const { el, refresh } = await renderPanel('a');
    deleteButton(el).click();
    await refresh();
    const confirm = el.querySelector('app-confirm-row');
    expect(textOf(confirm?.querySelector('p'))).toContain('Excluir Guest A? Fica na lixeira por 7 dias');
    expect(TestBed.inject(MutationQueue).ops()).toEqual([]);
    [...(confirm?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find(b => textOf(b) === 'Excluir')?.click();
    await until(() => TestBed.inject(MutationQueue).ops().length > 0);
    await refresh();
    expect(
      TestBed.inject(MutationQueue)
        .ops()
        .map(({ op }) => [op.docId, op.action])
    ).toEqual([['a', 'delete']]);
    expect(textOf(el.querySelector('[data-testid="not-found"]'))).toContain('Convidado não encontrado');
  });

  it('cancelling the delete writes nothing and gives the focus back', async () => {
    const { el, refresh } = await renderPanel('a');
    const button = deleteButton(el);
    button.click();
    await refresh();
    [...el.querySelectorAll<HTMLButtonElement>('app-confirm-row button')].find(b => textOf(b) === 'Cancelar')?.click();
    await refresh();
    expect(el.querySelector('app-confirm-row')).toBeNull();
    expect(document.activeElement).toBe(button);
    expect(TestBed.inject(MutationQueue).ops()).toEqual([]);
  });

  it('shows the host pill for a host', async () => {
    await TestBed.inject(GuestsState).setHost('g', true);
    const { el } = await renderPanel('g');
    expect(textOf(el.querySelector('[data-testid="host-pill"]'))).toBe('Dono da festa');
  });

  it('says when the guest is gone', async () => {
    const { el } = await renderPanel('nobody');
    expect(textOf(el.querySelector('[data-testid="not-found"]'))).toContain('Convidado não encontrado');
  });
});

describe('GuestDetail', () => {
  useFakeIndexedDb();

  it('opens one guest on its own screen with a way back', async () => {
    useDeviceLanguage('pt-BR');
    TestBed.configureTestingModule({
      providers: [provideRouter([{ path: 'guests/:id', component: GuestDetail }])],
    });
    await seedGuests();
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/guests/c');
    harness.detectChanges();
    const el = harness.fixture.nativeElement as HTMLElement;
    expect(textOf(el.querySelector('h1'))).toBe('Child C');
    const back = el.querySelector('a[href="/guests"]');
    expect(back?.getAttribute('aria-label')).toBe('Voltar para Convidados');
  });

  it('goes back to the list after a delete and offers Undo', async () => {
    useDeviceLanguage('pt-BR');
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'guests/:id', component: GuestDetail },
          { path: 'guests', children: [] },
        ]),
      ],
    });
    await seedGuests();
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/guests/g');
    harness.detectChanges();
    const el = harness.fixture.nativeElement as HTMLElement;
    deleteButton(el).click();
    harness.detectChanges();
    [...el.querySelectorAll<HTMLButtonElement>('app-confirm-row button')].find(b => textOf(b) === 'Excluir')?.click();
    await until(() => TestBed.inject(Router).url === '/guests' && TestBed.inject(GuestsState).get('g') === undefined);
    const [toast] = TestBed.inject(Toasts).toasts();
    expect(toast?.message).toBe('Guest G foi para a lixeira');
    expect(toast?.action?.label).toBe('Desfazer');
  });
});
