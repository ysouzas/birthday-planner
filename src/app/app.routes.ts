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
    // One route per tab (docs/ui.md "Layout"); the app opens on Convidados.
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'convidados' },
      { path: 'convidados', loadComponent: () => import('./pages/guests/guests').then(m => m.Guests) },
      // Before ':id', so "afinidade" is never read as a guest id.
      {
        path: 'convidados/afinidade',
        loadComponent: () => import('./pages/affinity/affinity').then(m => m.Affinity),
      },
      {
        path: 'convidados/:id',
        loadComponent: () => import('./pages/guests/guest-detail').then(m => m.GuestDetail),
      },
      {
        path: 'orcamentos/comparar/:category',
        loadComponent: () => import('./pages/budgets/budget-compare').then(m => m.BudgetCompare),
      },
      {
        // The list stays mounted; a detail or the new form opens beside it (desktop) or instead of it (phone).
        path: 'orcamentos',
        loadComponent: () => import('./pages/budgets/budgets').then(m => m.Budgets),
        children: [
          { path: '', children: [] },
          { path: 'novo', loadComponent: () => import('./pages/budgets/budget-new').then(m => m.BudgetNew) },
          { path: ':id', loadComponent: () => import('./pages/budgets/budget-detail').then(m => m.BudgetDetail) },
        ],
      },
      { path: 'tarefas', loadComponent: () => import('./pages/tasks/tasks').then(m => m.Tasks) },
      { path: 'mesas', loadComponent: () => import('./pages/tables/tables').then(m => m.Tables) },
      { path: 'mais', loadComponent: () => import('./pages/more/more').then(m => m.More) },
      {
        path: 'mais/importar',
        canActivate: [adminGuard],
        loadComponent: () => import('./pages/import/import').then(m => m.Import),
      },
      {
        path: 'mais/festa',
        canActivate: [adminGuard],
        loadComponent: () => import('./pages/settings/settings').then(m => m.Settings),
      },
      { path: 'mais/lixeira', loadComponent: () => import('./pages/trash/trash').then(m => m.Trash) },
      { path: 'progresso', loadComponent: () => import('./pages/progress/progress').then(m => m.Progress) },
    ],
  },
  { path: '**', redirectTo: '' },
];
