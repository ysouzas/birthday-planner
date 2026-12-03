import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';
import { disablePinchZoom } from './app/core/no-zoom';
import { installTrustedTypesPolicy } from './app/core/trusted-types';

installTrustedTypesPolicy();
disablePinchZoom();

bootstrapApplication(App, appConfig).catch(err => console.error(err));
