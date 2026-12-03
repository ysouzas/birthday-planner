import { afterNextRender, Component, inject, Injector, signal, viewChild } from '@angular/core';
import type { ElementRef } from '@angular/core';
import { RouterLink } from '@angular/router';

import { describeApiError } from '@core/api-error.i18n';
import { DataExport } from '@core/data-export';
import { I18n } from '@core/i18n';

import { MORE_TEXT } from './more.i18n';

import type { ExportDone, PreparedFile } from '@core/data-export';

type DataAction = 'backup' | 'save' | 'csv';

/** What the person hears and sees after an export: done (and how), cancelled, or the translated failure. */
interface DataMessage {
  text: string;
  failed: boolean;
}

/**
 * "Data" of More (admin): Import a file (its own screen), Export a backup (the API's export as a JSON file) and
 * Guests as CSV (built on the device). The backup takes two taps: "Export a backup" fetches it, then "Save backup"
 * hands it over from its own tap, because iOS opens the share sheet only with no network call between the tap and
 * `share()`. One action at a time; each result goes to a polite live region.
 */
@Component({
  selector: 'app-data-tools',
  imports: [RouterLink],
  templateUrl: './data-tools.html',
  host: { class: 'contents' },
})
export class DataTools {
  private readonly i18n = inject(I18n);
  private readonly exports = inject(DataExport);
  private readonly injector = inject(Injector);
  protected readonly t = this.i18n.for(MORE_TEXT);

  protected readonly busy = signal<DataAction | null>(null);
  protected readonly message = signal<DataMessage | null>(null);
  /** The fetched backup, waiting for the "Save backup" tap. */
  protected readonly prepared = signal<PreparedFile | null>(null);
  private readonly saveButton = viewChild<ElementRef<HTMLButtonElement>>('saveButton');

  protected readonly rowClass =
    'flex min-h-11 w-full items-center justify-between gap-3 rounded-lg py-2.5 text-left focus-visible:outline-2 focus-visible:outline-accent aria-disabled:opacity-60';
  protected readonly chevronClass =
    'size-4 flex-none fill-none stroke-current stroke-2 text-muted [stroke-linecap:round] [stroke-linejoin:round]';

  protected backup(): Promise<void> {
    return this.run('backup', async () => {
      this.prepared.set(null);
      const file = await this.exports.prepareBackup();
      this.prepared.set(file);
      // The tapped button was disabled while fetching: focus goes to the next step.
      afterNextRender(() => this.saveButton()?.nativeElement.focus(), { injector: this.injector });
      return this.t('backupReady', { file: file.fileName });
    });
  }

  /** Runs synchronously up to `share()`, inside the tap. A cancelled sheet keeps the file for another try. */
  protected saveBackup(): Promise<void> {
    const file = this.prepared();
    if (!file) {
      return Promise.resolve();
    }
    return this.run('save', async () => {
      const done = await this.exports.save(file);
      if (done.result !== 'cancelled') {
        this.prepared.set(null);
      }
      return this.doneText(done);
    });
  }

  protected csv(): Promise<void> {
    return this.run('csv', async () => this.doneText(await this.exports.guestsCsv()));
  }

  /** `work` is called synchronously, so a save inside it still runs in the user's tap. It answers the message. */
  private async run(action: DataAction, work: () => Promise<string>): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.busy.set(action);
    this.message.set(null);
    try {
      this.message.set({ text: await work(), failed: false });
    } catch (e) {
      this.message.set({ text: describeApiError(e, this.i18n.lang()).message, failed: true });
    } finally {
      this.busy.set(null);
    }
  }

  private doneText({ result, fileName }: ExportDone): string {
    switch (result) {
      case 'cancelled':
        return this.t('exportCancelled');
      case 'shared':
        return this.t('exportShared', { file: fileName });
      case 'downloaded':
        return this.t('exportDownloaded', { file: fileName });
    }
  }
}
