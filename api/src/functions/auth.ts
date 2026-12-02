/** Device access routes (docs/SPEC.md sections 6 and 9). Who may call each one is decided in guard.ts. */
import './guard.js';

import { app } from '@azure/functions';

import { bootstrapAdmin, bootstrapState } from '../app/access/bootstrap.js';
import { changeRole, listDevices, me, revokeDevice } from '../app/access/devices.js';
import {
  parseAccessRequest,
  parseApprove,
  parseBootstrap,
  parseRequestSecret,
  parseRole,
} from '../app/access/input.js';
import {
  approveRequest,
  createRequest,
  listPendingRequests,
  rejectRequest,
  requestStatus,
} from '../app/access/requests.js';
import { accessDeps } from '../lib/access.js';
import { callerOf, hashSecret, rememberCaller } from '../lib/auth.js';
import { clientIp, handle, idParam, json, noContent, readBody, readOptionalBody } from '../lib/http.js';
import { throttle } from '../lib/rate-limit.js';

/** A device without access asks for it and gets the code to show the admin. */
app.http('createAccessRequest', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'auth/requests',
  handler: handle(async request => {
    const ip = clientIp(request);
    throttle(['requestPerIp', ip], ['requestTotal', '*']);
    const input = parseAccessRequest(await readBody(request));
    return json(201, await createRequest(accessDeps(), input, ip));
  }),
});

/** The asking device polls with its secret; an approved request answers the token here, once. */
app.http('accessRequestStatus', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'auth/requests/status',
  handler: handle(async request => {
    const secretHash = hashSecret(parseRequestSecret(await readBody(request)));
    throttle(['requestStatus', secretHash]);
    return json(200, await requestStatus(accessDeps(), secretHash));
  }),
});

/** Whether the "I am the administrator" link should show (no admin device yet). */
app.http('bootstrapState', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'auth/bootstrap',
  handler: handle(async () => json(200, await bootstrapState(accessDeps()))),
});

/** The first device becomes admin with the admin key. */
app.http('bootstrapAdmin', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'auth/bootstrap',
  handler: handle(async request => {
    throttle(['bootstrapPerIp', clientIp(request)], ['bootstrapTotal', '*']);
    const granted = await bootstrapAdmin(accessDeps(), parseBootstrap(await readBody(request)));
    const { token: _token, ...identity } = granted;
    rememberCaller(request, identity); // the activity line names the new device
    return json(201, granted);
  }),
});

app.http('listAccessRequests', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'auth/requests',
  handler: handle(async () => json(200, await listPendingRequests(accessDeps()))),
});

/** Admin device, or `x-admin-key` (recovery). Body `{ role }`, `user` when left out. */
app.http('approveAccessRequest', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'auth/requests/{id}/approve',
  handler: handle(async request => {
    const id = idParam(request, 'id');
    const { role } = parseApprove(await readOptionalBody(request));
    await approveRequest(accessDeps(), id, role, callerOf(request));
    return noContent();
  }),
});

app.http('rejectAccessRequest', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'auth/requests/{id}/reject',
  handler: handle(async request => {
    await rejectRequest(accessDeps(), idParam(request, 'id'), callerOf(request));
    return noContent();
  }),
});

app.http('getMe', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'auth/me',
  handler: handle(async request => json(200, me(callerOf(request)))),
});

app.http('listDevices', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'auth/devices',
  handler: handle(async request => json(200, await listDevices(accessDeps(), callerOf(request)))),
});

/** Body `{ role }`. */
app.http('changeDeviceRole', {
  methods: ['PATCH'],
  authLevel: 'anonymous',
  route: 'auth/devices/{deviceId}',
  handler: handle(async request => {
    const deviceId = idParam(request, 'deviceId');
    const role = parseRole(await readBody(request));
    return json(200, await changeRole(accessDeps(), deviceId, role, callerOf(request)));
  }),
});

app.http('revokeDevice', {
  methods: ['DELETE'],
  authLevel: 'anonymous',
  route: 'auth/devices/{deviceId}',
  handler: handle(async request => {
    await revokeDevice(accessDeps(), idParam(request, 'deviceId'));
    return noContent();
  }),
});
