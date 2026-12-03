import type { Messages } from './i18n';

/** Texts shared by several screens: app name, navigation, generic states. */
export const COMMON_TEXT = {
  appName: { pt: 'Festa de 1 ano', en: '1st birthday' },
  hostsFamily: { pt: 'Donos da festa', en: 'Hosts' },
  navMain: { pt: 'Principal', en: 'Main' },
  /** The shell's skip link, first on the page: past the desktop sidebar to the screen. */
  skipToContent: { pt: 'Pular para o conteúdo', en: 'Skip to content' },
  navTabs: { pt: 'Abas', en: 'Tabs' },
  navGuests: { pt: 'Convidados', en: 'Guests' },
  navBudgets: { pt: 'Orçamentos', en: 'Budgets' },
  navTasks: { pt: 'Tarefas', en: 'Tasks' },
  navTables: { pt: 'Mesas', en: 'Tables' },
  navMore: { pt: 'Mais', en: 'More' },
  /** The desktop sidebar names "Mais" after what an admin finds there. */
  navAdmin: { pt: 'Admin', en: 'Admin' },
  /** Screen names for the document title ("Guests · 1st birthday"), where no navigation label fits. */
  screenAccess: { pt: 'Acesso', en: 'Access' },
  screenAffinity: { pt: 'Afinidade', en: 'Affinity' },
  screenGuest: { pt: 'Convidado', en: 'Guest' },
  screenBudget: { pt: 'Orçamento', en: 'Budget' },
  screenNewBudget: { pt: 'Novo orçamento', en: 'New budget' },
  screenCompare: { pt: 'Comparar opções', en: 'Compare options' },
  screenImport: { pt: 'Importar arquivo', en: 'Import a file' },
  screenSettings: { pt: 'Configurações da festa', en: 'Party settings' },
  screenTrash: { pt: 'Lixeira', en: 'Trash' },
  screenProgress: { pt: 'Progresso do app', en: 'App progress' },
  cancel: { pt: 'Cancelar', en: 'Cancel' },
  /** Explains the `*` in the labels of a form, once above it. */
  requiredNote: { pt: 'Campos com * são obrigatórios.', en: 'Fields marked * are required.' },
  /** What the shared announcer reads when a field is refused: its label, then the message. */
  fieldError: { pt: '{field}: {message}', en: '{field}: {message}' },
  /** The shell's toast region (core/toasts.ts) and what a toast reads out when it has a button. */
  notifications: { pt: 'Notificações', en: 'Notifications' },
  closeNotification: { pt: 'Fechar notificação', en: 'Close notification' },
  toastWithAction: { pt: '{message}. {action} disponível.', en: '{message}. {action} available.' },
  /** Shown on a toast's button while its action runs. */
  working: { pt: 'Aguarde…', en: 'Working…' },
  /** "Deleted · Undo" (core/undo.ts). */
  undo: { pt: 'Desfazer', en: 'Undo' },
  movedToTrash: { pt: '{name} foi para a lixeira', en: '{name} moved to the trash' },
  undone: { pt: '{name} voltou.', en: '{name} is back.' },
  undoFailed: {
    pt: 'Não deu para desfazer aqui. Restaure {name} pela Lixeira, em Mais.',
    en: 'Could not undo here. Restore {name} from the Trash, under More.',
  },
} satisfies Messages;
