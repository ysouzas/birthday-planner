import type { Messages } from '@core/i18n';

/** The list, plus the labels every budget screen shares (categories, statuses, warnings, the adults stepper). */
export const BUDGETS_TEXT = {
  title: { pt: 'Orçamentos', en: 'Budgets' },
  newBudget: { pt: '+ Novo', en: '+ New' },
  newBudgetLabel: { pt: 'Novo orçamento', en: 'New budget' },

  // Party total
  totalTitle: { pt: 'Total previsto da festa', en: 'Expected party total' },
  rangeValue: { pt: '{min} a {max}', en: '{min} to {max}' },
  explainChosen: { pt: 'Escolhidos: {amount}.', en: 'Chosen: {amount}.' },
  explainOpen: { pt: '{category} entre {min} e {max}.', en: '{category} between {min} and {max}.' },
  explainOpenSingle: { pt: '{category}: {amount}, sem escolha.', en: '{category}: {amount}, not chosen.' },
  explainNothing: { pt: 'Nenhum orçamento ainda.', en: 'No budgets yet.' },
  ceiling: { pt: 'Teto: {amount}.', en: 'Ceiling: {amount}.' },
  ceilingLeft: { pt: 'Sobram {range}.', en: '{range} left.' },
  ceilingOver: { pt: 'Pode passar do teto em até {amount}.', en: 'May go over the ceiling by up to {amount}.' },
  noCeiling: { pt: 'Sem teto definido.', en: 'No ceiling set.' },
  paid: { pt: 'Pago', en: 'Paid' },
  remaining: { pt: 'Falta pagar', en: 'Still to pay' },
  headcountNote: {
    pt: 'Com {adults} adultos, {children} crianças pagantes, {infants} bebês e {staff} da equipe.',
    en: 'With {adults} adults, {children} paying children, {infants} babies and {staff} staff.',
  },

  // Category groups
  group_none: { pt: 'Sem escolha', en: 'Not chosen' },
  group_chosen: { pt: 'Escolhido', en: 'Chosen' },
  group_empty: { pt: 'Sem opções', en: 'No options' },
  optionsOne: { pt: '1 opção · {range} com {adults} adultos', en: '1 option · {range} with {adults} adults' },
  optionsMany: {
    pt: '{n} opções · de {min} a {max} com {adults} adultos',
    en: '{n} options · from {min} to {max} with {adults} adults',
  },
  noOpenOptions: {
    pt: 'Nenhuma opção em aberto. Adicione outra para comparar.',
    en: 'No open option. Add another one to compare.',
  },
  minAdultsLine: { pt: 'mínimo {n} adultos', en: 'minimum {n} adults' },
  choose: { pt: 'Escolher', en: 'Choose' },
  chooseLabel: { pt: 'Escolher {name}', en: 'Choose {name}' },
  compare: { pt: 'Comparar as {n}', en: 'Compare the {n}' },
  otherCategories: { pt: 'Outras categorias', en: 'Other categories' },
  otherCategoriesNote: {
    pt: 'Nenhum orçamento ainda. Adicione o primeiro para comparar.',
    en: 'No budgets yet. Add the first one to compare.',
  },
  addInCategory: { pt: '+ {category}', en: '+ {category}' },
  addInCategoryLabel: { pt: 'Novo orçamento de {category}', en: 'New {category} budget' },
  pickOne: {
    pt: 'Escolha uma opção da lista para ver o cálculo.',
    en: 'Pick an option from the list to see the calculation.',
  },
  emptyAll: {
    pt: 'Nenhum orçamento ainda. Adicione o primeiro com "+ Novo".',
    en: 'No budgets yet. Add the first one with "+ New".',
  },
  notFound: { pt: 'Este orçamento não existe mais.', en: 'This budget no longer exists.' },
  backToList: { pt: 'Voltar para Orçamentos', en: 'Back to Budgets' },
  optionName: { pt: '{vendor} · {title}', en: '{vendor} · {title}' },

  // Adults stepper
  adults: { pt: 'Adultos', en: 'Adults' },
  adultsValue: { pt: '{n} adultos', en: '{n} adults' },
  lessAdult: { pt: 'Menos um adulto', en: 'One adult less' },
  moreAdult: { pt: 'Mais um adulto', en: 'One adult more' },
  simulatorNote: { pt: 'O simulador não grava nada.', en: 'The simulator saves nothing.' },
  currentList: { pt: 'A lista atual tem {n} adultos.', en: 'The current list has {n} adults.' },
  resetCount: { pt: 'Voltar à lista atual', en: 'Back to the current list' },
  otherCounts: {
    pt: '{children} crianças pagam · {infants} bebês grátis · {staff} da equipe',
    en: '{children} children pay · {infants} babies free · {staff} staff',
  },

  // Enums
  category_venue: { pt: 'Espaço e buffet', en: 'Venue and catering' },
  category_catering: { pt: 'Comida e bebida', en: 'Food and drinks' },
  category_cake: { pt: 'Bolo e doces', en: 'Cake and sweets' },
  category_decor: { pt: 'Decoração', en: 'Decoration' },
  category_photo: { pt: 'Fotografia', en: 'Photography' },
  category_entertainment: { pt: 'Animação', en: 'Entertainment' },
  category_invitations: { pt: 'Convites', en: 'Invitations' },
  category_favors: { pt: 'Lembrancinhas', en: 'Party favours' },
  category_other: { pt: 'Outros', en: 'Other' },
  status_requested: { pt: 'Pedido', en: 'Requested' },
  status_received: { pt: 'Recebido', en: 'Received' },
  status_chosen: { pt: 'Escolhido', en: 'Chosen' },
  status_discarded: { pt: 'Descartado', en: 'Discarded' },
  warning_belowMinimum: { pt: 'Abaixo do mínimo', en: 'Below minimum' },
  warning_belowTiers: { pt: 'Abaixo das faixas', en: 'Below the tiers' },
  warning_staffPriceMissing: { pt: 'Equipe a confirmar', en: 'Staff to confirm' },
  warning_expired: { pt: 'Vencido', en: 'Expired' },
  warningLong_belowMinimum: { pt: 'Abaixo do mínimo de {n} adultos', en: 'Below the minimum of {n} adults' },
  warningLong_belowTiers: { pt: 'Abaixo da primeira faixa ({n} adultos)', en: 'Below the first tier ({n} adults)' },
  warningLong_staffPriceMissing: {
    pt: 'Preço da equipe a confirmar ({n} pessoas)',
    en: 'Staff price to be confirmed ({n} people)',
  },
  warningLong_expired: { pt: 'Proposta venceu em {date}', en: 'Quote expired on {date}' },
} satisfies Messages;
