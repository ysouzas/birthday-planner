import type { Messages } from './i18n';

/** Texts shared by several screens: app name, navigation, generic states. */
export const COMMON_TEXT = {
  appName: { pt: 'Festa de 1 ano', en: '1st birthday' },
  navMain: { pt: 'Principal', en: 'Main' },
  navTabs: { pt: 'Abas', en: 'Tabs' },
  navGuests: { pt: 'Convidados', en: 'Guests' },
  navBudgets: { pt: 'Orçamentos', en: 'Budgets' },
  navTasks: { pt: 'Tarefas', en: 'Tasks' },
  navTables: { pt: 'Mesas', en: 'Tables' },
  navMore: { pt: 'Mais', en: 'More' },
  /** The desktop sidebar names "Mais" after what an admin finds there. */
  navAdmin: { pt: 'Admin', en: 'Admin' },
  underConstruction: { pt: 'Em construção', en: 'In progress' },
  comingHere: { pt: 'O que esta tela vai mostrar', en: 'What this screen will show' },
  cancel: { pt: 'Cancelar', en: 'Cancel' },
} satisfies Messages;
