import { TestBed } from '@angular/core/testing';

import { MutationQueue } from '@core/mutation-queue';

import {
  buttonNamed,
  byTestId,
  fixedDoc,
  openUrl,
  paymentDoc,
  plain,
  queuedPatches,
  seedCopy,
  setUpBudgetRoutes,
  settle,
  venueOne,
  venueTwo,
} from '../helpers/budgets';
import { useDeviceLanguage } from '../helpers/language';
import { until, useFakeIndexedDb } from '../helpers/sync';

/** Venue A I (3484.50) and II (3590.30) from the worked examples, a cheaper fixed Venue B and a discarded one. */
const options = () => [
  venueOne({ payments: [paymentDoc('p1', { amount: 575, isDeposit: true }), paymentDoc('p2')] }),
  venueTwo(),
  fixedDoc('venue-b', 2763, { vendor: 'Venue B', title: 'Hall', staffPrice: null, includes: ['Tables'] }),
  fixedDoc('venue-c', 100, { vendor: 'Venue C', title: 'Gone', status: 'discarded' }),
  fixedDoc('cake', 50, { category: 'cake', vendor: 'Bakery A', title: 'Cake' }),
];

const row = (el: HTMLElement, label: string): string[] => {
  const head = [...el.querySelectorAll('tbody th[scope="row"]')].find(th => plain(th.textContent) === label);
  return [...(head?.parentElement?.querySelectorAll('td') ?? [])].map(td => plain(td.textContent));
};

describe('Budget compare', () => {
  useFakeIndexedDb();
  beforeEach(() => setUpBudgetRoutes());

  it('one column per open option of the category, cheapest first, the lowest total marked', async () => {
    useDeviceLanguage('pt-BR');
    await seedCopy(options());
    const { el } = await openUrl('/budgets/compare/venue');

    expect(plain(el.querySelector('h1')?.textContent)).toBe('Comparar opções');
    expect(plain(el.textContent)).toContain('Espaço e buffet · 3 opções');
    const heads = [...el.querySelectorAll('thead th[scope="col"]')].map(th => plain(th.textContent));
    expect(heads).toEqual(['Opção', 'Venue B · Hall', 'Venue A · Option I', 'Venue A · Option II']);
    expect(row(el, 'Total')).toEqual(['€ 2.763 menor', '€ 3.484,50', '€ 3.590,30']);
    expect(byTestId(el, 'row-total').querySelector('td')?.className).toContain('text-ok');
    expect(row(el, 'Por adulto')).toEqual(['Valor fechado', '€ 60', '€ 62']);
    expect(row(el, 'Criança')).toEqual(['—', '€ 18', '€ 18']);
    expect(row(el, 'Mínimo')).toEqual(['Sem mínimo', '50 adultos', '50 adultos']);
    expect(row(el, 'Sinal')).toEqual(['—', '€ 575', '—']);
    expect(row(el, 'Equipe')).toEqual(['a confirmar', '€ 18 cada', '€ 18 cada']);
    expect(row(el, 'Inclui')).toEqual(['Tables', '—', '—']);
    expect(row(el, 'Status')).toEqual(['Recebido', 'Recebido', 'Recebido']);
    expect(plain(byTestId(el, 'below-minimum').textContent)).toBe(
      'Abaixo do mínimo: Venue A · Option I e Venue A · Option II. O preço por pessoa pode subir.'
    );
    // The table scrolls inside its card, never the page.
    const scroller = byTestId(el, 'compare-scroll');
    expect(scroller.className).toContain('overflow-x-auto');
    // A keyboard can reach and scroll it, it is announced by name, and the edge shadow shows more columns.
    expect(scroller.getAttribute('tabindex')).toBe('0');
    expect(scroller.getAttribute('role')).toBe('region');
    expect(el.querySelector(`#${scroller.getAttribute('aria-labelledby') ?? ''}`)?.textContent).toBe(
      'Opções lado a lado'
    );
    expect(scroller.className).toContain('scroll-hint-x');
    expect(scroller.className).toContain('focus-visible:outline-2');
  });

  it('the stepper recalculates every column and writes nothing', async () => {
    useDeviceLanguage('pt-BR');
    await seedCopy(options());
    const { harness, el } = await openUrl('/budgets/compare/venue');
    const queue = TestBed.inject(MutationQueue);

    const more = buttonNamed(el, 'Mais um adulto');
    for (let i = 0; i < 4; i++) {
      more.click();
    }
    harness.detectChanges();

    // 50 adults reach the 50 tier: 2970 + VAT = 3415.50 and 3070 + VAT = 3530.50.
    expect(row(el, 'Total')).toEqual(['€ 2.763 menor', '€ 3.415,50', '€ 3.530,50']);
    expect(row(el, 'Por adulto')).toEqual(['Valor fechado', '€ 54', '€ 56']);
    expect(el.querySelector('[data-testid="below-minimum"]')).toBeNull();
    expect(plain(byTestId(el, 'cheapest').textContent)).toBe('O mais barato com 50 adultos: Venue B · Hall.');
    await settle();
    expect(queue.ops()).toEqual([]);
  });

  it('"Escolher o mais barato" chooses the lowest total, then says it is chosen', async () => {
    useDeviceLanguage('pt-BR');
    await seedCopy(options().map(b => (b.id === 'venue-a-1' ? { ...b, status: 'chosen' as const } : b)));
    const { harness, el } = await openUrl('/budgets/compare/venue');
    const queue = TestBed.inject(MutationQueue);

    buttonNamed(el, 'Escolher o mais barato').click();
    await until(() => queue.ops().length === 2);
    harness.detectChanges();

    expect(queuedPatches(queue)).toEqual([
      ['venue-a-1', { status: 'received' }],
      ['venue-b', { status: 'chosen' }],
    ]);
    expect(plain(byTestId(el, 'cheapest').textContent)).toBe('O mais barato já é o escolhido.');
    expect(buttonNamed(el, 'Escolher o mais barato').disabled).toBe(true);
  });

  it('a column can be chosen on its own', async () => {
    useDeviceLanguage('pt-BR');
    await seedCopy(options());
    const { el } = await openUrl('/budgets/compare/venue');
    const queue = TestBed.inject(MutationQueue);

    buttonNamed(el, 'Escolher Venue A · Option II').click();
    await until(() => queue.ops().length === 1);
    expect(queuedPatches(queue)).toEqual([['venue-a-2', { status: 'chosen' }]]);
  });

  it('an unknown category or one without options says so', async () => {
    useDeviceLanguage('pt-BR');
    await seedCopy(options());
    const { el } = await openUrl('/budgets/compare/nothing');
    expect(plain(el.textContent)).toContain('Nenhuma opção para comparar nesta categoria.');
  });

  it('speaks English', async () => {
    useDeviceLanguage('en-US');
    await seedCopy(options());
    const { el } = await openUrl('/budgets/compare/venue');
    expect(plain(el.querySelector('h1')?.textContent)).toBe('Compare options');
    expect(row(el, 'Total')).toEqual(['€2,763 lowest', '€3,484.50', '€3,590.30']);
    expect(buttonNamed(el, 'Choose the cheapest')).toBeTruthy();
  });
});
