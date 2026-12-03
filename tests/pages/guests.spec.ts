import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';

import { LIVE_REGION_DEBOUNCE_MS } from '@core/debounced';
import { GuestsState } from '@core/guests-state';
import { LocalDb } from '@core/local-db';
import { MutationQueue } from '@core/mutation-queue';
import { Store } from '@core/store';
import { Toasts } from '@core/toasts';
import { Guests } from '@pages/guests/guests';

import { textOf } from '../helpers/dom';
import { guestList, seedGuests, useDesktop } from '../helpers/guests';
import { useDeviceLanguage } from '../helpers/language';
import { until, useFakeIndexedDb } from '../helpers/sync';

import type { ComponentFixture } from '@angular/core/testing';

async function render(language = 'pt-BR'): Promise<{ fixture: ComponentFixture<Guests>; el: HTMLElement }> {
  useDeviceLanguage(language);
  const fixture = TestBed.createComponent(Guests);
  fixture.detectChanges();
  await fixture.whenStable();
  return { fixture, el: fixture.nativeElement as HTMLElement };
}

const text = textOf;

/** Ids of the guest rows on screen, in order. */
const shownIds = (el: HTMLElement): string[] =>
  [...el.querySelectorAll('[data-guest]')].map(row => row.getAttribute('data-guest') ?? '');

function button(el: HTMLElement, scope: string, matches: (label: string) => boolean): HTMLButtonElement {
  const found = [...el.querySelectorAll<HTMLButtonElement>(`[data-testid="${scope}"] button`)].find(b =>
    matches(text(b))
  );
  if (!found) {
    throw new Error(`No button in ${scope}`);
  }
  return found;
}

const kpi = (el: HTMLElement, label: string) => button(el, 'kpis', t => t.startsWith(label));
const chip = (el: HTMLElement, label: string) => button(el, 'chips', t => t === label);

async function click(fixture: ComponentFixture<Guests>, target: HTMLElement): Promise<void> {
  target.click();
  fixture.detectChanges();
  await fixture.whenStable();
}

async function search(fixture: ComponentFixture<Guests>, el: HTMLElement, value: string): Promise<void> {
  const input = el.querySelector<HTMLInputElement>('#guests-search');
  if (!input) {
    throw new Error('No search');
  }
  input.value = value;
  input.dispatchEvent(new Event('input'));
  fixture.detectChanges();
  await fixture.whenStable();
}

describe('Guests', () => {
  useFakeIndexedDb();

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
  });

  describe('with the list loaded', () => {
    beforeEach(async () => {
      await seedGuests();
    });

    it('shows the title in Portuguese', async () => {
      const { el } = await render('pt-PT');
      expect(text(el.querySelector('h1'))).toBe('Convidados');
      expect(el.querySelector<HTMLInputElement>('#guests-search')?.placeholder).toBe(
        'Buscar por nome, restrição ou família'
      );
    });

    it('keeps iOS from correcting or capitalising the search', async () => {
      const { el } = await render('en-US');
      const search = el.querySelector('#guests-search');
      expect(search?.getAttribute('autocapitalize')).toBe('none');
      expect(search?.getAttribute('autocorrect')).toBe('off');
      expect(search?.getAttribute('spellcheck')).toBe('false');
    });

    it('draws the search border with the 3:1 field token, like every other field', async () => {
      const { el } = await render('en-US');
      expect(el.querySelector('#guests-search')?.className).toContain('border-line-field');
    });

    it('shows the title in English', async () => {
      const { el } = await render('en-US');
      expect(text(el.querySelector('h1'))).toBe('Guests');
      expect(text(kpi(el, 'Not coming'))).toBe('Not coming 4');
    });

    it('counts by the shared rules: crew left out, a child whose parents decline counts as declined', async () => {
      const { el } = await render();
      expect(text(kpi(el, 'Convidados'))).toBe('Convidados 7');
      expect(text(kpi(el, 'Adultos'))).toBe('Adultos 5');
      expect(text(kpi(el, 'Crianças'))).toBe('Crianças 2');
      expect(text(kpi(el, 'Confirmados'))).toBe('Confirmados 2');
      expect(text(kpi(el, 'Pendentes'))).toBe('Pendentes 1');
      expect(text(kpi(el, 'Não vão'))).toBe('Não vão 4');
      expect(el.querySelector('[data-testid="rsvp-bar"]')?.getAttribute('aria-label')).toBe(
        '2 confirmados, 1 pendentes, 4 não vão'
      );
    });

    it('keeps the RSVP bar readable in forced colours: an outlined track, fills in the system text colour', async () => {
      const { el } = await render();
      const bar = el.querySelector('[data-testid="rsvp-bar"]');
      expect(bar?.className).toContain('forced-colors:border');
      const fills = [...(bar?.children ?? [])].map(segment => segment.className);
      expect(fills).toHaveLength(3);
      fills.forEach(fill => expect(fill).toContain('forced-colors:bg-[color:CanvasText]'));
    });

    it('explains the headcount without names', async () => {
      const { el } = await render();
      expect(text(el.querySelector('[data-testid="headcount-note"]'))).toBe(
        '1 criança paga o menu infantil. 1 da equipe não conta aqui.'
      );
    });

    it('groups families: adults first, children indented, with their lines and effective pills', async () => {
      const { el } = await render();
      const cards = [...el.querySelectorAll('[data-testid="family"]')];
      expect(
        cards.map(card => [...card.querySelectorAll('[data-guest]')].map(r => r.getAttribute('data-guest')))
      ).toEqual([['a', 'b', 'c'], ['d', 'e', 'f'], ['g']]);
      const row = (id: string) => el.querySelector(`[data-guest="${id}"]`);
      expect(text(row('a'))).toBe('Guest A Família A Casal com Guest B · 1 filho Confirmado');
      expect(text(row('b'))).toBe('Guest B Família A Não vai');
      expect(row('a')?.getAttribute('data-indent')).toBe('false');
      expect(row('c')?.getAttribute('data-indent')).toBe('true');
      // The whole family unit shares the box, children included.
      expect(text(row('c'))).toBe('Child C Família A Criança · só vale com um dos pais Confirmado');
      expect(text(row('f'))).toBe('Baby F Família B Bebê · os pais não vão Não vai');
      expect(text(row('g'))).toBe('Guest G Pendente');
    });

    it('shows the crew apart, with the Equipe pill', async () => {
      const { el } = await render();
      const staff = el.querySelector('[data-testid="staff"]');
      expect(text(staff?.querySelector('h2'))).toBe('Equipe');
      expect(text(staff?.querySelector('[data-guest="s"]'))).toBe('Crew S Fotografia Equipe');
      expect(el.querySelector('[data-testid="families"] [data-guest="s"]')).toBeNull();
    });

    it('filters by chips combined with "any", and Todos clears them', async () => {
      const { fixture, el } = await render();
      await click(fixture, chip(el, 'Crianças'));
      expect(chip(el, 'Crianças').getAttribute('aria-pressed')).toBe('true');
      expect(chip(el, 'Todos').getAttribute('aria-pressed')).toBe('false');
      expect(shownIds(el)).toEqual(['c', 'f']);
      expect(el.querySelector('[data-testid="staff"]')).toBeNull();

      await click(fixture, chip(el, 'Sem família'));
      expect(shownIds(el)).toEqual(['c', 'f', 'g']);
      // The count for screen readers waits until the list stops changing.
      await new Promise(resolve => setTimeout(resolve, LIVE_REGION_DEBOUNCE_MS));
      fixture.detectChanges();
      expect(text(el.querySelector('[data-testid="shown"]'))).toBe('3 convidados na lista');

      await click(fixture, chip(el, 'Todos'));
      expect(shownIds(el)).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'g', 's']);
    });

    it('filters with "Sem família", and has no level chips', async () => {
      const { fixture, el } = await render();
      expect([...el.querySelectorAll('[data-testid="chips"] button')].map(text)).toEqual([
        'Todos',
        'Adultos',
        'Crianças',
        'Sem família',
      ]);
      await click(fixture, chip(el, 'Sem família'));
      expect(shownIds(el)).toEqual(['g']);
    });

    it('a total sets its filter, and pressing it again shows everyone', async () => {
      const { fixture, el } = await render();
      await click(fixture, kpi(el, 'Não vão'));
      expect(kpi(el, 'Não vão').getAttribute('aria-pressed')).toBe('true');
      expect(shownIds(el)).toEqual(['b', 'd', 'e', 'f']);
      // Only one of the couple shows, so that one carries the family line.
      expect(text(el.querySelector('[data-guest="b"]'))).toContain('Casal com Guest A · 1 filho');

      await click(fixture, kpi(el, 'Não vão'));
      expect(kpi(el, 'Convidados').getAttribute('aria-pressed')).toBe('true');
      expect(shownIds(el)).toHaveLength(8);
    });

    it('searches name, dietary restriction and family box, ignoring accents', async () => {
      const { fixture, el } = await render();
      await search(fixture, el, 'gluten');
      expect(shownIds(el)).toEqual(['a']);
      await search(fixture, el, 'familia b');
      expect(shownIds(el)).toEqual(['d', 'e', 'f']);
      // The kind of a line is not searched.
      await search(fixture, el, 'amigos');
      expect(shownIds(el)).toEqual([]);
      await search(fixture, el, 'crew');
      expect(shownIds(el)).toEqual(['s']);
    });

    it('says when nobody matches and clears the filters', async () => {
      const { fixture, el } = await render();
      await search(fixture, el, 'nobody here');
      expect(text(el.querySelector('[data-testid="no-match"]'))).toContain('Ninguém com esse filtro.');
      const clear = el.querySelector<HTMLButtonElement>('[data-testid="no-match"] button');
      await click(fixture, clear as HTMLButtonElement);
      expect(shownIds(el)).toHaveLength(8);
    });

    it('each row opens the guest on its own screen', async () => {
      const { el } = await render();
      expect(el.querySelector('a[data-guest="c"]')?.getAttribute('href')).toBe('/guests/c');
    });

    it('marks a guest with a change waiting to be sent', async () => {
      const { fixture, el } = await render();
      await TestBed.inject(GuestsState).patch('g', { name: 'Guest G2' });
      fixture.detectChanges();
      await fixture.whenStable();
      expect(text(el.querySelector('[data-guest="g"] [data-testid="pending"]'))).toBe('aguardando envio');
      expect(el.querySelector('[data-guest="a"] [data-testid="pending"]')).toBeNull();
    });
  });

  it('shows the desktop table from 1024 px', async () => {
    useDesktop();
    await seedGuests();
    const { el } = await render('en-US');
    const table = el.querySelector('[data-testid="guests-table"] table');
    expect([...(table?.querySelectorAll('thead th') ?? [])].map(text)).toEqual([
      'Name',
      'Type',
      'RSVP',
      'Family',
      'Household',
      'Phone',
    ]);
    expect(shownIds(el)).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'g', 's']);
    const scroller = el.querySelector('[data-testid="guests-table"]');
    expect(scroller?.getAttribute('tabindex')).toBe('0');
    expect(scroller?.getAttribute('role')).toBe('region');
    expect(scroller?.getAttribute('aria-label')).toBe('Guest table');
    expect(scroller?.className).toContain('scroll-hint-x');
    const cells = (id: string) => [...(table?.querySelector(`[data-guest="${id}"]`)?.children ?? [])].map(text);
    expect(cells('a')).toEqual(['Guest A', 'Adult', 'Confirmed', 'Família A', 'Couple with Guest B · 1 child', '—']);
    expect(cells('b')).toEqual([
      'Guest B',
      'Adult',
      'Not coming',
      'Família A',
      'Couple with Guest A',
      '+1 202 555 0100',
    ]);
    expect(cells('c')).toEqual(['Child C', 'Child', 'Confirmed', 'Família A', 'Parents: Guest A and Guest B', '—']);
    expect(cells('s')).toEqual(['Crew S', 'Crew', 'Crew', 'No family', '—', '—']);
    expect(el.querySelector('[data-testid="families"]')).toBeNull();
  });

  it('selects a row on desktop and shows it in the side panel, where the RSVP changes', async () => {
    useDesktop();
    await seedGuests();
    const { fixture, el } = await render();
    const panel = () => el.querySelector('[data-testid="guest-panel"]');
    expect(textOf(panel())).toBe('Escolha alguém na tabela para ver e editar.');

    const select = el.querySelector<HTMLButtonElement>('tr[data-guest="g"] th button');
    await click(fixture, select as HTMLButtonElement);
    expect(select?.getAttribute('aria-pressed')).toBe('true');
    expect(panel()?.getAttribute('aria-label')).toBe('Detalhes de Guest G');
    expect(textOf(panel()?.querySelector('h2'))).toBe('Guest G');

    await click(fixture, panel()?.querySelector<HTMLInputElement>('input[value="declined"]') as HTMLInputElement);
    await until(() => TestBed.inject(MutationQueue).ops().length > 0);
    fixture.detectChanges();
    expect(text(kpi(el, 'Não vão'))).toBe('Não vão 5');
    expect(
      TestBed.inject(MutationQueue)
        .ops()
        .map(e => e.op.fields)
    ).toEqual([{ rsvp: 'declined' }]);

    await click(fixture, panel()?.querySelector<HTMLButtonElement>('button[aria-label="Fechar"]') as HTMLButtonElement);
    expect(textOf(panel())).toBe('Escolha alguém na tabela para ver e editar.');
    // Back to the row that opened the panel.
    expect(document.activeElement).toBe(select);
  });

  it('a delete from the desktop panel moves the focus to the next row and offers Undo', async () => {
    useDesktop();
    await seedGuests();
    const { fixture, el } = await render();
    const ids = shownIds(el);
    const at = ids.indexOf('a');
    await click(fixture, el.querySelector<HTMLButtonElement>('tr[data-guest="a"] th button') as HTMLButtonElement);
    const panel = el.querySelector('[data-testid="guest-panel"]');
    const remove = [...(panel?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find(
      b => text(b) === 'Excluir convidado'
    );
    await click(fixture, remove as HTMLButtonElement);
    const confirm = [...el.querySelectorAll<HTMLButtonElement>('app-confirm-row button')].find(
      b => text(b) === 'Excluir'
    );
    await click(fixture, confirm as HTMLButtonElement);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(document.activeElement).toBe(el.querySelector(`tr[data-guest="${ids[at + 1]}"] th button`));
    await until(() => TestBed.inject(Toasts).toasts().length > 0);
    expect(TestBed.inject(Toasts).toasts()[0]?.message).toBe('Guest A foi para a lixeira');
  });

  const withHost = () => guestList().map(g => (g.id === 'g' ? { ...g, host: true } : g));

  it('marks a host with the "Dono da festa" pill on the card', async () => {
    await seedGuests(withHost());
    const { el } = await render();
    expect(text(el.querySelector('[data-guest="g"] [data-testid="host-pill"]'))).toBe('Dono da festa');
    expect(el.querySelector('[data-guest="a"] [data-testid="host-pill"]')).toBeNull();
  });

  it('marks a host with the pill in the desktop table', async () => {
    useDesktop();
    await seedGuests(withHost());
    const { el } = await render('en-US');
    expect(text(el.querySelector('tr[data-guest="g"] [data-testid="host-pill"]'))).toBe('Host');
  });

  it('never lists the hosts’ family under "Sem família", even with no box', async () => {
    await seedGuests(withHost());
    const { fixture, el } = await render();
    await click(fixture, chip(el, 'Sem família'));
    expect(shownIds(el)).toEqual([]);
  });

  const withAdultChild = () => guestList().map(g => (g.id === 'g' ? { ...g, parentIds: ['a'] } : g));

  it('shows an adult child under her parents, with the link', async () => {
    await seedGuests(withAdultChild());
    const { el } = await render();
    expect(shownIds(el)).toEqual(['a', 'b', 'c', 'g', 'd', 'e', 'f', 's']);
    const daughter = el.querySelector('[data-guest="g"]');
    expect(daughter?.getAttribute('data-indent')).toBe('true');
    // She joins her parents' family unit, and so their box.
    expect(text(daughter)).toBe('Guest G Família A Pais: Guest A Pendente');
    expect(text(el.querySelector('[data-guest="a"]'))).toContain('Casal com Guest B · 2 filhos');
  });

  it('the table shows the adult child’s parents in Família', async () => {
    useDesktop();
    await seedGuests(withAdultChild());
    const { el } = await render('en-US');
    const cells = [...(el.querySelector('tr[data-guest="g"]')?.children ?? [])].map(text);
    expect(cells).toEqual(['Guest G', 'Adult', 'Pending', 'Família A', 'Parents: Guest A', '—']);
  });

  it('shows a placeholder while the copy is not loaded yet', async () => {
    const { el } = await render();
    expect(text(el.querySelector('[data-testid="loading"]'))).toContain('Carregando…');
    // Plain text: a status region that appears with its text is not read, and nothing stays busy.
    expect(el.querySelector('[data-testid="loading"] [role="status"]')).toBeNull();
    expect(el.querySelector('[aria-busy]')).toBeNull();
    expect(el.querySelector('[data-testid="kpis"]')).toBeNull();
    // The skeleton pulses only when motion is welcome (opt in, not declared and cancelled).
    const shapes = [...el.querySelectorAll('[data-testid="loading"] .bg-surface')];
    expect(shapes).toHaveLength(7);
    shapes.forEach(shape => expect(shape.className).toMatch(/(^| )motion-safe:animate-pulse( |$)/));
    shapes.forEach(shape => expect(shape.className).not.toMatch(/(^| )animate-pulse( |$)/));
  });

  it('keeps the placeholder while the copy is empty and never synced', async () => {
    const snapshot = await TestBed.inject(LocalDb).open('device-1');
    TestBed.inject(Store).restore(snapshot);
    TestBed.inject(MutationQueue).restore(snapshot);
    const { el } = await render();
    expect(el.querySelector('[data-testid="loading"]')).not.toBeNull();
  });

  it('says there are no guests yet once synced with an empty list', async () => {
    await seedGuests([]);
    const { el } = await render();
    expect(text(el.querySelector('[data-testid="empty"]'))).toContain('Nenhum convidado ainda');
    expect(text(el.querySelector('[data-testid="empty-add"]'))).toBe('+ Convidado');
  });

  /** Opens "+ Convidado", types a name and adds it. */
  async function addGuest(fixture: ComponentFixture<Guests>, el: HTMLElement, name: string): Promise<void> {
    await click(fixture, el.querySelector('[data-testid="add-guest"]') as HTMLButtonElement);
    const form = el.querySelector('app-guest-new');
    const input = form?.querySelector<HTMLInputElement>('input');
    if (!input) {
      throw new Error('No new guest form');
    }
    input.value = name;
    await click(fixture, form?.querySelector('button[type="submit"]') as HTMLButtonElement);
    await until(() => TestBed.inject(MutationQueue).ops().length > 0);
    await fixture.whenStable();
    fixture.detectChanges();
  }

  it('adds a guest and opens it on its own screen on a phone', async () => {
    await seedGuests();
    const { fixture, el } = await render();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    await addGuest(fixture, el, 'Guest H');
    const [op] = TestBed.inject(MutationQueue).ops();
    expect(op.op.fields).toMatchObject({ name: 'Guest H', order: 9, rsvp: 'pending' });
    expect(navigate).toHaveBeenCalledWith(['/guests', op.op.docId]);
    expect(el.querySelector('app-guest-new')).toBeNull();
    expect(text(kpi(el, 'Convidados'))).toBe('Convidados 8');
  });

  it('adds a guest and shows it in the side panel on desktop; a delete closes the panel', async () => {
    useDesktop();
    await seedGuests();
    const { fixture, el } = await render();
    await addGuest(fixture, el, 'Guest H');
    const panel = el.querySelector('[data-testid="guest-panel"]');
    expect(text(panel?.querySelector('h2'))).toBe('Guest H');

    const remove = [...(panel?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find(
      b => text(b) === 'Excluir convidado'
    );
    await click(fixture, remove as HTMLButtonElement);
    const confirm = [...el.querySelectorAll<HTMLButtonElement>('app-confirm-row button')].find(
      b => text(b) === 'Excluir'
    );
    await click(fixture, confirm as HTMLButtonElement);
    await until(() => TestBed.inject(MutationQueue).ops().length > 1);
    await fixture.whenStable();
    fixture.detectChanges();
    expect(text(el.querySelector('[data-testid="guest-panel"]'))).toBe('Escolha alguém na tabela para ver e editar.');
    expect(text(kpi(el, 'Convidados'))).toBe('Convidados 7');
  });
});
