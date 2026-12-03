import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { MutationQueue } from '@core/mutation-queue';
import { Toasts } from '@core/toasts';
import { Affinity } from '@pages/affinity/affinity';

import { textOf } from '../helpers/dom';
import { guestList, seedGuests } from '../helpers/guests';
import { useDeviceLanguage } from '../helpers/language';
import { settle, useFakeIndexedDb } from '../helpers/sync';

import type { ComponentFixture } from '@angular/core/testing';

async function render(language = 'pt-BR') {
  useDeviceLanguage(language);
  const fixture: ComponentFixture<Affinity> = TestBed.createComponent(Affinity);
  fixture.detectChanges();
  await fixture.whenStable();
  const el = fixture.nativeElement as HTMLElement;
  const refresh = async () => {
    await settle();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const q = <E extends Element = HTMLElement>(selector: string): E => {
    const found = el.querySelector<E>(selector);
    if (!found) {
      throw new Error(`Missing ${selector}`);
    }
    return found;
  };
  const click = async (selector: string) => {
    q(selector).click();
    await refresh();
  };
  const choose = async (selector: string, value: string) => {
    const field = q<HTMLSelectElement | HTMLInputElement>(selector);
    field.value = value;
    field.dispatchEvent(new Event('change'));
    await refresh();
  };
  const pointer = (selector: string, type: string, clientX = 0, clientY = 0) =>
    q(selector).dispatchEvent(new MouseEvent(type, { bubbles: true, clientX, clientY }));
  /** A tap on a box of the drawing: down and up without moving. */
  const tap = async (boxId: string) => {
    pointer(`[data-testid="box-${boxId}"]`, 'pointerdown');
    pointer(`[data-testid="box-${boxId}"]`, 'pointerup');
    await refresh();
  };
  return { fixture, el, q, click, choose, pointer, tap, refresh };
}

const queued = () =>
  TestBed.inject(MutationQueue)
    .ops()
    .map(({ op }) => ({ target: op.target, docId: op.docId, action: op.action, fields: op.fields }));

describe('Affinity', () => {
  useFakeIndexedDb();

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    await seedGuests();
  });

  it('draws the boxes with their people and the lines, with a legend in words', async () => {
    const { el, q } = await render();
    expect(textOf(q('h1'))).toBe('Afinidade');
    expect(textOf(q('[data-testid="box-f1"]'))).toBe('Família A Guest A Guest B Child C');
    expect(textOf(q('[data-testid="box-f2"]'))).toBe('Família B Guest D Guest E Baby F');
    const line = q('[data-testid="line-f1|f2"]');
    expect(line.getAttribute('data-kind')).toBe('friends');
    expect(line.getAttribute('stroke-dasharray')).toBeNull();
    expect(textOf(q('[data-testid="legend"]'))).toBe(
      'Família (mais forte) Amigos Conhecidos A família dos donos da festa (em verde) liga a todas.'
    );
    expect(textOf(q('[data-testid="without-box"]'))).toBe('2 pessoas sem família.');
    expect(q('[data-testid="affinity-canvas"]').getAttribute('aria-label')).toContain('2 caixas e 1 ligações');
    expect(el.querySelector('[data-testid="hosts-mark"]')).toBeNull();
  });

  it('marks the hosts’ box "liga a todos", in green, with no delete', async () => {
    await seedGuests(guestList().map(g => (g.id === 'd' ? { ...g, host: true } : g)));
    const { el, q, tap } = await render();
    expect(textOf(q('[data-testid="box-f2"] [data-testid="hosts-mark"]'))).toBe('liga a todos');
    await tap('f2');
    expect(textOf(q('[data-testid="panel-hosts"]'))).toContain('liga a todas as famílias');
    // Always green, and it cannot be deleted (it always exists).
    expect(q('[data-testid="box-f2"] rect').getAttribute('class')).toBe('fill-ok-bg stroke-ok');
    expect(q('[data-testid="box-f1"] rect').getAttribute('class')).toBe('fill-surface stroke-line-field');
    expect(el.querySelector('[data-testid="group-delete"]')).toBeNull();
  });

  it('a tap opens the box in the panel; a line pulled to another box draws it with the kind chosen there', async () => {
    const { q, pointer, tap, refresh, click } = await render();
    await tap('f1');
    expect(textOf(q('[data-testid="panel-title"]'))).toBe('Família A');
    /** The middle of a box on screen (jsdom: one canvas unit per pixel, 16 of margin). */
    const middleOf = (id: string) => {
      const box = q(`[data-testid="box-${id}"]`);
      const [x, y] = (box.getAttribute('transform') ?? '').match(/-?\d+(\.\d+)?/g)?.map(Number) ?? [0, 0];
      const rect = box.querySelector('rect');
      return [x + 16 + Number(rect?.getAttribute('width')) / 2, y + 16 + Number(rect?.getAttribute('height')) / 2];
    };
    const [fromX, fromY] = middleOf('f2');
    const [toX, toY] = middleOf('f1');
    pointer('[data-testid="box-f2"]', 'pointerdown', fromX, fromY);
    pointer('[data-testid="box-f2"]', 'pointermove', toX, toY);
    pointer('[data-testid="box-f2"]', 'pointerup', toX, toY);
    await refresh();
    await click('[data-testid="drop-as-acquaintances"]');
    expect(queued()).toEqual([
      { target: 'group', docId: 'f2', action: 'patch', fields: { link: { groupId: 'f1', kind: 'acquaintances' } } },
    ]);
    expect(q('[data-testid="line-f1|f2"]').getAttribute('data-kind')).toBe('acquaintances');
    // Nothing is saved about where a box sits, and the pull did not pick the other box.
    expect(queued().some(op => 'position' in (op.fields ?? {}))).toBe(false);
    expect(textOf(q('[data-testid="panel-title"]'))).toBe('Família A');
  });

  it('creates a box, then "Ligar a…" and a tap on another box asks the kind', async () => {
    const { el, q, click, tap } = await render();
    await click('[data-testid="add-group"]');
    const [created] = queued();
    expect(created).toMatchObject({
      target: 'group',
      action: 'put',
      fields: { name: 'Família 3', order: 3, links: [] },
    });
    expect(textOf(q('[data-testid="panel-title"]'))).toBe('Família 3');

    await click('[data-testid="link-start"]');
    expect(textOf(q('[data-testid="linking"]'))).toContain('Toque na outra família no desenho');
    await tap('f1');
    expect(textOf(q('[data-testid="linking"]'))).toContain('Como Família 3 e Família A se conhecem?');
    await click('[data-testid="link-as-acquaintances"]');
    expect(queued().at(-1)).toEqual({
      target: 'group',
      docId: created.docId,
      action: 'patch',
      fields: { link: { groupId: 'f1', kind: 'acquaintances' } },
    });
    expect(el.querySelector('[data-testid="linking"]')).toBeNull();
    const line = q(`[data-testid="line-f1|${created.docId}"], [data-testid="line-${created.docId}|f1"]`);
    expect(line.getAttribute('stroke-dasharray')).not.toBeNull();
    expect(textOf(q('[data-testid="panel-title"]'))).toBe('Família 3');
  });

  it('a box linked to every other one cannot start a new line', async () => {
    const { q, tap } = await render();
    await tap('f1');
    expect(q<HTMLButtonElement>('[data-testid="link-start"]').disabled).toBe(true);
  });

  it('changes the kind of a line and removes it', async () => {
    const { q, choose, click, tap } = await render();
    await tap('f1');
    expect(textOf(q('[data-testid="link-f2"]'))).toContain('Família B');
    await choose('[data-testid="link-kind"]', 'acquaintances');
    await click('[data-testid="unlink"]');
    expect(queued().map(op => op.fields)).toEqual([
      { link: { groupId: 'f2', kind: 'acquaintances' } },
      { link: { groupId: 'f2', kind: null } },
    ]);
  });

  it('adds someone with their family, and takes a family unit out', async () => {
    const { el, q, choose, tap, refresh } = await render();
    await tap('f1');
    const options = [...el.querySelectorAll('[data-testid="group-add"] option')].map(textOf);
    expect(options).toEqual(['Escolha alguém sem família', 'Guest G', 'Crew S']);
    await choose('[data-testid="group-add"]', 's');
    expect(queued()).toEqual([{ target: 'guest', docId: 's', action: 'patch', fields: { groupId: 'f1' } }]);
    q<HTMLButtonElement>('[data-testid="unit"] button').click();
    await refresh();
    expect(
      queued()
        .slice(1)
        .map(op => [op.docId, op.fields])
    ).toEqual([
      ['a', { groupId: null }],
      ['b', { groupId: null }],
    ]);
  });

  it('renames, refusing a blank name', async () => {
    const { q, choose, tap } = await render();
    await tap('f1');
    await choose('[data-testid="group-name"]', '  ');
    const input = q('[data-testid="group-name"]');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(textOf(document.getElementById(input.getAttribute('aria-describedby') ?? ''))).toBe(
      'Informe o nome, com até 60 caracteres.'
    );
    await choose('[data-testid="group-name"]', ' Família Z ');
    expect(q('[data-testid="group-name"]').getAttribute('aria-invalid')).toBe('false');
    expect(queued()).toEqual([{ target: 'group', docId: 'f1', action: 'patch', fields: { name: 'Família Z' } }]);
  });

  it('deletes a box after asking, and closes the panel', async () => {
    const { el, q, click, tap } = await render();
    await tap('f2');
    await click('[data-testid="group-delete"]');
    expect(textOf(q('app-confirm-row'))).toContain('Excluir Família B?');
    await click('app-confirm-row button');
    expect(queued()).toEqual([{ target: 'group', docId: 'f2', action: 'delete', fields: undefined }]);
    expect(el.querySelector('[data-testid="box-f2"]')).toBeNull();
    expect(textOf(q('[data-testid="group-panel"]'))).toBe('Escolha uma família para editar.');
    expect(TestBed.inject(Toasts).toasts()[0]?.message).toBe('Família B foi para a lixeira');
  });

  it('the list shows the same and edits the same, a line picked from a list', async () => {
    const { el, q, click, choose } = await render();
    await click('[data-testid="add-group"]');
    const [created] = queued();
    await click('[role="radio"]:last-of-type');
    expect(el.querySelector('[data-testid="affinity-canvas"]')).toBeNull();
    expect(textOf(q('[data-testid="list-f1"]'))).toBe('Família A Guest A, Guest B e Child C Família B (Amigos)');
    expect(textOf(q(`[data-testid="list-${created.docId}"]`))).toBe('Família 3 Ninguém ainda Sem ligações ainda.');
    await click('[data-testid="link-start"]');
    await choose('[data-testid="link-target"]', 'f2');
    await click('[data-testid="link-as-friends"]');
    expect(queued().at(-1)?.fields).toEqual({ link: { groupId: 'f2', kind: 'friends' } });
    expect(textOf(q('[data-testid="list-f2"]'))).toContain('Família 3 (Amigos)');
  });

  it('list view: closing the panel goes back to the card that opened it, a delete to the next card', async () => {
    const { q, click } = await render();
    await click('[role="radio"]:last-of-type');
    await click('[data-testid="list-f1"]');
    await click('[data-testid="panel-close"]');
    expect(document.activeElement).toBe(q('[data-testid="list-f1"]'));

    await click('[data-testid="list-f1"]');
    await click('[data-testid="group-delete"]');
    await click('app-confirm-row button');
    expect(document.activeElement).toBe(q('[data-testid="list-f2"]'));
  });

  it('drawing: closing the panel gives the focus to the drawing (its boxes take none)', async () => {
    const { q, click, tap } = await render();
    await tap('f2');
    await click('[data-testid="panel-close"]');
    expect(document.activeElement).toBe(q('[data-testid="affinity-canvas"]'));
  });

  it('says how to start when there is no box, in English too', async () => {
    await seedGuests(undefined, undefined, []);
    const { q } = await render('en-US');
    expect(textOf(q('h1'))).toBe('Affinity');
    expect(textOf(q('[data-testid="affinity-empty"]'))).toContain('No family yet.');
    expect(textOf(q('[data-testid="without-box"]'))).toBe('8 people in no family.');
  });
});
