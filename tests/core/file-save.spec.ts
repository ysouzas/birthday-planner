import { TestBed } from '@angular/core/testing';

import { FileSave } from '@core/file-save';

type Share = (data: ShareData) => Promise<void>;

function useTouch(touch: boolean): void {
  vi.spyOn(window, 'matchMedia').mockImplementation(
    query => ({ matches: touch && query === '(pointer: coarse)', media: query }) as MediaQueryList
  );
}

function fakeShare(share: Share): ReturnType<typeof vi.fn<Share>> {
  const mock = vi.fn<Share>(share);
  Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
  Object.defineProperty(navigator, 'share', { configurable: true, value: mock });
  return mock;
}

function fakeDownload() {
  const createObjectURL = vi.fn<(blob: Blob) => string>(() => 'blob:fake');
  const revokeObjectURL = vi.fn<(url: string) => void>();
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revokeObjectURL });
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    expect(this.download).toBe('festa.json');
    expect(this.href).toBe('blob:fake');
  });
  return { createObjectURL, click };
}

afterEach(() => {
  Reflect.deleteProperty(navigator, 'canShare');
  Reflect.deleteProperty(navigator, 'share');
});

describe('FileSave', () => {
  const blob = new Blob(['{}'], { type: 'application/json' });

  it('downloads on a mouse device, even when sharing files is possible', async () => {
    useTouch(false);
    const share = fakeShare(() => Promise.resolve());
    const { click, createObjectURL } = fakeDownload();
    expect(await TestBed.inject(FileSave).save(blob, 'festa.json')).toBe('downloaded');
    expect(createObjectURL).toHaveBeenCalledWith(blob);
    expect(click).toHaveBeenCalledOnce();
    expect(share).not.toHaveBeenCalled();
    expect(document.querySelector('a[download]')).toBeNull();
  });

  it('opens the share sheet on a touch device', async () => {
    useTouch(true);
    const share = fakeShare(() => Promise.resolve());
    const { click } = fakeDownload();
    expect(await TestBed.inject(FileSave).save(blob, 'festa.json')).toBe('shared');
    expect(share.mock.calls[0][0].files?.[0].name).toBe('festa.json');
    expect(click).not.toHaveBeenCalled();
  });

  it('says cancelled when the person closes the sheet', async () => {
    useTouch(true);
    fakeShare(() => Promise.reject(new DOMException('closed', 'AbortError')));
    const { click } = fakeDownload();
    expect(await TestBed.inject(FileSave).save(blob, 'festa.json')).toBe('cancelled');
    expect(click).not.toHaveBeenCalled();
  });

  it('downloads when the sheet refuses', async () => {
    useTouch(true);
    fakeShare(() => Promise.reject(new DOMException('no gesture', 'NotAllowedError')));
    const { click } = fakeDownload();
    expect(await TestBed.inject(FileSave).save(blob, 'festa.json')).toBe('downloaded');
    expect(click).toHaveBeenCalledOnce();
  });
});
