import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';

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
  venueTwo,
} from '../helpers/budgets';
import { useDeviceLanguage } from '../helpers/language';
import { until, useFakeIndexedDb } from '../helpers/sync';

import type { RouterTestingHarness } from '@angular/router/testing';

let harness: RouterTestingHarness;
let el: HTMLElement;

/** A label's text without the required mark. */
const labelText = (label: Element): string => plain(label.textContent).replace(/\s*\*$/, '');

/** The field whose label reads `label` (the n-th one when a list repeats it). */
function field<T extends HTMLElement = HTMLInputElement>(label: string, nth = 0): T {
  const labels = [...el.querySelectorAll('app-budget-form label')].filter(l => labelText(l) === label);
  const id = labels[nth]?.getAttribute('for');
  const found = id ? el.querySelector<T>(`#${id}`) : null;
  if (!found) {
    throw new Error(`No field "${label}" #${nth}`);
  }
  return found;
}

function type(label: string, value: string, nth = 0): void {
  const input = field(label, nth);
  input.value = value;
  input.dispatchEvent(new Event('input'));
  harness.detectChanges();
}

function pick(label: string, value: string): void {
  const select = field<HTMLSelectElement>(label);
  select.value = value;
  select.dispatchEvent(new Event('change'));
  select.dispatchEvent(new Event('input'));
  harness.detectChanges();
}

function save(): void {
  buttonNamed(el, 'Salvar').click();
  harness.detectChanges();
}

const issues = (): string[] => [...byTestId(el, 'form-issues').querySelectorAll('li')].map(li => plain(li.textContent));

async function openEdit(language = 'pt-BR'): Promise<void> {
  useDeviceLanguage(language);
  await seedCopy([venueTwo({ payments: [paymentDoc('p1', { description: 'Rest' })] })]);
  ({ harness, el } = await openUrl('/budgets/venue-a-2'));
  buttonNamed(el, language.startsWith('pt') ? 'Editar' : 'Edit').click();
  harness.detectChanges();
}

describe('Budget form', () => {
  useFakeIndexedDb();
  beforeEach(() => setUpBudgetRoutes());

  it('starts from the saved budget and sends only the changed fields ("," as decimal)', async () => {
    await openEdit();
    const queue = TestBed.inject(MutationQueue);

    expect(field('Fornecedor').value).toBe('Venue A');
    expect(field('Preço por adulto', 1).value).toBe('56');
    type('Menu infantil (por criança)', '19,5');
    type('IVA %', '23');
    save();
    await until(() => queue.ops().length === 1);
    harness.detectChanges();

    expect(queuedPatches(queue)).toEqual([['venue-a-2', { childPrice: 19.5, vatPercent: 23 }]]);
    expect(el.querySelector('app-budget-form')).toBeNull();
  });

  it('neutral checkboxes in ink, notes that grow with their text', async () => {
    await openEdit('en-US');
    const boxes = [...el.querySelectorAll<HTMLInputElement>('app-budget-form input[type="checkbox"]')];
    expect(boxes.length).toBeGreaterThan(0);
    expect(boxes.every(box => box.classList.contains('accent-ink'))).toBe(true);
    expect(field<HTMLTextAreaElement>('Notes').className).toContain('field-sizing-content');
  });

  it('nothing changed: closes without writing', async () => {
    await openEdit();
    save();
    await settle();
    expect(TestBed.inject(MutationQueue).ops()).toEqual([]);
    expect(el.querySelector('app-budget-form')).toBeNull();
  });

  it('shows the shared rules as translated messages and writes nothing', async () => {
    await openEdit();
    type('Fornecedor', '  ');
    type('Preço por adulto', 'abc', 0);
    save();

    expect(issues()).toEqual([
      'Valor ausente ou inválido: Fornecedor',
      'Valor ausente ou inválido: Faixa 1 · Preço por adulto',
    ]);
    expect(field('Fornecedor').getAttribute('aria-invalid')).toBe('true');
    expect(field('Preço por adulto', 0).getAttribute('aria-invalid')).toBe('true');
    expect(field('Preço por adulto', 1).getAttribute('aria-invalid')).toBe('false');
    expect(field('Título').getAttribute('aria-invalid')).toBe('false');
    // Focused (so scrolled to and read out), each issue a button to its field.
    const summary = byTestId(el, 'form-issues');
    expect(summary.getAttribute('tabindex')).toBe('-1');
    expect(summary.getAttribute('role')).toBe('group');
    expect(plain(document.getElementById(summary.getAttribute('aria-labelledby') ?? '')?.textContent)).toBe(
      'Corrija antes de salvar:'
    );
    expect(document.activeElement).toBe(summary);
    buttonNamed(el, 'Valor ausente ou inválido: Faixa 1 · Preço por adulto').click();
    expect(document.activeElement).toBe(field('Preço por adulto', 0));

    type('Fornecedor', 'Venue A');
    type('Preço por adulto', '62', 0);
    buttonNamed(el, 'Remover faixa 2').click();
    buttonNamed(el, 'Remover faixa 1').click();
    harness.detectChanges();
    buttonNamed(el, '+ Pagamento').click();
    harness.detectChanges();
    type('Descrição', 'Second rest', 1);
    save();
    expect(issues()).toEqual(['Um orçamento por pessoa precisa de pelo menos uma faixa de preço']);

    buttonNamed(el, '+ Faixa').click();
    harness.detectChanges();
    type('A partir de (adultos)', '0');
    type('Preço por adulto', '60');
    save();
    expect(issues()).toEqual(['Só um pagamento pode ser "o que faltar"']);

    await settle();
    expect(TestBed.inject(MutationQueue).ops()).toEqual([]);
  });

  it('a new budget starts in the category asked for and is created with every field', async () => {
    useDeviceLanguage('pt-BR');
    await seedCopy([]);
    ({ harness, el } = await openUrl('/budgets/new?category=photo'));
    const queue = TestBed.inject(MutationQueue);

    expect(plain(el.querySelector('app-budget-new h2')?.textContent)).toBe('Novo orçamento');
    expect(field<HTMLSelectElement>('Categoria').value).toBe('photo');
    save();
    expect(issues()).toEqual(['Valor ausente ou inválido: Fornecedor', 'Valor ausente ou inválido: Título']);

    type('Fornecedor', 'Photographer A');
    type('Título', 'Full day');
    pick('Modo de preço', 'fixed');
    type('Valor fechado', '1.234,50');
    save();
    await until(() => queue.ops().length === 1);
    await settle();
    harness.detectChanges();

    const [op] = queue.ops().map(entry => entry.op);
    expect(op.action).toBe('put');
    expect(op.fields).toMatchObject({
      category: 'photo',
      vendor: 'Photographer A',
      title: 'Full day',
      status: 'received',
      pricingMode: 'fixed',
      fixedAmount: 1234.5,
      priceTiers: [],
    });
    expect(TestBed.inject(Router).url).toBe(`/budgets/${op.docId}`);
  });

  it('messages in English', async () => {
    await openEdit('en-US');
    type('Vendor', '');
    buttonNamed(el, 'Save').click();
    harness.detectChanges();
    expect(issues()).toEqual(['Missing or invalid value: Vendor']);
  });
});
