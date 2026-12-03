import { adminGuard, signedInGuard, signedOutGuard } from '@core/access.guard';

import type { TitleKey } from '@core/i18n-title';
import type { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: 'access',
    title: 'screenAccess' satisfies TitleKey,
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
      {
        path: 'guests',
        title: 'navGuests' satisfies TitleKey,
        loadComponent: () => import('./pages/guests/guests').then(m => m.Guests),
      },
      // Before ':id', so "affinity" is never read as a guest id.
      {
        path: 'guests/affinity',
        title: 'screenAffinity' satisfies TitleKey,
        loadComponent: () => import('./pages/affinity/affinity').then(m => m.Affinity),
      },
      {
        path: 'guests/:id',
        title: 'screenGuest' satisfies TitleKey,
        loadComponent: () => import('./pages/guests/guest-detail').then(m => m.GuestDetail),
      },
      {
        path: 'budgets/compare/:category',
        title: 'screenCompare' satisfies TitleKey,
        loadComponent: () => import('./pages/budgets/budget-compare').then(m => m.BudgetCompare),
      },
      {
        // The list stays mounted; a detail or the new form opens beside it (desktop) or instead of it (phone).
        path: 'budgets',
        title: 'navBudgets' satisfies TitleKey,
        loadComponent: () => import('./pages/budgets/budgets').then(m => m.Budgets),
        children: [
          { path: '', children: [] },
          {
            path: 'new',
            title: 'screenNewBudget' satisfies TitleKey,
            loadComponent: () => import('./pages/budgets/budget-new').then(m => m.BudgetNew),
          },
          {
            path: ':id',
            title: 'screenBudget' satisfies TitleKey,
            loadComponent: () => import('./pages/budgets/budget-detail').then(m => m.BudgetDetail),
          },
        ],
      },
      {
        path: 'tasks',
        title: 'navTasks' satisfies TitleKey,
        loadComponent: () => import('./pages/tasks/tasks').then(m => m.Tasks),
      },
      {
        path: 'tables',
        title: 'navTables' satisfies TitleKey,
        loadComponent: () => import('./pages/tables/tables').then(m => m.Tables),
      },
      {
        path: 'more',
        title: 'navMore' satisfies TitleKey,
        loadComponent: () => import('./pages/more/more').then(m => m.More),
      },
      {
        path: 'more/import',
        title: 'screenImport' satisfies TitleKey,
        canActivate: [adminGuard],
        loadComponent: () => import('./pages/import/import').then(m => m.Import),
      },
      {
        path: 'more/settings',
        title: 'screenSettings' satisfies TitleKey,
        canActivate: [adminGuard],
        loadComponent: () => import('./pages/settings/settings').then(m => m.Settings),
      },
      {
        path: 'more/trash',
        title: 'screenTrash' satisfies TitleKey,
        loadComponent: () => import('./pages/trash/trash').then(m => m.Trash),
      },
      {
        path: 'progress',
        title: 'screenProgress' satisfies TitleKey,
        loadComponent: () => import('./pages/progress/progress').then(m => m.Progress),
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
