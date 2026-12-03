import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { Segmented } from '@components/segmented/segmented';

import type { SegmentOption } from '@components/segmented/segmented';

type Layout = 'separate' | 'rows' | 'mixed';

@Component({
  imports: [Segmented],
  template: `<span id="label">Layout</span>
    <app-segmented labelledBy="label" [options]="options" [value]="value()" (changed)="value.set($event)" />`,
})
class Host {
  readonly options: SegmentOption<Layout>[] = [
    { value: 'separate', label: 'Mesas separadas' },
    { value: 'rows', label: 'Em fila' },
    { value: 'mixed', label: 'Misto' },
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
    expect(radios().map(r => r.getAttribute('aria-checked'))).toEqual(['true', 'false', 'false']);
    expect(radios().map(r => r.tabIndex)).toEqual([0, -1, -1]);
  });

  it('outlines only the chosen option in forced colours, where its shadow and ring are dropped', () => {
    const { radios } = render();
    expect(radios().map(r => r.className.includes('forced-colors:outline-2'))).toEqual([true, false, false]);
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
    radios()[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    fixture.detectChanges();
    expect(fixture.componentInstance.value()).toBe('separate');
    radios()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    fixture.detectChanges();
    expect(fixture.componentInstance.value()).toBe('mixed');
    expect(document.activeElement).toBe(radios()[2]);
  });

  it('jumps to the first and last option with Home and End', () => {
    const { fixture, radios } = render();
    const end = new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true });
    radios()[0].dispatchEvent(end);
    fixture.detectChanges();
    expect(end.defaultPrevented).toBe(true);
    expect(fixture.componentInstance.value()).toBe('mixed');
    expect(document.activeElement).toBe(radios()[2]);
    radios()[2].dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    fixture.detectChanges();
    expect(fixture.componentInstance.value()).toBe('separate');
    expect(document.activeElement).toBe(radios()[0]);
  });

  it('leaves other keys alone', () => {
    const { fixture, radios } = render();
    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    radios()[0].dispatchEvent(tab);
    fixture.detectChanges();
    expect(tab.defaultPrevented).toBe(false);
    expect(fixture.componentInstance.value()).toBe('separate');
  });
});
