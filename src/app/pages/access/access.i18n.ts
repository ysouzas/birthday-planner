import type { Messages } from '@core/i18n';

export const ACCESS_TEXT = {
  intro: {
    pt: 'Para entrar, peça acesso. Quem administra o app aprova o seu aparelho.',
    en: 'To get in, ask for access. Whoever runs the app approves your device.',
  },
  adminIntro: {
    pt: 'Primeiro acesso: cole a chave de administrador para entrar como admin.',
    en: 'First access: paste the administrator key to sign in as admin.',
  },
  nameLabel: { pt: 'Seu nome', en: 'Your name' },
  deviceLabel: { pt: 'Nome do aparelho', en: 'Device name' },
  adminKeyLabel: { pt: 'Chave de administrador', en: 'Administrator key' },
  requestAccess: { pt: 'Pedir acesso', en: 'Ask for access' },
  requesting: { pt: 'Pedindo acesso…', en: 'Asking for access…' },
  enterAsAdmin: { pt: 'Entrar como administrador', en: 'Sign in as administrator' },
  signingIn: { pt: 'Entrando…', en: 'Signing in…' },
  iAmAdmin: { pt: 'Sou o administrador', en: 'I am the administrator' },
  notAdmin: { pt: 'Pedir acesso normalmente', en: 'Ask for access instead' },
  nameRequired: { pt: 'Informe o seu nome', en: 'Enter your name' },
  deviceRequired: { pt: 'Informe um nome para este aparelho', en: 'Enter a name for this device' },
  adminKeyRequired: { pt: 'Cole a chave de administrador', en: 'Paste the administrator key' },
  tooLong: { pt: 'Use no máximo {max} caracteres', en: 'Use at most {max} characters' },
  installTipLabel: { pt: 'Dica para iPhone', en: 'iPhone tip' },
  dismissTip: { pt: 'Fechar dica', en: 'Close tip' },
  installTip: {
    pt: 'No iPhone, instale o app antes: toque em Compartilhar e depois em Adicionar à Tela de Início. Só então peça acesso, para não perder o aparelho aprovado.',
    en: 'On iPhone, install the app first: tap Share, then Add to Home Screen. Only then ask for access, so the approved device is not lost.',
  },

  showCode: { pt: 'Mostre este código', en: 'Show this code' },
  waitIntro: {
    pt: 'Fale o código para quem administra o app. Quando o pedido for aprovado, esta tela muda sozinha.',
    en: 'Read the code out to whoever runs the app. Once the request is approved, this screen changes on its own.',
  },
  codeLabel: { pt: 'Código de acesso: {code}', en: 'Access code: {code}' },
  waiting: { pt: 'Aguardando aprovação', en: 'Waiting for approval' },
  retrying: { pt: 'Sem conexão com o servidor. Tentando de novo…', en: 'Cannot reach the server. Trying again…' },
  validFor: {
    pt: 'O código vale por {minutes} minutos. Depois disso, peça de novo.',
    en: 'The code is valid for {minutes} minutes. After that, ask again.',
  },
  requestIdLabel: { pt: 'ID do pedido:', en: 'Request ID:' },
  requestFor: { pt: 'Pedido para', en: 'Request for' },
  cancel: { pt: 'Cancelar pedido', en: 'Cancel request' },

  rejectedTitle: { pt: 'Pedido recusado', en: 'Request declined' },
  rejectedText: {
    pt: 'Quem administra o app recusou este pedido. Confira com essa pessoa e peça de novo.',
    en: 'Whoever runs the app declined this request. Check with them and ask again.',
  },
  expiredTitle: { pt: 'O código expirou', en: 'The code expired' },
  expiredText: {
    pt: 'O pedido não foi aprovado a tempo. Peça de novo para receber outro código.',
    en: 'The request was not approved in time. Ask again to get a new code.',
  },
  consumedTitle: { pt: 'Pedido já usado', en: 'Request already used' },
  consumedText: {
    pt: 'O acesso deste pedido já foi entregue. Peça de novo neste aparelho.',
    en: 'The access for this request was already handed out. Ask again on this device.',
  },
  askAgain: { pt: 'Pedir de novo', en: 'Ask again' },
} satisfies Messages;
