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

describe('ApiClient · data routes', () => {
  it('sends a dry run and a real import with the mode as query parameters and the file as the body', () => {
    const backend = setUpHttp();
    const api = TestBed.inject(ApiClient);
    const file = { schemaVersion: 1 };

    void api.importData(file, 'replace', true);
    const dry = backend.expectOne(req => req.url === '/api/import');
    expect(dry.request.method).toBe('POST');
    expect(dry.request.params.get('mode')).toBe('replace');
    expect(dry.request.params.get('dryRun')).toBe('1');
    expect(dry.request.body).toBe(file);

    void api.importData(file, 'merge', false);
    const real = backend.expectOne(req => req.url === '/api/import');
    expect(real.request.params.get('mode')).toBe('merge');
    expect(real.request.params.has('dryRun')).toBe(false);
  });
});

describe('ApiClient · trash and export', () => {
  it('lists, restores and empties the trash, and fetches the export', () => {
    const backend = setUpHttp();
    const api = TestBed.inject(ApiClient);

    void api.trash();
    backend.expectOne({ method: 'GET', url: '/api/trash' });

    void api.restoreTrash('u 1');
    backend.expectOne({ method: 'POST', url: '/api/trash/u%201/restore' });

    void api.emptyTrash();
    backend.expectOne({ method: 'DELETE', url: '/api/trash' });

    void api.exportData();
    backend.expectOne({ method: 'GET', url: '/api/export' });
  });
});
