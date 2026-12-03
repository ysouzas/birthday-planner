import { TestBed } from '@angular/core/testing';

import { Announcer } from '@core/announcer';
import { boxViews } from '@pages/affinity/affinity-view';
import { GroupPanel } from '@pages/affinity/group-panel';

import { textOf } from '../helpers/dom';
import { groupList, guestList, seedGuests } from '../helpers/guests';
import { useDeviceLanguage } from '../helpers/language';
import { useFakeIndexedDb } from '../helpers/sync';

async function render(language = 'pt-BR', linkToId: string | null = null) {
  useDeviceLanguage(language);
  const fixture = TestBed.createComponent(GroupPanel);
  const boxes = boxViews(groupList(), guestList());
  fixture.componentRef.setInput('box', boxes[0]);
  fixture.componentRef.setInput('boxes', boxes);
  fixture.componentRef.setInput('withoutBox', []);
  fixture.componentRef.setInput('linking', true);
  fixture.componentRef.setInput('linkToId', linkToId);
  const events: string[] = [];
  fixture.componentInstance.linkEnded.subscribe(() => events.push('linkEnded'));
  fixture.componentInstance.closed.subscribe(() => events.push('closed'));
  fixture.detectChanges();
  await fixture.whenStable();
  return { el: fixture.nativeElement as HTMLElement, fixture, events };
}

describe('GroupPanel', () => {
  useFakeIndexedDb();

  beforeEach(async () => {
    await seedGuests();
  });

  it('lists the family units and says when nobody is left to add', async () => {
    const { el } = await render();
    expect([...el.querySelectorAll('[data-testid="unit"]')].map(textOf)).toEqual(['Guest A, Guest B e Child C Tirar']);
    expect(el.querySelector('[data-testid="unit"] button')?.getAttribute('aria-label')).toBe(
      'Tirar Guest A, Guest B e Child C da família'
    );
    expect(textOf(el)).toContain('Todo mundo já está numa família.');
  });

  it('refuses a blank name under the field, as plain text read out once', async () => {
    const { el, fixture } = await render('en-US');
    const announce = vi.spyOn(TestBed.inject(Announcer), 'announce');
    const input = el.querySelector<HTMLInputElement>('[data-testid="group-name"]');
    expect(input?.getAttribute('aria-invalid')).toBe('false');
    expect(input?.getAttribute('autocapitalize')).toBe('words');
    if (input) {
      input.value = '  ';
      input.dispatchEvent(new Event('change'));
    }
    fixture.detectChanges();
    expect(input?.getAttribute('aria-invalid')).toBe('true');
    expect(textOf(document.getElementById(input?.getAttribute('aria-describedby') ?? ''))).toBe(
      'Enter the name, up to 60 characters.'
    );
    expect(el.querySelector('[role="alert"]')).toBeNull();
    expect(announce).toHaveBeenCalledExactlyOnceWith('Family name: Enter the name, up to 60 characters.');
  });

  it('with every other box linked, "Ligar a…" has nowhere to go; cancel and close tell the page', async () => {
    const { el, fixture, events } = await render('en-US');
    expect(textOf(el.querySelector('[data-testid="linking"]'))).toContain('Already linked to every other family.');
    el.querySelector<HTMLButtonElement>('[data-testid="link-cancel"]')?.click();
    el.querySelector<HTMLButtonElement>('[data-testid="panel-close"]')?.click();
    fixture.detectChanges();
    expect(events).toEqual(['linkEnded', 'closed']);
  });
});
