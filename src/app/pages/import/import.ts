import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { ConfirmRow } from '@components/confirm-row/confirm-row';
import { PageHeadingDirective } from '@components/page-heading/page-heading';
import { Segmented } from '@components/segmented/segmented';
import { IMPORT_MODES } from '@core/api-client';
import { translateApiError } from '@core/api-error.i18n';
import { I18n } from '@core/i18n';
import { Identity } from '@core/identity';
import { ImportState } from '@core/import-state';

import { IMPORT_TEXT } from './import.i18n';

import type { SegmentOption } from '@components/segmented/segmented';
import type { ImportChanges, ImportMode, ImportOutcome } from '@core/api-client';
import type { ImportProblem } from '@core/import-state';
import type { Issue } from '@shared/errors';
import type { ImportSummary } from '@shared/import';

type TextKey = keyof typeof IMPORT_TEXT;

/** Issues listed before "and N more": a broken export can have hundreds, the first ones show what is wrong. */
const MAX_ISSUES_SHOWN = 20;
const BYTES_PER_KB = 1_000;

const PROBLEM_TEXT: Record<ImportProblem, TextKey> = {
  'too-large': 'problem_tooLarge',
  'not-json': 'problem_notJson',
  unreadable: 'problem_unreadable',
  empty: 'problem_empty',
};

const SUMMARY_KEYS: readonly (keyof ImportSummary)[] = ['guests', 'staff', 'budgets', 'tasks', 'tables', 'groups'];
const CHANGE_KEYS: readonly (keyof ImportChanges)[] = ['created', 'updated', 'unchanged', 'deleted'];

/**
 * "Import a file" (docs/SPEC.md section 12, docs/ui.md "Import a file"): pick or paste the JSON, see what the
 * device finds wrong, then what the API says would come in (dry run) in the chosen mode, and import with one
 * button. Replace asks first. Admin only: the route is guarded and the API checks every call.
 */
@Component({
  selector: 'app-import',
  imports: [ConfirmRow, PageHeadingDirective, RouterLink, Segmented],
  providers: [ImportState],
  templateUrl: './import.html',
  host: { class: 'flex w-full flex-col gap-3 lg:max-w-2xl' },
})
export class Import {
  private readonly i18n = inject(I18n);
  protected readonly state = inject(ImportState);
  protected readonly isAdmin = inject(Identity).isAdmin;
  protected readonly t = this.i18n.for(IMPORT_TEXT);

  protected readonly pasted = signal('');
  protected readonly confirmingReplace = signal(false);

  protected readonly modes = computed<SegmentOption<ImportMode>[]>(() =>
    IMPORT_MODES.map(mode => ({ value: mode, label: this.t(`mode_${mode}`) }))
  );
  protected readonly problemText = computed(() => {
    const problem = this.state.problem();
    return problem ? this.t(PROBLEM_TEXT[problem]) : null;
  });
  /** Local issues first; the API's only if the device found none (they are the same checks). */
  private readonly issues = computed<readonly Issue[]>(() =>
    this.state.localIssues().length > 0 ? this.state.localIssues() : this.state.serverIssues()
  );
  protected readonly shownIssues = computed(() =>
    this.issues()
      .slice(0, MAX_ISSUES_SHOWN)
      .map(issue => this.translate(issue))
  );
  protected readonly hiddenIssues = computed(() => Math.max(0, this.issues().length - MAX_ISSUES_SHOWN));
  protected readonly sourceSize = computed(() => {
    const source = this.state.source();
    if (!source) {
      return '';
    }
    const kb = Math.max(1, Math.round(source.bytes / BYTES_PER_KB));
    return new Intl.NumberFormat(this.i18n.locale(), { style: 'unit', unit: 'kilobyte' }).format(kb);
  });
  protected readonly summaryTiles = computed(() => {
    const summary = this.state.preview()?.summary ?? this.state.summary();
    return summary ? SUMMARY_KEYS.map(key => ({ label: this.t(`summary_${key}`), value: summary[key] })) : [];
  });
  protected readonly changeTiles = computed(() => {
    const preview = this.state.preview();
    if (!preview) {
      return [];
    }
    const keys = preview.mode === 'replace' ? CHANGE_KEYS : CHANGE_KEYS.filter(key => key !== 'deleted');
    return keys.map(key => ({ key, label: this.t(`change_${key}`), value: preview.changes[key] }));
  });
  protected readonly warnings = computed(() => (this.state.preview()?.warnings ?? []).map(w => this.translate(w)));
  protected readonly eventLine = computed(() => {
    const change = this.state.preview()?.event;
    return change && change !== 'unchanged' ? this.t(`event_${change}`) : null;
  });
  protected readonly importLabel = computed(() => {
    const n = this.state.itemCount();
    if (this.state.importing()) {
      return this.t('importing');
    }
    if (n === 0) {
      return this.t('importPlain');
    }
    return n === 1 ? this.t('importOne') : this.t('importMany', { n });
  });
  protected readonly replaceMessage = computed(() => {
    const n = this.state.preview()?.changes.deleted ?? 0;
    return n > 0 ? this.t('replaceConfirm', { n }) : this.t('replaceConfirmNone');
  });
  /** What a screen reader hears: the check running, its result, the import done. */
  protected readonly announcement = computed(() => {
    const done = this.state.done();
    if (done) {
      return this.doneText(done);
    }
    if (this.state.checking()) {
      return this.t('checking');
    }
    return this.state.preview() ? this.t('previewTitle') : '';
  });

  protected readonly sectionTitleClass = 'text-[0.9375rem] font-semibold';
  protected readonly buttonClass =
    'flex min-h-11 w-full items-center justify-center rounded-lg border border-line-strong bg-surface px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60';
  protected readonly mainClass =
    'flex min-h-12 w-full items-center justify-center rounded-xl bg-accent px-4 text-base font-semibold text-on-accent transition-opacity focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent active:opacity-80 disabled:opacity-60';
  protected readonly inputClass =
    'min-h-24 w-full rounded-[10px] border border-line-field bg-surface px-3 py-2 font-mono text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent';

  protected onFile(input: HTMLInputElement): void {
    const file = input.files?.[0];
    // Cleared so picking the same file again (after fixing it) fires `change` again.
    input.value = '';
    this.confirmingReplace.set(false);
    if (file) {
      void this.state.chooseFile(file);
    }
  }

  protected onPaste(event: Event): void {
    this.pasted.set((event.target as HTMLTextAreaElement).value);
  }

  protected checkPasted(): void {
    this.confirmingReplace.set(false);
    void this.state.usePasted(this.pasted());
  }

  protected setMode(mode: ImportMode): void {
    this.confirmingReplace.set(false);
    void this.state.setMode(mode);
  }

  /** Merge imports at once; replace asks first. */
  protected startImport(): void {
    if (this.state.mode() === 'replace') {
      this.confirmingReplace.set(true);
      return;
    }
    void this.runImport();
  }

  protected confirmReplace(): void {
    this.confirmingReplace.set(false);
    void this.runImport();
  }

  protected cancelReplace(trigger: HTMLButtonElement): void {
    this.confirmingReplace.set(false);
    trigger.focus();
  }

  private async runImport(): Promise<void> {
    if (await this.state.confirm()) {
      this.pasted.set('');
    }
  }

  private doneText(done: ImportOutcome): string {
    const n = done.changes.created + done.changes.updated;
    if (n === 0) {
      return this.t('donePlain');
    }
    return n === 1 ? this.t('doneOne') : this.t('doneMany', { n });
  }

  private translate(issue: Issue): string {
    return translateApiError(issue, this.i18n.lang());
  }
}
