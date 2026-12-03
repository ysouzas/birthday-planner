import { TestBed } from '@angular/core/testing';

import { AffinityCanvas } from '@pages/affinity/affinity-canvas';
import { boxViews, lineViews } from '@pages/affinity/affinity-view';

import { textOf } from '../helpers/dom';
import { FakeWorker } from '../helpers/fake-worker';
import { groupList, guestList } from '../helpers/guests';
import { useDeviceLanguage } from '../helpers/language';
import { affinityGroup } from '../helpers/sync';

import type { LinkChoice } from '@pages/affinity/affinity-canvas';
import type { AffinityGroup } from '@shared/models';

/** Canvas units to the left of and above the first box (jsdom has no layout: one unit is one pixel). */
const MARGIN = 16;

function render(
  groups: AffinityGroup[] = groupList(),
  selectedId: string | null = null,
  linkFromId: string | null = null
) {
  useDeviceLanguage('pt-BR');
  const fixture = TestBed.createComponent(AffinityCanvas);
  const boxes = boxViews(groups, guestList());
  fixture.componentRef.setInput('boxes', boxes);
  fixture.componentRef.setInput('lines', lineViews(boxes, groups));
  fixture.componentRef.setInput('selectedId', selectedId);
  fixture.componentRef.setInput('linkFromId', linkFromId);
  const picked: string[] = [];
  const linked: LinkChoice[] = [];
  fixture.componentInstance.picked.subscribe(id => picked.push(id));
  fixture.componentInstance.linked.subscribe(choice => linked.push(choice));
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const box = (id: string) => el.querySelector(`[data-testid="box-${id}"]`) as Element;
  /** The middle of a box on screen. */
  const middleOf = (id: string) => {
    const [x, y] = (box(id).getAttribute('transform') ?? '').match(/-?\d+(\.\d+)?/g)?.map(Number) ?? [0, 0];
    const rect = box(id).querySelector('rect');
    const width = Number(rect?.getAttribute('width'));
    const height = Number(rect?.getAttribute('height'));
    return { clientX: x + MARGIN + width / 2, clientY: y + MARGIN + height / 2 };
  };
  const fire = (id: string, type: string, at = { clientX: 0, clientY: 0 }, button = 0) => {
    box(id).dispatchEvent(new MouseEvent(type, { bubbles: true, button, ...at }));
    fixture.detectChanges();
  };
  /** Presses `from` and lets go over `to` (or over nothing). */
  const pull = (from: string, to: { clientX: number; clientY: number }) => {
    const start = middleOf(from);
    fire(from, 'pointerdown', start);
    fire(from, 'pointermove', { clientX: start.clientX + 20, clientY: start.clientY });
    fire(from, 'pointermove', to);
    fire(from, 'pointerup', to);
  };
  const q = (selector: string) => el.querySelector<HTMLElement>(selector);
  return { el, box, q, fire, pull, middleOf, picked, linked, fixture };
}

describe('AffinityCanvas', () => {
  it('keeps the lines in the background; the lines of the picked box stand out', () => {
    const groups = [
      ...groupList(),
      affinityGroup('f3', { order: 3, name: 'Família C', links: [{ groupId: 'f2', kind: 'friends' }] }),
    ].map(group =>
      group.id === 'f2' ? { ...group, links: [...group.links, { groupId: 'f3', kind: 'friends' as const }] } : group
    );
    const line = (el: HTMLElement, key: string) => el.querySelector(`[data-testid="line-${key}"]`);
    const calm = render(groups).el;
    expect(line(calm, 'f1|f2')?.getAttribute('class')).toBe('stroke-muted');
    const picked = render(groups, 'f3').el;
    expect(line(picked, 'f2|f3')?.getAttribute('class')).toBe('stroke-ink');
    expect(line(picked, 'f2|f3')?.getAttribute('stroke-width')).toBe('2.5');
    expect(line(picked, 'f1|f2')?.getAttribute('class')).toBe('stroke-line-strong');
  });

  it('draws a family line thicker, solid, and offers family first when a line is dropped', () => {
    const groups = groupList().map(group => ({
      ...group,
      links: group.links.map(link => ({ ...link, kind: 'family' as const })),
    }));
    const { q, pull, middleOf, linked } = render(groups);
    const line = q('[data-kind="family"]');
    expect(line?.getAttribute('stroke-width')).toBe('3');
    expect(line?.getAttribute('stroke-dasharray')).toBeNull();
    const [from, to] = groups.map(group => group.id);
    pull(from, middleOf(to));
    const kinds = [...(q('[data-testid="link-chooser"]')?.querySelectorAll('[data-testid^="drop-as-"]') ?? [])];
    expect(kinds.map(button => button.getAttribute('data-testid'))).toEqual([
      'drop-as-family',
      'drop-as-friends',
      'drop-as-acquaintances',
    ]);
    q('[data-testid="drop-as-family"]')?.click();
    expect(linked).toEqual([{ from, to, kind: 'family' }]);
  });

  it('outlines the box being edited and the one a line starts from', () => {
    const { box } = render(groupList(), 'f1', 'f2');
    expect(box('f1').querySelector('rect')?.getAttribute('stroke-width')).toBe('3');
    expect(box('f2').querySelector('rect')?.getAttribute('class')).toContain('fill-canvas');
  });

  it('arranges the boxes by itself: side by side, apart, a line from edge to edge', () => {
    const { el, box } = render();
    const line = el.querySelector('[data-testid="line-f1|f2"]');
    const xOf = (id: string) =>
      Number(
        box(id)
          .getAttribute('transform')
          ?.match(/-?\d+(\.\d+)?/)?.[0]
      );
    const [left, right] = xOf('f1') < xOf('f2') ? ['f1', 'f2'] : ['f2', 'f1'];
    const width = Number(box(left).querySelector('rect')?.getAttribute('width'));
    const ends = [Number(line?.getAttribute('x1')), Number(line?.getAttribute('x2'))].sort((a, b) => a - b);
    expect(ends).toEqual([xOf(left) + width, xOf(right)]);
  });

  it('a saved place does not matter', () => {
    const moved = groupList().map(group => ({ ...group, position: { x: 5000, y: 5000 } }));
    expect(render(moved).box('f1').getAttribute('transform')).toBe(render().box('f1').getAttribute('transform'));
  });

  it('a small wobble is still a tap; a right click does nothing', () => {
    const { fire, picked, linked, middleOf } = render();
    const at = middleOf('f1');
    fire('f1', 'pointerdown', at);
    fire('f1', 'pointermove', { clientX: at.clientX + 3, clientY: at.clientY + 2 });
    fire('f1', 'pointerup', at);
    fire('f2', 'pointerdown', at, 2);
    fire('f2', 'pointerup', at, 2);
    expect(picked).toEqual(['f1']);
    expect(linked).toEqual([]);
  });

  it('pulls a line from one box to another and asks the kind there', () => {
    const groups = [...groupList(), affinityGroup('f3', { order: 3, name: 'Família C' })];
    const { q, el, pull, middleOf, fire, picked, linked, fixture } = render(groups);
    const start = middleOf('f1');
    fire('f1', 'pointerdown', start);
    fire('f1', 'pointermove', middleOf('f3'));
    expect(q('[data-testid="pulled-line"]')).not.toBeNull();
    expect(q('[data-testid="box-f3"] rect')?.getAttribute('stroke-width')).toBe('3');
    fire('f1', 'pointerup', middleOf('f3'));
    expect(q('[data-testid="pulled-line"]')).toBeNull();
    expect(textOf(q('[data-testid="link-chooser"]'))).toContain('Como Família A e Família C se conhecem?');
    expect(el.querySelector('[data-testid="drop-unlink"]')).toBeNull();
    q('[data-testid="drop-as-acquaintances"]')?.click();
    fixture.detectChanges();
    expect(linked).toEqual([{ from: 'f1', to: 'f3', kind: 'acquaintances' }]);
    expect(q('[data-testid="link-chooser"]')).toBeNull();
    expect(picked).toEqual([]);
    pull('f3', middleOf('f2'));
    q('[data-testid="drop-cancel"]')?.click();
    fixture.detectChanges();
    expect(q('[data-testid="link-chooser"]')).toBeNull();
    expect(linked).toHaveLength(1);
  });

  it('a pull onto two linked boxes shows the kind they have and can remove the line', () => {
    const { q, pull, middleOf, linked, fixture } = render();
    pull('f2', middleOf('f1'));
    expect(q('[data-testid="drop-as-friends"]')?.getAttribute('aria-pressed')).toBe('true');
    q('[data-testid="drop-unlink"]')?.click();
    fixture.detectChanges();
    expect(linked).toEqual([{ from: 'f2', to: 'f1', kind: null }]);
  });

  it('a pull let go over no box, or back on its own box, draws nothing', () => {
    const { q, pull, middleOf, linked, picked } = render();
    pull('f1', { clientX: 5, clientY: 5000 });
    pull('f1', middleOf('f1'));
    expect(q('[data-testid="link-chooser"]')).toBeNull();
    expect(linked).toEqual([]);
    expect(picked).toEqual([]);
  });

  it('outlines a box with the field border: it is a control to tap and pull', () => {
    const { box } = render();
    expect(box('f1').querySelector('rect')?.getAttribute('class')).toBe('fill-surface stroke-line-field');
  });

  it('focuses the kind the line already has when the chooser opens, else the first kind', () => {
    const linkedBoxes = render();
    linkedBoxes.pull('f2', linkedBoxes.middleOf('f1'));
    expect(document.activeElement).toBe(linkedBoxes.q('[data-testid="drop-as-friends"]'));

    const groups = [...groupList(), affinityGroup('f3', { order: 3, name: 'Família C' })];
    const fresh = render(groups);
    fresh.pull('f1', fresh.middleOf('f3'));
    expect(document.activeElement).toBe(fresh.q('[data-testid="drop-as-family"]'));
  });

  it('Esc anywhere closes the chooser without a line, and the focus goes back to where it was', () => {
    const { q, pull, middleOf, linked, fixture } = render();
    const before = document.createElement('button');
    document.body.append(before);
    before.focus();
    pull('f2', middleOf('f1'));
    expect(document.activeElement).not.toBe(before);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(q('[data-testid="link-chooser"]')).toBeNull();
    expect(linked).toEqual([]);
    expect(document.activeElement).toBe(before);
    before.remove();
  });

  it('after a choice with nothing to go back to, the focus goes to the drawing', () => {
    const { q, pull, middleOf, fixture } = render();
    (document.activeElement as HTMLElement | null)?.blur();
    pull('f2', middleOf('f1'));
    q('[data-testid="drop-as-acquaintances"]')?.click();
    fixture.detectChanges();
    const drawing = q('[data-testid="affinity-canvas"]');
    expect(drawing?.getAttribute('tabindex')).toBe('-1');
    expect(document.activeElement).toBe(drawing);
  });

  it('Esc with the chooser closed does nothing', () => {
    const { linked, fixture } = render();
    const before = document.createElement('button');
    document.body.append(before);
    before.focus();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(document.activeElement).toBe(before);
    expect(linked).toEqual([]);
    before.remove();
  });
});

describe('AffinityCanvas with a Web Worker', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('draws once the worker answers, and keeps the last drawing while a new layout computes', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    const { fixture, box } = render();
    // Nothing is laid out on the main thread: the boxes wait for the worker's answer.
    expect(box('f1')).toBeNull();
    await fixture.whenStable();
    fixture.detectChanges();
    const placed = box('f1')?.getAttribute('transform');
    expect(placed).toBeTruthy();
    expect(FakeWorker.last?.jobs).toHaveLength(1);

    // New lines: a new job; until it lands the boxes stay where they were.
    const groups = groupList().map(group => ({ ...group, links: [] }));
    const boxes = boxViews(groups, guestList());
    fixture.componentRef.setInput('boxes', boxes);
    fixture.componentRef.setInput('lines', lineViews(boxes, groups));
    fixture.detectChanges();
    expect(box('f1')?.getAttribute('transform')).toBe(placed);
    await fixture.whenStable();
    fixture.detectChanges();
    expect(FakeWorker.last?.jobs).toHaveLength(2);
    expect(box('f1')).not.toBeNull();

    fixture.destroy();
    expect(FakeWorker.last?.terminated).toBe(true);
  });
});
