import { signedInGuard, signedOutGuard } from '@core/access.guard';

import type { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: 'access',
    canActivate: [signedOutGuard],
    loadComponent: () => import('./pages/access/access').then(m => m.Access),
  },
  {
    path: '',
    canActivate: [signedInGuard],
    canActivateChild: [signedInGuard],
    loadComponent: () => import('./shell/shell').then(m => m.Shell),
    children: [{ path: '', loadComponent: () => import('./pages/progress/progress').then(m => m.Progress) }],
  },
  { path: '**', redirectTo: '' },
];
