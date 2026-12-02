import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { Identity } from '@core/identity';

import { routes } from '../src/app/app.routes';
import { GRANTED, setUpHttp } from './helpers/http';
import { useDeviceLanguage } from './helpers/language';

async function open(url: string): Promise<{ harness: RouterTestingHarness; h1: string }> {
  const harness = await RouterTestingHarness.create();
  await harness.navigateByUrl(url);
  harness.detectChanges();
  const h1 = (harness.fixture.nativeElement as HTMLElement).querySelector('main h1')?.textContent?.trim() ?? '';
  return { harness, h1 };
}

describe('app routes', () => {
  beforeEach(() => {
    useDeviceLanguage('pt-BR');
    setUpHttp(routes);
  });

  it('opens on Convidados', async () => {
    TestBed.inject(Identity).signIn(GRANTED);
    const { h1 } = await open('/');
    expect(TestBed.inject(Router).url).toBe('/convidados');
    expect(h1).toBe('Convidados');
  });

  it.each([
    ['/convidados', 'Convidados'],
    ['/orcamentos', 'Orçamentos'],
    ['/orcamentos/comparar/venue', 'Comparar opções'],
    ['/tarefas', 'Tarefas'],
    ['/mesas', 'Mesas'],
    ['/mais', 'Mais'],
    ['/progresso', 'Festa de 1 ano'],
  ])('%s shows its title', async (url, title) => {
    TestBed.inject(Identity).signIn(GRANTED);
    const { h1 } = await open(url);
    expect(TestBed.inject(Router).url).toBe(url);
    expect(h1).toBe(title);
  });

  it('a placeholder screen says it is being built and what it will show', async () => {
    TestBed.inject(Identity).signIn(GRANTED);
    const { harness } = await open('/convidados');
    const main = (harness.fixture.nativeElement as HTMLElement).querySelector('main');
    expect(main?.textContent).toContain('Em construção');
    expect(main?.querySelectorAll('li').length).toBeGreaterThanOrEqual(3);
  });

  it('Mais links to the app progress', async () => {
    TestBed.inject(Identity).signIn(GRANTED);
    const { harness } = await open('/mais');
    const link = (harness.fixture.nativeElement as HTMLElement).querySelector<HTMLAnchorElement>(
      'main a[href="/progresso"]'
    );
    expect(link?.textContent).toContain('Progresso do app');
  });

  it.each(['/convidados', '/mais', '/progresso'])('%s needs access', async url => {
    await open(url);
    expect(TestBed.inject(Router).url).toBe('/access');
  });
});
