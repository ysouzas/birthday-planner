import type { Messages } from '@core/i18n';

export const TRASH_TEXT = {
  back: { pt: 'Voltar para Mais', en: 'Back to More' },
  title: { pt: 'Lixeira', en: 'Trash' },
  subtitle: {
    pt: 'O que foi excluído fica aqui por 7 dias. Qualquer aparelho pode restaurar.',
    en: 'What was deleted stays here for 7 days. Any device can restore it.',
  },
  loading: { pt: 'Carregando…', en: 'Loading…' },
  retry: { pt: 'Tentar de novo', en: 'Try again' },
  empty: { pt: 'A lixeira está vazia.', en: 'The trash is empty.' },
  listLabel: { pt: 'Itens na lixeira', en: 'Items in the trash' },

  kind_guest: { pt: 'Convidado', en: 'Guest' },
  kind_budget: { pt: 'Orçamento', en: 'Budget' },
  kind_task: { pt: 'Tarefa', en: 'Task' },
  kind_table: { pt: 'Mesa', en: 'Table' },
  kind_group: { pt: 'Família', en: 'Family' },
  kind_event: { pt: 'Festa', en: 'Party' },
  noLabel: { pt: '(sem nome)', en: '(no name)' },
  deletedBy: { pt: 'Excluído por {who} · {when}', en: 'Deleted by {who} · {when}' },
  expiresToday: { pt: 'some hoje', en: 'goes today' },
  expiresOne: { pt: 'some em 1 dia', en: 'goes in 1 day' },
  expiresMany: { pt: 'some em {n} dias', en: 'goes in {n} days' },

  restore: { pt: 'Restaurar', en: 'Restore' },
  restoreLabel: { pt: 'Restaurar {label}', en: 'Restore {label}' },
  restoring: { pt: 'Restaurando…', en: 'Restoring…' },
  restored: { pt: 'Restaurado: {label}.', en: 'Restored: {label}.' },

  emptyTrash: { pt: 'Esvaziar lixeira', en: 'Empty the trash' },
  emptyConfirm: {
    pt: 'Esvaziar a lixeira? {n} itens deixam de poder ser restaurados.',
    en: 'Empty the trash? {n} items can no longer be restored.',
  },
  emptyConfirmOne: {
    pt: 'Esvaziar a lixeira? 1 item deixa de poder ser restaurado.',
    en: 'Empty the trash? 1 item can no longer be restored.',
  },
  emptied: { pt: 'Lixeira esvaziada.', en: 'Trash emptied.' },
  emptyAdminOnly: { pt: 'Só um administrador pode esvaziar a lixeira.', en: 'Only an administrator can empty it.' },
} satisfies Messages;
