import { changedFields, checkSettings, modelOf, newEventFields, parseNumber } from '@pages/settings/settings-form';

import { eventDoc } from '../helpers/sync';

describe('settings form', () => {
  it('reads numbers with a comma or a dot; empty is null; anything else is NaN', () => {
    expect(parseNumber(' 12,5 ')).toBe(12.5);
    expect(parseNumber('12.5')).toBe(12.5);
    expect(parseNumber('')).toBeNull();
    expect(parseNumber('1.234,5')).toBeNaN();
    expect(parseNumber('-3')).toBeNaN();
  });

  it('fills the form from the event, empty optional fields as ""', () => {
    const model = modelOf(eventDoc({ plannedBudget: 5000, maxTables: 6 }));
    expect(model).toMatchObject({ plannedBudget: '5000', maxTables: '6', date: '', defaultTableCapacity: '10' });
  });

  it('checks with the API readers and names the wrong fields', () => {
    const model = { ...modelOf(eventDoc()), maxTables: '0', date: '2027-02-30' };
    const check = checkSettings(model);
    expect(check.ok).toBe(false);
    expect(check.ok ? [] : [...check.invalid].sort()).toEqual(['date', 'maxTables']);
  });

  it('keeps only the changes, never the level labels', () => {
    const event = eventDoc({ affinityLabels: ['A', 'B'], plannedBudget: 10 });
    const check = checkSettings({ ...modelOf(event), plannedBudget: '' });
    expect(check.ok && changedFields(event, check.fields)).toEqual({ plannedBudget: null });
  });

  it('a new event starts from the defaults', () => {
    expect(newEventFields({ name: 'Festa A', maxTables: undefined })).toMatchObject({
      name: 'Festa A',
      affinityLabels: [],
      headcountBasis: 'confirmedAndPending',
    });
  });
});
