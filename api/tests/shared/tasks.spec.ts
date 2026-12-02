import { describe, expect, it } from 'vitest';

import type { Task } from '../../src/shared/models.js';
import {
  addDays,
  businessDaysBefore,
  sanitizeTaskPatch,
  SUGGESTED_TASKS,
  suggestedTasks,
  taskSection,
  tasksBySection,
} from '../../src/shared/tasks.js';

/** A Wednesday. */
const TODAY = '2026-12-02';

let nextOrder = 1;
function task(id: string, fields: Partial<Task> = {}): Task {
  return {
    id,
    eventId: 'party-1',
    updatedAt: '2026-11-01T10:00:00.000Z',
    updatedBy: 'Tester',
    title: `Task ${id}`,
    dueDate: null,
    assignee: null,
    done: false,
    order: nextOrder++,
    ...fields,
  };
}

describe('taskSection', () => {
  it.each([
    ['2026-12-01', 'overdue'],
    ['2026-12-02', 'thisWeek'],
    ['2026-12-08', 'thisWeek'],
    ['2026-12-09', 'later'],
  ] as const)('due %s → %s', (dueDate, section) => {
    expect(taskSection(task('t', { dueDate }), TODAY)).toBe(section);
  });

  it('no date and done', () => {
    expect(taskSection(task('t'), TODAY)).toBe('noDate');
    expect(taskSection(task('t', { dueDate: '2026-11-01', done: true }), TODAY)).toBe('done');
  });

  it('groups active tasks by section, by due date then order', () => {
    const list = [
      task('late', { dueDate: '2026-12-05' }),
      task('soon', { dueDate: '2026-12-03' }),
      task('old', { dueDate: '2026-11-01' }),
      task('free'),
      task('finished', { done: true }),
      task('gone', { deletedAt: '2026-11-02T10:00:00.000Z' }),
    ];
    const sections = tasksBySection(list, TODAY);
    expect(Object.fromEntries(Object.entries(sections).map(([key, tasks]) => [key, tasks.map(t => t.id)]))).toEqual({
      overdue: ['old'],
      thisWeek: ['soon', 'late'],
      later: [],
      noDate: ['free'],
      done: ['finished'],
    });
  });
});

describe('dates', () => {
  it('adds calendar days across months and years', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28');
  });

  it('counts working days back, skipping weekends', () => {
    // 2027-01-16 is a Saturday.
    expect(businessDaysBefore('2027-01-16', 7)).toBe('2027-01-07');
    expect(businessDaysBefore('2027-01-18', 1)).toBe('2027-01-15');
  });
});

describe('suggested tasks', () => {
  it('are keys, not texts, with the venue deadlines of the spec', () => {
    expect(SUGGESTED_TASKS.map(s => s.key)).toEqual([
      'bookVenue',
      'payDeposit',
      'confirmHeadcount',
      'orderCake',
      'sendInvitations',
      'chaseRsvps',
      'arrangeTables',
      'payBalance',
    ]);
    const drafts = suggestedTasks('2027-01-16');
    expect(drafts.find(d => d.key === 'confirmHeadcount')?.dueDate).toBe('2027-01-07');
    expect(drafts.find(d => d.key === 'payBalance')).toEqual({
      key: 'payBalance',
      dueDate: '2027-01-13',
      budgetCategory: 'venue',
      order: 8,
    });
    expect(drafts.find(d => d.key === 'bookVenue')?.dueDate).toBeNull();
  });

  it('without a party date nothing is dated', () => {
    expect(suggestedTasks(undefined).every(d => d.dueDate === null)).toBe(true);
  });
});

describe('task patch', () => {
  it('validates and whitelists', () => {
    expect(sanitizeTaskPatch({ title: ' Book ', dueDate: null, assignee: 'Person A', extra: 1 })).toEqual({
      patch: { title: 'Book', dueDate: null, assignee: 'Person A' },
      issues: [],
    });
    expect(sanitizeTaskPatch({ dueDate: '02/12/2026', budgetCategory: 'food', doneAt: 'yesterday' }).issues).toEqual([
      { code: 'field-invalid', params: { field: 'dueDate' } },
      { code: 'field-invalid', params: { field: 'doneAt' } },
      { code: 'field-invalid', params: { field: 'budgetCategory' } },
    ]);
  });
});
