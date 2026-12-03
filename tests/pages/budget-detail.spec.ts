import { TestBed } from '@angular/core/testing';

import { LIVE_REGION_DEBOUNCE_MS } from '@core/debounced';
import { MutationQueue } from '@core/mutation-queue';

import {
  buttonNamed,
  byTestId,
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

import type { RouterTestingHarness } from '@angular/router/testing';

const lines = (el: HTMLElement): string[] =>
  [...byTestId(el, 'calc').querySelectorAll('dl > div')].map(
    row => `${plain(row.querySelector('dt')?.textContent)} | ${plain(row.querySelector('dd')?.textContent)}`
  );

const deposit = paymentDoc('p1', { description: 'Deposit', amount: 575, isDeposit: true, dueDate: '2026-12-20' });
const rest = paymentDoc('p2', { description: 'Rest' });

describe('Budget detail', () => {
  useFakeIndexedDb();
  beforeEach(() => setUpBudgetRoutes());

  async function open(url = '/budgets/venue-a-2'): Promise<{ harness: RouterTestingHarness; el: HTMLElement }> {
    useDeviceLanguage('pt-BR');
    return openUrl(url);
  }

  it('shows the calculation line by line from computeBudget (worked example B: 3590.30)', async () => {
    await seedCopy([venueTwo()]);
    const { el } = await open();

    expect(lines(el)).toEqual([
      '46 adultos × € 62,00 | € 2.852,00',
      '13 crianças × € 18,00 | € 234,00',
      '3 bebês até 3 anos · grátis | € 0,00',
      '2 da equipe × € 18,00 | € 36,00',
      'Subtotal | € 3.122,00',
      'IVA 15% | € 468,30',
      'Total | € 3.590,30',
    ]);
    expect([...byTestId(el, 'detail-pills').children].map(pill => plain(pill.textContent))).toEqual([
      'Recebido',
      'Abaixo do mínimo de 50 adultos',
    ]);
    const tiers = [...el.querySelectorAll('[data-testid="tier"]')].map(tier =>
      [...tier.children].map(part => plain(part.textContent)).join(' | ')
    );
    expect(tiers).toEqual(['Até 49 adultos · em uso | € 62,00', '50 ou mais | € 56,00']);
    expect(plain(el.textContent)).toContain('Mínimo de 50 adultos. Menu infantil € 18. Até 3 anos grátis.');
  });

  it('the simulator recalculates without writing anything', async () => {
    await seedCopy([venueTwo()]);
    const { harness, el } = await open();
    const queue = TestBed.inject(MutationQueue);

    const more = buttonNamed(el, 'Mais um adulto');
    for (let i = 0; i < 4; i++) {
      more.click();
    }
    harness.detectChanges();

    // 50 × 56 + 234 + 36 = 3070, VAT 460.50.
    expect(plain(byTestId(el, 'calc-total').textContent)).toBe('€ 3.530,50');
    await new Promise(resolve => setTimeout(resolve, LIVE_REGION_DEBOUNCE_MS));
    harness.detectChanges();
    expect(plain(byTestId(el, 'stepper-live').textContent)).toBe('50 adultos');
    expect(plain(el.querySelector('[data-testid="tier"][aria-current="true"]')?.textContent)).toContain('50 ou mais');
    // The pills and payments stay on the real list.
    expect(plain(byTestId(el, 'detail-pills').textContent)).toContain('Abaixo do mínimo');

    buttonNamed(el, 'Voltar à lista atual').click();
    harness.detectChanges();
    expect(plain(byTestId(el, 'calc-total').textContent)).toBe('€ 3.590,30');

    await settle();
    expect(queue.ops()).toEqual([]);
  });

  it('typing a number in the stepper keeps only digits', async () => {
    await seedCopy([venueTwo()]);
    const { harness, el } = await open();
    const input = el.querySelector<HTMLInputElement>('app-adults-stepper input');
    if (!input) {
      throw new Error('No stepper input');
    }
    input.value = '8a0';
    input.dispatchEvent(new Event('input'));
    harness.detectChanges();
    expect(input.value).toBe('80');
    await new Promise(resolve => setTimeout(resolve, LIVE_REGION_DEBOUNCE_MS));
    harness.detectChanges();
    expect(plain(byTestId(el, 'stepper-live').textContent)).toBe('80 adultos');
  });

  it('"Escolher esta opção" demotes the previous choice', async () => {
    await seedCopy([venueOne({ status: 'chosen' }), venueTwo()]);
    const { harness, el } = await open();
    const queue = TestBed.inject(MutationQueue);

    buttonNamed(el, 'Escolher esta opção').click();
    await until(() => queue.ops().length === 2);
    harness.detectChanges();

    expect(queuedPatches(queue)).toEqual([
      ['venue-a-1', { status: 'received' }],
      ['venue-a-2', { status: 'chosen' }],
    ]);
    expect(plain(byTestId(el, 'actions').textContent)).toContain('Esta é a opção escolhida');
  });

  it('"Descartar" asks first; cancel writes nothing, confirm writes the status', async () => {
    await seedCopy([venueTwo()]);
    const { harness, el } = await open();
    const queue = TestBed.inject(MutationQueue);
    const discard = buttonNamed(byTestId(el, 'actions'), 'Descartar');

    discard.click();
    harness.detectChanges();
    const confirm = el.querySelector<HTMLElement>('app-confirm-row');
    expect(plain(confirm?.textContent)).toContain('Descartar esta opção? Ela sai das comparações e do total');
    buttonNamed(confirm ?? el, 'Cancelar').click();
    harness.detectChanges();
    expect(el.querySelector('app-confirm-row')).toBeNull();
    expect(document.activeElement).toBe(discard);
    await settle();
    expect(queue.ops()).toEqual([]);

    discard.click();
    harness.detectChanges();
    buttonNamed(el.querySelector<HTMLElement>('app-confirm-row') ?? el, 'Descartar').click();
    await until(() => queue.ops().length === 1);
    harness.detectChanges();
    expect(queuedPatches(queue)).toEqual([['venue-a-2', { status: 'discarded' }]]);
    expect(buttonNamed(el, 'Voltar a considerar')).toBeTruthy();
  });

  it('payments: amounts from paymentSchedule; the toggle writes the payments patch with today', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 2, 10));
    await seedCopy([venueTwo({ payments: [deposit, rest] })]);
    const { harness, el } = await open();
    const queue = TestBed.inject(MutationQueue);
    const payments = byTestId(el, 'payments');

    expect(plain(payments.textContent)).toContain('Deposit Sinal € 575,00 · vence 20 de dez. de 2026 Pendente');
    expect(plain(payments.textContent)).toContain('Rest € 3.015,30 · o que faltar · sem data');
    expect(plain(byTestId(el, 'payments-summary').textContent)).toBe('Pago € 0,00 · falta € 3.590,30');

    const toggle = buttonNamed(payments, 'Pago: Deposit');
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    toggle.click();
    await until(() => queue.ops().length === 1);
    harness.detectChanges();

    expect(queuedPatches(queue)).toEqual([['venue-a-2', { payments: [{ ...deposit, paidAt: '2026-12-02' }, rest] }]]);
    expect(buttonNamed(payments, 'Pago: Deposit').getAttribute('aria-pressed')).toBe('true');
    expect(plain(byTestId(el, 'payments-summary').textContent)).toBe('Pago € 575,00 · falta € 3.015,30');
    vi.useRealTimers();
  });

  it('shows the contact with safe links only', async () => {
    await seedCopy([
      venueTwo({
        contact: {
          name: 'Contact A',
          phone: '+351 900 000 000',
          email: 'venue-a@example.com',
          website: 'javascript:alert(1)',
          address: 'Street A',
        },
        includes: ['Room for 5 h'],
        excludes: ['Cake'],
      }),
    ]);
    const { el } = await open();
    const contact = byTestId(el, 'contact');

    expect(contact.querySelector('a[href="tel:+351900000000"]')).not.toBeNull();
    expect(contact.querySelector('a[href="mailto:venue-a@example.com"]')).not.toBeNull();
    expect([...contact.querySelectorAll('a')].some(a => a.getAttribute('href')?.startsWith('javascript'))).toBe(false);
    const items = [...el.querySelectorAll('h3 + ul li')].map(li => plain(li.textContent));
    expect(items).toEqual(expect.arrayContaining(['Room for 5 h', 'Cake']));
    expect(plain(el.textContent)).toContain('Não inclui');
  });

  it('says when the budget is gone', async () => {
    await seedCopy([]);
    const { el } = await open('/budgets/missing');
    expect(plain(el.textContent)).toContain('Este orçamento não existe mais.');
  });

  it('speaks English', async () => {
    useDeviceLanguage('en-US');
    await seedCopy([venueTwo()]);
    const { el } = await openUrl('/budgets/venue-a-2');
    expect(lines(el)[0]).toBe('46 adults × €62.00 | €2,852.00');
    expect(buttonNamed(el, 'Choose this option')).toBeTruthy();
  });
});
