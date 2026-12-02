import type { Messages } from '@core/i18n';

export const TASKS_TEXT = {
  title: { pt: 'Tarefas', en: 'Tasks' },
  add: { pt: '+ Tarefa', en: '+ Task' },

  progress: { pt: '{done} de {total} feitas', en: '{done} of {total} done' },
  left: { pt: 'faltam {n}', en: '{n} left' },
  allDone: { pt: 'tudo feito', en: 'all done' },
  progressLabel: { pt: 'Tarefas feitas', en: 'Tasks done' },

  section_overdue: { pt: 'Atrasadas', en: 'Overdue' },
  section_thisWeek: { pt: 'Esta semana', en: 'This week' },
  section_later: { pt: 'Depois', en: 'Later' },
  section_noDate: { pt: 'Sem prazo', en: 'No due date' },
  section_done: { pt: 'Feitas', en: 'Done' },

  noDate: { pt: 'sem data', en: 'no date' },
  assignee: { pt: 'Com {name}', en: 'With {name}' },
  markDone: { pt: 'Marcar como feita: {title}', en: 'Mark as done: {title}' },
  markUndone: { pt: 'Marcar como não feita: {title}', en: 'Mark as not done: {title}' },

  empty: { pt: 'Nenhuma tarefa ainda.', en: 'No tasks yet.' },
  emptyHint: {
    pt: 'Comece pelas sugestões: fechar o espaço, pagar o sinal, encomendar o bolo e o resto do caminho.',
    en: 'Start with the suggestions: book the venue, pay the deposit, order the cake and the rest of the way.',
  },
  addSuggestions: { pt: 'Adicionar sugestões', en: 'Add suggestions' },
  suggestionsHint: {
    pt: 'Os prazos saem da data da festa; os outros você define depois.',
    en: 'Due dates come from the party date; you set the others later.',
  },

  newTask: { pt: 'Nova tarefa', en: 'New task' },
  editTask: { pt: 'Editar tarefa', en: 'Edit task' },
  titleLabel: { pt: 'Tarefa', en: 'Task' },
  titleRequired: { pt: 'Escreva o que precisa ser feito.', en: 'Write what needs to be done.' },
  tooLong: { pt: 'Use até {max} caracteres.', en: 'Use up to {max} characters.' },
  dueLabel: { pt: 'Prazo', en: 'Due date' },
  dueHint: { pt: 'Vazio = sem prazo.', en: 'Empty = no due date.' },
  notesLabel: { pt: 'Observações', en: 'Notes' },
  categoryLabel: { pt: 'Orçamento ligado', en: 'Linked budget' },
  categoryNone: { pt: 'Nenhum', en: 'None' },
  save: { pt: 'Salvar', en: 'Save' },
  create: { pt: 'Adicionar', en: 'Add' },
  delete: { pt: 'Excluir tarefa', en: 'Delete task' },
  deleteConfirm: {
    pt: 'Excluir “{title}”? Ela fica na lixeira por 7 dias.',
    en: 'Delete “{title}”? It stays in the trash for 7 days.',
  },

  category_venue: { pt: 'Espaço e buffet', en: 'Venue and catering' },
  category_catering: { pt: 'Comida e bebida', en: 'Food and drinks' },
  category_cake: { pt: 'Bolo e doces', en: 'Cake and sweets' },
  category_decor: { pt: 'Decoração', en: 'Decoration' },
  category_photo: { pt: 'Fotografia', en: 'Photography' },
  category_entertainment: { pt: 'Animação', en: 'Entertainment' },
  category_invitations: { pt: 'Convites', en: 'Invitations' },
  category_favors: { pt: 'Lembrancinhas', en: 'Party favours' },
  category_other: { pt: 'Outros', en: 'Other' },

  suggest_bookVenue: { pt: 'Fechar o espaço', en: 'Book the venue' },
  suggest_payDeposit: { pt: 'Pagar o sinal do espaço', en: 'Pay the venue deposit' },
  suggest_confirmHeadcount: {
    pt: 'Confirmar o número de pessoas (7 dias úteis antes)',
    en: 'Confirm the headcount (7 working days before)',
  },
  suggest_orderCake: { pt: 'Encomendar o bolo', en: 'Order the cake' },
  suggest_sendInvitations: { pt: 'Enviar os convites', en: 'Send the invitations' },
  suggest_chaseRsvps: { pt: 'Cobrar as confirmações', en: 'Chase the RSVPs' },
  suggest_arrangeTables: { pt: 'Montar as mesas', en: 'Arrange the tables' },
  suggest_payBalance: { pt: 'Pagar o restante (72 h antes)', en: 'Pay the balance (72 h before)' },
} satisfies Messages;
