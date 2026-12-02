import { groupsById, LINK_FIELD, linkChangeReader, linkGroups, unlinkGroup } from '@shared/groups';

import type { AffinityGroup, Id } from '@shared/models';
import type { MutationOp } from '@shared/sync';

/**
 * The boxes a queued op changes, as the server will change them (docs/SPEC.md section 17): a patch with `link` draws,
 * changes or removes the line on both boxes (the box itself included, since `link` is not stored as sent); a delete
 * removes the lines of every other box to it. The app sends only the op on the edited box; this keeps the other end
 * right on screen until the server's answer and the next sync bring the real docs.
 *
 * Pure: `view` is the copy as it is before the op (waiting ops before it included).
 */
export function groupLinkEffects(view: ReadonlyMap<Id, AffinityGroup>, op: MutationOp): AffinityGroup[] {
  if (op.action === 'delete') {
    return unlinkGroup(op.docId, [...view.values()]);
  }
  if (op.action !== 'patch' || !op.fields || !Object.hasOwn(op.fields, LINK_FIELD)) {
    return [];
  }
  const read = linkChangeReader(op.fields[LINK_FIELD], LINK_FIELD);
  if (!read.ok) {
    return [];
  }
  const { [LINK_FIELD]: _link, ...fields } = op.fields;
  const [own = view.get(op.docId), ...others] = linkGroups(op.docId, read.value, groupsById([...view.values()])).docs;
  // The box keeps the op's other fields, never `link` itself; its lines come from the shared rule.
  return own ? [{ ...own, ...fields, links: own.links } as AffinityGroup, ...others] : [];
}
