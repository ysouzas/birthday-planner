import type { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: '',
    loadComponent: () => import('./shell/shell').then(m => m.Shell),
    children: [{ path: '', loadComponent: () => import('./pages/progress/progress').then(m => m.Progress) }],
  },
  { path: '**', redirectTo: '' },
];
