import { refuse } from '../errors.js';

import type { DeviceIdentity, DeviceInfo, Role } from '../../shared/auth.js';
import type { AccessDeps, Caller, StoredDevice } from './ports.js';

const MAX_ATTEMPTS = 3;

const identityOf = ({ name, deviceId, label, role }: DeviceIdentity): DeviceIdentity => ({
  name,
  deviceId,
  label,
  role,
});

/** Who this device is: the identity behind its token. */
export const me = (caller: Caller): DeviceIdentity => identityOf(caller);

const infoOf = (device: StoredDevice, caller: Caller): DeviceInfo => ({
  ...identityOf(device),
  createdAt: device.createdAt,
  approvedBy: device.approvedBy,
  ...(device.lastSeenAt && { lastSeenAt: device.lastSeenAt }),
  ...(device.deviceId === caller.deviceId && { current: true }),
});

/** Every approved device, by name; the one asking is marked `current`. */
export async function listDevices(deps: AccessDeps, caller: Caller): Promise<DeviceInfo[]> {
  return (await deps.devices.list())
    .sort((a, b) => a.name.localeCompare(b.name) || a.createdAt.localeCompare(b.createdAt))
    .map(device => infoOf(device, caller));
}

interface Found {
  device: StoredDevice;
  /** No other admin device would remain without this one. */
  lastAdmin: boolean;
}

async function findDevice(deps: AccessDeps, deviceId: string): Promise<Found> {
  const devices = await deps.devices.list();
  const device = devices.find(candidate => candidate.deviceId === deviceId) ?? refuse('not-found', 'device-not-found');
  const lastAdmin = device.role === 'admin' && !devices.some(other => other !== device && other.role === 'admin');
  return { device, lastAdmin };
}

/** Makes a device admin or user; the last admin device cannot become a user. */
export async function changeRole(deps: AccessDeps, deviceId: string, role: Role, caller: Caller): Promise<DeviceInfo> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const { device, lastAdmin } = await findDevice(deps, deviceId);
    if (lastAdmin && role !== 'admin') {
      refuse('conflict', 'last-admin');
    }
    const next: StoredDevice = { ...device, role };
    if (await deps.devices.replace(next)) {
      deps.tokens.forget(deviceId);
      return infoOf(next, caller);
    }
  }
  return refuse('conflict', 'conflict');
}

/** Disconnects a device: its token stops working (at once here, within the cache minute elsewhere). */
export async function revokeDevice(deps: AccessDeps, deviceId: string): Promise<void> {
  const { device, lastAdmin } = await findDevice(deps, deviceId);
  if (lastAdmin) {
    refuse('conflict', 'last-admin');
  }
  if (!(await deps.devices.delete(device.tokenHash))) {
    refuse('not-found', 'device-not-found');
  }
  deps.tokens.forget(deviceId);
}
