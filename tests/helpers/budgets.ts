import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { LocalDb } from '@core/local-db';
import { MutationQueue } from '@core/mutation-queue';
import { Store } from '@core/store';
import { BudgetCompare } from '@pages/budgets/budget-compare';
import { BudgetDetail } from '@pages/budgets/budget-detail';
import { BudgetNew } from '@pages/budgets/budget-new';
import { Budgets } from '@pages/budgets/budgets';
import { BUDGET_DEFAULTS } from '@shared/budgets';

import { eventDoc, guest, settle, syncAnswer, T0, T1 } from './sync';

import type { Routes } from '@angular/router';
import type { QueuedOp } from '@core/local-db';
import type { AgeGroup, Budget, EventDoc, Guest, Id, Payment } from '@shared/models';

/** A fictitious budget as the server stores it: Venue A, per person, defaults for the rest. */
export function budgetDoc(id: Id, fields: Partial<Budget> = {}): Budget {
  return {
    id,
    eventId: 'party-1',
    updatedAt: T0,
    updatedBy: 'Guest A',
    category: 'venue',
    vendor: 'Venue A',
    title: 'Option I',
    status: 'received',
    pricingMode: 'perPerson',
    ...BUDGET_DEFAULTS,
    ...fields,
  };
}

export function paymentDoc(id: Id, fields: Partial<Payment> = {}): Payment {
  return { id, description: 'Payment', amount: null, dueDate: null, paidAt: null, isDeposit: false, ...fields };
}

/** Venue A with an example tier below 50 adults: 46 adults × 60 + 13 × 18 + 2 × 18, VAT 15 % → 3484.50. */
export const venueOne = (fields: Partial<Budget> = {}): Budget =>
  budgetDoc('venue-a-1', {
    priceTiers: [
      { fromAdults: 0, adultPrice: 60 },
      { fromAdults: 50, adultPrice: 54 },
    ],
    childPrice: 18,
    staffPrice: 18,
    infantFree: true,
    vatPercent: 15,
    pricesIncludeVat: false,
    minAdults: 50,
    ...fields,
  });

/** Venue A option II, tiers 62 / 56: 3590.30 with the list (festa-rules worked example B). */
export const venueTwo = (fields: Partial<Budget> = {}): Budget => ({
  ...venueOne(),
  id: 'venue-a-2',
  title: 'Option II',
  priceTiers: [
    { fromAdults: 0, adultPrice: 62 },
    { fromAdults: 50, adultPrice: 56 },
  ],
  ...fields,
});

/** A fixed-price option with VAT in the price. */
export const fixedDoc = (id: Id, amount: number, fields: Partial<Budget> = {}): Budget =>
  budgetDoc(id, { pricingMode: 'fixed', fixedAmount: amount, pricesIncludeVat: true, ...fields });

function people(prefix: string, ageGroup: AgeGroup, n: number, start: number): Guest[] {
  return Array.from({ length: n }, (_, i) =>
    guest(`${prefix}${i + 1}`, { ageGroup, rsvp: 'confirmed', order: start + i, name: `Guest ${prefix}${i + 1}` })
  );
}

/** The list of the worked examples: 46 adults, 13 paying children, 3 infants, 2 staff, all confirmed. */
export function partyGuests(): Guest[] {
  return [
    ...people('a', 'adult', 46, 0),
    ...people('c', 'child', 13, 100),
    ...people('i', 'infant', 3, 200),
    ...people('s', 'staff', 2, 300),
  ];
}

/** Opens the local copy (fake IndexedDB) and loads it with these docs, as a full sync would. */
export async function seedCopy(budgets: Budget[], event: EventDoc = eventDoc({ plannedBudget: 5500 })) {
  const snapshot = await TestBed.inject(LocalDb).open('device-1');
  const store = TestBed.inject(Store);
  const queue = TestBed.inject(MutationQueue);
  store.restore(snapshot);
  queue.restore(snapshot);
  await store.applySync(syncAnswer({ full: true, event, docs: { guest: partyGuests(), budget: budgets } }), T1);
  return { store, queue };
}

/** The ops waiting in the queue, as `[docId, fields]`. */
export function queuedPatches(queue: MutationQueue): [Id, Record<string, unknown> | undefined][] {
  return queue.ops().map((entry: QueuedOp) => [entry.op.docId, entry.op.fields]);
}

export { settle };

/** Visible text with whitespace collapsed, including the non-breaking spaces Intl puts around €. */
export const plain = (text: string | null | undefined): string => (text ?? '').replace(/\s+/g, ' ').trim();

/** The budget routes as the app has them, without the shell and its sign-in guard. */
export const BUDGET_ROUTES: Routes = [
  { path: 'orcamentos/comparar/:category', component: BudgetCompare },
  {
    path: 'orcamentos',
    component: Budgets,
    children: [
      { path: '', children: [] },
      { path: 'novo', component: BudgetNew },
      { path: ':id', component: BudgetDetail },
    ],
  },
];

/** Router providers for the budget screens; call before anything injects. */
export function setUpBudgetRoutes(): void {
  TestBed.configureTestingModule({ providers: [provideRouter(BUDGET_ROUTES)] });
}

/** Navigates and lets the screen render from the copy. */
export async function openUrl(url: string): Promise<{ harness: RouterTestingHarness; el: HTMLElement }> {
  const harness = await RouterTestingHarness.create();
  await harness.navigateByUrl(url);
  harness.detectChanges();
  await settle();
  harness.detectChanges();
  return { harness, el: harness.fixture.nativeElement as HTMLElement };
}

/** A button by its visible text (or its aria-label). */
export function buttonNamed(root: HTMLElement, name: string): HTMLButtonElement {
  const found = [...root.querySelectorAll('button')].find(
    b => plain(b.textContent) === name || b.getAttribute('aria-label') === name
  );
  if (!found) {
    throw new Error(`No button "${name}"`);
  }
  return found;
}

export function byTestId(root: HTMLElement, id: string): HTMLElement {
  const found = root.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  if (!found) {
    throw new Error(`No [data-testid="${id}"]`);
  }
  return found;
}
