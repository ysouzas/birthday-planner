import type { Messages } from '@core/i18n';

export const AFFINITY_TEXT = {
  title: { pt: 'Afinidade', en: 'Affinity' },
  back: { pt: 'Convidados', en: 'Guests' },
  backLabel: { pt: 'Voltar para Convidados', en: 'Back to Guests' },
  intro: {
    pt: 'Cada caixa é uma família. Ligue as famílias que se conhecem: as mesas juntam quem tem mais ligações.',
    en: 'Each box is a family. Link the families that know each other: the tables bring together who has the most lines.',
  },
  addGroup: { pt: '+ Família', en: '+ Family' },
  newGroupName: { pt: 'Família {n}', en: 'Family {n}' },

  viewTitle: { pt: 'Ver como', en: 'Show as' },
  view_canvas: { pt: 'Desenho', en: 'Drawing' },
  view_list: { pt: 'Lista', en: 'List' },

  canvasLabel: {
    pt: 'Desenho das famílias: {boxes} caixas e {lines} ligações. A lista mostra o mesmo, para editar pelo teclado.',
    en: 'Drawing of the families: {boxes} boxes and {lines} lines. The list shows the same, to edit with a keyboard.',
  },
  canvasHint: {
    pt: 'Toque numa família para editar. Para ligar, puxe uma linha de uma família até a outra.',
    en: 'Tap a family to edit it. To link two families, pull a line from one to the other.',
  },
  hostsMark: { pt: 'liga a todos', en: 'linked to all' },
  nobodyYet: { pt: 'Ninguém ainda', en: 'Nobody yet' },
  legendFamily: { pt: 'Família (mais forte)', en: 'Family (strongest)' },
  legendFriends: { pt: 'Amigos', en: 'Friends' },
  legendAcquaintances: { pt: 'Conhecidos', en: 'Acquaintances' },
  legendHosts: {
    pt: 'A família dos donos da festa (em verde) liga a todas.',
    en: 'The hosts’ family (in green) is linked to every family.',
  },
  empty: { pt: 'Nenhuma família ainda.', en: 'No family yet.' },
  emptyHint: {
    pt: 'Crie uma família e coloque as pessoas nela. Quem fica sem família só completa as mesas.',
    en: 'Create a family and put people in it. Whoever is in no family only fills the tables.',
  },
  withoutBoxOne: { pt: '1 pessoa sem família.', en: '1 person in no family.' },
  withoutBoxMany: { pt: '{n} pessoas sem família.', en: '{n} people in no family.' },
  pickBox: { pt: 'Escolha uma família para editar.', en: 'Pick a family to edit it.' },

  panelLabel: { pt: 'Família {name}', en: 'Family {name}' },
  fieldName: { pt: 'Nome da família', en: 'Family name' },
  nameInvalid: { pt: 'Informe o nome, com até {max} caracteres.', en: 'Enter the name, up to {max} characters.' },
  hostsNote: {
    pt: 'Família dos donos da festa: liga a todas as famílias, sem precisar de linhas. Ela sempre existe e não pode ser excluída.',
    en: 'The hosts’ family: linked to every family, no lines needed. It always exists and cannot be deleted.',
  },
  membersTitle: { pt: 'Pessoas', en: 'People' },
  removeUnit: { pt: 'Tirar', en: 'Remove' },
  removeUnitLabel: { pt: 'Tirar {names} da família', en: 'Remove {names} from the family' },
  addPerson: { pt: 'Adicionar pessoa (vem com a família)', en: 'Add someone (their family comes along)' },
  addPersonChoose: { pt: 'Escolha alguém sem família', en: 'Pick someone in no family' },
  addPersonNone: { pt: 'Todo mundo já está numa família.', en: 'Everyone is already in a family.' },

  linksTitle: { pt: 'Ligações', en: 'Lines' },
  noLinks: { pt: 'Sem ligações ainda.', en: 'No lines yet.' },
  linkKindLabel: { pt: 'Tipo da ligação com {name}', en: 'Kind of line with {name}' },
  kind_family: { pt: 'Família', en: 'Family' },
  kind_friends: { pt: 'Amigos', en: 'Friends' },
  kind_acquaintances: { pt: 'Conhecidos', en: 'Acquaintances' },
  unlink: { pt: 'Desligar', en: 'Unlink' },
  unlinkLabel: { pt: 'Desligar de {name}', en: 'Unlink from {name}' },
  linkTo: { pt: 'Ligar a…', en: 'Link to…' },
  linkPickHint: {
    pt: 'Toque na outra família no desenho, ou escolha aqui.',
    en: 'Tap the other family on the drawing, or pick it here.',
  },
  linkTarget: { pt: 'Ligar {name} a', en: 'Link {name} to' },
  linkTargetChoose: { pt: 'Escolha a família', en: 'Pick the family' },
  linkKindQuestion: { pt: 'Como {a} e {b} se conhecem?', en: 'How do {a} and {b} know each other?' },
  linkNoTarget: { pt: 'Já ligada a todas as outras famílias.', en: 'Already linked to every other family.' },

  cancelLink: { pt: 'Cancelar', en: 'Cancel' },
  deleteGroup: { pt: 'Excluir família', en: 'Delete family' },
  deleteConfirm: {
    pt: 'Excluir {name}? As pessoas ficam sem família e as ligações somem. Fica na lixeira por 7 dias.',
    en: 'Delete {name}? Its people end up in no family and its lines go. It stays in the trash for 7 days.',
  },
  deleteAction: { pt: 'Excluir', en: 'Delete' },
  close: { pt: 'Fechar', en: 'Close' },
} satisfies Messages;
