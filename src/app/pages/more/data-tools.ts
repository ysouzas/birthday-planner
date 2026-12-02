import { Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { describeApiError } from '@core/api-error.i18n';
import { DataExport } from '@core/data-export';
import { I18n } from '@core/i18n';

import { MORE_TEXT } from './more.i18n';

import type { ExportDone } from '@core/data-export';

type DataAction = 'backup' | 'csv';

/** What the person hears and sees after an export: done (and how), cancelled, or the translated failure. */
interface DataMessage {
  text: string;
  failed: boolean;
}

/**
 * "Dados" of Mais (admin): Importar arquivo (its own screen), Exportar backup (the API's export as a JSON file) and
 * Convidados em CSV (built on the device). One export at a time; the result goes to a polite live region.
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
  protected readonly t = this.i18n.for(MORE_TEXT);

  protected readonly busy = signal<DataAction | null>(null);
  protected readonly message = signal<DataMessage | null>(null);

  protected readonly rowClass =
    'flex min-h-11 w-full items-center justify-between gap-3 rounded-lg py-2.5 text-left focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-60';
  protected readonly chevronClass =
    'size-4 flex-none fill-none stroke-current stroke-2 text-muted [stroke-linecap:round] [stroke-linejoin:round]';

  protected backup(): Promise<void> {
    return this.run('backup', () => this.exports.backup());
  }

  protected csv(): Promise<void> {
    return this.run('csv', () => this.exports.guestsCsv());
  }

  private async run(action: DataAction, work: () => Promise<ExportDone>): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.busy.set(action);
    this.message.set(null);
    try {
      const done = await work();
      this.message.set({ text: this.doneText(done), failed: false });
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
