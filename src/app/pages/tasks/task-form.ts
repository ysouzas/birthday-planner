import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  inject,
  Injector,
  input,
  linkedSignal,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { form, FormField, maxLength, submit, validate } from '@angular/forms/signals';

import { ConfirmRow } from '@components/confirm-row/confirm-row';
import { Announcer } from '@core/announcer';
import { COMMON_TEXT } from '@core/common.i18n';
import { I18n } from '@core/i18n';
import { BUDGET_CATEGORIES } from '@shared/models';
import { MAX_TASK_NOTES, MAX_TASK_TITLE } from '@shared/tasks';

import { draftOf, formModelOf } from './task-draft';
import { TASKS_TEXT } from './tasks.i18n';

import type { TaskDraft } from './task-draft';
import type { ElementRef } from '@angular/core';
import type { BudgetCategory, Task } from '@shared/models';

type TextKey = keyof typeof TASKS_TEXT;

const CATEGORY_TEXT: Record<BudgetCategory, TextKey> = {
  venue: 'category_venue',
  catering: 'category_catering',
  cake: 'category_cake',
  decor: 'category_decor',
  photo: 'category_photo',
  entertainment: 'category_entertainment',
  invitations: 'category_invitations',
  favors: 'category_favors',
  other: 'category_other',
};

/**
 * Inline form of one task: title, due date (native date picker), notes and the linked budget category. Editing an
 * existing task also offers delete, asked first. Dumb: the page writes.
 */
@Component({
  selector: 'app-task-form',
  imports: [ConfirmRow, FormField],
  templateUrl: './task-form.html',
  host: { class: 'flex flex-col gap-3 py-3' },
})
export class TaskForm {
  /** null = a new task. */
  readonly task = input<Task | null>(null);
  readonly saved = output<TaskDraft>();
  readonly deleted = output();
  readonly cancelled = output();

  private readonly i18n = inject(I18n);
  private readonly announcer = inject(Announcer);
  private readonly injector = inject(Injector);
  protected readonly t = this.i18n.for(TASKS_TEXT);
  protected readonly common = this.i18n.for(COMMON_TEXT);
  protected readonly categories = BUDGET_CATEGORIES.map(category => ({
    value: category,
    label: CATEGORY_TEXT[category],
  }));

  /** Filled once per task: a sync that touches the same task while the person types does not wipe the form. */
  protected readonly model = linkedSignal({
    source: () => this.task()?.id ?? null,
    computation: () => formModelOf(this.task()),
  });
  protected readonly taskForm = form(this.model, path => {
    validate(path.title, ({ value }) => (value().trim() === '' ? { kind: 'blank' } : undefined));
    maxLength(path.title, MAX_TASK_TITLE);
    maxLength(path.notes, MAX_TASK_NOTES);
  });
  protected readonly confirmingDelete = signal(false);

  protected readonly titleError = computed(() => {
    const state = this.taskForm.title();
    if (!state.touched() || state.valid()) {
      return null;
    }
    return state.errors()[0]?.kind === 'maxLength'
      ? this.t('tooLong', { max: MAX_TASK_TITLE })
      : this.t('titleRequired');
  });

  private readonly titleInput = viewChild<ElementRef<HTMLInputElement>>('titleInput');
  private readonly deleteButton = viewChild<ElementRef<HTMLButtonElement>>('deleteButton');

  protected readonly inputClass =
    'min-h-11 w-full rounded-[10px] border border-line-strong bg-surface px-3 py-2 text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent aria-invalid:border-bad';
  /** Notes grow with their text (Safari 26.2+; older ones keep `rows`). */
  protected readonly notesClass =
    'w-full field-sizing-content min-h-[3lh] max-h-[10lh] rounded-[10px] border border-line-strong bg-surface px-3 py-2 text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent aria-invalid:border-bad';
  protected readonly buttonClass =
    'flex min-h-11 flex-1 items-center justify-center rounded-lg px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent';

  constructor() {
    afterNextRender(() => this.titleInput()?.nativeElement.focus());
    // Cancel blurs the empty title first: its error must not be read once the form is gone.
    inject(DestroyRef).onDestroy(() => this.announcer.clear());
  }

  /** On leaving the title: its error is read out a moment later, after the label of the field focus moved to. */
  protected announceTitleError(): void {
    // The form marks the field touched on blur too; doing it here first does not depend on the listener order.
    this.taskForm.title().markAsTouched();
    const message = this.titleError();
    if (message === null) {
      this.announcer.clear();
      return;
    }
    this.announcer.announce(this.common('fieldError', { field: this.t('titleLabel'), message }));
  }

  protected save(event: Event): void {
    event.preventDefault();
    void submit(this.taskForm, {
      action: async () => {
        this.saved.emit(draftOf(this.model()));
      },
      onInvalid: () => this.focusFirstInvalid(),
    });
  }

  /** `novalidate`: focus goes to the first invalid field once its error is rendered and linked. */
  private focusFirstInvalid(): void {
    afterNextRender(
      () => {
        this.taskForm().errorSummary()[0]?.fieldTree().focusBoundControl();
        // Focus reads the error: a blur announcement of the same error would repeat it.
        this.announcer.clear();
      },
      { injector: this.injector }
    );
  }

  protected confirmDelete(): void {
    this.confirmingDelete.set(false);
    this.deleted.emit();
  }

  protected cancelDelete(): void {
    this.confirmingDelete.set(false);
    this.deleteButton()?.nativeElement.focus();
  }
}
