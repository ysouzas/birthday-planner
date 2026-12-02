/** Wires the docs use cases (app/docs) to their adapters: Table Storage, the clock, random ids. */
import { randomUUID } from 'node:crypto';

import { now } from './clock.js';
import { docRepos, eventPartition, eventRepo, trashRepo } from './tables.js';

import type { DocsDeps } from '../app/docs/ports.js';

export const docsDeps = (): DocsDeps => ({
  docs: docRepos(),
  event: eventRepo(),
  trash: trashRepo(),
  eventId: eventPartition(),
  now,
  newId: randomUUID,
});
