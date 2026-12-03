import { Component, inject, Injector } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { byData, focusAfterRender, neighbourOf } from '@core/list-focus';

describe('list focus', () => {
  it('picks the next item, else the previous one, else none', () => {
    expect(neighbourOf(['a', 'b', 'c'], 'b')).toBe('c');
    expect(neighbourOf(['a', 'b', 'c'], 'c')).toBe('b');
    expect(neighbourOf(['a'], 'a')).toBeNull();
    expect(neighbourOf(['a', 'b'], 'missing')).toBeNull();
  });

  it('finds an element by a data attribute compared as text (an id with quotes is fine)', () => {
    const root = document.createElement('div');
    for (const [name, value] of [
      ['data-guest', 'a'],
      ['data-guest', 'b"]'],
      ['data-test-id', 'c'],
    ]) {
      const item = document.createElement('p');
      item.setAttribute(name, value);
      root.append(item);
    }
    expect(byData(root, 'guest', 'b"]')).toBe(root.children[1]);
    expect(byData(root, 'test-id', 'c')).toBe(root.children[2]);
    expect(byData(root, 'guest', 'z')).toBeNull();
  });

  it('focuses after the next render, falling back when the target is missing', async () => {
    @Component({ template: '<button type="button" id="target">A</button><h1 tabindex="-1">Title</h1>' })
    class Host {
      readonly injector = inject(Injector);
    }
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;

    focusAfterRender(
      fixture.componentInstance.injector,
      () => el.querySelector<HTMLElement>('#target'),
      () => null
    );
    await fixture.whenStable();
    fixture.detectChanges();
    expect(document.activeElement?.id).toBe('target');

    focusAfterRender(
      fixture.componentInstance.injector,
      () => null,
      () => el.querySelector<HTMLElement>('h1')
    );
    fixture.detectChanges();
    expect(document.activeElement?.tagName).toBe('H1');
  });
});
