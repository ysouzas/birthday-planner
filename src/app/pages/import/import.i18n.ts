import type { Messages } from '@core/i18n';

export const IMPORT_TEXT = {
  back: { pt: 'Voltar para Mais', en: 'Back to More' },
  title: { pt: 'Importar arquivo', en: 'Import a file' },
  adminOnly: { pt: 'Só você, como admin, pode importar', en: 'Only you, as an admin, can import' },
  notAdmin: { pt: 'Só um administrador pode importar.', en: 'Only an administrator can import.' },

  fileTitle: { pt: 'Arquivo', en: 'File' },
  chooseFile: { pt: 'Escolher arquivo .json', en: 'Choose a .json file' },
  chooseHint: { pt: 'Até 2 MB, no formato da exportação.', en: 'Up to 2 MB, in the export format.' },
  pasteLabel: { pt: 'Ou cole o conteúdo do arquivo', en: 'Or paste the file content' },
  pasteCheck: { pt: 'Conferir o texto colado', en: 'Check the pasted text' },
  pasted: { pt: 'Texto colado', en: 'Pasted text' },
  chooseAnother: { pt: 'Escolher outro', en: 'Choose another' },

  problem_tooLarge: {
    pt: 'O arquivo passa de 2 MB. Nada foi lido nem enviado.',
    en: 'The file is over 2 MB. Nothing was read or sent.',
  },
  problem_notJson: { pt: 'Este arquivo não é um JSON válido.', en: 'This file is not valid JSON.' },
  problem_unreadable: {
    pt: 'Não deu para ler o arquivo neste aparelho.',
    en: 'This device could not read the file.',
  },
  problem_empty: { pt: 'Cole o conteúdo do arquivo antes de conferir.', en: 'Paste the file content first.' },

  issuesTitle: { pt: 'O arquivo tem problemas: nada foi importado', en: 'The file has problems: nothing was imported' },
  issuesHint: { pt: 'Corrija no arquivo e escolha de novo.', en: 'Fix them in the file and choose it again.' },
  issuesMore: { pt: 'E mais {n} problemas.', en: 'And {n} more problems.' },

  checking: { pt: 'Conferindo o que muda…', en: 'Checking what changes…' },
  retry: { pt: 'Tentar de novo', en: 'Try again' },

  previewTitle: { pt: 'O que vai entrar', en: 'What comes in' },
  inFile: { pt: 'No arquivo', en: 'In the file' },
  summary_guests: { pt: 'Convidados', en: 'Guests' },
  summary_staff: { pt: 'Equipe', en: 'Staff' },
  summary_budgets: { pt: 'Orçamentos', en: 'Budgets' },
  summary_tasks: { pt: 'Tarefas', en: 'Tasks' },
  summary_tables: { pt: 'Mesas', en: 'Tables' },
  summary_groups: { pt: 'Famílias', en: 'Families' },
  whatChanges: { pt: 'O que muda', en: 'What changes' },
  change_created: { pt: 'Novos', en: 'New' },
  change_updated: { pt: 'Atualizados', en: 'Updated' },
  change_unchanged: { pt: 'Sem mudança', en: 'Unchanged' },
  change_deleted: { pt: 'Para a lixeira', en: 'To the trash' },
  event_created: { pt: 'Configurações da festa: novas', en: 'Party settings: new' },
  event_updated: { pt: 'Configurações da festa: atualizadas', en: 'Party settings: updated' },
  nothingChanges: {
    pt: 'Tudo no arquivo já está igual no app.',
    en: 'Everything in the file is already the same in the app.',
  },

  warningsTitle: { pt: 'Confira antes de importar.', en: 'Check before importing.' },
  warningsHint: {
    pt: 'O app corrigiu estes pontos na entrada; o resto entra como está.',
    en: 'The app fixed these on the way in; the rest comes in as it is.',
  },

  modeTitle: { pt: 'Como importar', en: 'How to import' },
  mode_merge: { pt: 'Juntar com o que existe', en: 'Merge with what exists' },
  mode_replace: { pt: 'Substituir tudo', en: 'Replace everything' },
  modeHint: {
    pt: 'Juntar atualiza pelo id e mantém o resto. Substituir manda o que existe para a lixeira por 7 dias.',
    en: 'Merge updates by id and keeps the rest. Replace sends what exists to the trash for 7 days.',
  },

  importOne: { pt: 'Importar 1 item', en: 'Import 1 item' },
  importMany: { pt: 'Importar {n} itens', en: 'Import {n} items' },
  importPlain: { pt: 'Importar', en: 'Import' },
  importing: { pt: 'Importando…', en: 'Importing…' },
  replaceConfirm: {
    pt: 'Substituir tudo? {n} itens que não estão no arquivo vão para a lixeira por 7 dias.',
    en: 'Replace everything? {n} items that are not in the file go to the trash for 7 days.',
  },
  replaceConfirmNone: {
    pt: 'Substituir tudo pelo conteúdo do arquivo?',
    en: 'Replace everything with the content of the file?',
  },
  replaceAction: { pt: 'Substituir e importar', en: 'Replace and import' },

  doneOne: { pt: 'Importado: 1 item. Sincronizando…', en: 'Imported: 1 item. Syncing…' },
  doneMany: { pt: 'Importado: {n} itens. Sincronizando…', en: 'Imported: {n} items. Syncing…' },
  donePlain: { pt: 'Importado. Sincronizando…', en: 'Imported. Syncing…' },

  footnote: {
    pt: 'Nada é gravado até você confirmar. O app não guarda PDFs nem os .md originais, só os dados do JSON.',
    en: 'Nothing is saved until you confirm. The app keeps no PDFs or original .md files, only the JSON data.',
  },
} satisfies Messages;
