import type { Messages } from '@core/i18n';

export const TABLES_TEXT = {
  title: { pt: 'Mesas', en: 'Tables' },
  automatic: { pt: 'Automático', en: 'Automatic' },
  noEvent: {
    pt: 'Os dados da festa ainda não chegaram neste aparelho. Abra o app com internet para sincronizar.',
    en: 'The party data has not reached this device yet. Open the app online to sync.',
  },

  capacityNote: {
    pt: 'A capacidade por mesa ainda não foi confirmada com o espaço.',
    en: 'The seats per table have not been confirmed with the venue yet.',
  },
  confirmCapacity: { pt: 'Confirmei', en: 'Confirmed' },

  layoutTitle: { pt: 'Como são as mesas do espaço', en: 'How the venue sets the tables' },
  layout_separate: { pt: 'Mesas separadas', en: 'Separate tables' },
  layout_rows: { pt: 'Em fila', en: 'In rows' },
  layoutHint: {
    pt: 'As pessoas são distribuídas sozinhas e se reorganizam quando alguém confirma ou desiste. Toque numa pessoa só para fixá-la.',
    en: 'People are seated on their own and move when someone confirms or drops out. Tap a person only to pin them.',
  },

  layoutHint_rows: {
    pt: 'Mesa corrida: ninguém tem lugar marcado, cada um senta onde quiser.',
    en: 'One long table: nobody has a set seat, everyone sits where they like.',
  },

  summary: { pt: '{seated} com mesa · {unseated} sem mesa', en: '{seated} seated · {unseated} without a table' },
  summary_rows: { pt: '{people} · lugares livres', en: '{people} · free seating' },
  estimate: {
    pt: 'Estimativa: {tables} de {capacity} para {people}',
    en: 'Estimate: {tables} of {capacity} for {people}',
  },
  tableCountOne: { pt: '1 mesa', en: '1 table' },
  tableCountMany: { pt: '{n} mesas', en: '{n} tables' },
  rowCountOne: { pt: '1 fila', en: '1 row' },
  rowCountMany: { pt: '{n} filas', en: '{n} rows' },
  peopleOne: { pt: '1 pessoa', en: '1 person' },
  peopleMany: { pt: '{n} pessoas', en: '{n} people' },
  capacityLabel: { pt: 'Lugares por mesa (padrão)', en: 'Seats per table (default)' },
  capacityLabel_rows: { pt: 'Lugares por fila', en: 'Seats per row' },
  capacityInvalid: { pt: 'Use um número de 1 a {max}.', en: 'Use a number from 1 to {max}.' },
  settingsAdminOnly: {
    pt: 'Só um administrador muda o layout e os lugares.',
    en: 'Only an administrator changes the layout and the seats.',
  },

  level: { pt: 'Nível {n}', en: 'Level {n}' },
  noLevelTables: { pt: 'Sem nível', en: 'No level' },
  hostsTitle: { pt: 'Donos da festa', en: 'Hosts' },
  hostsTable: { pt: 'Mesa dos donos', en: 'Hosts table' },
  staffTitle: { pt: 'Equipe', en: 'Staff' },
  staffTable: { pt: 'Mesa da equipe', en: 'Staff table' },
  noTable: { pt: 'Nenhuma mesa', en: 'No table' },
  createTable: { pt: 'Criar mesa', en: 'Create a table' },
  levelWaitingOne: { pt: '1 pessoa deste nível.', en: '1 person of this level.' },
  levelWaitingMany: { pt: '{n} pessoas deste nível.', en: '{n} people of this level.' },

  tableName: { pt: 'Mesa {n}', en: 'Table {n}' },
  occupancy: { pt: '{taken} de {capacity}', en: '{taken} of {capacity}' },
  occupancyPending: { pt: '{taken} de {capacity}, falta confirmar', en: '{taken} of {capacity}, some to confirm' },
  overOne: {
    pt: 'Uma pessoa acima da capacidade. Solte alguém ou crie outra mesa.',
    en: 'One person over capacity. Unpin someone or create another table.',
  },
  overMany: {
    pt: '{n} pessoas acima da capacidade. Solte alguém ou crie outra mesa.',
    en: '{n} people over capacity. Unpin someone or create another table.',
  },
  emptyTable: { pt: 'Ninguém nesta mesa ainda.', en: 'Nobody at this table yet.' },

  infant: { pt: '· bebê', en: '· baby' },
  pinned: { pt: '· fixado', en: '· pinned' },
  pendingHidden: { pt: '(falta confirmar)', en: '(to confirm)' },

  unseatedTitle: { pt: 'Sem mesa', en: 'Without a table' },
  noLevelTitle: { pt: 'Sem nível', en: 'No level' },
  noLevelHint: {
    pt: 'Quem não tem nível completa as mesas que sobram.',
    en: 'People without a level fill the seats left over.',
  },
  footnote: {
    pt: 'Cada pessoa ocupa um lugar só, mesmo com mais de um nível. A equipe senta junta, na mesa da equipe.',
    en: 'Each person takes one seat, even with more than one level. Staff sit together at the staff table.',
  },

  pinGroup: { pt: 'Fixar {name}', en: 'Pin {name}' },
  pinLabel: { pt: 'Mesa de {name}', en: 'Table for {name}' },
  pinChoose: { pt: 'Escolha uma mesa', en: 'Choose a table' },
  pin: { pt: 'Fixar', en: 'Pin' },
  unpin: { pt: 'Soltar', en: 'Unpin' },

  warningsTitle: { pt: 'Avisos', en: 'Warnings' },
  warn_groupLargerThanTable: {
    pt: '{names}: {seats} pessoas juntas não cabem numa mesa de {capacity}.',
    en: '{names}: {seats} people together do not fit a table of {capacity}.',
  },
  warn_maxTablesReached: {
    pt: 'Limite de mesas do espaço ({max}) atingido: {names} sem mesa.',
    en: 'The venue table limit ({max}) is reached: {names} without a table.',
  },
  warn_noRoomForWildcard: {
    pt: 'Nenhuma mesa tem lugar para {names} (sem nível).',
    en: 'No table has room for {names} (no level).',
  },
  warn_pinnedTableMissing: {
    pt: '{name} estava fixado numa mesa que não existe mais e foi colocado automaticamente.',
    en: '{name} was pinned to a table that no longer exists and was seated automatically.',
  },
} satisfies Messages;
