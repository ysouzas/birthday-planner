/** Import and export of the whole event (docs/SPEC.md section 12), admin only (guard.ts). */
import './guard.js';

import { app } from '@azure/functions';

import { exportAll, importFile, isDryRun, parseImportMode } from '../app/docs/import.js';
import { callerOf } from '../lib/auth.js';
import { docsDeps } from '../lib/docs.js';
import { handle, json, readJson } from '../lib/http.js';
import { throttle } from '../lib/rate-limit.js';

/**
 * `?mode=merge|replace` (merge when left out), `?dryRun=1` to only count. Body: the schemaVersion 1 file, at most
 * 2 MB. Answers `{ dryRun, mode, summary, warnings, changes: { created, updated, unchanged, deleted }, event }`; a
 * file with problems is 400 `import-invalid` with `{ issues, warnings, summary: null }` in the body.
 */
app.http('importData', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'import',
  handler: handle(async request => {
    const dryRun = isDryRun(request.query.get('dryRun'));
    throttle([dryRun ? 'importPreview' : 'importWrite', '*']);
    const mode = parseImportMode(request.query.get('mode'));
    const file = await readJson(request);
    return json(200, await importFile(docsDeps(), file, mode, dryRun, callerOf(request)));
  }),
});

/** The backup file, in the import format. */
app.http('exportData', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'export',
  handler: handle(async () =>
    json(200, await exportAll(docsDeps()), {
      'content-disposition': 'attachment; filename="birthday-planner-export.json"',
    })
  ),
});
