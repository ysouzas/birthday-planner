import type { Messages } from '@core/i18n';

/** Root: the update screen shown while a new version is installed. */
export const APP_TEXT = {
  updating: { pt: 'Atualizando a Festa de 1 ano', en: 'Updating 1st birthday' },
  updateReady: {
    pt: 'Uma nova versão chegou. O app reinicia em instantes; seus dados ficam como estão.',
    en: 'A new version is here. The app restarts in a moment; your data stays as it is.',
  },
} satisfies Messages;
