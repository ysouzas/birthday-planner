/** The offline copy's sync (docs/SPEC.md section 8). Who may call each one is decided in guard.ts. */
import './guard.js';

import { app } from '@azure/functions';

import { sync } from '../app/docs/sync.js';
import { docsDeps } from '../lib/docs.js';
import { handle, json } from '../lib/http.js';

/** What changed after `?since=<cursor>`; without a usable cursor, everything (`full: true`). */
app.http('getSync', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'sync',
  handler: handle(async request => json(200, await sync(docsDeps(), request.query.get('since') ?? undefined))),
});
