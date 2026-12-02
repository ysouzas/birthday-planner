import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';
import { disablePinchZoom } from './app/core/no-zoom';

disablePinchZoom();

bootstrapApplication(App, appConfig).catch(err => console.error(err));
