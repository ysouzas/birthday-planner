import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, ElementRef, inject, Injector, signal } from '@angular/core';

import { PageHeadingDirective } from '@components/page-heading/page-heading';
import { EventState } from '@core/event-state';
import { I18n } from '@core/i18n';
import { byData, focusAfterRender, neighbourOf } from '@core/list-focus';
import { todayIso } from '@core/local-date';
import { Store } from '@core/store';
import { TasksState } from '@core/tasks-state';
import { Undo } from '@core/undo';
import { suggestedTasks, TASK_SECTIONS, taskSection, tasksBySection } from '@shared/tasks';

import { changedFields, daysBetween, newTaskFields, relativeDays } from './task-draft';
import { TaskForm } from './task-form';
import { TASKS_TEXT } from './tasks.i18n';

import type { TaskDraft } from './task-draft';
import type { Id, Task } from '@shared/models';
import type { TaskSection } from '@shared/tasks';

type TextKey = keyof typeof TASKS_TEXT;
type OpenSection = Exclude<TaskSection, 'done'>;

/** The form open on screen: a new task, or the id of the task being edited. */
const NEW_TASK = 'new';
const PERCENT = 100;

const OPEN_SECTIONS = TASK_SECTIONS.filter((section): section is OpenSection => section !== 'done');

const SECTION_TITLE: Record<TaskSection, TextKey> = {
  overdue: 'section_overdue',
  thisWeek: 'section_thisWeek',
  later: 'section_later',
  noDate: 'section_noDate',
  done: 'section_done',
};

/** Overdue is a problem, this week needs attention; later is just a date. */
const DUE_PILL: Record<TaskSection, string> = {
  overdue: 'pill-bad',
  thisWeek: 'pill-warn',
  later: 'pill-neutral',
  noDate: 'pill-neutral',
  done: 'pill-neutral',
};

const isTextKey = (key: string): key is TextKey => Object.hasOwn(TASKS_TEXT, key);

/**
 * "Tasks" (docs/SPEC.md section 7.3, docs/ui.md "Tasks"): progress, the open tasks by due date (overdue, this
 * week, later, no date) and the done ones collapsed. A tap on the box marks a task done; a tap on the title edits it
 * inline. With an empty list it offers the suggested starter tasks.
 */
@Component({
  selector: 'app-tasks',
  imports: [NgTemplateOutlet, PageHeadingDirective, TaskForm],
  templateUrl: './tasks.html',
  host: { class: 'flex w-full flex-col gap-2.5 lg:max-w-2xl' },
})
export class Tasks {
  private readonly i18n = inject(I18n);
  private readonly state = inject(TasksState);
  private readonly eventState = inject(EventState);
  private readonly store = inject(Store);
  private readonly undo = inject(Undo);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly injector = inject(Injector);
  protected readonly t = this.i18n.for(TASKS_TEXT);

  /** The device's calendar day when the screen opened. */
  private readonly today = signal(todayIso());
  protected readonly tasks = this.state.tasks;
  protected readonly sections = computed(() => tasksBySection(this.tasks(), this.today()));
  protected readonly openSections = computed(() =>
    OPEN_SECTIONS.filter(section => this.sections()[section].length > 0)
  );
  protected readonly progress = computed(() => {
    const total = this.tasks().length;
    const done = this.sections().done.length;
    return { total, done, left: total - done, percent: total ? Math.round((done * PERCENT) / total) : 0 };
  });
  /** Suggestions only after a sync: an empty copy that never synced may hide tasks the server already has. */
  protected readonly canSuggest = computed(() => this.store.syncedAt() !== null);

  protected readonly editing = signal<Id | typeof NEW_TASK | null>(null);
  protected readonly doneOpen = signal(false);
  protected readonly busy = signal(false);
  protected readonly newTask = NEW_TASK;

  protected readonly sectionTitleClass =
    'font-display text-[0.8125rem] font-bold tracking-[0.06em] text-muted uppercase';
  protected readonly focusClass = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent';

  protected sectionTitle(section: TaskSection): string {
    return this.t(SECTION_TITLE[section]);
  }

  /** The due pill: how far the date is, in the device language, coloured by the section. */
  protected due(task: Task): { text: string; pillClass: string } {
    if (task.dueDate === null) {
      return { text: this.t('noDate'), pillClass: DUE_PILL.noDate };
    }
    const days = daysBetween(this.today(), task.dueDate);
    return { text: relativeDays(days, this.i18n.locale()), pillClass: DUE_PILL[taskSection(task, this.today())] };
  }

  protected toggle(task: Task): void {
    void this.state.patch(task.id, { done: !task.done });
  }

  protected open(target: Id | typeof NEW_TASK): void {
    this.editing.set(this.editing() === target ? null : target);
  }

  /** The form closes (saved or cancelled): back to the row that opened it, or to "Add" after a new task. */
  protected close(): void {
    const editing = this.editing();
    this.editing.set(null);
    if (editing !== null) {
      this.focusAfter(editing === NEW_TASK ? null : editing, () => byData(this.host, 'testid', 'task-add'));
    }
  }

  protected async create(draft: TaskDraft): Promise<void> {
    await this.state.put(newTaskFields(draft, this.nextOrder()));
    this.close();
  }

  protected async update(task: Task, draft: TaskDraft): Promise<void> {
    const patch = changedFields(task, draft);
    if (Object.keys(patch).length > 0) {
      await this.state.patch(task.id, patch);
    }
    this.close();
  }

  /** The next task on screen takes the focus, else the previous one, else the title. */
  protected async remove(task: Task): Promise<void> {
    const next = neighbourOf(this.visibleIds(), task.id);
    this.editing.set(null);
    this.focusAfter(next, () => this.host.querySelector<HTMLElement>('h1'));
    this.undo.offerDelete(await this.state.remove(task.id), task.title);
  }

  /** The starter list, titles in the device language, due dates from the party date when the rule has one. */
  protected async addSuggestions(): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.busy.set(true);
    try {
      for (const suggestion of suggestedTasks(this.eventState.event()?.date)) {
        const key = `suggest_${suggestion.key}`;
        await this.state.put({
          title: isTextKey(key) ? this.t(key) : suggestion.key,
          dueDate: suggestion.dueDate,
          assignee: null,
          done: false,
          order: suggestion.order,
          ...(suggestion.budgetCategory && { budgetCategory: suggestion.budgetCategory }),
        });
      }
    } finally {
      this.busy.set(false);
    }
  }

  /** Task ids in screen order: the open sections, then the done ones while that list is open. */
  private visibleIds(): Id[] {
    const sections = this.sections();
    const open = this.openSections().flatMap(section => sections[section]);
    return [...open, ...(this.doneOpen() ? sections.done : [])].map(task => task.id);
  }

  /** Focuses the row of task `id` (its title button) once rendered, else `fallback`. */
  private focusAfter(id: Id | null, fallback: () => HTMLElement | null): void {
    focusAfterRender(
      this.injector,
      () =>
        id === null
          ? null
          : byData(this.host, 'testid', `task-${id}`)?.querySelector<HTMLElement>('[data-testid="task-open"]'),
      fallback
    );
  }

  private nextOrder(): number {
    return Math.max(0, ...this.tasks().map(task => task.order)) + 1;
  }
}
