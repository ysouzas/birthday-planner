import type { AccessGranted, DeviceIdentity, Role } from '../../shared/auth.js';
import type { AccessDeps, StoredDevice } from './ports.js';

const MINUTE_MS = 60_000;

export const isoAt = (ms: number): string => new Date(ms).toISOString();
export const minutesFrom = (ms: number, minutes: number): string => isoAt(ms + minutes * MINUTE_MS);
export const isPast = (iso: string, now: number): boolean => Date.parse(iso) <= now;

export interface NewDevice {
  name: string;
  label: string;
  role: Role;
  approvedBy: string;
}

/** Creates the device row and answers its token: the only moment the token exists outside the device. */
export async function grantDevice(deps: AccessDeps, device: NewDevice): Promise<AccessGranted> {
  const token = deps.secrets.newToken();
  const identity: DeviceIdentity = {
    name: device.name,
    deviceId: deps.secrets.newId(),
    label: device.label,
    role: device.role,
  };
  const stored: StoredDevice = {
    ...identity,
    tokenHash: deps.secrets.hash(token),
    createdAt: isoAt(deps.now()),
    approvedBy: device.approvedBy,
  };
  await deps.devices.create(stored);
  return { ...identity, token };
}

export async function hasAdmin(deps: AccessDeps): Promise<boolean> {
  return (await deps.devices.list()).some(device => device.role === 'admin');
}
