import { clearPartner, guestsById, setPartner, unlinkGuest } from '@shared/guests';

import type { Guest, Id } from '@shared/models';
import type { MutationOp } from '@shared/sync';

/**
 * The other guests a queued op changes, as the server will change them (docs/SPEC.md section 7.1): a patch with
 * `partnerId` pairs (or, with null, unpairs) both sides and unpairs former partners; a delete clears every partner
 * and parent link pointing at the guest. The app sends only the op on the edited guest; this keeps the other sides
 * right on screen until the server's answer and the next sync bring the real docs.
 *
 * Pure: `view` is the copy as it is before the op (waiting ops before it included).
 */
export function guestLinkEffects(view: ReadonlyMap<Id, Guest>, op: MutationOp): Guest[] {
  if (op.action === 'delete') {
    return unlinkGuest(op.docId, [...view.values()]);
  }
  if (op.action !== 'patch' || !op.fields || !Object.hasOwn(op.fields, 'partnerId')) {
    return [];
  }
  const byId = guestsById([...view.values()]);
  const partnerId = op.fields['partnerId'];
  const docs =
    typeof partnerId === 'string' ? setPartner(op.docId, partnerId, byId).docs : clearPartner(op.docId, byId);
  return docs.filter(doc => doc.id !== op.docId);
}
