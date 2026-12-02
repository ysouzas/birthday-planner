import type { Messages } from '@core/i18n';

export const SETTINGS_TEXT = {
  back: { pt: 'Voltar para Mais', en: 'Back to More' },
  title: { pt: 'Configurações da festa', en: 'Party settings' },
  subtitle: {
    pt: 'Valem para todos os aparelhos. Só admins mudam.',
    en: 'They apply to every device. Only admins change them.',
  },
  notAdmin: { pt: 'Só um administrador pode mudar as configurações.', en: 'Only an administrator can change these.' },
  loading: { pt: 'Carregando os dados da festa…', en: 'Loading the party data…' },

  partyTitle: { pt: 'A festa', en: 'The party' },
  name: { pt: 'Nome da festa', en: 'Party name' },
  date: { pt: 'Data', en: 'Date' },
  venueNote: { pt: 'Local', en: 'Venue' },
  venueNoteHint: { pt: 'Endereço ou uma observação sobre o espaço.', en: 'Address or a note about the venue.' },

  budgetTitle: { pt: 'Orçamento', en: 'Budget' },
  plannedBudget: { pt: 'Teto de gastos (€)', en: 'Spending ceiling (€)' },
  plannedBudgetHint: { pt: 'Vazio = sem teto. Use vírgula ou ponto.', en: 'Empty = no ceiling. Use a comma or a dot.' },

  countTitle: { pt: 'Contagem', en: 'Headcount' },
  basis_confirmedAndPending: { pt: 'Confirmados e pendentes', en: 'Confirmed and pending' },
  basis_confirmedOnly: { pt: 'Só confirmados', en: 'Confirmed only' },
  basisHint: {
    pt: 'Quem entra nos custos e nas mesas. Quem não vai nunca conta.',
    en: 'Who counts for costs and tables. Whoever is not going never counts.',
  },

  tablesTitle: { pt: 'Mesas', en: 'Tables' },
  layoutLabel: { pt: 'Como são as mesas do espaço', en: 'How the venue tables are' },
  layout_separate: { pt: 'Mesas separadas', en: 'Separate tables' },
  layout_rows: { pt: 'Em fila', en: 'In rows' },
  layoutHint_separate: {
    pt: 'Cada pessoa tem uma mesa, distribuída sozinha por afinidade.',
    en: 'Everyone gets a table, assigned by affinity automatically.',
  },
  layoutHint_rows: {
    pt: 'Mesa corrida: ninguém tem lugar marcado, cada um senta onde quiser.',
    en: 'Long tables: nobody has a set seat, everyone sits where they like.',
  },
  capacity: { pt: 'Lugares por mesa', en: 'Seats per table' },
  capacity_rows: { pt: 'Lugares por fila', en: 'Seats per row' },
  capacityConfirmed: { pt: 'Lugares confirmados com o espaço', en: 'Seats confirmed with the venue' },
  infantTakesSeat: { pt: 'Bebê ocupa lugar', en: 'Infants take a seat' },
  maxTables: { pt: 'Máximo de mesas', en: 'Maximum tables' },
  maxTablesHint: { pt: 'Vazio = sem limite.', en: 'Empty = no limit.' },
  wildcardLabel: { pt: 'Quem não tem nível', en: 'Guests without a level' },
  wildcard_fillThenGroup: {
    pt: 'Completa as mesas abertas, o resto forma mesas sem nível',
    en: 'Fill open tables, the rest form no-level tables',
  },
  wildcard_groupOnly: { pt: 'Só em mesas sem nível', en: 'Only at no-level tables' },
  wildcard_fillOnly: { pt: 'Só completa mesas abertas', en: 'Only fill open tables' },

  error_name: { pt: 'Informe o nome, com até 100 caracteres.', en: 'Enter the name, up to 100 characters.' },
  error_date: { pt: 'Data inválida.', en: 'Invalid date.' },
  error_venueNote: { pt: 'Use até 500 caracteres.', en: 'Use up to 500 characters.' },
  error_plannedBudget: {
    pt: 'Use só números, como 5500 ou 5500,50.',
    en: 'Use numbers only, such as 5500 or 5500.50.',
  },
  error_defaultTableCapacity: { pt: 'Um número inteiro de 1 a 200.', en: 'A whole number from 1 to 200.' },
  error_maxTables: { pt: 'Vazio ou um número inteiro de 1 a 200.', en: 'Empty or a whole number from 1 to 200.' },
  error_other: { pt: 'Confira os campos marcados.', en: 'Check the marked fields.' },
  errorsFound: { pt: 'Corrija os campos marcados antes de salvar.', en: 'Fix the marked fields before saving.' },

  save: { pt: 'Salvar', en: 'Save' },
  saved: {
    pt: 'Salvo. Os outros aparelhos recebem na próxima sincronização.',
    en: 'Saved. Other devices get it on their next sync.',
  },
  nothingChanged: { pt: 'Nada mudou.', en: 'Nothing changed.' },
  pending: { pt: 'Aguardando envio', en: 'Waiting to send' },
} satisfies Messages;
