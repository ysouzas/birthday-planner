import {
  afterNextRender,
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
  input,
  linkedSignal,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { form, FormField } from '@angular/forms/signals';

import { BudgetsState } from '@core/budgets-state';
import { COMMON_TEXT } from '@core/common.i18n';
import { translateApiError } from '@core/api-error.i18n';
import { I18n } from '@core/i18n';
import { BUDGET_DEFAULTS, budgetConsistencyIssues, NEW_BUDGET_REQUIRED, sanitizeBudgetPatch } from '@shared/budgets';
import { missingFieldIssues } from '@shared/guests';
import { BUDGET_CATEGORIES, PRICING_MODES } from '@shared/models';

import { changedFields, draftFields, draftFrom, emptyItem, emptyPayment, emptyTier } from './budget-draft';
import { BUDGET_FORM_TEXT } from './budget-form.i18n';
import { BUDGETS_TEXT } from './budgets.i18n';

import type { BudgetDraft } from './budget-draft';
import type { BudgetFields } from '@shared/budgets';
import type { ApiErrorCode, Issue } from '@shared/errors';
import type { Budget, BudgetCategory, BudgetStatus, Id } from '@shared/models';

type FormKey = keyof typeof BUDGET_FORM_TEXT;
type ListKey = 'priceTiers' | 'fixedItems' | 'payments';

/** "priceTiers[1].adultPrice" → list, index and leaf; "vendor" → just the field. */
const FIELD_PATH = /^(\w+)(?:\[(\d+)\])?(?:\.(\w+))?$/;

/** Top-level fields with their own control (and `fieldId`) in the form. */
const ROOT_FIELDS: ReadonlySet<string> = new Set([
  'vendor',
  'title',
  'category',
  'status',
  'pricingMode',
  'childPrice',
  'staffPrice',
  'minAdults',
  'fixedAmount',
  'vatPercent',
  'notes',
]);

/** "list.leaf" of an issue path → the name its row's control has in `fieldId`. */
const LIST_FIELDS: Readonly<Record<string, string>> = {
  'priceTiers.fromAdults': 'fromAdults',
  'priceTiers.adultPrice': 'adultPrice',
  'fixedItems.description': 'itemDescription',
  'fixedItems.amount': 'itemAmount',
  'payments.description': 'paymentDescription',
  'payments.amount': 'paymentAmount',
  'payments.dueDate': 'paymentDue',
};

/** Cross-field issues that still point at one field. */
const CODE_FIELDS: Partial<Record<ApiErrorCode, string>> = {
  'budget-fixed-amount-required': 'fixedAmount',
};

/** Statuses a person sets by hand; "chosen" only through "Choose" (one per category). */
const EDITABLE_STATUSES: readonly BudgetStatus[] = ['requested', 'received', 'discarded'];

let nextId = 0;

const isFormKey = (key: string): key is FormKey => Object.hasOwn(BUDGET_FORM_TEXT, key);

/** One line of the issues summary and the control it is about (null: the whole budget, or no control for it). */
interface FormIssue {
  text: string;
  fieldId: string | null;
}

/** A new budget has every required field once the shared rules accepted the patch. */
function isComplete(fields: Partial<BudgetFields>): fields is BudgetFields {
  return NEW_BUDGET_REQUIRED.every(field => fields[field] !== undefined);
}

/**
 * Create or edit one budget: vendor, title, category, status, pricing (tiers, kids menu, infants, staff, minimum or a
 * fixed amount), VAT, extras, payments and notes. Numbers accept "," and ".". Saving runs the shared patch rules
 * and the cross-field rules; the issues show translated, with the field named, and nothing is written until none
 * is left. An edit sends only the changed fields.
 */
@Component({
  selector: 'app-budget-form',
  imports: [FormField],
  templateUrl: './budget-form.html',
  host: { class: 'flex flex-col gap-3' },
})
export class BudgetForm {
  /** The budget to edit; none = a new one. */
  readonly budget = input<Budget>();
  /** Category of a new budget. */
  readonly category = input<BudgetCategory>('venue');
  readonly saved = output<Id>();
  readonly cancelled = output();

  private readonly i18n = inject(I18n);
  private readonly state = inject(BudgetsState);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly summaryBox = viewChild<ElementRef<HTMLElement>>('summaryBox');
  protected readonly t = this.i18n.for(BUDGET_FORM_TEXT);
  protected readonly labels = this.i18n.for(BUDGETS_TEXT);
  protected readonly common = this.i18n.for(COMMON_TEXT);

  /** Starts again only when another budget (or category of a new one) is opened, never when a sync refreshes it. */
  private readonly model = linkedSignal<string, BudgetDraft>({
    source: () => this.budget()?.id ?? `new:${this.category()}`,
    computation: () => untracked(() => draftFrom(this.budget(), this.category())),
  });
  protected readonly budgetForm = form(this.model);
  protected readonly draft = this.model.asReadonly();

  protected readonly issues = signal<readonly FormIssue[]>([]);
  /** Controls named by an issue of the last save: `aria-invalid` and the red border. */
  private readonly invalidIds = computed(
    () => new Set(this.issues().flatMap(issue => (issue.fieldId === null ? [] : [issue.fieldId])))
  );
  protected readonly busy = signal(false);

  protected readonly categories = BUDGET_CATEGORIES;
  protected readonly pricingModes = PRICING_MODES;
  /** "chosen" stays listed while it is the saved status, so the select shows it. */
  protected readonly statuses = computed(() =>
    this.budget()?.status === 'chosen' ? [...EDITABLE_STATUSES, 'chosen' as const] : EDITABLE_STATUSES
  );
  protected readonly idPrefix = `budget-form-${++nextId}`;

  protected readonly labelClass = 'text-[0.8125rem] font-semibold';
  protected readonly inputClass =
    'min-h-11 w-full rounded-lg border border-line-field bg-surface px-3 text-ink focus-visible:outline-2 focus-visible:outline-accent aria-invalid:border-bad';
  /** Notes grow with their text (Safari 26.2+; older ones keep `rows`). */
  protected readonly notesClass =
    'w-full field-sizing-content min-h-[3lh] max-h-[10lh] rounded-lg border border-line-field bg-surface px-3 py-2 text-ink focus-visible:outline-2 focus-visible:outline-accent aria-invalid:border-bad';
  protected readonly checkClass = 'flex min-h-11 items-center gap-2.5 text-sm';
  /** Neutral choices: ink, the same on every screen (the brand colour is not a status). */
  protected readonly boxClass = 'size-5 shrink-0 accent-ink';
  protected readonly sectionTitleClass = 'font-display text-[0.9375rem] font-bold';
  protected readonly smallButtonClass =
    'flex min-h-11 items-center justify-center rounded-lg border border-line-strong bg-surface px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent';
  protected readonly removeClass =
    'flex size-11 shrink-0 items-center justify-center rounded-lg text-bad focus-visible:outline-2 focus-visible:outline-accent';

  protected fieldId(name: string, index?: number): string {
    return index === undefined ? `${this.idPrefix}-${name}` : `${this.idPrefix}-${name}-${index}`;
  }

  protected invalid(fieldId: string): boolean {
    return this.invalidIds().has(fieldId);
  }

  /** From an issue in the summary to the control it is about. */
  protected focusField(fieldId: string): void {
    this.host.nativeElement.querySelector<HTMLElement>(`#${fieldId}`)?.focus();
  }

  /**
   * A long form whose Save sits at the bottom: after a refused save, focus (and so scroll to) the summary once it is
   * rendered; it is read out with its issues, each one a button to its field.
   */
  private focusSummary(): void {
    afterNextRender(() => this.summaryBox()?.nativeElement.focus(), { injector: this.injector });
  }

  protected addTier(): void {
    this.model.update(draft => ({ ...draft, priceTiers: [...draft.priceTiers, emptyTier()] }));
  }

  protected addItem(): void {
    this.model.update(draft => ({ ...draft, fixedItems: [...draft.fixedItems, emptyItem()] }));
  }

  protected addPayment(): void {
    this.model.update(draft => ({ ...draft, payments: [...draft.payments, emptyPayment()] }));
  }

  protected removeAt(list: ListKey, index: number): void {
    this.model.update(draft => ({ ...draft, [list]: draft[list].filter((_, i) => i !== index) }));
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy()) {
      return;
    }
    const budget = this.budget();
    const fields = draftFields(this.model(), budget);
    const input = budget ? changedFields(fields, budget) : fields;
    if (budget && Object.keys(input).length === 0) {
      this.saved.emit(budget.id);
      return;
    }
    const { patch, issues } = sanitizeBudgetPatch(input);
    const merged: Partial<BudgetFields> = { ...(budget ?? BUDGET_DEFAULTS), ...patch };
    const missing = budget ? [] : missingFieldIssues(patch, NEW_BUDGET_REQUIRED);
    const all = [...issues, ...missing, ...(isComplete(merged) ? budgetConsistencyIssues(merged) : [])];
    this.issues.set(this.summary(all));
    if (all.length > 0 || !isComplete(merged)) {
      this.focusSummary();
      return;
    }
    this.busy.set(true);
    try {
      const id = budget ? budget.id : await this.state.put(merged);
      if (budget) {
        await this.state.patch(budget.id, patch);
      }
      this.saved.emit(id);
    } finally {
      this.busy.set(false);
    }
  }

  /** One line per distinct text: a blank required field is reported by both the reader and the required check. */
  private summary(issues: readonly Issue[]): FormIssue[] {
    const lines = new Map<string, FormIssue>();
    for (const issue of issues) {
      const text = this.describe(issue);
      if (!lines.has(text)) {
        lines.set(text, { text, fieldId: this.controlOf(issue) });
      }
    }
    return [...lines.values()];
  }

  /** The `fieldId` of the control an issue is about, from its field path ("payments[0].amount") or its code. */
  private controlOf(issue: Issue): string | null {
    const field = issue.params?.['field'];
    if (typeof field !== 'string') {
      const name = CODE_FIELDS[issue.code];
      return name === undefined ? null : this.fieldId(name);
    }
    const [, root = field, index, leaf] = FIELD_PATH.exec(field) ?? [];
    if (index === undefined) {
      return leaf === undefined && ROOT_FIELDS.has(root) ? this.fieldId(root) : null;
    }
    const name = leaf === undefined ? undefined : LIST_FIELDS[`${root}.${leaf}`];
    return name === undefined ? null : this.fieldId(name, Number(index));
  }

  /** The issue in the device language, with the field named the way the form labels it. */
  private describe(issue: Issue): string {
    const field = issue.params?.['field'];
    const params = typeof field === 'string' ? { ...issue.params, field: this.fieldLabel(field) } : issue.params;
    return translateApiError({ ...issue, params }, this.i18n.lang());
  }

  private fieldLabel(path: string): string {
    const [, root = path, index, leaf] = FIELD_PATH.exec(path) ?? [];
    const label = (name: string) => {
      const key = `field_${name}`;
      return isFormKey(key) ? this.t(key) : name;
    };
    if (index === undefined) {
      return leaf ? `${label(root)} · ${label(leaf)}` : label(root);
    }
    const n = Number(index) + 1;
    return leaf ? this.t('fieldInList', { list: label(root), n, field: label(leaf) }) : `${label(root)} ${n}`;
  }
}
