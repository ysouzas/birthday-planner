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
  signOut: { pt: 'Sair deste aparelho', en: 'Sign out of this device' },
  signOutConfirm: {
    pt: 'Sair deste aparelho? Para voltar, será preciso pedir acesso de novo.',
    en: 'Sign out of this device? To come back you will have to ask for access again.',
  },
} satisfies Messages;
