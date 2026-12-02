import { DOCUMENT, inject, Service } from '@angular/core';

/** `shared`: the share sheet took it. `downloaded`: saved as a download. `cancelled`: the person closed the sheet. */
export type SaveResult = 'shared' | 'downloaded' | 'cancelled';

/** Touch devices (the iPhone) get the share sheet; a mouse device gets a plain download. */
const TOUCH_QUERY = '(pointer: coarse)';

/**
 * Hands a file the app made (backup, CSV) to the person (docs/SPEC.md section 12): on a phone the share sheet
 * ("Salvar em Arquivos", AirDrop, Mail), elsewhere a download. Nothing is uploaded or kept by the app.
 */
@Service()
export class FileSave {
  private readonly doc = inject(DOCUMENT);

  async save(blob: Blob, fileName: string): Promise<SaveResult> {
    const file = new File([blob], fileName, { type: blob.type });
    if (this.canShare(file)) {
      try {
        await navigator.share({ files: [file] });
        return 'shared';
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') {
          return 'cancelled';
        }
        // Refused (no user gesture left after the network call, a type it cannot share): download instead.
      }
    }
    this.download(blob, fileName);
    return 'downloaded';
  }

  private canShare(file: File): boolean {
    const view = this.doc.defaultView;
    return (
      view?.matchMedia(TOUCH_QUERY).matches === true &&
      typeof navigator.canShare === 'function' &&
      navigator.canShare({ files: [file] })
    );
  }

  private download(blob: Blob, fileName: string): void {
    const url = URL.createObjectURL(blob);
    const link = this.doc.createElement('a');
    link.href = url;
    link.download = fileName;
    link.rel = 'noopener';
    this.doc.body.append(link);
    link.click();
    link.remove();
    // Revoked on the next turn: the click has started the download by then.
    setTimeout(() => URL.revokeObjectURL(url));
  }
}
