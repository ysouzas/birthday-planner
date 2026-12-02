import { TestBed } from '@angular/core/testing';

import { ApiClient } from '@core/api-client';

import { setUpHttp } from '../helpers/http';

describe('ApiClient · admin routes', () => {
  it('sends each admin call to its route with the right method and body', () => {
    const backend = setUpHttp();
    const api = TestBed.inject(ApiClient);

    void api.accessRequests();
    backend.expectOne({ method: 'GET', url: '/api/auth/requests' });

    void api.approveAccessRequest('r 1', 'admin');
    const approve = backend.expectOne({ method: 'POST', url: '/api/auth/requests/r%201/approve' });
    expect(approve.request.body).toEqual({ role: 'admin' });

    void api.rejectAccessRequest('r1');
    backend.expectOne({ method: 'POST', url: '/api/auth/requests/r1/reject' });

    void api.devices();
    backend.expectOne({ method: 'GET', url: '/api/auth/devices' });

    void api.changeDeviceRole('device-2', 'user');
    const patch = backend.expectOne({ method: 'PATCH', url: '/api/auth/devices/device-2' });
    expect(patch.request.body).toEqual({ role: 'user' });

    void api.revokeDevice('device-2');
    backend.expectOne({ method: 'DELETE', url: '/api/auth/devices/device-2' });

    void api.activity(50);
    expect(backend.expectOne(req => req.url === '/api/activity').request.params.get('limit')).toBe('50');
  });
});
