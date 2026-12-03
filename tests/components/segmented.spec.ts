import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { Segmented } from '@components/segmented/segmented';

import type { SegmentOption } from '@components/segmented/segmented';

type Layout = 'separate' | 'rows';

@Component({
  imports: [Segmented],
  template: `<span id="label">Layout</span>
    <app-segmented labelledBy="label" [options]="options" [value]="value()" (changed)="value.set($event)" />`,
})
class Host {
  readonly options: SegmentOption<Layout>[] = [
    { value: 'separate', label: 'Mesas separadas' },
    { value: 'rows', label: 'Em fila' },
  ];
  readonly value = signal<Layout>('separate');
}

function render() {
  const fixture = TestBed.createComponent(Host);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const radios = () => [...el.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
  return { fixture, el, radios };
}

describe('Segmented', () => {
  it('is a named radio group with the chosen option checked and the only one in the tab order', () => {
    const { el, radios } = render();
    expect(el.querySelector('[role="radiogroup"]')?.getAttribute('aria-labelledby')).toBe('label');
    expect(radios().map(r => r.getAttribute('aria-checked'))).toEqual(['true', 'false']);
    expect(radios().map(r => r.tabIndex)).toEqual([0, -1]);
  });

  it('outlines only the chosen option in forced colours, where its shadow and ring are dropped', () => {
    const { radios } = render();
    expect(radios().map(r => r.className.includes('forced-colors:outline-2'))).toEqual([true, false]);
  });

  it('chooses on click', () => {
    const { fixture, radios } = render();
    radios()[1].click();
    fixture.detectChanges();
    expect(fixture.componentInstance.value()).toBe('rows');
    expect(radios()[1].getAttribute('aria-checked')).toBe('true');
  });

  it('moves and chooses with the arrow keys, wrapping around', () => {
    const { fixture, radios } = render();
    radios()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    fixture.detectChanges();
    expect(fixture.componentInstance.value()).toBe('rows');
    expect(document.activeElement).toBe(radios()[1]);
    radios()[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    fixture.detectChanges();
    expect(fixture.componentInstance.value()).toBe('separate');
  });
});
