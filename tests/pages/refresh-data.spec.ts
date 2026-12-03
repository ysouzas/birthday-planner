import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { Sync } from '@core/sync';
import { RefreshData } from '@pages/more/refresh-data';

import { useDeviceLanguage } from '../helpers/language';

import type { ComponentFixture } from '@angular/core/testing';

let fixture: ComponentFixture<RefreshData>;
let pendingCount: ReturnType<typeof signal<number>>;
let reload: ReturnType<typeof vi.fn<() => Promise<boolean>>>;

const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
const refreshButton = (): HTMLButtonElement => {
  const found = el().querySelector<HTMLButtonElement>('[data-testid="refresh-data"]');
  if (!found) {
    throw new Error('No refresh button');
  }
  return found;
};
const confirmRow = (): HTMLElement | null => el().querySelector<HTMLElement>('app-confirm-row');
const result = (): string => el().querySelector('[data-testid="refresh-result"]')?.textContent?.trim() ?? '';
const buttonIn = (root: HTMLElement, label: string): HTMLButtonElement => {
  const found = [...root.querySelectorAll('button')].find(b => b.textContent?.trim() === label);
  if (!found) {
    throw new Error(`No button "${label}"`);
  }
  return found;
};

/** Lets the refresh promise chain finish and the view catch up. */
async function settle(): Promise<void> {
  for (let i = 0; i < 3; i++) {
    await Promise.resolve();
    await fixture.whenStable();
    fixture.detectChanges();
  }
}

function render(language: string, pending = 0): void {
  useDeviceLanguage(language);
  pendingCount = signal(pending);
  reload = vi.fn<() => Promise<boolean>>().mockResolvedValue(true);
  TestBed.configureTestingModule({ providers: [{ provide: Sync, useValue: { pendingCount, reload } }] });
  fixture = TestBed.createComponent(RefreshData);
  fixture.detectChanges();
}

/** Opens the confirmation and confirms it. */
async function confirm(label: string): Promise<void> {
  refreshButton().click();
  fixture.detectChanges();
  const row = confirmRow();
  if (!row) {
    throw new Error('No confirmation');
  }
  buttonIn(row, label).click();
  await settle();
}

describe('RefreshData', () => {
  it('asks first, then refreshes and says it is done (pt)', async () => {
    render('pt-BR');
    expect(refreshButton().textContent?.trim()).toBe('Atualizar dados');
    expect(el().textContent).toContain('Apaga a cópia deste aparelho e baixa tudo de novo.');

    refreshButton().click();
    fixture.detectChanges();
    expect(confirmRow()?.textContent).toContain('As alterações que ainda não subiram são enviadas antes.');
    expect(reload).not.toHaveBeenCalled();

    buttonIn(confirmRow() ?? el(), 'Atualizar dados').click();
    await settle();
    expect(reload).toHaveBeenCalledOnce();
    expect(confirmRow()).toBeNull();
    expect(result()).toBe('Pronto: os dados foram baixados de novo.');
    expect(document.activeElement).toBe(refreshButton());
  });

  it('cancel sends nothing and gives the focus back', () => {
    render('en-US');
    refreshButton().click();
    fixture.detectChanges();
    buttonIn(confirmRow() ?? el(), 'Cancel').click();
    fixture.detectChanges();
    expect(confirmRow()).toBeNull();
    expect(reload).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(refreshButton());
  });

  it('shows the progress while it runs (en)', async () => {
    render('en-US', 1);
    let land: (landed: boolean) => void = () => undefined;
    reload.mockImplementation(() => new Promise(resolve => (land = resolve)));
    await confirm('Refresh data');
    // Busy: it keeps the focus and says so; a tap asks nothing.
    expect(refreshButton().disabled).toBe(false);
    expect(refreshButton().getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(refreshButton());
    refreshButton().click();
    fixture.detectChanges();
    expect(confirmRow()).toBeNull();
    expect(refreshButton().textContent?.trim()).toBe('Refreshing…');
    expect(result()).toBe('Sending this device’s changes…');

    pendingCount.set(0);
    fixture.detectChanges();
    expect(result()).toBe('Downloading all the data…');

    land(true);
    await settle();
    expect(result()).toBe('Done: the data was downloaded again.');
    expect(refreshButton().getAttribute('aria-disabled')).toBe('false');
  });

  it('says how many changes are still waiting and that nothing was dropped', async () => {
    render('pt-PT', 2);
    reload.mockResolvedValue(false);
    await confirm('Atualizar dados');
    expect(result()).toBe(
      '2 alterações ainda não foram enviadas, então nada foi apagado. Tente de novo quando elas subirem.'
    );
  });

  it('one waiting change reads in the singular (en)', async () => {
    render('en-US', 1);
    reload.mockResolvedValue(false);
    await confirm('Refresh data');
    expect(result()).toBe('1 change has not been sent yet, so nothing was dropped. Try again once it is sent.');
  });

  it('says so when the server did not answer', async () => {
    render('en-US');
    reload.mockResolvedValue(false);
    await confirm('Refresh data');
    expect(result()).toBe('Could not download the data right now, so nothing was dropped. Try again.');
  });

  it('is disabled offline, with the reason next to it', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    render('pt-BR');
    expect(refreshButton().disabled).toBe(true);
    const hint = el().querySelector(`#${refreshButton().getAttribute('aria-describedby') ?? ''}`);
    expect(hint?.textContent).toContain('Sem internet: os dados só são atualizados com conexão');
  });
});
