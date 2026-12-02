import { Component, computed, inject, input, output, signal, viewChild } from '@angular/core';

import { I18n } from '@core/i18n';

import { AFFINITY_TEXT } from './affinity.i18n';
import { canvasBounds, canvasName, clampPosition, rowY } from './affinity-view';

import type { BoxView, LineView } from './affinity-view';
import type { ElementRef } from '@angular/core';
import type { CanvasPosition, Id } from '@shared/models';

/** A box moves only past this many screen pixels: a shorter touch is a tap that picks it. */
const DRAG_THRESHOLD = 6;
/** Dashes of an acquaintances line (friends lines are solid), in canvas units. */
const ACQUAINTANCES_DASH = '7 6';
const BOX_PADDING_X = 12;

export interface BoxMove {
  id: Id;
  position: CanvasPosition;
}

/** A box being dragged: where the pointer started and how far it is from canvas units. */
interface Drag {
  id: Id;
  pointerId: number;
  startX: number;
  startY: number;
  origin: CanvasPosition;
  /** Canvas units per screen pixel. */
  scale: number;
  moved: boolean;
}

/**
 * The Afinidade drawing (docs/SPEC.md section 17, docs/ui.md "Afinidade"): one box per family with its people, and
 * the lines between boxes (friends solid, acquaintances dashed; the legend says it in words). A tap picks a box, a
 * drag moves it (mouse or finger, pointer events); the page saves the place. Everything here is also in the list
 * view, which is the keyboard and screen reader way to edit.
 */
@Component({
  selector: 'app-affinity-canvas',
  templateUrl: './affinity-canvas.html',
  host: { class: 'block' },
})
export class AffinityCanvas {
  readonly boxes = input.required<readonly BoxView[]>();
  readonly lines = input.required<readonly LineView[]>();
  readonly selectedId = input<Id | null>(null);
  /** The box a line starts from while "Ligar a…" waits for the other box. */
  readonly linkFromId = input<Id | null>(null);
  readonly picked = output<Id>();
  readonly moved = output<BoxMove>();

  protected readonly t = inject(I18n).for(AFFINITY_TEXT);
  protected readonly dash = ACQUAINTANCES_DASH;
  protected readonly padX = BOX_PADDING_X;
  protected readonly rowY = rowY;
  protected readonly canvasName = canvasName;
  private readonly svg = viewChild.required<ElementRef<SVGSVGElement>>('svg');

  /** The bounds of the saved places only: the drawing does not jump while a box is dragged. */
  private readonly bounds = computed(() => canvasBounds(this.boxes()));
  protected readonly viewBox = computed(() => {
    const { x, y, width, height } = this.bounds();
    return `${x} ${y} ${width} ${height}`;
  });
  private readonly dragged = signal<BoxMove | null>(null);
  private drag: Drag | null = null;

  /** Boxes in place, the dragged one where the pointer is; lines follow the dragged box too. */
  protected readonly shownBoxes = computed(() => {
    const dragged = this.dragged();
    return this.boxes().map(box => (box.id === dragged?.id ? { ...box, position: dragged.position } : box));
  });
  protected readonly shownLines = computed(() => {
    const dragged = this.dragged();
    if (!dragged) {
      return this.lines();
    }
    const box = this.boxes().find(candidate => candidate.id === dragged.id);
    if (!box) {
      return this.lines();
    }
    const dx = dragged.position.x - box.position.x;
    const dy = dragged.position.y - box.position.y;
    return this.lines().map(line => ({
      ...line,
      ...(line.from === box.id && { x1: line.x1 + dx, y1: line.y1 + dy }),
      ...(line.to === box.id && { x2: line.x2 + dx, y2: line.y2 + dy }),
    }));
  });

  protected boxClass(box: BoxView): string {
    if (box.id === this.selectedId()) {
      return 'fill-surface stroke-ink';
    }
    return box.id === this.linkFromId() ? 'fill-canvas stroke-ink' : 'fill-surface stroke-line-strong';
  }

  protected strokeWidth(box: BoxView): number {
    return box.id === this.selectedId() || box.id === this.linkFromId() ? 3 : 1.5;
  }

  protected down(event: PointerEvent, box: BoxView): void {
    if (event.button > 0) {
      return;
    }
    const width = this.svg().nativeElement.getBoundingClientRect().width;
    (event.currentTarget as Element | null)?.setPointerCapture?.(event.pointerId);
    this.drag = {
      id: box.id,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      origin: box.position,
      scale: width > 0 ? this.bounds().width / width : 1,
      moved: false,
    };
  }

  protected move(event: PointerEvent): void {
    const drag = this.drag;
    if (!drag || event.pointerId !== drag.pointerId) {
      return;
    }
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) {
      return;
    }
    drag.moved = true;
    this.dragged.set({
      id: drag.id,
      position: clampPosition({ x: drag.origin.x + dx * drag.scale, y: drag.origin.y + dy * drag.scale }),
    });
  }

  /** The end of a drag saves the place; a touch that did not move picks the box. */
  protected up(event: PointerEvent): void {
    const drag = this.drag;
    if (!drag || event.pointerId !== drag.pointerId) {
      return;
    }
    const dragged = this.dragged();
    this.cancel();
    if (drag.moved && dragged) {
      this.moved.emit(dragged);
      return;
    }
    this.picked.emit(drag.id);
  }

  protected cancel(): void {
    this.drag = null;
    this.dragged.set(null);
  }
}
