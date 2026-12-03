import { TestBed } from '@angular/core/testing';

import { EventState } from '@core/event-state';
import { Identity } from '@core/identity';
import { Settings } from '@pages/settings/settings';

import { textOf } from '../helpers/dom';
import { partyEvent, seedGuests } from '../helpers/guests';
import { GRANTED, setUpHttp } from '../helpers/http';
import { useDeviceLanguage } from '../helpers/language';
import { eventDoc, useFakeIndexedDb } from '../helpers/sync';

import type { ComponentFixture } from '@angular/core/testing';
import type { EventDoc } from '@shared/models';
import type { MockInstance } from 'vitest';

useFakeIndexedDb();

let fixture: ComponentFixture<Settings>;
let patch: MockInstance<EventState['patch']>;
let put: MockInstance<EventState['put']>;

const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
const byTestId = <T extends HTMLElement = HTMLElement>(id: string): T | null =>
  el().querySelector<T>(`[data-testid="${id}"]`);

async function render(
  event: EventDoc | null = partyEvent(),
  role: 'admin' | 'user' = 'admin',
  language = 'pt-BR'
): Promise<void> {
  useDeviceLanguage(language);
  TestBed.inject(Identity).signIn({ ...GRANTED, role });
  await seedGuests([], event);
  patch = vi.spyOn(TestBed.inject(EventState), 'patch').mockResolvedValue();
  put = vi.spyOn(TestBed.inject(EventState), 'put').mockResolvedValue();
  fixture = TestBed.createComponent(Settings);
  fixture.detectChanges();
  await fixture.whenStable();
}

async function type(id: string, value: string): Promise<void> {
  const input = byTestId<HTMLInputElement>(id);
  if (!input) {
    throw new Error(`No field ${id}`);
  }
  input.value = value;
  input.dispatchEvent(new Event('input'));
  fixture.detectChanges();
  await fixture.whenStable();
}

async function save(): Promise<void> {
  byTestId<HTMLButtonElement>('settings-save')?.click();
  await fixture.whenStable();
  fixture.detectChanges();
}

const radio = (label: string): HTMLButtonElement => {
  const found = [...el().querySelectorAll<HTMLButtonElement>('[role="radio"]')].find(r => textOf(r) === label);
  if (!found) {
    throw new Error(`No option ${label}`);
  }
  return found;
};

beforeEach(() => setUpHttp());

describe('Settings', () => {
  it('shows the event as it is, in Portuguese, without level names', async () => {
    await render(partyEvent());
    expect(textOf(el())).toContain('Configurações da festa');
    expect(byTestId<HTMLInputElement>('settings-name')?.value).toBe('Festa de 1 ano');
    expect(byTestId<HTMLInputElement>('settings-capacity')?.value).toBe('10');
    expect(byTestId<HTMLInputElement>('settings-capacity-confirmed')?.checked).toBe(false);
    expect(radio('Confirmados e pendentes').getAttribute('aria-checked')).toBe('true');
    expect(radio('Lugar marcado').getAttribute('aria-checked')).toBe('true');
    expect(textOf(el())).not.toContain('Família');
  });

  it('in English', async () => {
    await render(partyEvent(), 'admin', 'en-US');
    expect(textOf(el())).toContain('Party settings');
    expect(textOf(el())).toContain('Spending ceiling (€)');
  });

  it('keeps the press fade of Save under reduced motion (opacity only, no movement)', async () => {
    await render(partyEvent(), 'admin', 'en-US');
    const save = byTestId<HTMLButtonElement>('settings-save');
    expect(save?.className).toContain('transition-opacity');
    expect(save?.className).not.toContain('motion-reduce:transition-none');
  });

  it('sends only the changed fields, the ceiling read with a comma', async () => {
    await render();
    // The status region is in the page (and the accessibility tree) before its text: only visually hidden while empty.
    const status = byTestId('settings-status');
    expect(status?.getAttribute('role')).toBe('status');
    expect(status?.className).toContain('empty:sr-only');
    expect(status?.className).not.toContain('empty:hidden');
    await type('settings-name', '  Festa A ');
    await type('settings-budget', '5500,50');
    await save();
    expect(patch).toHaveBeenCalledExactlyOnceWith({ name: 'Festa A', plannedBudget: 5500.5 });
    expect(byTestId('settings-status')?.textContent).toContain('Salvo.');
    expect(byTestId('settings-status')).toBe(status);
  });

  it('clears an optional field with null', async () => {
    await render(eventDoc({ date: '2027-01-10', venueNote: 'Espaço A', plannedBudget: 5000 }));
    await type('settings-date', '');
    await type('settings-venue', '');
    await type('settings-budget', '');
    await save();
    expect(patch).toHaveBeenCalledExactlyOnceWith({ date: null, venueNote: null, plannedBudget: null });
  });

  it('changes the basis, the layout and the checkboxes; rows hide what only separate tables use', async () => {
    await render();
    radio('Só confirmados').click();
    byTestId<HTMLInputElement>('settings-capacity-confirmed')?.click();
    fixture.detectChanges();
    expect(byTestId('settings-wildcard')).not.toBeNull();
    radio('Lugar livre').click();
    fixture.detectChanges();
    expect(byTestId('settings-wildcard')).toBeNull();
    expect(byTestId('settings-max-tables')).toBeNull();
    expect(byTestId('settings-capacity')).toBeNull();
    expect(byTestId('settings-infant-seat')).toBeNull();
    await save();
    expect(patch).toHaveBeenCalledExactlyOnceWith({
      headcountBasis: 'confirmedOnly',
      tableLayout: 'rows',
      tableCapacityConfirmed: true,
    });
  });

  it('sets the wildcard mode and the maximum tables', async () => {
    await render();
    const select = byTestId<HTMLSelectElement>('settings-wildcard');
    if (!select) {
      throw new Error('No select');
    }
    select.value = 'fill-only';
    select.dispatchEvent(new Event('input'));
    select.dispatchEvent(new Event('change'));
    await type('settings-max-tables', '8');
    await save();
    expect(patch).toHaveBeenCalledExactlyOnceWith({ wildcardMode: 'fill-only', maxTables: 8 });
  });

  it('refuses what the API would refuse, marks the fields and sends nothing', async () => {
    await render();
    await type('settings-name', '   ');
    await type('settings-budget', '5.500,00');
    await type('settings-capacity', '0');
    await save();
    expect(patch).not.toHaveBeenCalled();
    // The first refused field, not Save at the foot of the page.
    expect(document.activeElement).toBe(byTestId('settings-name'));
    expect(textOf(el())).toContain('Informe o nome, com até 100 caracteres.');
    expect(textOf(el())).toContain('Use só números, como 5500 ou 5500,50.');
    expect(textOf(el())).toContain('Um número inteiro de 1 a 200.');
    expect(byTestId('settings-capacity')?.getAttribute('aria-invalid')).toBe('true');
    expect(byTestId('settings-capacity')?.getAttribute('aria-describedby')).toBe('settings-capacity-error');
    // The hint is read before the error.
    expect(byTestId('settings-budget')?.getAttribute('aria-describedby')).toBe(
      'settings-budget-hint settings-budget-error'
    );
    expect(byTestId('settings-date')?.getAttribute('aria-invalid')).toBe('false');
    expect(byTestId('settings-status')?.textContent).toContain('Corrija os campos marcados antes de salvar.');
  });

  it('marks the name as required, explains the mark and starts every field valid', async () => {
    await render(partyEvent(), 'admin', 'en-US');
    expect(textOf(byTestId('required-note'))).toBe('Fields marked * are required.');
    expect(byTestId('settings-name')?.closest('label')?.querySelector('[aria-hidden="true"]')?.textContent).toBe('*');
    expect(byTestId('settings-name')?.getAttribute('aria-invalid')).toBe('false');
    expect(byTestId('settings-venue')?.getAttribute('aria-describedby')).toBe('settings-venue-hint');
    expect(byTestId('settings-venue')?.className).toContain('field-sizing-content');
    expect(byTestId('settings-venue')?.getAttribute('rows')).toBe('2');
    expect(byTestId('settings-capacity-confirmed')?.className).toContain('accent-ink');
  });

  it('says when nothing changed', async () => {
    await render();
    await save();
    expect(patch).not.toHaveBeenCalled();
    expect(byTestId('settings-status')?.textContent).toContain('Nada mudou.');
  });

  it('creates the event with the defaults when the server has none yet', async () => {
    await render(null);
    await type('settings-name', 'Festa A');
    await save();
    expect(put).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        name: 'Festa A',
        affinityLabels: [],
        defaultTableCapacity: 10,
        tableLayout: 'separate',
      })
    );
  });

  it('a user device sees only that it is admin only', async () => {
    await render(partyEvent(), 'user');
    expect(byTestId('not-admin')?.textContent).toContain('Só um administrador pode mudar as configurações.');
    expect(byTestId('settings-form')).toBeNull();
  });
});
