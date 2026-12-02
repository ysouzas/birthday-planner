import { adminGuard, signedInGuard, signedOutGuard } from '@core/access.guard';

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
    // One route per tab (docs/ui.md "Layout"); the app opens on the guests list.
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'guests' },
      { path: 'guests', loadComponent: () => import('./pages/guests/guests').then(m => m.Guests) },
      // Before ':id', so "affinity" is never read as a guest id.
      {
        path: 'guests/affinity',
        loadComponent: () => import('./pages/affinity/affinity').then(m => m.Affinity),
      },
      {
        path: 'guests/:id',
        loadComponent: () => import('./pages/guests/guest-detail').then(m => m.GuestDetail),
      },
      {
        path: 'budgets/compare/:category',
        loadComponent: () => import('./pages/budgets/budget-compare').then(m => m.BudgetCompare),
      },
      {
        // The list stays mounted; a detail or the new form opens beside it (desktop) or instead of it (phone).
        path: 'budgets',
        loadComponent: () => import('./pages/budgets/budgets').then(m => m.Budgets),
        children: [
          { path: '', children: [] },
          { path: 'new', loadComponent: () => import('./pages/budgets/budget-new').then(m => m.BudgetNew) },
          { path: ':id', loadComponent: () => import('./pages/budgets/budget-detail').then(m => m.BudgetDetail) },
        ],
      },
      { path: 'tasks', loadComponent: () => import('./pages/tasks/tasks').then(m => m.Tasks) },
      { path: 'tables', loadComponent: () => import('./pages/tables/tables').then(m => m.Tables) },
      { path: 'more', loadComponent: () => import('./pages/more/more').then(m => m.More) },
      {
        path: 'more/import',
        canActivate: [adminGuard],
        loadComponent: () => import('./pages/import/import').then(m => m.Import),
      },
      {
        path: 'more/settings',
        canActivate: [adminGuard],
        loadComponent: () => import('./pages/settings/settings').then(m => m.Settings),
      },
      { path: 'more/trash', loadComponent: () => import('./pages/trash/trash').then(m => m.Trash) },
      { path: 'progress', loadComponent: () => import('./pages/progress/progress').then(m => m.Progress) },
    ],
  },
  { path: '**', redirectTo: '' },
];
