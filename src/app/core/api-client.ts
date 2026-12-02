import { HttpClient } from '@angular/common/http';
import { inject, Service } from '@angular/core';

import { firstValueFrom } from 'rxjs';

import type {
  AccessGranted,
  AccessRequestCreated,
  AccessRequestInfo,
  AccessRequestInput,
  AccessRequestState,
  ActivityEntry,
  ApproveInput,
  BootstrapInput,
  BootstrapState,
  DeviceIdentity,
  DeviceInfo,
  Role,
} from '@shared/auth';
import type { Observable } from 'rxjs';

/** Prefix of every call to our own API (same origin, Static Web Apps managed functions). */
export const API_BASE = '/api';
const AUTH = `${API_BASE}/auth`;

/**
 * Typed routes of the API (docs/SPEC.md section 9), one method per route and nothing else: no state, no error
 * handling. The token is added by `tokenInterceptor`; turn failures into text with `describeApiError`.
 */
@Service()
export class ApiClient {
  private readonly http = inject(HttpClient);

  /** Asks for access for this device; only the SHA-256 of the request secret leaves the device. */
  createAccessRequest(body: AccessRequestInput): Promise<AccessRequestCreated> {
    return call(this.http.post<AccessRequestCreated>(`${AUTH}/requests`, body));
  }

  /** Where an access request stands; `approved` carries the token, once. */
  accessRequestStatus(requestSecret: string): Promise<AccessRequestState> {
    return call(this.http.post<AccessRequestState>(`${AUTH}/requests/status`, { requestSecret }));
  }

  /** Whether the first-admin path is still open (no admin device yet). */
  bootstrapState(): Promise<BootstrapState> {
    return call(this.http.get<BootstrapState>(`${AUTH}/bootstrap`));
  }

  /** Makes this device the first admin with the admin key. */
  bootstrap(body: BootstrapInput): Promise<AccessGranted> {
    return call(this.http.post<AccessGranted>(`${AUTH}/bootstrap`, body));
  }

  /** Who the server says this device is (name and role may have changed since access). */
  me(): Promise<DeviceIdentity> {
    return call(this.http.get<DeviceIdentity>(`${AUTH}/me`));
  }

  // Admin routes below: the API answers 403 `admin-only` to any other device, whatever the app shows.

  /** Access requests still waiting, oldest first. */
  accessRequests(): Promise<AccessRequestInfo[]> {
    return call(this.http.get<AccessRequestInfo[]>(`${AUTH}/requests`));
  }

  /** Approves a request with the role the new device gets; it picks up its token on its next status poll. */
  approveAccessRequest(requestId: string, role: Role): Promise<void> {
    const body: ApproveInput = { role };
    return call(this.http.post<void>(`${AUTH}/requests/${encodeURIComponent(requestId)}/approve`, body));
  }

  rejectAccessRequest(requestId: string): Promise<void> {
    return call(this.http.post<void>(`${AUTH}/requests/${encodeURIComponent(requestId)}/reject`, null));
  }

  /** Every approved device; `current` marks this one. */
  devices(): Promise<DeviceInfo[]> {
    return call(this.http.get<DeviceInfo[]>(`${AUTH}/devices`));
  }

  /** Makes a device admin or user. Demoting the last admin answers 409 `last-admin`. */
  changeDeviceRole(deviceId: string, role: Role): Promise<DeviceInfo> {
    return call(this.http.patch<DeviceInfo>(`${AUTH}/devices/${encodeURIComponent(deviceId)}`, { role }));
  }

  /** Disconnects a device: its token stops working. Revoking the last admin answers 409 `last-admin`. */
  revokeDevice(deviceId: string): Promise<void> {
    return call(this.http.delete<void>(`${AUTH}/devices/${encodeURIComponent(deviceId)}`));
  }

  /** The newest lines of the activity log, newest first. */
  activity(limit: number): Promise<ActivityEntry[]> {
    return call(this.http.get<ActivityEntry[]>(`${API_BASE}/activity`, { params: { limit } }));
  }
}

/** One answer of a cold request, as a promise; errors stay `HttpErrorResponse`. */
function call<T>(request: Observable<T>): Promise<T> {
  return firstValueFrom(request);
}
