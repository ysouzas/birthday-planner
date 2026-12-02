/** The trash and undo (docs/SPEC.md section 7.5). Who may call each one is decided in guard.ts. */
import './guard.js';

import { app } from '@azure/functions';

import { emptyTrash, listTrash, restoreFromTrash } from '../app/docs/trash.js';
import { callerOf } from '../lib/auth.js';
import { docsDeps } from '../lib/docs.js';
import { handle, idParam, json } from '../lib/http.js';

/** What can still be restored, newest first; expired entries and their tombstones are cleaned in the same call. */
app.http('listTrash', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'trash',
  handler: handle(async () => json(200, await listTrash(docsDeps()))),
});

/** Undo: `{ target, doc }`, the doc back with a new updatedAt (links only where still valid). */
app.http('restoreTrash', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'trash/{undoId}/restore',
  handler: handle(async request =>
    json(200, await restoreFromTrash(docsDeps(), idParam(request, 'undoId'), callerOf(request)))
  ),
});

/** Nothing stays restorable: `{ deleted }` entries removed. */
app.http('emptyTrash', {
  methods: ['DELETE'],
  authLevel: 'anonymous',
  route: 'trash',
  handler: handle(async () => json(200, await emptyTrash(docsDeps()))),
});
