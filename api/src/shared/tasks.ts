/**
 * Task rules (docs/SPEC.md section 7.3): list sections by due date, the suggested starter tasks (as keys: the app
 * holds their pt/en titles) and the task patch whitelist.
 *
 * This file imports only shared code: it is compiled by both the API and the app (`@shared/tasks`).
 */
import { MAX_PERSON_NAME } from './auth.js';
import {
  byOrder,
  flag,
  isActive,
  isoDate,
  isoDateTime,
  MAX_ORDER,
  nullable,
  numberIn,
  oneOf,
  optional,
  optionalText,
  requiredText,
  sanitizePatch,
} from './guests.js';
import type { FieldReaders, PatchResult } from './guests.js';
import { BUDGET_CATEGORIES } from './models.js';
import type { BaseDoc, BudgetCategory, IsoDate, Task } from './models.js';

/** In screen order; `done` is shown collapsed. */
export const TASK_SECTIONS = ['overdue', 'thisWeek', 'later', 'noDate', 'done'] as const;
export type TaskSection = (typeof TASK_SECTIONS)[number];

/** "This week" = the next 7 days, today included (a rolling week, so it is never nearly empty on a Saturday). */
export const THIS_WEEK_DAYS = 7;

const MS_PER_DAY = 86_400_000;
const SATURDAY = 6;
const SUNDAY = 0;

const toUtc = (date: IsoDate): Date => new Date(`${date}T00:00:00Z`);
const toIsoDate = (date: Date): IsoDate => date.toISOString().slice(0, 10);

/** `date` moved by `days` calendar days (negative = earlier). */
export function addDays(date: IsoDate, days: number): IsoDate {
  return toIsoDate(new Date(toUtc(date).getTime() + days * MS_PER_DAY));
}

const isWeekend = (date: IsoDate): boolean => [SATURDAY, SUNDAY].includes(toUtc(date).getUTCDay());

/** `date` moved back by `days` working days (Monday to Friday; public holidays are not known). */
export function businessDaysBefore(date: IsoDate, days: number): IsoDate {
  let current = date;
  let counted = 0;
  while (counted < days) {
    current = addDays(current, -1);
    counted += isWeekend(current) ? 0 : 1;
  }
  return current;
}

/** Where a task shows on the list, for `today` (yyyy-MM-dd). */
export function taskSection(task: Pick<Task, 'done' | 'dueDate'>, today: IsoDate): TaskSection {
  if (task.done) {
    return 'done';
  }
  if (task.dueDate === null) {
    return 'noDate';
  }
  if (task.dueDate < today) {
    return 'overdue';
  }
  return task.dueDate < addDays(today, THIS_WEEK_DAYS) ? 'thisWeek' : 'later';
}

const byDueDateThenOrder = (a: Task, b: Task): number =>
  (a.dueDate ?? '').localeCompare(b.dueDate ?? '') || byOrder(a, b);

/** Active tasks by section: dated sections by due date, then list order; the others by list order. */
export function tasksBySection(tasks: readonly Task[], today: IsoDate): Record<TaskSection, Task[]> {
  const sections: Record<TaskSection, Task[]> = { overdue: [], thisWeek: [], later: [], noDate: [], done: [] };
  for (const task of [...tasks].filter(isActive).sort(byDueDateThenOrder)) {
    sections[taskSection(task, today)].push(task);
  }
  sections.done.sort(byOrder);
  return sections;
}

// ---------------------------------------------------------------------------------------------------------------
// Suggestions (offered only while the list is empty)
// ---------------------------------------------------------------------------------------------------------------

/** When a suggested task is due, relative to the party date. */
export type DueRule = { kind: 'daysBefore'; days: number } | { kind: 'businessDaysBefore'; days: number };

export interface SuggestedTask {
  /** The app translates it (`tasks.i18n.ts`). */
  key: string;
  /** null = no deadline in the spec: the person sets it. */
  due: DueRule | null;
  budgetCategory?: BudgetCategory;
}

/** Venue rules from the spec: headcount 7 working days before, the rest paid up to 72 h before. */
const HEADCOUNT_BUSINESS_DAYS = 7;
const BALANCE_DAYS = 3;

export const SUGGESTED_TASKS: readonly SuggestedTask[] = [
  { key: 'bookVenue', due: null, budgetCategory: 'venue' },
  { key: 'payDeposit', due: null, budgetCategory: 'venue' },
  { key: 'confirmHeadcount', due: { kind: 'businessDaysBefore', days: HEADCOUNT_BUSINESS_DAYS } },
  { key: 'orderCake', due: null, budgetCategory: 'cake' },
  { key: 'sendInvitations', due: null, budgetCategory: 'invitations' },
  { key: 'chaseRsvps', due: null },
  { key: 'arrangeTables', due: null },
  { key: 'payBalance', due: { kind: 'daysBefore', days: BALANCE_DAYS }, budgetCategory: 'venue' },
];

/** The due date of a rule for the party date; null without a rule or a date. */
export function suggestedDueDate(rule: DueRule | null, partyDate: IsoDate | undefined): IsoDate | null {
  if (rule === null || partyDate === undefined) {
    return null;
  }
  return rule.kind === 'daysBefore' ? addDays(partyDate, -rule.days) : businessDaysBefore(partyDate, rule.days);
}

export interface SuggestedTaskDraft {
  key: string;
  dueDate: IsoDate | null;
  budgetCategory?: BudgetCategory;
  order: number;
}

/** The suggestions ready to create (the app adds the translated title and a client id). */
export function suggestedTasks(partyDate: IsoDate | undefined): SuggestedTaskDraft[] {
  return SUGGESTED_TASKS.map((suggestion, index) => ({
    key: suggestion.key,
    dueDate: suggestedDueDate(suggestion.due, partyDate),
    ...(suggestion.budgetCategory && { budgetCategory: suggestion.budgetCategory }),
    order: index + 1,
  }));
}

// ---------------------------------------------------------------------------------------------------------------
// Patch
// ---------------------------------------------------------------------------------------------------------------

export const MAX_TASK_TITLE = 200;
export const MAX_TASK_NOTES = 2000;

export type TaskFields = Omit<Task, keyof BaseDoc>;

export const TASK_FIELD_READERS: FieldReaders<TaskFields> = {
  title: requiredText(MAX_TASK_TITLE),
  dueDate: nullable(isoDate),
  assignee: nullable(requiredText(MAX_PERSON_NAME)),
  done: flag,
  doneAt: optional(isoDateTime),
  budgetCategory: optional(oneOf(BUDGET_CATEGORIES)),
  notes: optionalText(MAX_TASK_NOTES),
  order: numberIn(0, MAX_ORDER),
};

/** Whitelist, types and lengths of a task patch. */
export function sanitizeTaskPatch(input: unknown): PatchResult<TaskFields> {
  return sanitizePatch(input, TASK_FIELD_READERS);
}
