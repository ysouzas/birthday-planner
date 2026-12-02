import { inject } from '@angular/core';
import { Router } from '@angular/router';

import { Identity } from './identity';
import { ACCESS_ROUTE } from './token.interceptor';

import type { CanActivateFn } from '@angular/router';

/** Screens inside the shell need a device with access; any other goes to the access screen. */
export const signedInGuard: CanActivateFn = () => inject(Identity).signedIn() || inject(Router).parseUrl(ACCESS_ROUTE);

/** The access screen is only for devices without access; a signed-in one goes home. */
export const signedOutGuard: CanActivateFn = () => !inject(Identity).signedIn() || inject(Router).parseUrl('/');

/**
 * Admin screens (Importar, Configurações da festa) for an admin device; any other goes back to Mais. Convenience only:
 * the API refuses every admin call from a user device anyway.
 */
export const adminGuard: CanActivateFn = () => inject(Identity).isAdmin() || inject(Router).parseUrl('/mais');
