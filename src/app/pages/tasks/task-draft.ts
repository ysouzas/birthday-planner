import { BUDGET_CATEGORIES } from '@shared/models';

import type { DocPatch } from '@core/doc-state';
import type { BudgetCategory, IsoDate, Task } from '@shared/models';
import type { TaskFields } from '@shared/tasks';

const MS_PER_DAY = 86_400_000;
const PAD = 2;

/** What the task form holds: plain strings, as the inputs give them ('' = empty). */
export interface TaskFormModel {
  title: string;
  dueDate: string;
  notes: string;
  category: string;
}

/** What the form answers once valid: trimmed, empties as null / ''. */
export interface TaskDraft {
  title: string;
  dueDate: IsoDate | null;
  notes: string;
  budgetCategory: BudgetCategory | null;
}

const isCategory = (value: string): value is BudgetCategory => (BUDGET_CATEGORIES as readonly string[]).includes(value);

/** The form filled from a task, or empty for a new one. */
export function formModelOf(task: Task | null): TaskFormModel {
  return {
    title: task?.title ?? '',
    dueDate: task?.dueDate ?? '',
    notes: task?.notes ?? '',
    category: task?.budgetCategory ?? '',
  };
}

export function draftOf(model: TaskFormModel): TaskDraft {
  return {
    title: model.title.trim(),
    dueDate: model.dueDate === '' ? null : model.dueDate,
    notes: model.notes.trim(),
    budgetCategory: isCategory(model.category) ? model.category : null,
  };
}

/** Every field of a new task: not done, nobody assigned yet, at the end of the list. */
export function newTaskFields(draft: TaskDraft, order: number): TaskFields {
  return {
    title: draft.title,
    dueDate: draft.dueDate,
    assignee: null,
    done: false,
    order,
    ...(draft.notes && { notes: draft.notes }),
    ...(draft.budgetCategory && { budgetCategory: draft.budgetCategory }),
  };
}

/** Only the fields the person changed (the sync merges per field); null clears an optional one. */
export function changedFields(task: Task, draft: TaskDraft): DocPatch<TaskFields> {
  const patch: DocPatch<TaskFields> = {};
  if (draft.title !== task.title) {
    patch.title = draft.title;
  }
  if (draft.dueDate !== task.dueDate) {
    patch.dueDate = draft.dueDate;
  }
  if (draft.notes !== (task.notes ?? '')) {
    patch.notes = draft.notes === '' ? null : draft.notes;
  }
  if (draft.budgetCategory !== (task.budgetCategory ?? null)) {
    patch.budgetCategory = draft.budgetCategory;
  }
  return patch;
}

/** Today on this device's calendar (not UTC: a task due today is due here), yyyy-MM-dd. */
export function localIsoDate(now: Date): IsoDate {
  const month = String(now.getMonth() + 1).padStart(PAD, '0');
  const day = String(now.getDate()).padStart(PAD, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

/** Whole calendar days from `from` to `to` (negative = `to` is earlier). */
export function daysBetween(from: IsoDate, to: IsoDate): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / MS_PER_DAY);
}

/** "há 3 dias", "amanhã", "em 5 dias" / "3 days ago", "tomorrow", "in 5 days". */
export function relativeDays(days: number, locale: string): string {
  return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(days, 'day');
}
