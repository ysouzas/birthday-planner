import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { isDevMode, provideBrowserGlobalErrorListeners } from '@angular/core';
import type { ApplicationConfig } from '@angular/core';
import { provideRouter, TitleStrategy } from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';

import { I18nTitleStrategy } from '@core/i18n-title';
import { tokenInterceptor } from '@core/token.interceptor';
import { SERVICE_WORKER_SCRIPT } from '@core/trusted-types';

import { routes } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes),
    // Document titles from the i18n tables: "Guests · 1st birthday", set again when the language changes.
    { provide: TitleStrategy, useClass: I18nTitleStrategy },
    provideHttpClient(withFetch(), withInterceptors([tokenInterceptor])),
    // Production builds only (`ng serve` is a dev build). Registers once the app is stable, or after 30 s at most.
    // The Trusted Types default policy accepts exactly this script (core/trusted-types.ts).
    provideServiceWorker(SERVICE_WORKER_SCRIPT, {
      enabled: !isDevMode(),
      registrationStrategy: 'registerWhenStable:30000',
    }),
  ],
};
