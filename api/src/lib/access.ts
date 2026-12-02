/** Wires the access use cases (app/access) to their adapters: Table Storage, crypto, the token cache, the clock. */
import { adminKey, secrets, tokenCache } from './auth.js';
import { now } from './clock.js';
import { deviceRepo, requestRepo } from './tables.js';

import type { AccessDeps } from '../app/access/ports.js';

export const accessDeps = (): AccessDeps => ({
  requests: requestRepo(),
  devices: deviceRepo(),
  secrets,
  tokens: tokenCache,
  adminKey,
  now,
});
