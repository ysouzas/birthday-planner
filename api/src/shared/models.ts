/**
 * Data model of the whole event (docs/SPEC.md section 5). Code, fields and enums in English; the app shows them in
 * the device language. This file imports nothing: it is compiled by both the API and the app (`@shared/models`).
 */

/** Client-generated UUID for everything a person creates; imported ids may be any 1-64 of [A-Za-z0-9_-]. */
export type Id = string;
/** yyyy-MM-dd */
export type IsoDate = string;
/** ISO 8601 with time, server clock. */
export type IsoDateTime = string;
/** EUR, 2 decimals. */
export type Money = number;

export const DOC_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
export const isDocId = (value: unknown): value is Id => typeof value === 'string' && DOC_ID_PATTERN.test(value);

export interface BaseDoc {
  id: Id;
  eventId: string;
  /** Server clock. */
  updatedAt: IsoDateTime;
  /** Name of the person behind the token (server). */
  updatedBy: string;
  /** Soft delete, so the sync spreads it. */
  deletedAt?: IsoDateTime;
}

export const HEADCOUNT_BASES = ['confirmedAndPending', 'confirmedOnly'] as const;
export type HeadcountBasis = (typeof HEADCOUNT_BASES)[number];

/** separate = assigned seats at tables ("Lugar marcado"); rows = free seating, nobody has a seat ("Lugar livre"). */
export const TABLE_LAYOUTS = ['separate', 'rows'] as const;
export type TableLayout = (typeof TABLE_LAYOUTS)[number];

export const WILDCARD_MODES = ['fill-then-group', 'group-only', 'fill-only'] as const;
export type WildcardMode = (typeof WILDCARD_MODES)[number];

export interface EventDoc extends BaseDoc {
  name: string;
  date?: IsoDate;
  venueNote?: string;
  headcountBasis: HeadcountBasis;
  /** Ceiling the couple wants to spend. */
  plannedBudget?: Money;
  /** Label per affinity level (index 0 = level 1). Kept in the file, no longer used: affinity is by families. */
  affinityLabels: string[];
  tableLayout: TableLayout;
  /** Only for `separate`. */
  wildcardMode: WildcardMode;
  defaultTableCapacity: number;
  /** false shows a warning on the Tables screen. */
  tableCapacityConfirmed: boolean;
  maxTables?: number;
}

/** infant = up to 3 years; child = 4 to 12; adult = 13+; staff = crew/vendors (not a guest, own price). */
export const AGE_GROUPS = ['adult', 'child', 'infant', 'staff'] as const;
export type AgeGroup = (typeof AGE_GROUPS)[number];

export const RSVPS = ['pending', 'confirmed', 'declined'] as const;
export type Rsvp = (typeof RSVPS)[number];

export interface Guest extends BaseDoc {
  order: number;
  name: string;
  ageGroup: AgeGroup;
  /** The person's own answer (for a child: the answer given by the parents). */
  rsvp: Rsvp;
  /** Couple, always symmetric. */
  partnerId?: Id;
  /** Only for child/infant, up to 2 adults. */
  parentIds?: Id[];
  /** 0, 1 or several affinity levels (1-based). Kept in the file, no longer used: affinity is by families. */
  affinityLevels: number[];
  /** The affinity family ("Família" box) the guest is in (staff too). The whole family unit shares it. */
  groupId?: Id;
  /** A host of the party ("dono da festa"): close to everyone, and sits at the hosts table with the family. */
  host?: boolean;
  /** Only for infants: true = the baby has their own chair (over 6 months). Without it a baby takes no seat. */
  needsSeat?: boolean;
  /** Only when pinned by hand. */
  tableId?: Id;
  /** true = the automatic seating does not move this person. */
  tableLocked?: boolean;
  phone?: string;
  dietary?: string;
  notes?: string;
}

export const BUDGET_CATEGORIES = [
  'venue',
  'catering',
  'cake',
  'decor',
  'photo',
  'entertainment',
  'invitations',
  'favors',
  'other',
] as const;
export type BudgetCategory = (typeof BUDGET_CATEGORIES)[number];

export const BUDGET_STATUSES = ['requested', 'received', 'chosen', 'discarded'] as const;
export type BudgetStatus = (typeof BUDGET_STATUSES)[number];

export const PRICING_MODES = ['perPerson', 'fixed'] as const;
export type PricingMode = (typeof PRICING_MODES)[number];

/** Applies from `fromAdults` adults on. */
export interface PriceTier {
  fromAdults: number;
  adultPrice: Money;
}

export interface FixedItem {
  id: Id;
  description: string;
  amount: Money;
  optional: boolean;
  included: boolean;
}

export interface Payment {
  id: Id;
  description: string;
  /** null = "whatever is left" (computed). */
  amount: Money | null;
  dueDate: IsoDate | null;
  paidAt: IsoDate | null;
  isDeposit: boolean;
}

export interface BudgetContact {
  name: string;
  phone: string;
  email: string;
  website: string;
  address: string;
}

export interface Budget extends BaseDoc {
  category: BudgetCategory;
  vendor: string;
  title: string;
  status: BudgetStatus;
  pricingMode: PricingMode;
  /** perPerson: sorted by fromAdults; at least 1. */
  priceTiers: PriceTier[];
  /** perPerson: kids menu (does not change with the tier). */
  childPrice: Money;
  /** Staff meal per person; null = to be confirmed. */
  staffPrice: Money | null;
  /** Up to 3 years does not pay. */
  infantFree: boolean;
  /** Contract minimum. */
  minAdults: number | null;
  /** pricingMode = fixed. */
  fixedAmount: Money | null;
  fixedItems: FixedItem[];
  /** 0 when the price already includes it. */
  vatPercent: number;
  pricesIncludeVat: boolean;
  payments: Payment[];
  contact: BudgetContact;
  includes: string[];
  excludes: string[];
  notes: string;
  validUntil?: IsoDate;
}

export interface Task extends BaseDoc {
  title: string;
  dueDate: IsoDate | null;
  /** Name of a person with an approved device. */
  assignee: string | null;
  done: boolean;
  doneAt?: IsoDateTime;
  budgetCategory?: BudgetCategory;
  notes?: string;
  order: number;
}

export interface PartyTable extends BaseDoc {
  /** "Table 1", "Row A". */
  name: string;
  /** Seats (table) or seats per row (layout `rows`). */
  capacity: number;
  /** Preferred affinity level. Kept in the file, no longer used: seating is by families and their lines. */
  affinityLevel?: number;
  /** The hosts table: the automatic seating puts the hosts here and nobody else (others only by a pin). */
  forHosts?: boolean;
  /** The staff table: the automatic seating puts the vendor crew here, together, and nobody else. */
  forStaff?: boolean;
  order: number;
}

/** How close two families are, strongest first: relatives in another box, friends, acquaintances. */
export const AFFINITY_KINDS = ['family', 'friends', 'acquaintances'] as const;
export type AffinityKind = (typeof AFFINITY_KINDS)[number];

/** A line between two families; symmetric: the other family lists this one with the same kind. */
export interface AffinityLink {
  groupId: Id;
  kind: AffinityKind;
}

/** Where a box sits on the Afinidade canvas (canvas units, its top-left corner). */
export interface CanvasPosition {
  x: number;
  y: number;
}

/**
 * An affinity family ("Família" box, spec 17): guests point at it with `Guest.groupId`, lines link it to other
 * families. The hosts' family (a box with a host in it) counts as linked to every family without any line.
 */
export interface AffinityGroup extends BaseDoc {
  name: string;
  order: number;
  /** Missing = placed automatically on the canvas. */
  position?: CanvasPosition;
  /** Symmetric, at most one per other family. Changed only through `linkGroups` (both sides at once). */
  links: AffinityLink[];
}

/** Every kind of synced document, as the sync and the mutation queue name them. */
export const DOC_KINDS = ['guest', 'budget', 'task', 'table', 'group'] as const;
export type DocKind = (typeof DOC_KINDS)[number];
