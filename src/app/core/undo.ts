import { inject, Service } from '@angular/core';

import { Announcer } from './announcer';
import { COMMON_TEXT } from './common.i18n';
import { I18n } from './i18n';
import { MutationQueue } from './mutation-queue';
import { Toasts } from './toasts';
import { TrashState } from './trash-state';

/**
 * How long Undo waits for the answer to a delete already on its way (a normal answer takes well under a second; the
 * sync's own timeout is 30 s, too long for a tap).
 */
export const UNDO_WAIT_MS = 5_000;

/**
 * "Deleted · Undo" (docs/SPEC.md section 7.5): after a delete the shell shows "Guest A moved to the trash" with Undo
 * for 10 s. Undo takes the path that fits where the delete is:
 * - still waiting in the queue, never sent (offline, or within the half second before the sync sends it): the op is
 *   withdrawn, as if it was never made;
 * - applied by the server: restored from the trash with the `undoId` the server answered (online only);
 * - sent but not answered yet: waits up to `UNDO_WAIT_MS` for the answer, then as above.
 * When none fits (offline after sending, or a resend answered without an undoId) nothing is guessed: a toast without
 * Undo points to More › Trash, which restores every delete for 7 days.
 */
@Service()
export class Undo {
  private readonly queue = inject(MutationQueue);
  private readonly trash = inject(TrashState);
  private readonly toasts = inject(Toasts);
  private readonly announcer = inject(Announcer);
  private readonly t = inject(I18n).for(COMMON_TEXT);

  /** Shows the toast for a delete just queued (`opId` from `DocState.remove`; none: the toast has no Undo). */
  offerDelete(opId: string | undefined, name: string): void {
    const message = this.t('movedToTrash', { name });
    this.toasts.show(message, opId ? { label: this.t('undo'), run: () => this.undoDelete(opId, name) } : null);
  }

  private async undoDelete(opId: string, name: string): Promise<void> {
    if ((await this.queue.withdrawDelete(opId)) || (await this.restore(opId))) {
      this.announcer.announce(this.t('undone', { name }));
      return;
    }
    this.toasts.show(this.t('undoFailed', { name }));
  }

  private async restore(opId: string): Promise<boolean> {
    const undoId = await this.queue.answerOf(opId, UNDO_WAIT_MS);
    return undoId !== undefined && this.trash.restore(undoId);
  }
}
