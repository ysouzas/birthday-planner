import { CSV_BOM, csvCell, guestsCsv } from '@core/guests-csv';

import { groupList, guestList } from '../helpers/guests';

import type { GuestsCsvText } from '@core/guests-csv';

const TEXT: GuestsCsvText = {
  headers: {
    name: 'Nome',
    type: 'Tipo',
    rsvp: 'Confirmação',
    family: 'Família',
    partner: 'Par',
    phone: 'Telefone',
    dietary: 'Restrição alimentar',
    notes: 'Observações',
  },
  ageGroup: { adult: 'Adulto', child: 'Criança', infant: 'Bebê', staff: 'Equipe' },
  rsvp: { pending: 'Pendente', confirmed: 'Confirmado', declined: 'Não vai' },
};

const rows = (csv: string): string[] => csv.slice(CSV_BOM.length).split('\r\n');

describe('csvCell', () => {
  it.each([
    ['=HYPERLINK("http://x")', `"'=HYPERLINK(""http://x"")"`],
    ['+1 202 555 0100', "'+1 202 555 0100"],
    ['-2+3', "'-2+3"],
    ['@SUM(A1)', "'@SUM(A1)"],
    ['\t=1', "'\t=1"],
    ['\r=1', '"\'\r=1"'],
  ])('neutralises a formula start: %j', (value, cell) => {
    expect(csvCell(value)).toBe(cell);
  });

  it('quotes separators, quotes and line breaks, and leaves plain text alone', () => {
    expect(csvCell('Convidado A')).toBe('Convidado A');
    expect(csvCell('a;b')).toBe('"a;b"');
    expect(csvCell('diz "oi"')).toBe('"diz ""oi"""');
    expect(csvCell('linha 1\nlinha 2')).toBe('"linha 1\nlinha 2"');
    expect(csvCell(' espaço')).toBe('" espaço"');
    expect(csvCell('')).toBe('');
  });
});

describe('guestsCsv', () => {
  const csv = guestsCsv(guestList(), groupList(), TEXT);

  it('starts with the UTF-8 byte order mark and ends every row with CRLF', () => {
    expect(csv.startsWith(CSV_BOM)).toBe(true);
    expect(csv.endsWith('\r\n')).toBe(true);
  });

  it('has the translated headers separated by ;', () => {
    expect(rows(csv)[0]).toBe('Nome;Tipo;Confirmação;Família;Par;Telefone;Restrição alimentar;Observações');
  });

  it('writes one row per guest with the effective RSVP, the family box and partner name', () => {
    const [, a, b, c, , e, f, g, s] = rows(csv);
    expect(a).toBe('Guest A;Adulto;Confirmado;Família A;Guest B;;Sem glúten;');
    expect(b).toBe("Guest B;Adulto;Não vai;Família A;Guest A;'+1 202 555 0100;;");
    // The whole family unit shares the box, even who never picked it.
    expect(c).toBe('Child C;Criança;Confirmado;Família A;;;;');
    expect(e).toBe('Guest E;Adulto;Não vai;Família B;Guest D;;;');
    // Baby F answered confirmed, but both parents decline: the effective answer is "Não vai".
    expect(f).toBe('Baby F;Bebê;Não vai;Família B;;;;');
    expect(g).toBe('Guest G;Adulto;Pendente;;;;;');
    expect(s).toBe('Crew S;Equipe;Confirmado;;;;;Fotografia');
  });
});
