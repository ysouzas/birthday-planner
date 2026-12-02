/** The activity log (admin only, see guard.ts). */
import './guard.js';

import { app } from '@azure/functions';

import { activityLimit, listActivity } from '../lib/activity.js';
import { handle, json } from '../lib/http.js';

/** The newest lines, newest first; `?limit=` up to MAX_ACTIVITY_LIMIT (default DEFAULT_ACTIVITY_LIMIT). */
app.http('listActivity', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'activity',
  handler: handle(async request => json(200, await listActivity(activityLimit(request.query.get('limit'))))),
});
