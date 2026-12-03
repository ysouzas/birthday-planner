import { Component, computed, ElementRef, inject, Injector, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { PageHeadingDirective } from '@components/page-heading/page-heading';
import { Segmented } from '@components/segmented/segmented';
import { GroupsState } from '@core/groups-state';
import { GuestsState } from '@core/guests-state';
import { I18n } from '@core/i18n';
import { byData, focusAfterRender, neighbourOf } from '@core/list-focus';
import { listText } from '@core/list-format';

import { AFFINITY_TEXT } from './affinity.i18n';
import { AffinityCanvas } from './affinity-canvas';
import { boxViews, lineViews, unitsWithoutBox } from './affinity-view';
import { GroupPanel } from './group-panel';

import type { LinkChoice } from './affinity-canvas';
import type { BoxView } from './affinity-view';
import type { SegmentOption } from '@components/segmented/segmented';
import type { Id } from '@shared/models';

type AffinityView = 'canvas' | 'list';

/** "Link to…": the box the line starts from, and the other box once picked. */
interface Linking {
  from: Id;
  to: Id | null;
}

/**
 * Guests › Affinity (docs/SPEC.md section 17, docs/ui.md "Affinity"): the family boxes, who is in each and the
 * lines between them, as a drawing (tap a box, pull a line from box to box) or as a list (keyboard and screen readers). The seating on Tables
 * reads these: families sit with the families they have the most lines to. Every approved device may edit them.
 */
@Component({
  selector: 'app-affinity',
  imports: [AffinityCanvas, GroupPanel, PageHeadingDirective, RouterLink, Segmented],
  templateUrl: './affinity.html',
  host: { class: 'flex w-full flex-col gap-3' },
})
export class Affinity {
  private readonly groupsState = inject(GroupsState);
  private readonly guestsState = inject(GuestsState);
  private readonly i18n = inject(I18n);
  protected readonly t = this.i18n.for(AFFINITY_TEXT);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly injector = inject(Injector);

  protected readonly view = signal<AffinityView>('canvas');
  protected readonly selectedId = signal<Id | null>(null);
  protected readonly linking = signal<Linking | null>(null);

  protected readonly views = computed((): SegmentOption<AffinityView>[] => [
    { value: 'canvas', label: this.t('view_canvas') },
    { value: 'list', label: this.t('view_list') },
  ]);
  protected readonly boxes = computed(() => boxViews(this.groupsState.groups(), this.guestsState.guests()));
  protected readonly lines = computed(() => lineViews(this.boxes(), this.groupsState.groups()));
  protected readonly withoutBox = computed(() => unitsWithoutBox(this.guestsState.guests(), this.groupsState.groups()));
  protected readonly peopleWithoutBox = computed(() => this.withoutBox().flat().length);
  /** The box being edited; it may vanish (deleted on another device), and the panel closes. */
  protected readonly selected = computed(() => this.boxes().find(box => box.id === this.selectedId()) ?? null);
  /** "Family B (friends), Family C (acquaintances)" per box, for the list view. */
  protected readonly linkTexts = computed(() => {
    const names = new Map(this.boxes().map(box => [box.id, box.name]));
    const texts = new Map<Id, string>();
    for (const line of this.lines()) {
      for (const [own, other] of [
        [line.from, line.to],
        [line.to, line.from],
      ] as const) {
        const item = `${names.get(other) ?? ''} (${this.t(`kind_${line.kind}`)})`;
        texts.set(own, texts.has(own) ? `${texts.get(own)}, ${item}` : item);
      }
    }
    return texts;
  });

  protected readonly buttonClass =
    'flex min-h-11 items-center justify-center rounded-lg px-3.5 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent';

  /** A card of the list: the hosts' box green, the picked one ringed. */
  protected listCardClass(box: BoxView): string {
    const base =
      'card flex w-full flex-col items-start gap-1 text-left focus-visible:outline-2 focus-visible:outline-accent';
    const hosts = box.hosts ? ' bg-ok-bg border-ok' : '';
    return box.id === this.selectedId()
      ? `${base}${hosts} ring-2 ring-ink forced-colors:outline-2 forced-colors:-outline-offset-2`
      : `${base}${hosts}`;
  }

  protected memberText(box: BoxView): string {
    return box.members.length > 0
      ? listText(
          this.i18n.locale(),
          box.members.map(member => member.name)
        )
      : this.t('nobodyYet');
  }

  protected count(n: number): string {
    return n === 1 ? this.t('withoutBoxOne') : this.t('withoutBoxMany', { n });
  }

  /** A new box at the end, open for a name. */
  protected async create(): Promise<void> {
    const n = this.groupsState.groups().length + 1;
    const id = await this.groupsState.create(this.t('newGroupName', { n }));
    this.linking.set(null);
    this.selectedId.set(id);
  }

  /** A tap (drawing or list) edits a box, or, while "Link to…" waits, is the other end of the line. */
  protected pick(id: Id): void {
    const linking = this.linking();
    if (linking && linking.from !== id) {
      this.linking.set({ ...linking, to: id });
      return;
    }
    if (!linking) {
      this.select(id);
    }
  }

  protected select(id: Id | null): void {
    this.linking.set(null);
    this.selectedId.set(this.selectedId() === id ? null : id);
  }

  /** A line pulled from one box to another on the drawing, with the kind chosen there (null removes it). */
  protected drawLine({ from, to, kind }: LinkChoice): void {
    this.linking.set(null);
    void this.groupsState.link(from, to, kind);
  }

  protected startLink(): void {
    const from = this.selectedId();
    if (from !== null) {
      this.linking.set({ from, to: null });
    }
  }

  protected pickTarget(to: Id): void {
    const linking = this.linking();
    if (linking) {
      this.linking.set({ ...linking, to });
    }
  }

  protected endLink(): void {
    this.linking.set(null);
  }

  /** Panel closed: back to the box that opened it (its card in the list; the drawing, whose boxes take no focus). */
  protected closePanel(): void {
    const id = this.selectedId();
    this.linking.set(null);
    this.selectedId.set(null);
    this.focusBox(id);
  }

  /** The box was deleted (told before it leaves): the next box, else the previous one, else the title. */
  protected boxDeleted(): void {
    const id = this.selectedId();
    const next =
      id === null
        ? null
        : neighbourOf(
            this.boxes().map(box => box.id),
            id
          );
    this.linking.set(null);
    this.selectedId.set(null);
    this.focusBox(next);
  }

  private focusBox(id: Id | null): void {
    focusAfterRender(
      this.injector,
      () => {
        if (id === null) {
          return null;
        }
        return this.view() === 'list'
          ? byData(this.host, 'box', id)
          : this.host.querySelector<HTMLElement>('[data-testid="affinity-canvas"]');
      },
      () => this.host.querySelector<HTMLElement>('h1')
    );
  }
}
