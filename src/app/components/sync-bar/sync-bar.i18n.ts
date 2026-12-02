import type { Messages } from '@core/i18n';

export const SYNC_BAR_TEXT = {
  region: { pt: 'Sincronização', en: 'Sync' },
  synced: { pt: 'Sincronizado', en: 'Synced' },
  syncing: { pt: 'Sincronizando', en: 'Syncing' },
  offline: { pt: 'Offline', en: 'Offline' },
  retrying: { pt: 'Tentando de novo', en: 'Retrying' },
  waitingNone: { pt: 'Nenhuma alteração aguardando', en: 'No changes waiting' },
  waitingOne: { pt: '1 alteração aguardando', en: '1 change waiting' },
  waitingMany: { pt: '{n} alterações aguardando', en: '{n} changes waiting' },
  conflictsOne: { pt: '1 conflito', en: '1 conflict' },
  conflictsMany: { pt: '{n} conflitos', en: '{n} conflicts' },
  offlineTitle: { pt: 'Sem conexão.', en: 'No connection.' },
  offlineText: {
    pt: 'Você pode editar. As alterações ficam salvas neste aparelho e sobem quando a internet voltar.',
    en: 'You can keep editing. Changes stay saved on this device and go up when the internet is back.',
  },
  errorTitle: { pt: 'Não foi possível sincronizar.', en: 'Could not sync.' },
  errorText: {
    pt: 'As alterações ficam salvas neste aparelho e o app tenta de novo sozinho.',
    en: 'Changes stay saved on this device and the app keeps trying by itself.',
  },
  lastSynced: { pt: 'Última sincronização {when}', en: 'Last synced {when}' },
  neverSynced: { pt: 'Ainda não sincronizado', en: 'Not synced yet' },
  queue: { pt: 'Fila', en: 'Queue' },
  memoryOnly: {
    pt: 'Este aparelho não consegue guardar os dados: as alterações valem só enquanto o app estiver aberto.',
    en: 'This device cannot store the data: changes last only while the app is open.',
  },
  refused: { pt: 'Uma alteração não foi aceita: {reason}', en: 'A change was not accepted: {reason}' },
  dismiss: { pt: 'Fechar', en: 'Dismiss' },
  conflictsFootnote: {
    pt: 'Só há conflito se duas pessoas mudarem o mesmo campo. Campos diferentes se juntam sozinhos.',
    en: 'There is only a conflict when two people change the same field. Different fields merge by themselves.',
  },
} satisfies Messages;
