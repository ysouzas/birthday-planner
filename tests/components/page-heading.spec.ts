import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { PageHeadingDirective } from '@components/page-heading/page-heading';

@Component({
  imports: [PageHeadingDirective],
  template: '<button type="button">Add</button><h1 appPageHeading>Guests</h1>',
})
class GuestsScreen {}

@Component({ imports: [PageHeadingDirective], template: '<h1 appPageHeading class="font-display">Tasks</h1>' })
class TasksScreen {}

async function start() {
  TestBed.configureTestingModule({
    providers: [
      provideRouter([
        { path: 'guests', component: GuestsScreen },
        { path: 'tasks', component: TasksScreen },
      ]),
    ],
  });
  const harness = await RouterTestingHarness.create('/guests');
  const root = harness.fixture.nativeElement as HTMLElement;
  return { harness, heading: () => root.querySelector('h1') };
}

describe('PageHeadingDirective', () => {
  it('is focusable from script only, without a focus ring of its own, keeping its classes', async () => {
    const { harness, heading } = await start();
    await harness.navigateByUrl('/tasks');
    expect(heading()?.getAttribute('tabindex')).toBe('-1');
    expect(heading()?.className).toContain('outline-none');
    expect(heading()?.className).toContain('font-display');
  });

  it('leaves the focus alone on the first load', async () => {
    const { heading } = await start();
    expect(document.activeElement).not.toBe(heading());
  });

  it('focuses the heading of the new screen after a navigation', async () => {
    const { harness, heading } = await start();
    await harness.navigateByUrl('/tasks');
    expect(heading()?.textContent).toBe('Tasks');
    expect(document.activeElement).toBe(heading());
  });

  it('does not take the focus back on a filter change of the same screen', async () => {
    const { harness, heading } = await start();
    await harness.navigateByUrl('/tasks');
    const button = document.createElement('button');
    document.body.append(button);
    button.focus();
    await harness.navigateByUrl('/tasks?done=1');
    expect(document.activeElement).toBe(button);
    expect(heading()?.textContent).toBe('Tasks');
    button.remove();
  });
});
