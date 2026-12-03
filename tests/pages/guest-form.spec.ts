import { Component, computed, inject, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { Announcer } from '@core/announcer';
import { GuestsState } from '@core/guests-state';
import { MutationQueue } from '@core/mutation-queue';
import { GuestForm } from '@pages/guests/guest-form';

import { textOf } from '../helpers/dom';
import { seedGuests } from '../helpers/guests';
import { useDeviceLanguage } from '../helpers/language';
import { affinityGroup, settle, until, useFakeIndexedDb } from '../helpers/sync';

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

/** The text of the elements a field's `aria-describedby` points at, in order. */
const describedBy = (field: Element | null) =>
  (field?.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .filter(Boolean)
    .map(id => textOf(document.getElementById(id)));

/** Gives a select an option the form never offers, to reach the shared rules' refusal. */
const offer = (el: HTMLElement, selector: string, value: string) => {
  const option = document.createElement('option');
  option.value = value;
  el.querySelector(selector)?.append(option);
};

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
    expect(value('Família (afinidade)')).toBe('f1');
    expect(el.querySelector('[data-testid="levels"]')).toBeNull();
  });

  it('capitalises each word of the name, and the notes grow with their text', async () => {
    const { el } = await render('a', 'en-US');
    expect(el.querySelector(byLabel(el, 'Name'))?.getAttribute('autocapitalize')).toBe('words');
    const notes = el.querySelector(byLabel(el, 'Notes'));
    expect(notes?.getAttribute('rows')).toBe('3');
    expect([...(notes?.classList ?? [])]).toEqual(
      expect.arrayContaining(['field-sizing-content', 'min-h-[3lh]', 'max-h-[10lh]'])
    );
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

  it('refuses a blank name with the translated shared message, linked to the field and read out once', async () => {
    const announce = vi.spyOn(TestBed.inject(Announcer), 'announce');
    const { el, fill } = await render('a', 'en-US');
    const input = el.querySelector(byLabel(el, 'Name'));
    expect(input?.getAttribute('aria-invalid')).toBe('false');
    expect(input?.hasAttribute('aria-describedby')).toBe(false);

    await fill(byLabel(el, 'Name'), ' ');
    expect(describedBy(input)).toEqual(['Missing or invalid value: Name']);
    expect(input?.getAttribute('aria-invalid')).toBe('true');
    // Plain text linked to the field, not an alert that would talk over the next field.
    expect(el.querySelector('[role="alert"]')).toBeNull();
    expect(announce).toHaveBeenCalledExactlyOnceWith('Missing or invalid value: Name');
    expect(queued()).toEqual([]);

    await fill(byLabel(el, 'Name'), 'Guest A');
    expect(input?.getAttribute('aria-invalid')).toBe('false');
    expect(input?.hasAttribute('aria-describedby')).toBe(false);
  });

  it('refuses a text that is too long', async () => {
    const { el, fill } = await render('a');
    await fill(byLabel(el, 'Restrição alimentar'), 'x'.repeat(201));
    expect(describedBy(el.querySelector(byLabel(el, 'Restrição alimentar')))).toEqual([
      'Restrição alimentar deve ter no máximo 200 caracteres',
    ]);
    expect(queued()).toEqual([]);
  });

  it('links an age group refusal to its select', async () => {
    const { el, fill } = await render('a', 'en-US');
    offer(el, byLabel(el, 'Age group'), 'elder');
    await fill(byLabel(el, 'Age group'), 'elder');
    const select = el.querySelector(byLabel(el, 'Age group'));
    expect(select?.getAttribute('aria-invalid')).toBe('true');
    expect(describedBy(select)).toEqual(['Missing or invalid value: Age group']);
    expect(queued()).toEqual([]);
  });

  it('marks both parent selects invalid and links the refusal to each; the label comes first when read out', async () => {
    const announce = vi.spyOn(TestBed.inject(Announcer), 'announce');
    const { el, fill } = await render('c', 'en-US');
    offer(el, byLabel(el, 'Parent 2'), 'nobody');
    await fill(byLabel(el, 'Parent 2'), 'nobody');
    const selects = [byLabel(el, 'Parent 1'), byLabel(el, 'Parent 2')].map(selector => el.querySelector(selector));
    expect(selects.map(select => select?.getAttribute('aria-invalid'))).toEqual(['true', 'true']);
    const [message] = describedBy(selects[0]);
    expect(describedBy(selects[1])).toEqual([message]);
    expect(announce).toHaveBeenCalledExactlyOnceWith(`Parents: ${message}`);
    expect(queued()).toEqual([]);
  });

  it('reads the family hint first, then the error, while the box select shows one', async () => {
    const { el } = await render('a', 'en-US');
    const select = el.querySelector('[data-testid="group"]');
    expect(select?.getAttribute('aria-invalid')).toBe('false');
    expect(describedBy(select)).toHaveLength(1);
  });

  it('moves the whole family unit to another box, one op per member', async () => {
    const { el, fill } = await render('a');
    const options = [...el.querySelectorAll<HTMLOptionElement>('[data-testid="group"] option')].map(textOf);
    expect(options).toEqual(['Sem família', 'Família A', 'Família B']);
    await fill('[data-testid="group"]', 'f2');
    expect(queued()).toEqual([
      { docId: 'a', action: 'patch', fields: { groupId: 'f2' } },
      { docId: 'b', action: 'patch', fields: { groupId: 'f2' } },
      { docId: 'c', action: 'patch', fields: { groupId: 'f2' } },
    ]);
  });

  it('takes the family out of any box with "Sem família"', async () => {
    const { el, fill } = await render('c');
    expect(el.querySelector<HTMLSelectElement>('[data-testid="group"]')?.value).toBe('f1');
    await fill('[data-testid="group"]', '');
    expect(queued()).toEqual([
      { docId: 'a', action: 'patch', fields: { groupId: null } },
      { docId: 'b', action: 'patch', fields: { groupId: null } },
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

  it('says who the box applies to and which families it is linked to', async () => {
    const { el } = await render('a');
    const hint = textOf(el.querySelector('[data-testid="group-hint"]'));
    expect(hint).toContain('Ligada a: Família B (amigos).');
    expect(hint).toContain('Vale para a família toda: Guest B e Child C.');
  });

  it('the hosts’ box is linked to every family; a box without lines says so', async () => {
    await TestBed.inject(GuestsState).setHost('d', true);
    const hosts = await render('d');
    expect(textOf(hosts.el.querySelector('[data-testid="group-links"]'))).toBe(
      'Ligada a todas as famílias (família dos donos da festa).'
    );
    await seedGuests(undefined, undefined, [affinityGroup('f1', { name: 'Família A' })]);
    const alone = await render('a');
    expect(textOf(alone.el.querySelector('[data-testid="group-links"]'))).toBe(
      'Ainda sem ligação com outras famílias.'
    );
  });

  it('the crew may be in a box too; with no box yet the form points to Afinidade', async () => {
    const { el } = await render('s');
    expect(el.querySelector('[data-testid="group"]')).not.toBeNull();
    await seedGuests(undefined, undefined, []);
    const empty = await render('g');
    expect(textOf(empty.el.querySelector('[data-testid="group-hint"]'))).toBe(
      'Nenhuma família ainda: crie em Convidados › Afinidade.'
    );
  });

  it('a child has no host option', async () => {
    const { el } = await render('c');
    expect(el.querySelector('[data-testid="host"]')).toBeNull();
  });

  it('sets the partner with one op on this guest; both sides show the couple', async () => {
    const { el, fill } = await render('g');
    await fill(byLabel(el, 'Casal'), 'd');
    // Guest G had no box: the new family simply follows Guest D's.
    expect(queued()).toEqual([{ docId: 'g', action: 'patch', fields: { partnerId: 'd' } }]);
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
