import { TestBed } from '@angular/core/testing';

import { MutationQueue } from '@core/mutation-queue';

import {
  budgetDoc,
  buttonNamed,
  byTestId,
  fixedDoc,
  openUrl,
  paymentDoc,
  plain,
  queuedPatches,
  seedCopy,
  setUpBudgetRoutes,
  venueOne,
  venueTwo,
} from '../helpers/budgets';
import { useDeviceLanguage } from '../helpers/language';
import { eventDoc, until, useFakeIndexedDb } from '../helpers/sync';

/** festa-rules "partyTotals" mockup: cake chosen 180 (50 paid) + venue 2763..3685, ceiling 5500. */
const mockupParty = () => [
  fixedDoc('cake', 180, {
    category: 'cake',
    vendor: 'Bakery A',
    title: 'Cake',
    status: 'chosen',
    payments: [paymentDoc('p1', { amount: 50, paidAt: '2026-11-10' })],
  }),
  fixedDoc('venue-low', 2763, { vendor: 'Venue B', title: 'Hall' }),
  fixedDoc('venue-high', 3685, { vendor: 'Venue C', title: 'Garden' }),
  fixedDoc('venue-old', 1000, { vendor: 'Venue D', title: 'Old', status: 'discarded' }),
];

describe('Budgets list', () => {
  useFakeIndexedDb();
  beforeEach(() => setUpBudgetRoutes());

  it('the party total matches the worked example: 2943 to 3865, paid 50, ceiling 5500', async () => {
    useDeviceLanguage('pt-BR');
    await seedCopy(mockupParty());
    const { el } = await openUrl('/orcamentos');

    expect(plain(el.querySelector('h1')?.textContent)).toBe('Orçamentos');
    expect(plain(byTestId(el, 'party-range').textContent)).toBe('€ 2.943 a € 3.865');
    expect(plain(byTestId(el, 'paid').textContent)).toBe('€ 50');
    expect(plain(byTestId(el, 'remaining').textContent)).toBe('€ 2.893 a € 3.815');
    expect(plain(byTestId(el, 'ceiling').textContent)).toBe('Teto: € 5.500. Sobram € 1.635 a € 2.557.');
    expect(plain(byTestId(el, 'party-total').textContent)).toContain(
      'Escolhidos: € 180. Espaço e buffet entre € 2.763 e € 3.685.'
    );
  });

  it('shows each option at the current headcount, exactly as computeBudget (3484.50 / 3590.30 / 3167.10)', async () => {
    useDeviceLanguage('pt-BR');
    const real = budgetDoc('venue-a-0', {
      ...venueOne(),
      id: 'venue-a-0',
      title: 'Real',
      priceTiers: [{ fromAdults: 50, adultPrice: 54 }],
    });
    await seedCopy([venueOne(), venueTwo(), real]);
    const { el } = await openUrl('/orcamentos');

    const total = (id: string) => plain(byTestId(byTestId(el, `option-${id}`), 'option-total').textContent);
    expect(total('venue-a-1')).toBe('€ 3.484,50');
    expect(total('venue-a-2')).toBe('€ 3.590,30');
    expect(total('venue-a-0')).toBe('€ 3.167,10');
    expect(plain(byTestId(el, 'option-venue-a-0').textContent)).toContain('Abaixo do mínimo');
    expect(plain(byTestId(el, 'option-venue-a-1').textContent)).toContain('Recebido · mínimo 50 adultos');
    expect(plain(el.textContent)).toContain('3 opções · de € 3.167,10 a € 3.590,30 com 46 adultos');
    expect(plain(el.textContent)).toContain('Sem escolha');
    const compare = [...el.querySelectorAll('a')].find(a => plain(a.textContent) === 'Comparar as 3');
    expect(compare?.getAttribute('href')).toBe('/orcamentos/comparar/venue');
  });

  it('a chosen option replaces the range with its total and is highlighted', async () => {
    useDeviceLanguage('pt-BR');
    await seedCopy([venueOne({ status: 'chosen' }), venueTwo()], eventDoc());
    const { el } = await openUrl('/orcamentos');

    expect(plain(byTestId(el, 'party-range').textContent)).toBe('€ 3.484,50');
    expect(plain(byTestId(el, 'ceiling').textContent)).toBe('Sem teto definido.');
    expect(byTestId(el, 'option-venue-a-1').className).toContain('bg-ok-bg');
    expect(plain(el.textContent)).toContain('Escolhido');
    // The chosen one has no "Escolher"; the other still does.
    expect(() => buttonNamed(el, 'Escolher Venue A · Option I')).toThrow();
    expect(buttonNamed(el, 'Escolher Venue A · Option II')).toBeTruthy();
  });

  it('"Escolher" in the list demotes the previous choice', async () => {
    useDeviceLanguage('pt-BR');
    await seedCopy([venueOne({ status: 'chosen' }), venueTwo()]);
    const { harness, el } = await openUrl('/orcamentos');
    const queue = TestBed.inject(MutationQueue);

    buttonNamed(el, 'Escolher Venue A · Option II').click();
    await until(() => queue.ops().length === 2);
    harness.detectChanges();

    expect(queuedPatches(queue)).toEqual([
      ['venue-a-1', { status: 'received' }],
      ['venue-a-2', { status: 'chosen' }],
    ]);
    expect(plain(byTestId(el, 'party-range').textContent)).toBe('€ 3.590,30');
  });

  it('lists categories without budgets as shortcuts, and says when nothing exists', async () => {
    useDeviceLanguage('pt-BR');
    await seedCopy([venueOne()]);
    const { el } = await openUrl('/orcamentos');
    const photo = [...el.querySelectorAll('a')].find(a => plain(a.textContent) === '+ Fotografia');
    expect(photo?.getAttribute('href')).toBe('/orcamentos/novo?categoria=photo');
    expect(plain(el.textContent)).toContain('Sem opções');
  });

  it('empty copy: one sentence and the add button', async () => {
    useDeviceLanguage('pt-BR');
    await seedCopy([]);
    const { el } = await openUrl('/orcamentos');
    expect(plain(el.textContent)).toContain('Nenhum orçamento ainda. Adicione o primeiro com "+ Novo".');
    expect(el.querySelector('a[href="/orcamentos/novo"]')).not.toBeNull();
  });

  it('speaks English on an English device', async () => {
    useDeviceLanguage('en-US');
    await seedCopy(mockupParty());
    const { el } = await openUrl('/orcamentos');

    expect(plain(el.querySelector('h1')?.textContent)).toBe('Budgets');
    expect(plain(byTestId(el, 'party-range').textContent)).toBe('€2,943 to €3,865');
    expect(plain(byTestId(el, 'ceiling').textContent)).toBe('Ceiling: €5,500. €1,635 to €2,557 left.');
    expect(plain(el.textContent)).toContain('Venue and catering');
    expect(plain(el.textContent)).toContain('Not chosen');
  });

  it('opening an option shows it in the panel and hides the list on a phone', async () => {
    useDeviceLanguage('pt-BR');
    await seedCopy([venueOne()]);
    const { el } = await openUrl('/orcamentos/venue-a-1');

    expect(byTestId(el, 'budget-list').className).toContain('hidden');
    expect(byTestId(el, 'budget-list').className).toContain('lg:flex');
    expect(plain(el.querySelector('app-budget-detail h2')?.textContent)).toBe('Venue A');
  });
});
