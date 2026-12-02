import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { tokenInterceptor } from '@core/token.interceptor';
import { apiErrorBody } from '@shared/errors';

import type { Routes } from '@angular/router';
import type { AccessGranted } from '@shared/auth';
import type { ApiErrorCode } from '@shared/errors';

/** HttpClient as the app has it (token interceptor included), answered by HttpTestingController. */
export function setUpHttp(routes: Routes = []): HttpTestingController {
  TestBed.configureTestingModule({
    providers: [
      provideRouter(routes),
      provideHttpClient(withFetch(), withInterceptors([tokenInterceptor])),
      provideHttpClientTesting(),
    ],
  });
  return TestBed.inject(HttpTestingController);
}

/** Options for `TestRequest.flush` of an API error with its body. */
export function apiError(status: number, code: ApiErrorCode): [object, { status: number; statusText: string }] {
  return [apiErrorBody(code), { status, statusText: 'Error' }];
}

/** A fictitious approved device. */
export const GRANTED: AccessGranted = {
  token: 'token-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  name: 'Guest A',
  deviceId: 'device-1',
  label: 'iPhone',
  role: 'user',
};

/** Lets pending promises (fetch-free HttpTestingController answers, crypto.subtle) settle. */
export async function settle(times = 5): Promise<void> {
  for (let i = 0; i < times; i++) {
    await Promise.resolve();
  }
}
