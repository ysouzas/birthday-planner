import { HttpErrorResponse } from '@angular/common/http';
import { DOCUMENT, inject } from '@angular/core';
import { Router } from '@angular/router';

import { tap } from 'rxjs';

import { TOKEN_HEADER } from '@shared/auth';

import { API_BASE } from './api-client';
import { Identity } from './identity';

import type { HttpInterceptorFn } from '@angular/common/http';

/** Route of the access screen, outside the shell. */
export const ACCESS_ROUTE = '/access';

/**
 * Whether `url` is a call to our own API: same origin as the app and under `/api/`. Resolved like the browser does,
 * so `//evil.example/api/x`, `https://other.host/api/x` or `/apix` never get the token.
 */
export function isOwnApiUrl(url: string, base: string): boolean {
  try {
    const target = new URL(url, base);
    return target.origin === new URL(base).origin && target.pathname.startsWith(`${API_BASE}/`);
  } catch {
    return false;
  }
}

/**
 * Adds the device token to calls to our own API only, never to third parties. A 401 means the token is unknown or
 * the device was revoked: that token is dropped and the app shows the access screen. Only the token the call carried:
 * a device that got a new token meanwhile (approved in another tab) keeps it.
 */
export const tokenInterceptor: HttpInterceptorFn = (req, next) => {
  const doc = inject(DOCUMENT);
  if (!isOwnApiUrl(req.url, doc.baseURI)) {
    return next(req);
  }
  const identity = inject(Identity);
  const router = inject(Router);
  const token = identity.token();
  const sent = token ? req.clone({ setHeaders: { [TOKEN_HEADER]: token } }) : req;
  return next(sent).pipe(
    tap({
      error: (e: unknown) => {
        if (e instanceof HttpErrorResponse && e.status === 401 && identity.dropToken(token)) {
          void router.navigateByUrl(ACCESS_ROUTE);
        }
      },
    })
  );
};
