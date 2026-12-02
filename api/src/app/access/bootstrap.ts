import { refuse } from '../errors.js';
import { grantDevice, hasAdmin } from './grant.js';

import type { AccessGranted, BootstrapInput, BootstrapState } from '../../shared/auth.js';
import type { AccessDeps } from './ports.js';

/** Who approved a device made with the admin key, as the device list shows it. */
export const BOOTSTRAP_APPROVER = 'admin key';

/** Bootstrap is open only while no admin device exists (the app hides the "I am the administrator" link). */
export async function bootstrapState(deps: AccessDeps): Promise<BootstrapState> {
  return { open: !(await hasAdmin(deps)) };
}

/** The very first device becomes admin with the admin key, without a request or a wait. */
export async function bootstrapAdmin(deps: AccessDeps, input: BootstrapInput): Promise<AccessGranted> {
  if (await hasAdmin(deps)) {
    refuse('forbidden', 'bootstrap-closed');
  }
  if (!deps.adminKey.matches(input.adminKey)) {
    refuse('forbidden', 'invalid-admin-key');
  }
  return grantDevice(deps, {
    name: input.name,
    label: input.deviceLabel,
    role: 'admin',
    approvedBy: BOOTSTRAP_APPROVER,
  });
}
