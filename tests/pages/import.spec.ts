import { TestBed } from '@angular/core/testing';

import { Identity } from '@core/identity';
import { MAX_IMPORT_BYTES } from '@core/import-state';
import { Sync } from '@core/sync';
import { Import } from '@pages/import/import';
import { apiErrorBody } from '@shared/errors';

import { textOf } from '../helpers/dom';
import { apiError, GRANTED, setUpHttp } from '../helpers/http';
import { useDeviceLanguage } from '../helpers/language';

import type { HttpTestingController, TestRequest } from '@angular/common/http/testing';
import type { ComponentFixture } from '@angular/core/testing';
import type { ImportOutcome } from '@core/api-client';
import type { Issue } from '@shared/errors';
import type { MockInstance } from 'vitest';

const FILE = {
  app: 'birthday-planner',
  schemaVersion: 1,
  guests: [
    { id: 'g01', name: 'Convidado A', ageGroup: 'adult', rsvp: 'confirmed', partnerId: 'g02' },
    { id: 'g02', name: 'Convidado B', ageGroup: 'adult', rsvp: 'pending', partnerId: 'g01' },
  ],
  tasks: [{ id: 't01', title: 'Tarefa A' }],
};

const outcome = (overrides: Partial<ImportOutcome> = {}): ImportOutcome => ({
  dryRun: true,
  mode: 'merge',
  summary: { guests: 2, staff: 0, budgets: 0, tasks: 1, tables: 0, groups: 0 },
  warnings: [],
  changes: { created: 2, updated: 1, unchanged: 0, deleted: 0 },
  event: 'unchanged',
  ...overrides,
});

let backend: HttpTestingController;
let fixture: ComponentFixture<Import>;
let syncNow: MockInstance<Sync['syncNow']>;

const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
const byTestId = (id: string): HTMLElement | null => el().querySelector<HTMLElement>(`[data-testid="${id}"]`);
const text = (): string => textOf(el());

async function settle(): Promise<void> {
  for (let i = 0; i < 10; i++) {
    await new Promise(resolve => setTimeout(resolve, 0));
    fixture.detectChanges();
  }
}

function render(language = 'pt-BR', role: 'admin' | 'user' = 'admin'): void {
  useDeviceLanguage(language);
  TestBed.inject(Identity).signIn({ ...GRANTED, role });
  fixture = TestBed.createComponent(Import);
  fixture.detectChanges();
}

async function pickFile(content: string, name = 'festa.json'): Promise<File> {
  const file = new File([content], name, { type: 'application/json' });
  const input = byTestId('import-file') as HTMLInputElement;
  Object.defineProperty(input, 'files', { configurable: true, value: [file] });
  input.dispatchEvent(new Event('change'));
  await settle();
  return file;
}

async function paste(content: string): Promise<void> {
  const area = byTestId('import-paste') as HTMLTextAreaElement;
  area.value = content;
  area.dispatchEvent(new Event('input'));
  (byTestId('import-check-paste') as HTMLButtonElement).click();
  await settle();
}

const importCall = (dryRun: boolean, mode = 'merge'): TestRequest =>
  backend.expectOne(
    req => req.url === '/api/import' && req.params.get('mode') === mode && (req.params.get('dryRun') === '1') === dryRun
  );

type ErrorAnswer = [object, { status: number; statusText: string }];

async function answer(req: TestRequest, body: object | ErrorAnswer) {
  if (Array.isArray(body)) {
    req.flush(body[0], body[1]);
  } else {
    req.flush(body);
  }
  await settle();
}

const confirmButton = (): HTMLButtonElement => byTestId('import-confirm') as HTMLButtonElement;
const radio = (label: string): HTMLButtonElement => {
  const found = [...el().querySelectorAll<HTMLButtonElement>('[role="radio"]')].find(r => textOf(r) === label);
  if (!found) {
    throw new Error(`No option ${label}`);
  }
  return found;
};

beforeEach(() => {
  backend = setUpHttp();
  syncNow = vi.spyOn(TestBed.inject(Sync), 'syncNow').mockResolvedValue();
});

afterEach(() => backend.verify());

describe('Import · texts', () => {
  it('says who can import and that nothing is saved before confirming (pt)', () => {
    render('pt-BR');
    expect(text()).toContain('Importar arquivo');
    expect(text()).toContain('Só você, como admin, pode importar');
    expect(text()).toContain('Escolher arquivo .json');
    expect(text()).toContain('Nada é gravado até você confirmar.');
    expect(el().querySelector('a[href="/more"]')?.getAttribute('aria-label')).toBe('Voltar para Mais');
  });

  it('in English', () => {
    render('en-US');
    expect(text()).toContain('Import a file');
    expect(text()).toContain('Nothing is saved until you confirm.');
  });

  it('keeps iOS from capitalising or correcting pasted JSON', () => {
    render('en-US');
    const box = byTestId('import-paste');
    expect(box?.getAttribute('autocapitalize')).toBe('none');
    expect(box?.getAttribute('autocorrect')).toBe('off');
    expect(box?.getAttribute('spellcheck')).toBe('false');
  });

  it('a user device sees only that it is admin only', () => {
    render('pt-BR', 'user');
    expect(byTestId('not-admin')?.textContent).toContain('Só um administrador pode importar.');
    expect(byTestId('import-file')).toBeNull();
  });
});

describe('Import · local check', () => {
  beforeEach(() => render('pt-BR'));

  it('shows the problems found on the device, by path and translated, without calling the API', async () => {
    const broken = {
      schemaVersion: 1,
      guests: [
        { id: 'g01', name: 'Convidado A', ageGroup: 'grown-up', rsvp: 'pending' },
        { id: 'g02', name: 'Convidado B', ageGroup: 'adult', rsvp: 'pending', partnerId: 'g09' },
      ],
    };
    await pickFile(JSON.stringify(broken));
    const issues = byTestId('import-issues');
    expect(textOf(issues)).toContain('O arquivo tem problemas: nada foi importado');
    expect(textOf(issues)).toContain('Valor ausente ou inválido: guests[0].ageGroup');
    expect(byTestId('import-preview')).toBeNull();
    backend.expectNone('/api/import');
  });

  it('says when the version is not supported', async () => {
    await paste(JSON.stringify({ schemaVersion: 2 }));
    expect(textOf(byTestId('import-issues'))).toContain('Esta versão de arquivo não é suportada: 2');
  });

  it('refuses a file that is not JSON', async () => {
    await pickFile('{ not json');
    expect(byTestId('import-problem')?.textContent).toContain('Este arquivo não é um JSON válido.');
    backend.expectNone('/api/import');
  });

  it('refuses a file over 2 MB before reading it', async () => {
    const read = vi.spyOn(FileReader.prototype, 'readAsText');
    const file = new File(['{}'], 'big.json');
    Object.defineProperty(file, 'size', { value: MAX_IMPORT_BYTES + 1 });
    const input = byTestId('import-file') as HTMLInputElement;
    Object.defineProperty(input, 'files', { configurable: true, value: [file] });
    input.dispatchEvent(new Event('change'));
    await settle();
    expect(byTestId('import-problem')?.textContent).toContain('O arquivo passa de 2 MB.');
    expect(read).not.toHaveBeenCalled();
    backend.expectNone('/api/import');
  });
});

describe('Import · preview and import', () => {
  it('shows the dry run: the changes, what the file holds, warnings translated, and the item count', async () => {
    render('pt-BR');
    await pickFile(JSON.stringify(FILE));
    expect(textOf(byTestId('import-source'))).toContain('festa.json');
    expect(byTestId('import-checking')?.textContent).toContain('Conferindo o que muda');
    const warnings: Issue[] = [{ code: 'import-table-ignored', params: { id: 'g01', tableId: 'm9' } }];
    await answer(importCall(true), outcome({ warnings, event: 'updated' }));

    const changes = textOf(byTestId('import-changes'));
    expect(changes).toContain('Novos 2');
    expect(changes).toContain('Atualizados 1');
    expect(changes).toContain('Sem mudança 0');
    expect(changes).not.toContain('Para a lixeira');
    expect(textOf(byTestId('import-summary'))).toContain('Convidados 2');
    expect(textOf(byTestId('import-summary'))).toContain('Tarefas 1');
    expect(text()).toContain('Configurações da festa: atualizadas');
    expect(textOf(byTestId('import-warnings'))).toContain(
      'Convidado g01: a mesa m9 não está no arquivo, a fixação foi ignorada'
    );
    expect(textOf(confirmButton())).toBe('Importar 3 itens');
    // The press fade is opacity only, so it stays under reduced motion.
    expect(confirmButton().className).toContain('transition-opacity');
    expect(confirmButton().className).not.toContain('motion-reduce:transition-none');
    expect(byTestId('import-status')?.textContent).toContain('O que vai entrar');
  });

  it('imports on the button, announces it and syncs', async () => {
    render('pt-BR');
    await pickFile(JSON.stringify(FILE));
    await answer(importCall(true), outcome());
    confirmButton().click();
    const real = importCall(false);
    expect(real.request.body).toEqual(FILE);
    await answer(real, outcome({ dryRun: false }));
    expect(byTestId('import-done')?.textContent).toContain('Importado: 3 itens. Sincronizando…');
    expect(byTestId('import-status')?.textContent).toContain('Importado: 3 itens.');
    expect(syncNow).toHaveBeenCalledOnce();
    expect(byTestId('import-confirm')).toBeNull();
  });

  it('works the same with pasted text', async () => {
    render('en-US');
    await paste(JSON.stringify(FILE));
    expect(textOf(byTestId('import-source'))).toContain('Pasted text');
    await answer(importCall(true), outcome({ changes: { created: 1, updated: 0, unchanged: 2, deleted: 0 } }));
    expect(textOf(confirmButton())).toBe('Import 1 item');
  });

  it('replace asks the dry run again, shows what goes to the trash and asks before importing', async () => {
    render('pt-BR');
    await pickFile(JSON.stringify(FILE));
    await answer(importCall(true), outcome());
    expect(text()).toContain('Juntar atualiza pelo id e mantém o resto.');

    radio('Substituir tudo').click();
    await settle();
    await answer(
      importCall(true, 'replace'),
      outcome({ mode: 'replace', changes: { ...outcome().changes, deleted: 4 } })
    );
    expect(textOf(byTestId('import-changes'))).toContain('Para a lixeira 4');

    confirmButton().click();
    fixture.detectChanges();
    const confirm = el().querySelector<HTMLElement>('app-confirm-row');
    expect(textOf(confirm)).toContain(
      'Substituir tudo? 4 itens que não estão no arquivo vão para a lixeira por 7 dias.'
    );
    backend.expectNone(req => req.url === '/api/import' && !req.params.has('dryRun'));

    const replace = [...(confirm?.querySelectorAll('button') ?? [])].find(b => textOf(b) === 'Substituir e importar');
    replace?.click();
    await answer(importCall(false, 'replace'), outcome({ dryRun: false, mode: 'replace' }));
    expect(syncNow).toHaveBeenCalledOnce();
  });

  it('disables the button when nothing would change', async () => {
    render('pt-BR');
    await pickFile(JSON.stringify(FILE));
    await answer(importCall(true), outcome({ changes: { created: 0, updated: 0, unchanged: 3, deleted: 0 } }));
    expect(text()).toContain('Tudo no arquivo já está igual no app.');
    expect(confirmButton().disabled).toBe(true);
  });
});

describe('Import · API refusals', () => {
  beforeEach(() => render('pt-BR'));

  it('shows the issues of a 400 import-invalid', async () => {
    await pickFile(JSON.stringify(FILE));
    const body = {
      ...apiErrorBody('import-invalid'),
      issues: [{ code: 'import-partner-missing', params: { id: 'g01', partnerId: 'g09' } }],
      warnings: [],
      summary: null,
    };
    await answer(importCall(true), [body, { status: 400, statusText: 'Bad Request' }]);
    expect(textOf(byTestId('import-issues'))).toContain('Convidado g01: o par g09 não está no arquivo');
    expect(byTestId('import-confirm')).toBeNull();
  });

  it('says when there were too many attempts, and tries again on request', async () => {
    await pickFile(JSON.stringify(FILE));
    await answer(importCall(true), apiError(429, 'rate-limited'));
    const failure = byTestId('import-failure');
    expect(failure?.querySelector('[role="alert"]')?.textContent).toContain('Muitas tentativas.');
    failure?.querySelector('button')?.click();
    await answer(importCall(true), outcome());
    expect(byTestId('import-failure')).toBeNull();
    expect(byTestId('import-preview')).not.toBeNull();
  });

  it('a failed import keeps the preview to try again, and never syncs', async () => {
    await pickFile(JSON.stringify(FILE));
    await answer(importCall(true), outcome());
    confirmButton().click();
    await answer(importCall(false), apiError(429, 'rate-limited'));
    expect(byTestId('import-failure')?.textContent).toContain('Muitas tentativas.');
    expect(byTestId('import-preview')).not.toBeNull();
    expect(syncNow).not.toHaveBeenCalled();
  });
});
