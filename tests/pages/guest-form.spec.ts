import { Component, computed, inject, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { GuestsState } from '@core/guests-state';
import { MutationQueue } from '@core/mutation-queue';
import { GuestForm } from '@pages/guests/guest-form';

import { textOf } from '../helpers/dom';
import { seedGuests } from '../helpers/guests';
import { useDeviceLanguage } from '../helpers/language';
import { settle, until, useFakeIndexedDb } from '../helpers/sync';

@Component({
  imports: [GuestForm],
  template: `@if (guest(); as guest) {
    <app-guest-form [guest]="guest" />
  }`,
})
class Host {
  private readonly state = inject(GuestsState);
  readonly id = signal('a');
  readonly guest = computed(() => this.state.get(this.id()));
}

async function render(id: string, language = 'pt-BR') {
  useDeviceLanguage(language);
  const fixture = TestBed.createComponent(Host);
  fixture.componentInstance.id.set(id);
  fixture.detectChanges();
  await fixture.whenStable();
  const el = fixture.nativeElement as HTMLElement;
  const refresh = async () => {
    await settle();
    fixture.detectChanges();
    await fixture.whenStable();
  };
  /** Types into a field and leaves it (the `change` event), like a person would. */
  const fill = async (selector: string, value: string) => {
    const field = el.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(selector);
    if (!field) {
      throw new Error(`No field ${selector}`);
    }
    field.value = value;
    field.dispatchEvent(new Event('change'));
    await refresh();
  };
  return { el, fill, refresh };
}

const queued = () =>
  TestBed.inject(MutationQueue)
    .ops()
    .map(({ op }) => ({ docId: op.docId, action: op.action, fields: op.fields }));

const byLabel = (el: HTMLElement, label: string) => {
  const found = [...el.querySelectorAll('label')].find(l => textOf(l) === label);
  const id = found?.getAttribute('for');
  return id ? `#${id}` : '#missing';
};

describe('GuestForm', () => {
  useFakeIndexedDb();

  beforeEach(async () => {
    await seedGuests();
  });

  it('labels every field and fills it from the guest', async () => {
    const { el } = await render('a');
    const value = (label: string) => el.querySelector<HTMLInputElement>(byLabel(el, label))?.value;
    expect(value('Nome')).toBe('Guest A');
    expect(value('Faixa')).toBe('adult');
    expect(value('Casal')).toBe('b');
    expect(value('Restrição alimentar')).toBe('Sem glúten');
    expect(value('Telefone')).toBe('');
    // Numbers only (the event's labels are not shown), four at least.
    expect(textOf(el.querySelector('[data-testid="levels"]'))).toBe('Nível 1 Nível 2 Nível 3 Nível 4');
  });

  it('saves a changed field as a one-field patch', async () => {
    const { el, fill } = await render('a');
    await fill(byLabel(el, 'Nome'), '  Guest A2 ');
    await fill(byLabel(el, 'Telefone'), '+1 202 555 0101');
    expect(queued()).toEqual([
      { docId: 'a', action: 'patch', fields: { name: 'Guest A2' } },
      { docId: 'a', action: 'patch', fields: { phone: '+1 202 555 0101' } },
    ]);
  });

  it('writes nothing when the value did not change', async () => {
    const { el, fill } = await render('a');
    await fill(byLabel(el, 'Nome'), 'Guest A ');
    expect(queued()).toEqual([]);
  });

  it('clears an optional text with null', async () => {
    const { el, fill } = await render('a');
    await fill(byLabel(el, 'Restrição alimentar'), '   ');
    expect(queued()).toEqual([{ docId: 'a', action: 'patch', fields: { dietary: null } }]);
  });

  it('refuses a blank name with the translated shared message, linked to the field', async () => {
    const { el, fill } = await render('a', 'en-US');
    await fill(byLabel(el, 'Name'), ' ');
    const input = el.querySelector(byLabel(el, 'Name'));
    const error = document.getElementById(input?.getAttribute('aria-describedby') ?? '');
    expect(textOf(error)).toBe('Missing or invalid value: Name');
    expect(input?.getAttribute('aria-invalid')).toBe('true');
    expect(queued()).toEqual([]);
  });

  it('refuses a text that is too long', async () => {
    const { el, fill } = await render('a');
    await fill(byLabel(el, 'Restrição alimentar'), 'x'.repeat(201));
    expect(textOf(el.querySelector('[role="alert"]'))).toBe('Restrição alimentar deve ter no máximo 200 caracteres');
    expect(queued()).toEqual([]);
  });

  it('toggles affinity levels on both sides of the couple', async () => {
    const { el, refresh } = await render('a');
    const boxes = el.querySelectorAll<HTMLInputElement>('[data-testid="levels"] input');
    boxes[1].click();
    await refresh();
    expect(queued()).toEqual([
      { docId: 'a', action: 'patch', fields: { affinityLevels: [1, 2] } },
      { docId: 'b', action: 'patch', fields: { affinityLevels: [1, 2] } },
    ]);
  });

  it('marks an adult couple as hosts, and only adults have the option', async () => {
    const { el, refresh } = await render('a');
    const box = el.querySelector<HTMLInputElement>('[data-testid="host"]');
    expect(box?.checked).toBe(false);
    expect(textOf(box?.closest('label'))).toContain('Dono(a) da festa');
    box?.click();
    await refresh();
    expect(queued()).toEqual([
      { docId: 'a', action: 'patch', fields: { host: true } },
      { docId: 'b', action: 'patch', fields: { host: true } },
    ]);
    expect(el.querySelector<HTMLInputElement>('[data-testid="host"]')?.checked).toBe(true);
  });

  it('gives a baby their own chair, and only babies have the option', async () => {
    const { el, refresh } = await render('f');
    const box = el.querySelector<HTMLInputElement>('[data-testid="needs-seat"]');
    expect(box?.checked).toBe(false);
    expect(textOf(box?.closest('label'))).toContain('Precisa de cadeira');
    box?.click();
    await refresh();
    expect(queued()).toEqual([{ docId: 'f', action: 'patch', fields: { needsSeat: true } }]);
    el.querySelector<HTMLInputElement>('[data-testid="needs-seat"]')?.click();
    await refresh();
    // Unticking writes null (the queue may fold it into the pending patch of the same field).
    expect(queued().at(-1)).toEqual({ docId: 'f', action: 'patch', fields: { needsSeat: null } });
    const adult = await render('a');
    expect(adult.el.querySelector('[data-testid="needs-seat"]')).toBeNull();
  });

  it('offers the next level once the highest is used, so a new level is created by ticking it', async () => {
    const { el, refresh } = await render('g');
    const boxes = () => el.querySelectorAll<HTMLInputElement>('[data-testid="levels"] input');
    expect(boxes()).toHaveLength(4);
    boxes()[3].click();
    await until(() => queued().length > 0);
    await refresh();
    expect(queued()).toEqual([{ docId: 'g', action: 'patch', fields: { affinityLevels: [1, 2, 4] } }]);
    expect(textOf(el.querySelector('[data-testid="levels"]'))).toBe('Nível 1 Nível 2 Nível 3 Nível 4 Nível 5');
  });

  it('says a couple shares its levels', async () => {
    const { el } = await render('a');
    expect(textOf(el.querySelector('[data-testid="levels"]')?.closest('fieldset'))).toContain(
      'Vale também para Guest B.'
    );
  });

  it('a host has every level instead of the checkboxes', async () => {
    await TestBed.inject(GuestsState).setHost('g', true);
    const { el } = await render('g');
    expect(el.querySelector('[data-testid="levels"]')).toBeNull();
    expect(textOf(el.querySelector('[data-testid="levels-note"]'))).toBe('Afinidade Todos (dono da festa)');
  });

  it('a child with parents follows their levels, with no field of its own', async () => {
    const { el } = await render('c');
    expect(el.querySelector('[data-testid="levels"]')).toBeNull();
    expect(textOf(el.querySelector('[data-testid="levels-note"]'))).toBe('Afinidade Segue os pais: Nível 1');
  });

  it('a child of a host follows "Todos"', async () => {
    await TestBed.inject(GuestsState).setHost('a', true);
    const { el } = await render('c');
    expect(textOf(el.querySelector('[data-testid="levels-note"]'))).toBe('Afinidade Segue os pais: Todos');
  });

  it('a child with no parent on the list keeps its own levels', async () => {
    await TestBed.inject(GuestsState).patch('c', { parentIds: [] });
    const { el } = await render('c');
    expect(el.querySelector('[data-testid="levels"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="levels-note"]')).toBeNull();
  });

  it('a child has no host option', async () => {
    const { el } = await render('c');
    expect(el.querySelector('[data-testid="host"]')).toBeNull();
  });

  it('sets the partner with one op on this guest; both sides show the couple', async () => {
    const { el, fill } = await render('g');
    await fill(byLabel(el, 'Casal'), 'd');
    expect(queued()).toEqual([
      { docId: 'g', action: 'patch', fields: { partnerId: 'd' } },
      // The new couple shares the union of their levels.
      { docId: 'd', action: 'patch', fields: { affinityLevels: [1, 2] } },
    ]);
    const state = TestBed.inject(GuestsState);
    expect(state.get('d')?.partnerId).toBe('g');
    expect(state.get('e')?.partnerId).toBeUndefined();
  });

  it('unpairs with "Sem par"', async () => {
    const { el, fill } = await render('a');
    await fill(byLabel(el, 'Casal'), '');
    expect(queued()).toEqual([{ docId: 'a', action: 'patch', fields: { partnerId: null } }]);
    expect(TestBed.inject(GuestsState).get('b')?.partnerId).toBeUndefined();
  });

  it('picks up to two parents for a child', async () => {
    const { el, fill } = await render('c');
    expect(el.querySelector(byLabel(el, 'Casal'))).toBeNull();
    await fill(byLabel(el, 'Pai ou mãe 2'), 'g');
    expect(queued().map(op => op.fields)).toEqual([{ parentIds: ['a', 'g'] }]);
    await fill(byLabel(el, 'Pai ou mãe 1'), '');
    // Waiting patches of the same field coalesce into one op.
    expect(queued().map(op => op.fields)).toEqual([{ parentIds: ['g'] }]);
  });

  it('changes the age group and keeps the links valid', async () => {
    const { el, fill } = await render('c');
    await fill(byLabel(el, 'Faixa'), 'staff');
    await until(() => queued().length > 0);
    expect(queued()).toEqual([{ docId: 'c', action: 'patch', fields: { ageGroup: 'staff', parentIds: [] } }]);
  });

  it('an adult picks parents too, never the partner or an own child; the crew has no parents field', async () => {
    const { el, fill } = await render('g');
    const options = [...el.querySelectorAll<HTMLOptionElement>(`${byLabel(el, 'Pai ou mãe 1')} option`)].map(textOf);
    expect(options).toEqual(['Ninguém', 'Guest A', 'Guest B', 'Guest D', 'Guest E']);
    await fill(byLabel(el, 'Pai ou mãe 1'), 'a');
    await until(() => queued().length > 0);
    expect(queued()).toEqual([{ docId: 'g', action: 'patch', fields: { parentIds: ['a'] } }]);
    const partnerOptions = async (id: string) => {
      const { el: other } = await render(id);
      return [...other.querySelectorAll<HTMLOptionElement>(`${byLabel(other, 'Pai ou mãe 1')} option`)].map(textOf);
    };
    // Guest A: not Guest B (the partner), and not Guest G (who now has A as a parent).
    expect(await partnerOptions('a')).toEqual(['Ninguém', 'Guest D', 'Guest E']);
    const { el: crew } = await render('s');
    expect(byLabel(crew, 'Pai ou mãe 1')).toBe('#missing');
  });
});
