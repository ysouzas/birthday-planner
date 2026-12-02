import type { Messages } from '@core/i18n';

export const PROGRESS_TEXT = {
  building: { pt: 'Em construção', en: 'In progress' },
  stepsDone: { pt: '{done} de {total} etapas', en: '{done} of {total} steps' },
  stepsLeft: { pt: 'faltam {n}', en: '{n} to go' },
  stepsLabel: { pt: 'Etapas', en: 'Steps' },
  ready: { pt: 'Pronto', en: 'Done' },
  todo: { pt: 'A fazer', en: 'To do' },
  footnote: {
    pt: 'Esta página acompanha a construção do app. As telas entram aqui conforme ficam prontas.',
    en: 'This page follows the build of the app. Screens show up here as they are ready.',
  },
  stepInfra: { pt: 'Infraestrutura no Azure', en: 'Azure infrastructure' },
  stepDeploy: { pt: 'App publicado', en: 'App published' },
  stepI18n: { pt: 'Português e inglês, tema do aparelho', en: 'Portuguese and English, device theme' },
  stepAuth: { pt: 'Acesso por aparelho (admin aprova)', en: 'Device access (admin approves)' },
  stepRules: { pt: 'Regras de convidados e orçamentos', en: 'Guest and budget rules' },
  stepGuests: { pt: 'Convidados', en: 'Guests' },
  stepBudgets: { pt: 'Orçamentos', en: 'Budgets' },
  stepTasksTables: { pt: 'Tarefas e mesas', en: 'Tasks and tables' },
  stepOffline: { pt: 'Offline e sincronização', en: 'Offline and sync' },
  stepData: {
    pt: 'Importar, backup, lixeira e configurações',
    en: 'Import, backup, trash and settings',
  },
  stepAffinity: {
    pt: 'Afinidade: famílias ligadas por amigos e conhecidos',
    en: 'Affinity: families linked as friends and acquaintances',
  },
} satisfies Messages;
