/** The offline copy's sync (docs/SPEC.md section 8). Who may call each one is decided in guard.ts. */
import './guard.js';

import { app } from '@azure/functions';

import { hasDelete, parseOps } from '../app/docs/input.js';
import { applyMutations } from '../app/docs/mutations.js';
import { sync } from '../app/docs/sync.js';
import { logThisCall } from '../lib/activity.js';
import { callerOf } from '../lib/auth.js';
import { docsDeps } from '../lib/docs.js';
import { handle, json, readBody } from '../lib/http.js';

/** What changed after `?since=<cursor>`; without a usable cursor, everything (`full: true`). */
app.http('getSync', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'sync',
  handler: handle(async request => json(200, await sync(docsDeps(), request.query.get('since') ?? undefined))),
});

/** The device's queue, in order: `{ ops }`, at most MAX_MUTATION_OPS; one answer per op. A call deleting anything is logged. */
app.http('applyMutations', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'mutations',
  handler: handle(async request => {
    const ops = parseOps(await readBody(request));
    if (hasDelete(ops)) {
      logThisCall(request);
    }
    return json(200, await applyMutations(docsDeps(), ops, callerOf(request)));
  }),
});
