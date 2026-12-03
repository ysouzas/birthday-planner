import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';

import { Announcer } from '@core/announcer';
import { EventState } from '@core/event-state';
import { GroupsState } from '@core/groups-state';
import { GuestsState } from '@core/guests-state';
import { Identity } from '@core/identity';
import { TablesState } from '@core/tables-state';
import { Tables } from '@pages/tables/tables';

import { useDeviceLanguage } from '../helpers/language';
import { smallParty } from '../helpers/seating';
import { guest } from '../helpers/sync';

import type { ComponentFixture } from '@angular/core/testing';
import type { AffinityGroup, EventDoc, Guest, PartyTable } from '@shared/models';

function setup(party = smallParty(), event: EventDoc | null = party.event) {
  const guests = signal<readonly Guest[]>(party.guests);
  const guestsState = {
    guests,
    get: (id: string) => guests().find(g => g.id === id),
    patch: vi.fn(async () => undefined),
  };
  const tablesState = { tables: signal<readonly PartyTable[]>(party.tables), put: vi.fn(async () => 'new-table') };
  const groupsState = { groups: signal<readonly AffinityGroup[]>(party.groups) };
  const eventState = { event: signal(event), patch: vi.fn(async () => undefined) };
  const identity = { isAdmin: signal(true) };
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      { provide: GuestsState, useValue: guestsState },
      { provide: GroupsState, useValue: groupsState },
      { provide: TablesState, useValue: tablesState },
      { provide: EventState, useValue: eventState },
      { provide: Identity, useValue: identity },
    ],
  });
  return { guestsState, tablesState, eventState, identity };
}

function render(language: string): { fixture: ComponentFixture<Tables>; el: HTMLElement } {
  useDeviceLanguage(language);
  const fixture = TestBed.createComponent(Tables);
  fixture.detectChanges();
  return { fixture, el: fixture.nativeElement as HTMLElement };
}

const q = <E extends Element = HTMLElement>(el: Element, selector: string): E => {
  const found = el.querySelector<E>(selector);
  if (!found) {
    throw new Error(`Missing ${selector}`);
  }
  return found;
};

async function click(fixture: ComponentFixture<Tables>, target: Element): Promise<void> {
  (target as HTMLElement).click();
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
}

function choose(select: HTMLSelectElement, value: string): void {
  select.value = value;
  select.dispatchEvent(new Event('change'));
}

/** The layout options, through the shared segmented control: Assigned seats, then Free seating. */
const SEPARATE = '[data-testid="layout"] [role="radio"]:first-of-type';
const ROWS = '[data-testid="layout"] [role="radio"]:last-of-type';

describe('Tables', () => {
  it('shows the seating in Portuguese', () => {
    setup();
    const { el } = render('pt-BR');
    expect(q(el, 'h1').textContent).toContain('Mesas');
    expect(q(el, '.pill-info').textContent).toContain('Automático');
    expect(q(el, '[data-testid="capacity-note"]').textContent).toContain('ainda não foi confirmada');
    expect(q(el, SEPARATE).textContent).toContain('Lugar marcado');
    const summary = q(el, '[data-testid="tables-summary"]').textContent ?? '';
    expect(summary).toContain('8 com mesa · 0 sem mesa');
    expect(summary).toContain('Estimativa: 3 mesas de 4 para 8 pessoas');
    const titles = [...el.querySelectorAll('section h2')].map(h => h.textContent?.trim());
    expect(titles).toEqual(['Famílias', 'Equipe', 'Sem família · 1']);
    const family = q(el, '[data-testid="table-t1"] [data-testid="table-family-f1"]');
    expect(family.querySelector('h4')?.textContent).toContain('Família A');
    expect(family.querySelectorAll('[data-testid^="chip-"]').length).toBeGreaterThan(0);
  });

  it('shows English on any other device', () => {
    setup();
    const { el } = render('en-US');
    expect(q(el, 'h1').textContent).toContain('Tables');
    expect(q(el, '.pill-info').textContent).toContain('Automatic');
    expect(q(el, '[data-testid="tables-summary"]').textContent).toContain('8 seated · 0 without a table');
    expect(q(el, '[data-testid="table-t1"] [data-testid="table-pill"]').textContent).toContain(
      '4 of 4, some to confirm'
    );
    expect(q(el, '[data-testid="table-auto-guests-1"] h3').textContent).toContain('Table 2');
    expect(q(el, '[data-testid="table-auto-guests-1"] [data-testid="table-unlinked"]').textContent).toContain(
      'Guest G and Guest H: no family or line in common with anyone else at this table.'
    );
  });

  it('seats the family together with the baby marked, and the crew at the staff table', () => {
    setup();
    const { el } = render('pt-BR');
    const table = q(el, '[data-testid="table-t1"]');
    expect(q(table, 'h3').textContent).toContain('Table 1');
    const pill = q(table, '[data-testid="table-pill"]');
    expect(pill.textContent).toContain('4 de 4, falta confirmar');
    expect(pill.className).toContain('pill-warn');
    expect(q(table, '[data-testid="chip-i1"]').textContent).toContain('Baby D · bebê');
    expect(q(table, '[data-testid="chip-p1"]').className).toContain('border-dashed border-line-field');
    expect(q(table, '[data-testid="chip-a1"]').className).not.toContain('border-dashed');
    expect(table.textContent).not.toContain('Staff E');
    const crew = q(el, '[data-testid="table-auto-staff-2"]');
    expect(q(crew, 'h3').textContent).toContain('Mesa da equipe');
    expect(crew.textContent).toContain('Staff E');
  });

  it('shows a table over capacity in bad', () => {
    const party = smallParty();
    party.guests = ['x1', 'x2', 'x3', 'x4', 'x5'].map((id, index) =>
      guest(id, { order: index + 1, rsvp: 'confirmed', tableId: 't1', tableLocked: true })
    );
    setup(party);
    const { el } = render('pt-BR');
    const table = q(el, '[data-testid="table-t1"]');
    expect(q(table, '[data-testid="table-pill"]').className).toContain('pill-bad');
    expect(q(table, '[data-testid="table-pill"]').textContent).toContain('5 de 4');
    expect(q(table, '[data-testid="table-over"]').textContent).toContain('Uma pessoa acima da capacidade.');
    expect(q(table, '[data-testid="chip-x1"]').textContent).toContain('· fixado');
  });

  it('confirms the capacity with the venue', async () => {
    const { eventState } = setup();
    const { fixture, el } = render('pt-BR');
    await click(fixture, q(el, '[data-testid="capacity-confirm"]'));
    expect(eventState.patch).toHaveBeenCalledWith({ tableCapacityConfirmed: true });
  });

  it('hides the capacity note once confirmed', () => {
    const party = smallParty();
    setup(party, { ...party.event, tableCapacityConfirmed: true });
    const { el } = render('pt-BR');
    expect(el.querySelector('[data-testid="capacity-note"]')).toBeNull();
  });

  it('changes the layout of the event', async () => {
    const { eventState } = setup();
    const { fixture, el } = render('pt-BR');
    expect(q(el, SEPARATE).getAttribute('aria-checked')).toBe('true');
    await click(fixture, q(el, SEPARATE));
    expect(eventState.patch).not.toHaveBeenCalled();
    await click(fixture, q(el, ROWS));
    expect(eventState.patch).toHaveBeenCalledWith({ tableLayout: 'rows' });
  });

  it('keeps the chosen layout and the seat fills visible in forced colours', () => {
    setup();
    const { el } = render('en-US');
    expect(q(el, SEPARATE).className).toContain('forced-colors:outline-2');
    expect(q(el, ROWS).className).not.toContain('forced-colors:outline-2');
    const track = q(el, '[data-testid="table-t1"] [data-testid="table-pill"]').parentElement?.nextElementSibling;
    expect(track?.className).toContain('forced-colors:border');
    expect(track?.firstElementChild?.className).toContain('forced-colors:bg-[color:CanvasText]');
  });

  it('wraps the long layout hint without an orphan word', () => {
    setup();
    const { el } = render('en-US');
    const hint = q(el, '[data-testid="layout"]').nextElementSibling;
    expect(hint?.className).toContain('text-pretty');
  });

  it('offers the layout as the shared segmented control: one tab stop, the chosen option checked', async () => {
    const { eventState } = setup();
    const { fixture, el } = render('en-US');
    const group = q(el, '[data-testid="layout"] [role="radiogroup"]');
    expect(group.getAttribute('aria-labelledby')).toBe('tables-layout-title');
    expect(q(el, '#tables-layout-title').textContent).toContain('How people sit at the venue');
    expect([q(el, SEPARATE).textContent?.trim(), q(el, ROWS).textContent?.trim()]).toEqual([
      'Assigned seats',
      'Free seating',
    ]);
    expect([q<HTMLButtonElement>(el, SEPARATE).tabIndex, q<HTMLButtonElement>(el, ROWS).tabIndex]).toEqual([0, -1]);
    q(el, SEPARATE).dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    await fixture.whenStable();
    expect(eventState.patch).toHaveBeenCalledWith({ tableLayout: 'rows' });
  });

  it('shows a user device the event settings read only and queues no event change', async () => {
    const { eventState, identity } = setup();
    identity.isAdmin.set(false);
    const { fixture, el } = render('pt-BR');
    expect(el.querySelector('[data-testid="capacity-confirm"]')).toBeNull();
    expect(q(el, '[data-testid="capacity-note"]').textContent).toContain('ainda não foi confirmada');
    expect(q<HTMLButtonElement>(el, ROWS).disabled).toBe(true);
    expect(q(el, '[data-testid="settings-admin-only"]').textContent).toContain('Só um administrador');
    const input = q<HTMLInputElement>(el, '[data-testid="capacity-input"]');
    expect(input.disabled).toBe(true);
    input.value = '8';
    input.dispatchEvent(new Event('change'));
    await click(fixture, q(el, ROWS));
    expect(eventState.patch).not.toHaveBeenCalled();
  });

  it('tells an English user device who changes the settings', () => {
    const { identity } = setup();
    identity.isAdmin.set(false);
    const { el } = render('en-US');
    expect(q(el, '[data-testid="settings-admin-only"]').textContent).toContain('Only an administrator');
  });

  it('free seating: nobody has a seat, only the people and the chairs they need', () => {
    const party = smallParty();
    setup(party, { ...party.event, tableLayout: 'rows' });
    const { el } = render('pt-BR');
    expect(el.querySelector('.pill-info')).toBeNull();
    expect(el.textContent).toContain('cada um senta onde quiser');
    const summary = q(el, '[data-testid="tables-summary"]').textContent ?? '';
    expect(summary).toContain('8 pessoas · 7 cadeiras');
    expect(summary).not.toContain('Estimativa');
    expect(el.querySelector('[data-testid="capacity-input"]')).toBeNull();
    expect(el.querySelector('[data-testid="capacity-note"]')).toBeNull();
    expect(el.querySelectorAll('section h2')).toHaveLength(0);
    expect(el.querySelector('[data-testid^="chip-"]')).toBeNull();
  });

  it('changes the default capacity, and refuses what is not a whole number of seats', async () => {
    const { eventState } = setup();
    const { fixture, el } = render('pt-BR');
    const input = q<HTMLInputElement>(el, '[data-testid="capacity-input"]');
    const announce = vi.spyOn(TestBed.inject(Announcer), 'announce');
    expect(input.value).toBe('4');
    expect(input.getAttribute('aria-invalid')).toBe('false');
    // No spinner or scroll wheel changing the seats by accident; iOS still shows the number pad.
    expect(input.type).toBe('text');
    expect(input.getAttribute('inputmode')).toBe('numeric');
    input.value = '8';
    input.dispatchEvent(new Event('change'));
    expect(eventState.patch).toHaveBeenCalledWith({ defaultTableCapacity: 8 });

    eventState.patch.mockClear();
    input.value = '0';
    input.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(eventState.patch).not.toHaveBeenCalled();
    expect(input.value).toBe('4');
    expect(q(el, '#tables-capacity-error').textContent).toContain('Use um número de 1 a 200.');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(el.querySelector('[role="alert"]')).toBeNull();
    expect(announce).toHaveBeenCalledExactlyOnceWith('Lugares por mesa (padrão): Use um número de 1 a 200.');
  });

  it('pins a guest to a stored table', async () => {
    const { guestsState, tablesState } = setup();
    const { fixture, el } = render('pt-BR');
    await click(fixture, q(el, '[data-testid="table-auto-guests-1"] [data-testid="chip-f1"]'));
    const picker = q(el, '[data-testid="pin-picker"]');
    expect(q(picker, 'label').textContent).toContain('Mesa de Guest G');
    choose(q<HTMLSelectElement>(picker, '[data-testid="pin-select"]'), 't1');
    await click(fixture, q(picker, '[data-testid="pin-apply"]'));
    expect(tablesState.put).not.toHaveBeenCalled();
    expect(guestsState.patch).toHaveBeenCalledWith('f1', { tableId: 't1', tableLocked: true });
    expect(el.querySelector('[data-testid="pin-picker"]')).toBeNull();
  });

  it('stores a table the seating opened before pinning to it', async () => {
    const { guestsState, tablesState } = setup();
    const { fixture, el } = render('pt-BR');
    await click(fixture, q(el, '[data-testid="table-t1"] [data-testid="chip-p1"]'));
    choose(q<HTMLSelectElement>(el, '[data-testid="pin-select"]'), 'auto-guests-1');
    await click(fixture, q(el, '[data-testid="pin-apply"]'));
    await vi.waitFor(() => expect(guestsState.patch).toHaveBeenCalled());
    expect(tablesState.put).toHaveBeenCalledWith({ name: 'Mesa 2', capacity: 4, order: 2 });
    expect(guestsState.patch).toHaveBeenCalledWith('p1', { tableId: 'new-table', tableLocked: true });
  });

  it('puts the hosts at "Mesa dos donos" first, and pinning someone there keeps the mark', async () => {
    const party = smallParty();
    party.guests = party.guests.map(g => (g.id === 'a1' || g.id === 'a2' ? { ...g, host: true } : g));
    const { tablesState } = setup(party);
    const { fixture, el } = render('pt-BR');
    const titles = [...el.querySelectorAll('section h2')].map(h => h.textContent?.trim());
    expect(titles[0]).toBe('Donos da festa');
    const hosts = q(el, '[data-testid="block-0"]');
    expect(hosts.textContent).toContain('Mesa dos donos');
    expect(hosts.textContent).toContain('Guest A');
    expect(el.querySelector('[data-testid="tables-no-family"]')?.textContent ?? '').not.toContain('Guest A');

    await click(fixture, q(el, '[data-testid="chip-f1"]'));
    choose(q<HTMLSelectElement>(el, '[data-testid="pin-select"]'), 'auto-hosts-1');
    await click(fixture, q(el, '[data-testid="pin-apply"]'));
    await vi.waitFor(() => expect(tablesState.put).toHaveBeenCalled());
    expect(tablesState.put).toHaveBeenCalledWith({ name: 'Mesa dos donos', capacity: 4, order: 2, forHosts: true });
  });

  it('unpins a pinned guest back to the automatic seating', async () => {
    const party = smallParty();
    party.guests = party.guests.map(g => (g.id === 'f1' ? { ...g, tableId: 't1', tableLocked: true } : g));
    const { guestsState } = setup(party);
    const { fixture, el } = render('pt-BR');
    const chip = q(el, '[data-testid="table-t1"] [data-testid="chip-f1"]');
    expect(chip.textContent).toContain('· fixado');
    await click(fixture, chip);
    await click(fixture, q(el, '[data-testid="pin-release"]'));
    expect(guestsState.patch).toHaveBeenCalledWith('f1', { tableId: null, tableLocked: null });
  });

  it('creates an empty table with the default seats, with no level', async () => {
    const { tablesState } = setup();
    const { fixture, el } = render('pt-BR');
    expect(el.querySelector('[data-testid="guests-empty"]')).toBeNull();
    await click(fixture, q(el, '[data-testid="create-table"]'));
    expect(tablesState.put).toHaveBeenCalledWith({ name: 'Mesa 2', capacity: 4, order: 2 });
  });

  it('marks in Portuguese who has no line to anyone at their table', () => {
    setup();
    const { el } = render('pt-BR');
    const table = q(el, '[data-testid="table-auto-guests-1"]');
    expect(q(table, '[data-testid="chip-n1"]').textContent).toContain('· sem ligação');
    expect(q(table, '[data-testid="table-unlinked"]').textContent).toContain(
      'Guest G e Guest H: sem família ou ligação com mais ninguém nesta mesa.'
    );
    const noFamily = q(el, '[data-testid="tables-no-family"]');
    expect(noFamily.textContent).toContain('Guest H');
    expect(q(noFamily, '[data-testid="affinity-link"]').getAttribute('href')).toBe('/guests/affinity');
  });

  it('lists the unseated with the translated warning', () => {
    const party = smallParty();
    setup(party, { ...party.event, maxTables: 1 });
    const { el } = render('pt-BR');
    const unseated = q(el, '[data-testid="tables-unseated"]');
    expect(unseated.textContent).toContain('Sem mesa · 3');
    expect(q(unseated, '[data-testid="chip-s1"]').textContent).toContain('Staff E');
    expect(q(unseated, '[data-testid="chip-f1"]').textContent).toContain('Guest G');
    expect(q(el, '[data-testid="tables-warnings"]').textContent).toContain(
      'Limite de mesas do espaço (1) atingido: Guest G sem mesa.'
    );
  });

  it('waits for the event before seating anyone', () => {
    setup(smallParty(), null);
    const { el } = render('pt-BR');
    expect(q(el, '[data-testid="tables-no-event"]').textContent).toContain('ainda não chegaram');
  });
});
