import type { Messages } from './i18n';

/** Column names and values of the guests CSV, in the device language. */
export const GUESTS_CSV_TEXT = {
  name: { pt: 'Nome', en: 'Name' },
  type: { pt: 'Tipo', en: 'Type' },
  rsvp: { pt: 'Confirmação', en: 'RSVP' },
  levels: { pt: 'Afinidade', en: 'Affinity' },
  partner: { pt: 'Par', en: 'Partner' },
  phone: { pt: 'Telefone', en: 'Phone' },
  dietary: { pt: 'Restrição alimentar', en: 'Dietary needs' },
  notes: { pt: 'Observações', en: 'Notes' },
  ageGroup_adult: { pt: 'Adulto', en: 'Adult' },
  ageGroup_child: { pt: 'Criança', en: 'Child' },
  ageGroup_infant: { pt: 'Bebê', en: 'Infant' },
  ageGroup_staff: { pt: 'Equipe', en: 'Staff' },
  rsvp_pending: { pt: 'Pendente', en: 'Pending' },
  rsvp_confirmed: { pt: 'Confirmado', en: 'Confirmed' },
  rsvp_declined: { pt: 'Não vai', en: 'Not going' },
  level: { pt: 'Nível {n}', en: 'Level {n}' },
  fileName: { pt: 'festa-convidados-{date}.csv', en: 'party-guests-{date}.csv' },
} satisfies Messages;
