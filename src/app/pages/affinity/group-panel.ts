import { Component, computed, inject, input, output, signal } from '@angular/core';

import { ConfirmRow } from '@components/confirm-row/confirm-row';
import { Announcer } from '@core/announcer';
import { COMMON_TEXT } from '@core/common.i18n';
import { GroupsState } from '@core/groups-state';
import { GuestsState } from '@core/guests-state';
import { I18n } from '@core/i18n';
import { listText } from '@core/list-format';
import { Undo } from '@core/undo';
import { MAX_GROUP_NAME, sanitizeGroupPatch } from '@shared/groups';
import { AFFINITY_KINDS } from '@shared/models';

import { AFFINITY_TEXT } from './affinity.i18n';

import type { BoxView } from './affinity-view';
import type { AffinityKind, Guest, Id } from '@shared/models';

let nextId = 0;

/**
 * What can be done to one family box (docs/SPEC.md section 17): rename it, add someone without a family (their whole
 * family unit comes along) or take a unit out, change or remove its lines, start "Link to…" and pick the kind, delete
 * it. Every change goes through the queue; a line is one op that the server draws on both boxes.
 */
@Component({
  selector: 'app-group-panel',
  imports: [ConfirmRow],
  templateUrl: './group-panel.html',
  host: { class: 'flex flex-col gap-3.5' },
})
export class GroupPanel {
  readonly box = input.required<BoxView>();
  /** Every box, for the names of the other ends of the lines. */
  readonly boxes = input.required<readonly BoxView[]>();
  /** Family units in no box: what can be added. */
  readonly withoutBox = input.required<readonly Guest[][]>();
  /** "Link to…" is on for this box; `linkToId` is the other box once picked. */
  readonly linking = input(false);
  readonly linkToId = input<Id | null>(null);
  readonly linkStarted = output();
  readonly linkTargetPicked = output<Id>();
  readonly linkEnded = output();
  readonly closed = output();
  readonly deleted = output();

  private readonly groups = inject(GroupsState);
  private readonly guests = inject(GuestsState);
  private readonly i18n = inject(I18n);
  private readonly announcer = inject(Announcer);
  private readonly undo = inject(Undo);
  protected readonly t = this.i18n.for(AFFINITY_TEXT);
  private readonly common = this.i18n.for(COMMON_TEXT);

  protected readonly uid = `group-panel-${++nextId}`;
  protected readonly kinds = AFFINITY_KINDS;
  protected readonly maxName = MAX_GROUP_NAME;
  protected readonly nameError = signal(false);
  protected readonly confirmingDelete = signal(false);
  protected readonly fieldClass =
    'min-h-11 w-full rounded-[10px] border border-line-field bg-surface px-3 text-ink focus-visible:outline-2 focus-visible:outline-accent aria-invalid:border-bad';
  protected readonly buttonClass =
    'flex min-h-11 items-center justify-center rounded-lg border border-line-strong bg-surface px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent';
  protected readonly labelClass = 'text-xs font-medium text-muted';

  private readonly names = computed(() => new Map(this.boxes().map(box => [box.id, box.name])));
  /** This box's lines, by the other box's name. */
  protected readonly links = computed(() => {
    const names = this.names();
    const group = this.groups.byId().get(this.box().id);
    return (group?.links ?? [])
      .flatMap(link => {
        const name = names.get(link.groupId);
        return name === undefined ? [] : [{ id: link.groupId, name, kind: link.kind }];
      })
      .sort((a, b) => a.name.localeCompare(b.name, this.i18n.locale()));
  });
  /** Boxes a new line may go to: any other box without a line yet. */
  protected readonly targets = computed(() => {
    const linked = new Set(this.links().map(link => link.id));
    return this.boxes().filter(box => box.id !== this.box().id && !linked.has(box.id));
  });
  protected readonly targetName = computed(() => {
    const id = this.linkToId();
    return id === null ? null : (this.names().get(id) ?? null);
  });
  protected unitNames(unit: readonly Guest[]): string {
    return listText(
      this.i18n.locale(),
      unit.map(member => member.name)
    );
  }

  protected id(field: string): string {
    return `${this.uid}-${field}`;
  }

  protected rename(raw: string): void {
    const name = raw.trim();
    const { issues } = sanitizeGroupPatch({ name });
    this.nameError.set(issues.length > 0);
    if (issues.length > 0) {
      // Read a moment after the change, once focus has moved on.
      const message = this.t('nameInvalid', { max: this.maxName });
      this.announcer.announce(this.common('fieldError', { field: this.t('fieldName'), message }));
      return;
    }
    if (name !== this.box().name) {
      void this.groups.rename(this.box().id, name);
    }
  }

  /** The whole family unit of whoever was picked moves into this box. */
  protected add(select: HTMLSelectElement): void {
    const guestId = select.value;
    select.value = '';
    if (guestId) {
      void this.guests.setGroup(guestId, this.box().id);
    }
  }

  protected remove(unit: readonly Guest[]): void {
    const [first] = unit;
    if (first) {
      void this.guests.setGroup(first.id, null);
    }
  }

  protected setKind(otherId: Id, kind: string): void {
    const chosen = AFFINITY_KINDS.find(candidate => candidate === kind);
    if (chosen) {
      void this.groups.link(this.box().id, otherId, chosen);
    }
  }

  protected unlink(otherId: Id): void {
    void this.groups.link(this.box().id, otherId, null);
  }

  protected pickTarget(id: string): void {
    if (id) {
      this.linkTargetPicked.emit(id);
    }
  }

  /** Draws the line with the kind chosen and leaves "Link to…". */
  protected link(kind: AffinityKind): void {
    const to = this.linkToId();
    if (to !== null) {
      void this.groups.link(this.box().id, to, kind);
    }
    this.linkEnded.emit();
  }

  /** Told to the page first (it still finds where the box was), then "Family A moved to the trash · Undo". */
  protected async deleteBox(): Promise<void> {
    this.confirmingDelete.set(false);
    const { id, name } = this.box();
    this.deleted.emit();
    this.undo.offerDelete(await this.groups.remove(id), name);
  }
}
