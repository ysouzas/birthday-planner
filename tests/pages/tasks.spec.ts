import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';

import { ANNOUNCE_DELAY_MS, Announcer } from '@core/announcer';
import { EventState } from '@core/event-state';
import { Store } from '@core/store';
import { TasksState } from '@core/tasks-state';
import { Toasts } from '@core/toasts';
import { Tasks } from '@pages/tasks/tasks';
import { suggestedTasks } from '@shared/tasks';

import { useDeviceLanguage } from '../helpers/language';
import { eventDoc, T0, T1 } from '../helpers/sync';

import type { ComponentFixture } from '@angular/core/testing';
import type { EventDoc, Task } from '@shared/models';

const PARTY_DATE = '2027-03-20';

function task(id: string, overrides: Partial<Task> = {}): Task {
  return {
    id,
    eventId: 'party-1',
    updatedAt: T0,
    updatedBy: 'Guest A',
    title: `Task ${id}`,
    dueDate: null,
    assignee: null,
    done: false,
    order: 1,
    ...overrides,
  };
}

/** Today is 2026-12-02 on the device. */
const SEEDED: Task[] = [
  task('late', { title: 'Book the venue', dueDate: '2026-11-29', order: 1 }),
  task('soon', { title: 'Pay the deposit', dueDate: '2026-12-07', order: 2 }),
  task('later', { title: 'Order the cake', dueDate: '2027-01-15', order: 3 }),
  task('undated', { title: 'Chase the RSVPs', order: 4, notes: 'Call Guest A', budgetCategory: 'invitations' }),
  task('done', { title: 'Make the guest list', done: true, order: 5 }),
];

function setup(tasks: Task[] = SEEDED, options: { syncedAt?: string | null; event?: EventDoc | null } = {}) {
  const state = {
    tasks: signal<readonly Task[]>(tasks),
    put: vi.fn(async () => 'new-id'),
    patch: vi.fn(async () => undefined),
    remove: vi.fn(async (): Promise<string | undefined> => 'op-delete'),
  };
  const event = signal<EventDoc | null>(options.event === undefined ? eventDoc({ date: PARTY_DATE }) : options.event);
  TestBed.configureTestingModule({
    providers: [
      { provide: TasksState, useValue: state },
      { provide: EventState, useValue: { event } },
      { provide: Store, useValue: { syncedAt: signal(options.syncedAt === undefined ? T1 : options.syncedAt) } },
    ],
  });
  return state;
}

function render(language: string): { fixture: ComponentFixture<Tasks>; el: HTMLElement } {
  useDeviceLanguage(language);
  const fixture = TestBed.createComponent(Tasks);
  fixture.detectChanges();
  return { fixture, el: fixture.nativeElement as HTMLElement };
}

const q = <E extends Element = HTMLElement>(el: Element, selector: string): E => {
  const found = el.querySelector<E>(selector);
  if (!found) {
    throw new Error(`Missing ${selector}`);
  }
  return found;
};

function type(field: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string): void {
  field.value = value;
  field.dispatchEvent(new Event('input'));
  field.dispatchEvent(new Event('change'));
}

async function click(fixture: ComponentFixture<Tasks>, target: Element): Promise<void> {
  (target as HTMLElement).click();
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
}

describe('Tasks', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 2, 10, 0));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows the progress and the sections in Portuguese', () => {
    setup();
    const { el } = render('pt-BR');
    expect(q(el, 'h1').textContent).toContain('Tarefas');
    expect(q(el, '[data-testid="task-add"]').textContent).toContain('+ Tarefa');
    const progress = q(el, '[data-testid="task-progress"]');
    expect(progress.textContent).toContain('1 de 5 feitas');
    expect(progress.textContent).toContain('faltam 4');
    expect(q(progress, '[role="progressbar"]').getAttribute('aria-valuenow')).toBe('1');
    // Forced colours drop backgrounds: the track gets a border and the fill the system text colour.
    expect(q(progress, '[role="progressbar"]').className).toContain('forced-colors:border');
    expect(q(progress, '[role="progressbar"] > div').className).toContain('forced-colors:bg-[color:CanvasText]');
    const titles = [...el.querySelectorAll('h2')].map(h => h.textContent?.trim());
    expect(titles).toEqual(['Atrasadas', 'Esta semana', 'Depois', 'Sem prazo', 'Feitas · 1']);
  });

  it('shows English on any other device', () => {
    setup();
    const { el } = render('en-US');
    expect(q(el, 'h1').textContent).toContain('Tasks');
    expect(q(el, '[data-testid="task-progress"]').textContent).toContain('1 of 5 done');
    expect(q(el, '[data-testid="section-overdue"] h2').textContent).toContain('Overdue');
    expect(q(el, '[data-testid="task-later"] [data-testid="task-due-pill"]').textContent).toContain('in 44 days');
  });

  it('puts each task in its section by date, with the due pill tone', () => {
    setup();
    const { el } = render('pt-BR');
    const pill = (id: string) => q(el, `[data-testid="task-${id}"] [data-testid="task-due-pill"]`);
    expect(q(el, '[data-testid="section-overdue"]').textContent).toContain('Book the venue');
    expect(pill('late').textContent).toContain('há 3 dias');
    expect(pill('late').className).toContain('pill-bad');
    expect(q(el, '[data-testid="section-thisWeek"]').textContent).toContain('Pay the deposit');
    expect(pill('soon').textContent).toContain('em 5 dias');
    expect(pill('soon').className).toContain('pill-warn');
    expect(q(el, '[data-testid="section-later"]').textContent).toContain('Order the cake');
    expect(pill('undated').textContent).toContain('sem data');
    expect(pill('undated').className).toContain('pill-neutral');
  });

  it('moves a task to overdue when the day passes', () => {
    setup([task('soon', { dueDate: '2026-12-03' })]);
    vi.setSystemTime(new Date(2026, 11, 4, 9, 0));
    const { el } = render('pt-BR');
    expect(el.querySelector('[data-testid="section-overdue"]')?.textContent).toContain('ontem');
    expect(el.querySelector('[data-testid="section-thisWeek"]')).toBeNull();
  });

  it('keeps the done tasks collapsed, struck through when opened', async () => {
    setup();
    const { fixture, el } = render('pt-BR');
    expect(el.querySelector('[data-testid="task-done"]')).toBeNull();
    await click(fixture, q(el, '[data-testid="section-done"] h2 button'));
    const title = q(el, '[data-testid="task-done"] [data-testid="task-open"] span span');
    expect(title.className).toContain('line-through');
    expect(el.querySelector('[data-testid="task-done"] [data-testid="task-due-pill"]')).toBeNull();
  });

  it('marks a task done and back with a patch of `done` only', async () => {
    const state = setup();
    const { fixture, el } = render('pt-BR');
    const box = q(el, '[data-testid="task-late"] [data-testid="task-check"]');
    expect(box.getAttribute('aria-checked')).toBe('false');
    expect(box.getAttribute('aria-label')).toBe('Marcar como feita: Book the venue');
    await click(fixture, box);
    expect(state.patch).toHaveBeenCalledWith('late', { done: true });

    await click(fixture, q(el, '[data-testid="section-done"] h2 button'));
    await click(fixture, q(el, '[data-testid="task-done"] [data-testid="task-check"]'));
    expect(state.patch).toHaveBeenCalledWith('done', { done: false });
  });

  it('creates a task at the end of the list', async () => {
    const state = setup();
    const { fixture, el } = render('pt-BR');
    await click(fixture, q(el, '[data-testid="task-add"]'));
    type(q<HTMLInputElement>(el, '[data-testid="task-title"]'), '  Rent the chairs ');
    type(q<HTMLInputElement>(el, '[data-testid="task-due"]'), '2027-02-01');
    type(q<HTMLSelectElement>(el, '[data-testid="task-category"]'), 'decor');
    await click(fixture, q(el, '[data-testid="task-save"]'));
    expect(state.put).toHaveBeenCalledWith({
      title: 'Rent the chairs',
      dueDate: '2027-02-01',
      assignee: null,
      done: false,
      order: 6,
      budgetCategory: 'decor',
    });
    expect(el.querySelector('app-task-form')).toBeNull();
  });

  it('does not create a task without a title', async () => {
    const state = setup();
    const { fixture, el } = render('pt-BR');
    await click(fixture, q(el, '[data-testid="task-add"]'));
    q(el, '[data-testid="task-due"]').focus();
    await click(fixture, q(el, '[data-testid="task-save"]'));
    expect(state.put).not.toHaveBeenCalled();
    expect(q(el, '#task-title-error').textContent).toContain('Escreva o que precisa ser feito.');
    expect(document.activeElement).toBe(q(el, '[data-testid="task-title"]'));
  });

  it('marks the title as required and reads its error out after leaving it, never once the form is gone', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    setup();
    const { fixture, el } = render('en-US');
    await click(fixture, q(el, '[data-testid="task-add"]'));
    const title = q<HTMLInputElement>(el, '[data-testid="task-title"]');
    expect(title.getAttribute('aria-invalid')).toBe('false');
    expect([...q(el, '[data-testid="task-notes"]').classList]).toEqual(
      expect.arrayContaining(['field-sizing-content', 'min-h-[3lh]', 'max-h-[10lh]'])
    );
    expect(q(el, '[data-testid="required-note"]').textContent).toContain('Fields marked * are required.');
    const announcer = TestBed.inject(Announcer);

    title.dispatchEvent(new Event('blur'));
    fixture.detectChanges();
    expect(title.getAttribute('aria-invalid')).toBe('true');
    vi.advanceTimersByTime(ANNOUNCE_DELAY_MS);
    expect(announcer.message()).toMatch(/^Task: /);

    title.dispatchEvent(new Event('blur'));
    await click(
      fixture,
      [...el.querySelectorAll('app-task-form button')].find(b => b.textContent?.trim() === 'Cancel') ?? el
    );
    vi.advanceTimersByTime(ANNOUNCE_DELAY_MS);
    expect(announcer.message()).toBe('');
  });

  it('edits a task inline and sends only the changed fields', async () => {
    const state = setup();
    const { fixture, el } = render('en-US');
    const row = q(el, '[data-testid="task-undated"]');
    await click(fixture, q(row, '[data-testid="task-open"]'));
    expect(q<HTMLInputElement>(el, '[data-testid="task-title"]').value).toBe('Chase the RSVPs');
    expect(q<HTMLTextAreaElement>(el, '[data-testid="task-notes"]').value).toBe('Call Guest A');
    type(q<HTMLInputElement>(el, '[data-testid="task-title"]'), 'Chase the last RSVPs');
    type(q<HTMLInputElement>(el, '[data-testid="task-due"]'), '2026-12-05');
    type(q<HTMLTextAreaElement>(el, '[data-testid="task-notes"]'), ' ');
    type(q<HTMLSelectElement>(el, '[data-testid="task-category"]'), '');
    await click(fixture, q(el, '[data-testid="task-save"]'));
    expect(state.patch).toHaveBeenCalledWith('undated', {
      title: 'Chase the last RSVPs',
      dueDate: '2026-12-05',
      notes: null,
      budgetCategory: null,
    });
    expect(el.querySelector('app-task-form')).toBeNull();
  });

  it('closes the form without a write when nothing changed', async () => {
    const state = setup();
    const { fixture, el } = render('en-US');
    await click(fixture, q(q(el, '[data-testid="task-late"]'), '[data-testid="task-open"]'));
    await click(fixture, q(el, '[data-testid="task-save"]'));
    expect(state.patch).not.toHaveBeenCalled();
    expect(el.querySelector('app-task-form')).toBeNull();
  });

  it('deletes a task only after the confirmation', async () => {
    const state = setup();
    const { fixture, el } = render('pt-BR');
    await click(fixture, q(q(el, '[data-testid="task-late"]'), '[data-testid="task-open"]'));
    await click(fixture, q(el, '[data-testid="task-delete"]'));
    expect(state.remove).not.toHaveBeenCalled();
    const confirm = q(el, 'app-confirm-row');
    expect(confirm.textContent).toContain('Excluir “Book the venue”?');
    const [cancel] = [...confirm.querySelectorAll('button')].slice(1);
    await click(fixture, cancel);
    expect(el.querySelector('app-confirm-row')).toBeNull();
    expect(state.remove).not.toHaveBeenCalled();

    await click(fixture, q(el, '[data-testid="task-delete"]'));
    await click(fixture, q(q(el, 'app-confirm-row'), 'button'));
    expect(state.remove).toHaveBeenCalledWith('late');
    await vi.waitFor(() =>
      expect(TestBed.inject(Toasts).toasts()[0]?.message).toBe('Book the venue foi para a lixeira')
    );
    expect(TestBed.inject(Toasts).toasts()[0]?.action?.label).toBe('Desfazer');
  });

  it('after a delete the next task takes the focus, else the previous one, else the title', async () => {
    const state = setup();
    const { fixture, el } = render('en-US');
    const openButton = (id: string): HTMLElement => q(q(el, `[data-testid="task-${id}"]`), '[data-testid="task-open"]');
    const deleteTask = async (id: string): Promise<void> => {
      await click(fixture, openButton(id));
      await click(fixture, q(el, '[data-testid="task-delete"]'));
      await click(fixture, q(q(el, 'app-confirm-row'), 'button'));
    };

    await deleteTask('late');
    expect(document.activeElement).toBe(openButton('soon'));

    state.tasks.set(SEEDED.filter(item => item.id === 'undated'));
    fixture.detectChanges();
    await deleteTask('undated');
    expect(document.activeElement).toBe(q(el, 'h1'));
  });

  it('closing the form gives the focus back to the row that opened it', async () => {
    setup();
    const { fixture, el } = render('en-US');
    const cancelButton = (): HTMLElement => {
      const found = [...q(el, 'app-task-form').querySelectorAll('button')].find(b => b.textContent.trim() === 'Cancel');
      if (!found) {
        throw new Error('No Cancel');
      }
      return found;
    };
    const open = q(q(el, '[data-testid="task-soon"]'), '[data-testid="task-open"]');
    await click(fixture, open);
    await click(fixture, cancelButton());
    expect(el.querySelector('app-task-form')).toBeNull();
    expect(document.activeElement).toBe(open);

    await click(fixture, q(el, '[data-testid="task-add"]'));
    await click(fixture, cancelButton());
    expect(document.activeElement).toBe(q(el, '[data-testid="task-add"]'));
  });

  it('offers the suggestions on an empty list and adds them translated', async () => {
    const state = setup([]);
    const { fixture, el } = render('pt-BR');
    expect(q(el, '[data-testid="task-empty"]').textContent).toContain('Nenhuma tarefa ainda.');
    await click(fixture, q(el, '[data-testid="task-suggest"]'));
    const drafts = suggestedTasks(PARTY_DATE);
    await vi.waitFor(() => expect(state.put).toHaveBeenCalledTimes(drafts.length));
    expect(state.put).toHaveBeenNthCalledWith(1, {
      title: 'Fechar o espaço',
      dueDate: null,
      assignee: null,
      done: false,
      order: 1,
      budgetCategory: 'venue',
    });
    const headcount = drafts.find(draft => draft.key === 'confirmHeadcount');
    expect(state.put).toHaveBeenCalledWith({
      title: 'Confirmar o número de pessoas (7 dias úteis antes)',
      dueDate: headcount?.dueDate,
      assignee: null,
      done: false,
      order: headcount?.order,
    });
    expect(headcount?.dueDate).toBe('2027-03-11');
  });

  it('adds English suggestions on an English device', async () => {
    const state = setup([]);
    const { fixture, el } = render('en-US');
    await click(fixture, q(el, '[data-testid="task-suggest"]'));
    expect(state.put).toHaveBeenCalledWith(expect.objectContaining({ title: 'Book the venue' }));
  });

  it('waits for the first sync before offering suggestions', () => {
    setup([], { syncedAt: null });
    const { el } = render('pt-BR');
    expect(el.querySelector('[data-testid="task-suggest"]')).toBeNull();
  });
});
