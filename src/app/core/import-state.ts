import { HttpErrorResponse } from '@angular/common/http';
import { computed, inject, Service, signal } from '@angular/core';

import { isApiErrorCode } from '@shared/errors';
import { validateImport } from '@shared/import';

import { ApiClient } from './api-client';
import { describeApiError } from './api-error.i18n';
import { I18n } from './i18n';
import { Sync } from './sync';

import type { ImportMode, ImportOutcome } from './api-client';
import type { ApiFailure } from './api-error.i18n';
import type { ApiErrorParams, Issue } from '@shared/errors';
import type { ImportSummary } from '@shared/import';

/** Largest file the API accepts (`MAX_BODY_BYTES` in `api/src/lib/http.ts`): checked before anything is read. */
export const MAX_IMPORT_BYTES = 2_000_000;

/** Why a file could not even be checked: too big, not JSON, or the device could not read it. */
export type ImportProblem = 'too-large' | 'not-json' | 'unreadable' | 'empty';

/** Where the data came from: a file (its name) or pasted text (no name). Never the content. */
export interface ImportSource {
  name: string | null;
  bytes: number;
}

const BYTE_ORDER_MARK = /^\uFEFF/;

/** The text of a file the person picked, as UTF-8. */
export function readFileText(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => (typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('unread')));
    reader.onerror = () => reject(reader.error ?? new Error('unread'));
    reader.readAsText(file, 'utf-8');
  });
}

/** UTF-8 size of pasted text; a text longer in characters than the limit is already too big in bytes. */
export function utf8Bytes(text: string): number {
  return text.length > MAX_IMPORT_BYTES ? text.length : new TextEncoder().encode(text).byteLength;
}

/** Parses the file text; null when it is not JSON. */
export function parseImportText(text: string): { value: unknown } | null {
  try {
    return { value: JSON.parse(text.replace(BYTE_ORDER_MARK, '')) as unknown };
  } catch {
    return null;
  }
}

const isParams = (value: unknown): value is ApiErrorParams =>
  typeof value === 'object' &&
  value !== null &&
  Object.values(value).every(param => typeof param === 'string' || typeof param === 'number');

/** Issues as the API sent them, keeping only well-formed ones with a code the app can translate. */
export function readIssues(value: unknown): Issue[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.flatMap((item: unknown): Issue[] => {
    if (typeof item !== 'object' || item === null) {
      return [];
    }
    const { code, params } = item as { code?: unknown; params?: unknown };
    if (!isApiErrorCode(code)) {
      return [];
    }
    return [isParams(params) ? { code, params } : { code }];
  });
}

/** The `issues` a 400 `import-invalid` carries in its body. */
function serverIssuesOf(error: unknown): Issue[] {
  if (!(error instanceof HttpErrorResponse) || typeof error.error !== 'object' || error.error === null) {
    return [];
  }
  return readIssues((error.error as { issues?: unknown }).issues);
}

/** A 2xx that is not the import contract (an older deploy, a proxy page) is treated as a server error. */
function isOutcome(value: unknown): value is ImportOutcome {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const { changes, summary } = value as { changes?: unknown; summary?: unknown };
  return typeof changes === 'object' && changes !== null && typeof summary === 'object' && summary !== null;
}

/**
 * The import flow (docs/SPEC.md section 12, mockup "Importar arquivo"): read a picked or pasted file, check it on
 * the device with the shared `validateImport`, ask the API for a dry run in the chosen mode, then import for real
 * and sync. Nothing is written until `confirm()`. The file content stays in memory only while the screen is open:
 * never logged, never stored. Admin only; the API checks it on every call. Provided by the page.
 */
@Service({ autoProvided: false })
export class ImportState {
  private readonly api = inject(ApiClient);
  private readonly sync = inject(Sync);
  private readonly i18n = inject(I18n);

  /** The parsed file, held only until it is imported or replaced. */
  private file: unknown = undefined;
  /** Bumped on every new file or mode: answers to an older dry run are ignored. */
  private generation = 0;

  private readonly sourceState = signal<ImportSource | null>(null);
  private readonly problemState = signal<ImportProblem | null>(null);
  private readonly localIssuesState = signal<readonly Issue[]>([]);
  private readonly summaryState = signal<ImportSummary | null>(null);
  private readonly modeState = signal<ImportMode>('merge');
  private readonly previewState = signal<ImportOutcome | null>(null);
  private readonly checkingState = signal(false);
  private readonly importingState = signal(false);
  private readonly failureState = signal<unknown>(null);
  private readonly serverIssuesState = signal<readonly Issue[]>([]);
  private readonly doneState = signal<ImportOutcome | null>(null);

  readonly source = this.sourceState.asReadonly();
  readonly problem = this.problemState.asReadonly();
  /** What the device found wrong with the file; the API is not called while there are any. */
  readonly localIssues = this.localIssuesState.asReadonly();
  /** What the file holds (from the local check), before the API answers. */
  readonly summary = this.summaryState.asReadonly();
  readonly mode = this.modeState.asReadonly();
  /** The dry run for the current file and mode. */
  readonly preview = this.previewState.asReadonly();
  readonly checking = this.checkingState.asReadonly();
  readonly importing = this.importingState.asReadonly();
  /** What the API refused the file for (400 `import-invalid`). */
  readonly serverIssues = this.serverIssuesState.asReadonly();
  /** The last failed call, translated in the device language. */
  readonly failure = computed<ApiFailure | null>(() => {
    const error = this.failureState();
    return error === null ? null : describeApiError(error, this.i18n.lang());
  });
  /** The import that went through, for the success message. */
  readonly done = this.doneState.asReadonly();
  /** Docs the import creates or updates ("Importar 4 itens"). */
  readonly itemCount = computed(() => {
    const changes = this.previewState()?.changes;
    return changes ? changes.created + changes.updated : 0;
  });
  /** False when the import would change nothing at all. */
  readonly hasChanges = computed(() => {
    const preview = this.previewState();
    return preview !== null && (this.itemCount() > 0 || preview.changes.deleted > 0 || preview.event !== 'unchanged');
  });

  /** A file the person picked: refused unread when over the size limit. */
  async chooseFile(file: File): Promise<void> {
    this.start({ name: file.name, bytes: file.size });
    if (file.size > MAX_IMPORT_BYTES) {
      this.problemState.set('too-large');
      return;
    }
    const generation = this.generation;
    let text: string;
    try {
      text = await readFileText(file);
    } catch {
      this.problemState.set('unreadable');
      return;
    }
    if (generation === this.generation) {
      await this.check(text);
    }
  }

  /** Text pasted instead of a file. */
  async usePasted(text: string): Promise<void> {
    const bytes = utf8Bytes(text);
    this.start({ name: null, bytes });
    if (text.trim() === '') {
      this.problemState.set('empty');
      return;
    }
    if (bytes > MAX_IMPORT_BYTES) {
      this.problemState.set('too-large');
      return;
    }
    await this.check(text);
  }

  /** Merge or replace: the counts change, so the dry run is asked again. */
  async setMode(mode: ImportMode): Promise<void> {
    if (mode === this.modeState()) {
      return;
    }
    this.modeState.set(mode);
    this.generation++;
    this.previewState.set(null);
    if (this.file !== undefined) {
      await this.dryRun();
    }
  }

  /** Asks the dry run again (after a network failure or a rate limit). */
  retry(): Promise<void> {
    return this.file === undefined ? Promise.resolve() : this.dryRun();
  }

  /** Imports for real what the preview showed; then the app syncs to bring the new data. True when it worked. */
  async confirm(): Promise<boolean> {
    if (this.file === undefined || !this.previewState() || this.importingState()) {
      return false;
    }
    this.importingState.set(true);
    this.failureState.set(null);
    try {
      const outcome = await this.api.importData(this.file, this.modeState(), false);
      this.doneState.set(isOutcome(outcome) ? outcome : this.previewState());
      this.clearFile();
      void this.sync.syncNow();
      return true;
    } catch (e) {
      this.refused(e);
      return false;
    } finally {
      this.importingState.set(false);
    }
  }

  /** Forgets the file and everything found about it. */
  reset(): void {
    this.start(null);
  }

  private start(source: ImportSource | null): void {
    this.generation++;
    this.clearFile();
    this.checkingState.set(false);
    this.sourceState.set(source);
    this.problemState.set(null);
    this.localIssuesState.set([]);
    this.summaryState.set(null);
    this.failureState.set(null);
    this.serverIssuesState.set([]);
    this.doneState.set(null);
  }

  private clearFile(): void {
    this.file = undefined;
    this.previewState.set(null);
  }

  private async check(text: string): Promise<void> {
    const parsed = parseImportText(text);
    if (!parsed) {
      this.problemState.set('not-json');
      return;
    }
    const result = validateImport(parsed.value);
    if (!result.ok) {
      this.localIssuesState.set(result.issues);
      return;
    }
    this.summaryState.set(result.summary);
    this.file = parsed.value;
    await this.dryRun();
  }

  private async dryRun(): Promise<void> {
    const generation = ++this.generation;
    this.checkingState.set(true);
    this.failureState.set(null);
    this.serverIssuesState.set([]);
    try {
      const outcome = await this.api.importData(this.file, this.modeState(), true);
      if (generation === this.generation) {
        this.previewState.set(isOutcome(outcome) ? outcome : null);
        this.failureState.set(isOutcome(outcome) ? null : new Error('unexpected answer'));
      }
    } catch (e) {
      if (generation === this.generation) {
        this.refused(e);
      }
    } finally {
      if (generation === this.generation) {
        this.checkingState.set(false);
      }
    }
  }

  private refused(error: unknown): void {
    this.failureState.set(error);
    this.serverIssuesState.set(serverIssuesOf(error));
  }
}
