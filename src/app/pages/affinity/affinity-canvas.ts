import {
  afterNextRender,
  afterRenderEffect,
  Component,
  computed,
  DestroyRef,
  DOCUMENT,
  ElementRef,
  inject,
  input,
  linkedSignal,
  output,
  resource,
  signal,
  untracked,
  viewChild,
  viewChildren,
} from '@angular/core';

import { I18n } from '@core/i18n';
import { AFFINITY_KINDS } from '@shared/models';

import { AFFINITY_TEXT } from './affinity.i18n';
import { boxAt, centerOf, edgePoint, layoutBoxes } from './affinity-layout';
import { canvasName, layoutLinks, rowY } from './affinity-view';
import { createLayoutRunner } from './layout-runner';

import type { Layout, Rect } from './affinity-layout';
import type { LayoutRequest } from './layout-runner';
import type { Signal } from '@angular/core';
import type { BoxView, LineView } from './affinity-view';
import type { AffinityKind, Id } from '@shared/models';

/** A press moves this many screen pixels before it pulls a line: a shorter touch is a tap that picks the box. */
const DRAG_THRESHOLD = 6;
/** Dashes of an acquaintances line (family and friends lines are solid), in canvas units. */
const ACQUAINTANCES_DASH = '7 6';
/** Dashes of the line being pulled, before it is dropped on a box. */
const PULL_DASH = '2 6';
const BOX_PADDING_X = 12;
/** Room around the drawing, so the outline of a box at the edge is not cut. */
const MARGIN = 16;
/** Narrowest drawing, in canvas units: two boxes side by side (a phone scales it down a little). */
const MIN_LAYOUT_WIDTH = 408;
/** Width used before the screen is measured (and in tests). */
const DEFAULT_FRAME_WIDTH = 960;
/** The layout is worked out again only when the width changes by this much (no jitter while resizing). */
const WIDTH_STEP = 40;
/** The kind chooser shown where a line is dropped, in canvas units. */
const CHOOSER_WIDTH = 300;
const CHOOSER_HEIGHT = 212;
/** A family line is drawn thicker than the others (colour only ever means a status). */
const FAMILY_EXTRA_WIDTH = 1.5;
const NO_LAYOUT: Layout = { rects: new Map(), height: 0 };

export interface LinkChoice {
  from: Id;
  to: Id;
  /** The kind of the line, or null to remove it. */
  kind: AffinityKind | null;
}

/** A line being pulled from a box: the pointer in canvas units and the box under it. */
interface Pull {
  from: Id;
  x: number;
  y: number;
  over: Id | null;
}

/** A press on a box, before it is known to be a tap or a pull. */
interface Press {
  id: Id;
  pointerId: number;
  startX: number;
  startY: number;
  pulling: boolean;
}

/** A box with its place in the automatic layout. */
type PlacedBox = BoxView & Rect;

interface Segment extends LineView {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/**
 * The Affinity drawing (docs/SPEC.md section 17, docs/ui.md "Affinity"): one box per family with its people, and
 * the lines between boxes (friends solid, acquaintances dashed; the legend says it in words). The boxes arrange
 * themselves (`affinity-layout.ts`): nobody places them, and the drawing keeps the screen width and grows down.
 *
 * A tap picks a box; pressing a box and pulling to another draws a line: on release a chooser asks the kind
 * (or removes the line). Everything here is also in the list view, the keyboard and screen reader way to edit.
 * The chooser is a small action panel (web-platform dialogs-and-overlays): it takes the focus when it opens, Esc
 * closes it from anywhere, and the focus then goes back to where it was (else to the drawing).
 */
@Component({
  selector: 'app-affinity-canvas',
  templateUrl: './affinity-canvas.html',
  host: { class: 'block', '(document:keydown.escape)': 'escape()' },
})
export class AffinityCanvas {
  readonly boxes = input.required<readonly BoxView[]>();
  readonly lines = input.required<readonly LineView[]>();
  readonly selectedId = input<Id | null>(null);
  /** The box a line starts from while "Link to…" waits for the other box. */
  readonly linkFromId = input<Id | null>(null);
  readonly picked = output<Id>();
  readonly linked = output<LinkChoice>();

  protected readonly t = inject(I18n).for(AFFINITY_TEXT);
  protected readonly dash = ACQUAINTANCES_DASH;
  protected readonly pullDash = PULL_DASH;
  protected readonly padX = BOX_PADDING_X;
  protected readonly rowY = rowY;
  protected readonly canvasName = canvasName;
  protected readonly kinds: readonly AffinityKind[] = AFFINITY_KINDS;
  protected readonly chooserWidth = CHOOSER_WIDTH;
  protected readonly chooserHeight = CHOOSER_HEIGHT;
  protected readonly chooserButton =
    'flex min-h-11 items-center justify-center rounded-lg border border-line-strong px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent';
  private readonly svg = viewChild.required<ElementRef<SVGSVGElement>>('svg');
  /** The chooser's kind buttons, in `kinds` order (empty while it is closed). */
  private readonly kindButtons = viewChildren<ElementRef<HTMLButtonElement>>('kindButton');
  private readonly doc = inject(DOCUMENT);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly destroyRef = inject(DestroyRef);

  /** The width the drawing has on screen, in CSS pixels (rounded to WIDTH_STEP). */
  private readonly frameWidth = signal(DEFAULT_FRAME_WIDTH);
  private readonly layoutWidth = computed(() => Math.max(MIN_LAYOUT_WIDTH, this.frameWidth()) - 2 * MARGIN);
  private readonly layoutRequest = computed((): LayoutRequest => ({
    boxes: this.boxes().map(({ id, width, height, hosts }) => ({ id, width, height, hosts })),
    links: layoutLinks(this.lines()),
    width: this.layoutWidth(),
  }));
  private readonly runner = createLayoutRunner();
  /**
   * Where the boxes go. The layout takes tens of milliseconds for a full party (more on a phone), so it runs in a Web
   * Worker and the drawing keeps the last layout until the new one lands; without a worker it is computed in place.
   */
  private readonly layout: Signal<Layout> = this.runner.inWorker
    ? this.workerLayout()
    : computed(() => {
        const { boxes, links, width } = this.layoutRequest();
        return layoutBoxes(boxes, links, width);
      });
  /** Two boxes the pulled line was dropped between: the chooser asks the kind. */
  protected readonly dropped = signal<{ from: Id; to: Id } | null>(null);
  protected readonly pull = signal<Pull | null>(null);
  private press: Press | null = null;
  /** What had the focus when the chooser opened: it gets it back when the chooser closes. */
  private opener: HTMLElement | SVGElement | null = null;

  protected readonly placed = computed((): PlacedBox[] => {
    const { rects } = this.layout();
    return this.boxes().flatMap(box => {
      const rect = rects.get(box.id);
      return rect ? [{ ...box, ...rect }] : [];
    });
  });

  /** Each line from the edge of one box to the edge of the other, so it never runs under its own boxes. */
  protected readonly segments = computed((): Segment[] => {
    const { rects } = this.layout();
    return this.lines().flatMap(line => {
      const a = rects.get(line.from);
      const b = rects.get(line.to);
      if (!a || !b) {
        return [];
      }
      const start = edgePoint(a, centerOf(b));
      const end = edgePoint(b, centerOf(a));
      return [{ ...line, x1: start.x, y1: start.y, x2: end.x, y2: end.y }];
    });
  });

  /** The line being pulled: from the edge of its box to the pointer. */
  protected readonly pulled = computed(() => {
    const pull = this.pull();
    const from = pull ? this.layout().rects.get(pull.from) : undefined;
    if (!pull || !from) {
      return null;
    }
    const start = edgePoint(from, pull);
    return { x1: start.x, y1: start.y, x2: pull.x, y2: pull.y };
  });

  private readonly frame = computed(() => {
    const height = Math.max(this.layout().height, this.dropped() ? CHOOSER_HEIGHT : 0);
    return { x: -MARGIN, y: -MARGIN, width: this.layoutWidth() + 2 * MARGIN, height: height + 2 * MARGIN };
  });
  protected readonly viewBox = computed(() => {
    const { x, y, width, height } = this.frame();
    return `${x} ${y} ${width} ${height}`;
  });

  /** The chooser over the middle of the dropped line, kept inside the drawing. */
  protected readonly chooser = computed(() => {
    const dropped = this.dropped();
    const { rects } = this.layout();
    const a = dropped ? rects.get(dropped.from) : undefined;
    const b = dropped ? rects.get(dropped.to) : undefined;
    if (!dropped || !a || !b) {
      return null;
    }
    const names = new Map(this.boxes().map(box => [box.id, box.name]));
    const frame = this.frame();
    const middle = { x: (centerOf(a).x + centerOf(b).x) / 2, y: (centerOf(a).y + centerOf(b).y) / 2 };
    const within = (value: number, start: number, size: number, own: number): number =>
      Math.max(start, Math.min(start + size - own, value - own / 2));
    return {
      ...dropped,
      x: within(middle.x, frame.x, frame.width, CHOOSER_WIDTH),
      y: within(middle.y, frame.y, frame.height, CHOOSER_HEIGHT),
      a: names.get(dropped.from) ?? '',
      b: names.get(dropped.to) ?? '',
      kind: this.lines().find(line => line.key === lineKey(dropped.from, dropped.to))?.kind ?? null,
    };
  });

  constructor() {
    this.destroyRef.onDestroy(() => this.runner.dispose());
    afterNextRender(() => {
      this.measure(this.host.nativeElement.getBoundingClientRect().width);
      if (typeof ResizeObserver === 'undefined') {
        return;
      }
      const observer = new ResizeObserver(([entry]) => this.measure(entry.contentRect.width));
      observer.observe(this.host.nativeElement);
      this.destroyRef.onDestroy(() => observer.disconnect());
    });
    // The chooser opened: focus the kind the line already has, else the first one.
    afterRenderEffect(() => {
      const buttons = this.kindButtons();
      const kind = untracked(this.chooser)?.kind ?? null;
      const current = kind ? this.kinds.indexOf(kind) : 0;
      (buttons[current] ?? buttons.at(0))?.nativeElement.focus();
    });
  }

  /** The worker's layout for the current boxes, lines and width; the previous one stays while it computes. */
  private workerLayout(): Signal<Layout> {
    const job = resource({
      params: this.layoutRequest,
      loader: ({ params, abortSignal }) => this.runner.run(params, abortSignal),
    });
    return linkedSignal<Layout | undefined, Layout>({
      source: () => (job.hasValue() ? job.value() : undefined),
      computation: (next, previous) => next ?? previous?.value ?? NO_LAYOUT,
    });
  }

  private measure(width: number): void {
    if (width > 0) {
      this.frameWidth.set(Math.max(WIDTH_STEP, Math.round(width / WIDTH_STEP) * WIDTH_STEP));
    }
  }

  /** The box whose lines stand out: the one a line is pulled from, the one a line starts from, or the one picked. */
  private readonly focusId = computed(() => this.pull()?.from ?? this.linkFromId() ?? this.selectedId());

  /** Lines stay in the background so the boxes read first; with a box picked, its lines stand out, the rest fade. */
  protected lineClass(line: LineView): string {
    const focus = this.focusId();
    if (focus === null) {
      return 'stroke-muted';
    }
    return line.from === focus || line.to === focus ? 'stroke-ink' : 'stroke-line-strong';
  }

  protected lineWidth(line: LineView): number {
    const focus = this.focusId();
    const width = focus !== null && (line.from === focus || line.to === focus) ? 2.5 : 1.5;
    return line.kind === 'family' ? width + FAMILY_EXTRA_WIDTH : width;
  }

  /**
   * The hosts' box is always green (outlined thicker when picked); the others show picking and pulling. A box is
   * something to tap and pull: its outline is a control boundary, so `line-field` (3:1), not `line-strong`.
   */
  protected boxClass(box: BoxView): string {
    if (box.hosts) {
      return 'fill-ok-bg stroke-ok';
    }
    if (box.id === this.selectedId() || box.id === this.pull()?.over) {
      return 'fill-surface stroke-ink';
    }
    return box.id === this.linkFromId() || box.id === this.pull()?.from
      ? 'fill-canvas stroke-ink'
      : 'fill-surface stroke-line-field';
  }

  protected strokeWidth(box: BoxView): number {
    const pull = this.pull();
    const marked = [this.selectedId(), this.linkFromId(), pull?.from, pull?.over];
    return marked.includes(box.id) ? 3 : 1.5;
  }

  /** A pointer position in canvas units (the SVG keeps its aspect ratio, so one scale fits both axes). */
  private toCanvas(event: PointerEvent): { x: number; y: number } {
    const rect = this.svg().nativeElement.getBoundingClientRect();
    const frame = this.frame();
    const scale = rect.width > 0 ? frame.width / rect.width : 1;
    return { x: frame.x + (event.clientX - rect.left) * scale, y: frame.y + (event.clientY - rect.top) * scale };
  }

  protected down(event: PointerEvent, box: BoxView): void {
    if (event.button > 0) {
      return;
    }
    (event.currentTarget as Element | null)?.setPointerCapture?.(event.pointerId);
    this.press = {
      id: box.id,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      pulling: false,
    };
  }

  protected move(event: PointerEvent): void {
    const press = this.press;
    if (!press || event.pointerId !== press.pointerId) {
      return;
    }
    if (!press.pulling && Math.hypot(event.clientX - press.startX, event.clientY - press.startY) < DRAG_THRESHOLD) {
      return;
    }
    press.pulling = true;
    const point = this.toCanvas(event);
    const over = boxAt(this.layout().rects, point);
    this.pull.set({ from: press.id, ...point, over: over === press.id ? null : over });
  }

  /** The end of a press: a pull dropped on another box asks the kind; a touch that did not move picks the box. */
  protected up(event: PointerEvent): void {
    const press = this.press;
    if (!press || event.pointerId !== press.pointerId) {
      return;
    }
    const pull = this.pull();
    this.cancel();
    if (!press.pulling) {
      this.picked.emit(press.id);
      return;
    }
    if (pull?.over) {
      const active = this.doc.activeElement;
      this.opener = active instanceof HTMLElement || active instanceof SVGElement ? active : null;
      this.dropped.set({ from: pull.from, to: pull.over });
    }
  }

  protected cancel(): void {
    this.press = null;
    this.pull.set(null);
  }

  protected choose(kind: AffinityKind | null): void {
    const dropped = this.dropped();
    this.closeChooser();
    if (dropped) {
      this.linked.emit({ ...dropped, kind });
    }
  }

  protected closeChooser(): void {
    this.dropped.set(null);
    this.restoreFocus();
  }

  /** Esc anywhere on the page closes an open chooser; otherwise the key is not ours. */
  protected escape(): void {
    if (this.dropped()) {
      this.closeChooser();
    }
  }

  /** The chooser's buttons are going away: back to what had the focus, or to the drawing (the boxes take none). */
  private restoreFocus(): void {
    const opener = this.opener;
    this.opener = null;
    const back = opener?.isConnected && opener !== this.doc.body ? opener : this.svg().nativeElement;
    back.focus();
  }
}

/** The key `lineViews` gives the line between two boxes (ids in order). */
const lineKey = (a: Id, b: Id): string => (a < b ? `${a}|${b}` : `${b}|${a}`);
