import type { Messages } from './i18n';

/** Texts shared by several screens: app name, navigation, generic states. */
export const COMMON_TEXT = {
  appName: { pt: 'Festa de 1 ano', en: '1st birthday' },
  hostsFamily: { pt: 'Donos da festa', en: 'Hosts' },
  navMain: { pt: 'Principal', en: 'Main' },
  navTabs: { pt: 'Abas', en: 'Tabs' },
  navGuests: { pt: 'Convidados', en: 'Guests' },
  navBudgets: { pt: 'Orçamentos', en: 'Budgets' },
  navTasks: { pt: 'Tarefas', en: 'Tasks' },
  navTables: { pt: 'Mesas', en: 'Tables' },
  navMore: { pt: 'Mais', en: 'More' },
  /** The desktop sidebar names "Mais" after what an admin finds there. */
  navAdmin: { pt: 'Admin', en: 'Admin' },
  cancel: { pt: 'Cancelar', en: 'Cancel' },
} satisfies Messages;
