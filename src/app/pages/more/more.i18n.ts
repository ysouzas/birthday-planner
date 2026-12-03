import type { Messages } from '@core/i18n';

export const MORE_TEXT = {
  title: { pt: 'Mais', en: 'More' },
  roleAdmin: { pt: 'Admin', en: 'Admin' },
  roleUser: { pt: 'Usuário', en: 'User' },
  whoRole: { pt: '{name} · {role}', en: '{name} · {role}' },
  loading: { pt: 'Carregando…', en: 'Loading…' },
  retry: { pt: 'Tentar de novo', en: 'Try again' },

  requestsTitle: { pt: 'Pedidos de acesso', en: 'Access requests' },
  requestsEmpty: { pt: 'Nenhum pedido agora.', en: 'No requests right now.' },
  requestsOne: { pt: '1 pedido de acesso aguardando.', en: '1 access request waiting.' },
  requestsMany: { pt: '{n} pedidos de acesso aguardando.', en: '{n} access requests waiting.' },
  requestCode: { pt: 'Código: {code}', en: 'Code: {code}' },
  checkCode: {
    pt: 'Confira se o código é o mesmo que aparece no aparelho da pessoa.',
    en: 'Check that the code is the same one shown on the person’s device.',
  },
  approveUser: { pt: 'Aprovar como usuário', en: 'Approve as user' },
  approveAdmin: { pt: 'Aprovar como admin', en: 'Approve as admin' },
  approveAdminConfirm: {
    pt: 'Aprovar {name} como admin? Um admin aprova aparelhos e pode revogar o seu.',
    en: 'Approve {name} as admin? An admin approves devices and can revoke yours.',
  },
  reject: { pt: 'Recusar', en: 'Decline' },

  dataTitle: { pt: 'Dados', en: 'Data' },
  importFile: { pt: 'Importar arquivo', en: 'Import a file' },
  importFileHint: {
    pt: 'Orçamentos, convidados, tarefas e mesas',
    en: 'Budgets, guests, tasks and tables',
  },
  exportBackup: { pt: 'Exportar backup', en: 'Export a backup' },
  exportBackupHint: { pt: 'Tudo em um JSON', en: 'Everything in one JSON' },
  guestsCsv: { pt: 'Convidados em CSV', en: 'Guests as CSV' },
  guestsCsvHint: { pt: 'Para abrir no Excel', en: 'To open in Excel' },
  exporting: { pt: 'Preparando o arquivo…', en: 'Preparing the file…' },
  backupReady: {
    pt: 'Backup pronto: {file}. Toque em Salvar backup.',
    en: 'Backup ready: {file}. Tap Save backup.',
  },
  saveBackup: { pt: 'Salvar backup', en: 'Save backup' },
  exportDownloaded: { pt: 'Arquivo baixado: {file}', en: 'File downloaded: {file}' },
  exportShared: { pt: 'Arquivo enviado: {file}', en: 'File shared: {file}' },
  exportCancelled: { pt: 'Exportação cancelada.', en: 'Export cancelled.' },

  devicesTitle: { pt: 'Aparelhos', en: 'Devices' },
  devicesEmpty: { pt: 'Nenhum aparelho aprovado.', en: 'No approved devices.' },
  deviceName: { pt: '{name} · {label}', en: '{name} · {label}' },
  seen: { pt: 'visto {when}', en: 'seen {when}' },
  thisDevice: { pt: 'Este aparelho', en: 'This device' },
  makeAdmin: { pt: 'Tornar admin', en: 'Make admin' },
  makeUser: { pt: 'Tornar usuário', en: 'Make user' },
  makeAdminConfirm: {
    pt: 'Tornar {name} admin? Um admin aprova aparelhos e pode revogar o seu.',
    en: 'Make {name} an admin? An admin approves devices and can revoke yours.',
  },
  makeUserConfirm: {
    pt: 'Tornar {name} usuário? Esse aparelho deixa de ver esta área de admin.',
    en: 'Make {name} a user? That device no longer sees this admin area.',
  },
  makeSelfUserConfirm: {
    pt: 'Tornar este aparelho usuário? Você deixa de ver esta área de admin.',
    en: 'Make this device a user? You will no longer see this admin area.',
  },
  revoke: { pt: 'Revogar', en: 'Revoke' },
  revokeConfirm: {
    pt: 'Revogar {name}? O aparelho perde o acesso e terá de pedir de novo.',
    en: 'Revoke {name}? The device loses access and has to ask again.',
  },
  revokeSelfConfirm: {
    pt: 'Revogar este aparelho? Você sai agora e terá de pedir acesso de novo.',
    en: 'Revoke this device? You are signed out now and will have to ask for access again.',
  },

  activityTitle: { pt: 'Atividade', en: 'Activity' },
  activityShow: { pt: 'Ver atividade', en: 'Show activity' },
  activityHide: { pt: 'Esconder atividade', en: 'Hide activity' },
  activityHint: { pt: 'As últimas {n} ações', en: 'The last {n} actions' },
  activityEmpty: { pt: 'Nenhuma atividade ainda.', en: 'No activity yet.' },
  activityDone: { pt: 'Feito', en: 'Done' },
  activityRefused: { pt: 'Recusado · {status}', en: 'Refused · {status}' },
  activityUnknownWho: { pt: 'Aparelho sem acesso', en: 'Device without access' },
  action_createAccessRequest: { pt: 'Pediu acesso', en: 'Asked for access' },
  action_approveAccessRequest: { pt: 'Aprovou um pedido', en: 'Approved a request' },
  action_rejectAccessRequest: { pt: 'Recusou um pedido', en: 'Declined a request' },
  action_bootstrapAdmin: { pt: 'Entrou como primeiro admin', en: 'Signed in as first admin' },
  action_changeDeviceRole: { pt: 'Mudou o papel de um aparelho', en: 'Changed a device’s role' },
  action_revokeDevice: { pt: 'Revogou um aparelho', en: 'Revoked a device' },

  partyTitle: { pt: 'Festa', en: 'Party' },
  trash: { pt: 'Lixeira', en: 'Trash' },
  trashHint: { pt: 'O que foi excluído nos últimos 7 dias', en: 'What was deleted in the last 7 days' },
  trashCountOne: { pt: '1 item na lixeira', en: '1 item in the trash' },
  trashCountMany: { pt: '{n} itens na lixeira', en: '{n} items in the trash' },
  settings: { pt: 'Configurações da festa', en: 'Party settings' },
  settingsHint: { pt: 'Nome, data, teto e mesas', en: 'Name, date, ceiling and tables' },

  appTitle: { pt: 'App', en: 'App' },
  appProgress: { pt: 'Progresso do app', en: 'App progress' },
  appProgressHint: { pt: 'O que já está pronto e o que falta', en: 'What is ready and what is left' },

  thisDeviceTitle: { pt: 'Este aparelho', en: 'This device' },
  checkUpdate: { pt: 'Procurar atualização', en: 'Check for updates' },
  checkingUpdate: { pt: 'Procurando…', en: 'Checking…' },
  update_latest: { pt: 'Você já está na versão mais recente.', en: 'You already have the latest version.' },
  update_found: {
    pt: 'Nova versão encontrada. O app reinicia para atualizar.',
    en: 'New version found. The app restarts to update.',
  },
  update_failed: {
    pt: 'Não deu para procurar agora. Confira a internet e tente de novo.',
    en: 'Could not check right now. Check the internet and try again.',
  },
  update_off: {
    pt: 'Atualizações só funcionam no app publicado.',
    en: 'Updates only work in the published app.',
  },
  refreshData: { pt: 'Atualizar dados', en: 'Refresh data' },
  refreshing: { pt: 'Atualizando…', en: 'Refreshing…' },
  refreshHint: {
    pt: 'Apaga a cópia deste aparelho e baixa tudo de novo. O acesso continua o mesmo.',
    en: 'Drops this device’s copy and downloads everything again. Your access stays the same.',
  },
  refreshOffline: {
    pt: 'Sem internet: os dados só são atualizados com conexão, e nada é apagado offline.',
    en: 'No internet: data is only refreshed online, and nothing is dropped while offline.',
  },
  refreshConfirm: {
    pt: 'Apagar a cópia deste aparelho e baixar tudo de novo? As alterações que ainda não subiram são enviadas antes.',
    en: 'Drop this device’s copy and download everything again? Changes not sent yet go first.',
  },
  refreshSending: { pt: 'Enviando as alterações deste aparelho…', en: 'Sending this device’s changes…' },
  refreshDownloading: { pt: 'Baixando todos os dados…', en: 'Downloading all the data…' },
  refreshDone: { pt: 'Pronto: os dados foram baixados de novo.', en: 'Done: the data was downloaded again.' },
  refreshPendingOne: {
    pt: '1 alteração ainda não foi enviada, então nada foi apagado. Tente de novo quando ela subir.',
    en: '1 change has not been sent yet, so nothing was dropped. Try again once it is sent.',
  },
  refreshPendingMany: {
    pt: '{n} alterações ainda não foram enviadas, então nada foi apagado. Tente de novo quando elas subirem.',
    en: '{n} changes have not been sent yet, so nothing was dropped. Try again once they are sent.',
  },
  refreshOfflineResult: {
    pt: 'Sem internet, então nada foi apagado. Tente de novo com conexão.',
    en: 'No internet, so nothing was dropped. Try again when you are online.',
  },
  refreshFailed: {
    pt: 'Não deu para baixar os dados agora, então nada foi apagado. Tente de novo.',
    en: 'Could not download the data right now, so nothing was dropped. Try again.',
  },
  signOut: { pt: 'Sair deste aparelho', en: 'Sign out of this device' },
  signOutConfirm: {
    pt: 'Sair deste aparelho? Para voltar, será preciso pedir acesso de novo.',
    en: 'Sign out of this device? To come back you will have to ask for access again.',
  },
} satisfies Messages;
