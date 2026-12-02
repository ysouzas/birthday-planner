import { TestBed } from '@angular/core/testing';

import { AffinityCanvas } from '@pages/affinity/affinity-canvas';
import { boxViews, lineViews } from '@pages/affinity/affinity-view';

import { groupList, guestList } from '../helpers/guests';
import { useDeviceLanguage } from '../helpers/language';

import type { BoxMove } from '@pages/affinity/affinity-canvas';

function render(selectedId: string | null = null, linkFromId: string | null = null) {
  useDeviceLanguage('pt-BR');
  const fixture = TestBed.createComponent(AffinityCanvas);
  const boxes = boxViews(groupList(), guestList());
  fixture.componentRef.setInput('boxes', boxes);
  fixture.componentRef.setInput('lines', lineViews(boxes, groupList()));
  fixture.componentRef.setInput('selectedId', selectedId);
  fixture.componentRef.setInput('linkFromId', linkFromId);
  const picked: string[] = [];
  const moved: BoxMove[] = [];
  fixture.componentInstance.picked.subscribe(id => picked.push(id));
  fixture.componentInstance.moved.subscribe(move => moved.push(move));
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const box = (id: string) => el.querySelector(`[data-testid="box-${id}"]`) as Element;
  const fire = (id: string, type: string, clientX = 0, clientY = 0, button = 0) => {
    box(id).dispatchEvent(new MouseEvent(type, { bubbles: true, clientX, clientY, button }));
    fixture.detectChanges();
  };
  return { el, box, fire, picked, moved };
}

describe('AffinityCanvas', () => {
  it('outlines the box being edited and the one a line starts from', () => {
    const { box } = render('f1', 'f2');
    expect(box('f1').querySelector('rect')?.getAttribute('stroke-width')).toBe('3');
    expect(box('f2').querySelector('rect')?.getAttribute('class')).toContain('fill-canvas');
  });

  it('a small wobble is still a tap; a right click does nothing', () => {
    const { fire, picked, moved } = render();
    fire('f1', 'pointerdown', 10, 10);
    fire('f1', 'pointermove', 13, 12);
    fire('f1', 'pointerup', 13, 12);
    fire('f2', 'pointerdown', 0, 0, 2);
    fire('f2', 'pointerup', 0, 0, 2);
    expect(picked).toEqual(['f1']);
    expect(moved).toEqual([]);
  });

  it('the box and its lines follow the pointer while dragged; a cancelled drag saves nothing', () => {
    const { el, box, fire, moved } = render();
    const line = () => el.querySelector('[data-testid="line-f1|f2"]');
    const x1 = Number(line()?.getAttribute('x1'));
    fire('f1', 'pointerdown', 0, 0);
    fire('f1', 'pointermove', 40, 0);
    expect(box('f1').getAttribute('transform')).toBe('translate(40 0)');
    expect(Number(line()?.getAttribute('x1'))).toBe(x1 + 40);
    fire('f1', 'pointercancel');
    expect(box('f1').getAttribute('transform')).toBe('translate(0 0)');
    fire('f1', 'pointerup', 40, 0);
    expect(moved).toEqual([]);
  });
});
