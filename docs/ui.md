# UI

Design tokens, layout, i18n and what each screen shows. `CLAUDE.md` keeps the non-negotiable rules and points here;
the product rules behind each number are in [`SPEC.md`](SPEC.md) sections 7, 10, 17, 18 and 20. Recipe to build a
screen: the `festa-screen` skill.

Design source: the screen mockups agreed with the owner (phone at 390 px wide, desktop at 1440 × 900). They contain
real names, so they stay out of the repo until an anonymized copy exists (`docs/mockups.html`). Every name below is a
placeholder.

## Principles

- **Mobile first** (iPhone 16 Pro, 402 × 874 pt), then desktop from 1024 px.
- **Colour means status only:** green = confirmed / chosen / paid / synced, amber = pending / warning / offline, red =
  declined / conflict / overdue. Everything else is neutral (ink, muted, lines). The accent (raspberry) is for the
  brand, the active tab and the main call to action, never for a status.
- One main action per screen, with a verb ("Pedir acesso", "Aprovar", "Escolher", "Importar 4 itens").
- Short sentences. Explain consequences next to the action ("O simulador não grava nada.", "Nada é gravado até você
  confirmar.").
- Numbers are recomputed from the local copy with `api/src/shared/*`; a screen never stores a total.

## Tokens (`src/styles.css`)

Variables on `:root`, redefined under `@media (prefers-color-scheme: dark)`, exposed to Tailwind by `@theme inline`.
Use the utility names, never the hex values, in components.

| Utility colour      | Use                                 | Light     | Dark      |
| ------------------- | ----------------------------------- | --------- | --------- |
| `canvas`            | page background                     | `#f4f6f8` | `#0f151b` |
| `surface`           | cards, bars, panels                 | `#ffffff` | `#18212a` |
| `ink`               | main text, active sidebar item      | `#17212b` | `#e8edf2` |
| `muted`             | secondary text, inactive tabs       | `#5b6773` | `#9aa6b2` |
| `line`              | borders, dividers, progress track   | `#dce2e8` | `#2a3644` |
| `line-strong`       | unchecked boxes, input borders      | `#c5ced7` | `#3a4856` |
| `accent`            | brand, active tab, main CTA         | `#c2255c` | `#f06292` |
| `on-accent`         | text on `accent`                    | `#ffffff` | `#1a0710` |
| `ok` / `ok-bg`      | confirmed, chosen, paid, synced     | `#17794d` | `#6fd3a0` |
| `warn` / `warn-bg`  | pending, warnings, offline          | `#8a5700` | `#f3c260` |
| `bad` / `bad-bg`    | declined, conflict, overdue, delete | `#b03030` | `#f28b82` |
| `info` / `info-bg`  | family boxes, neutral highlights    | `#2f4396` | `#a7b6f5` |
| `neutral-pill(-bg)` | neutral pills ("A fazer", "Pedido") | `#44505c` | `#c9d2db` |

Fonts: `font-sans` = Inter (variable), `font-display` = Space Grotesk 500/700 for titles and big numbers. Both are
self-hosted through `@fontsource` (offline, CSP `font-src 'self'`).

Type scale used by the mockups: page title `font-display text-[26px] font-bold tracking-tight` (`lg:text-[28px]`),
section title `text-[15px] font-semibold`, body `text-[15px]`, secondary `text-xs text-muted`, big totals
`font-display` 28-34 px.

## Building blocks

- **Pills** (`@utility` in `styles.css`): `pill-ok`, `pill-warn`, `pill-bad`, `pill-info`, `pill-neutral`, on top of
  `pill` (rounded-full, `text-xs`, `font-medium`, no wrap). Status words always go in a pill: "Confirmado",
  "Pendente", "Não vai", "Escolhido", "Recebido", "Pedido", "Abaixo do mínimo", "Sincronizado", "Offline", "Família A".
  A pill is never the only carrier of meaning: the word is there, not just the colour.
- **Card** (`card`): `rounded-xl border border-line bg-surface px-3.5 py-3`. Lists inside a card use
  `divide-y divide-line`.
- **Segmented control** (Confirmado / Pendente / Não vai; Lugar marcado / Lugar livre; Desenho / Lista; Juntar /
  Substituir): a
  `radiogroup` with one `radio` per option, the selected one filled with its status colour.
- **Stat tiles** (totals on Convidados, Pago / Falta pagar on Orçamentos): label + big number; on Convidados each tile
  is a filter button (`aria-pressed`).
- **Chips** (filters: Todos, Adultos, Crianças, Sem família): toggle buttons, combined by "any".
- **Stepper** (simulator `− 46 +`): two 44 px buttons around a numeric input with `inputmode="numeric"`.
- **Sync bar** (`components/sync-bar`): top of every signed-in screen, see Offline below.
- **Toast** "Excluído · Desfazer" for 10 s after a delete.

## Layout

- **Shell** (`src/app/shell`): `flex min-h-dvh flex-col lg:flex-row`.
- **Phone (< 1024 px):** one column, content `px-4`, top padding `max(env(safe-area-inset-top), 1.5rem)`, bottom
  padding `pb-28` so nothing hides behind the bar. A fixed **tab bar** at the bottom (`bg-surface/95 backdrop-blur`,
  top border) with bottom padding `max(env(safe-area-inset-bottom), 0.5rem)` to clear the home indicator. Five tabs,
  icon (22 px, `currentColor`) + label (11 px): **Convidados · Orçamentos · Tarefas · Mesas · Mais**. Active tab in
  `accent` and semibold, the rest `muted`. "Mais" opens Admin, Configurações and Backup. Routes: `/convidados`
  (where the app opens), `/orcamentos`, `/tarefas`, `/mesas`, `/mais`; `/progresso` (build progress) is linked from
  Mais. The active item has `aria-current="page"`.
- **Desktop (≥ 1024 px, `lg:`):** a left **sidebar** (`w-56`, `bg-surface`, right border) with the app name and the
  same sections (Admin instead of Mais); the active item is `bg-ink text-canvas`. Content `px-7 py-7`. Lists become
  wide tables and the detail opens in a panel beside the list (Convidados desktop: table + guest panel).
- `index.html` has `viewport-fit=cover`, `theme-color` per scheme and the Apple web-app metas.

## Touch, focus and accessibility

- Every tap target is at least **44 × 44 px** (`min-h-11`, `size-11`); rows in lists are `min-h-11`.
- Inputs, selects and textareas use at least 16 px (set globally in `styles.css`) so iOS never zooms.
- Real elements: `<button type="button">` for actions, `<a routerLink>` for navigation, `<label for>` for every
  field. Lint enforces `button-has-type`, `label-has-associated-control`, `click-events-have-key-events`,
  `interactive-supports-focus` and no positive `tabindex`.
- Visible focus on everything focusable (`focus-visible:outline-2 focus-visible:outline-accent`).
- Every landmark and region named: `nav` with `aria-label`, sections with `aria-labelledby`, progress bars with
  `role="progressbar"` and `aria-value*`, icons `aria-hidden="true"`.
- Text contrast at least 4.5:1 in both themes (the tokens are chosen for it); check new token pairs.
- Respect `prefers-reduced-motion` for any animation.

## Language and theme

- Language always follows the device (`core/i18n.ts`): any `pt*` → Brazilian Portuguese, anything else → English.
  It also follows a change while the app is open (`languagechange`). There is **no in-app switch**.
- Theme always follows the device (`prefers-color-scheme`), no in-app switch.
- Every visible text, `aria-label`, `title` and placeholder lives in the screen's `*.i18n.ts` table, typed
  `satisfies Messages` with **pt and en side by side**, so a missing translation does not compile. Shared texts
  (app name, navigation, generic states) are in `core/common.i18n.ts`. Placeholders use `{name}`:
  `t('stepsDone', { done, total })`.
- API errors are shown from their `code` (`core/api-error.i18n.ts`), never from the English `error` text.
- Numbers, money and dates with `Intl` and `I18n.locale()` (`pt-BR` or `en-GB`): `€ 3.167,10` / `€3,167.10`. Money
  is always EUR.
- Labels of enums (age group, status, category) come from i18n tables keyed by the enum value, never from the data.

## Screens

Names, numbers and vendors below are placeholders.

### Acesso (phone 390 × 844)

App icon "1", app name, one sentence ("Para entrar, peça acesso. Quem administra o app aprova o seu aparelho."),
fields **Seu nome** and **Nome do aparelho** (prefilled from the User-Agent), the main button **Pedir acesso**, a
discreet link **Sou o administrador** (only while bootstrap is open; opens a field for the admin key) and an iPhone
hint: install first (Compartilhar › Adicionar à Tela de Início), then ask.

### Aguardando aprovação

Title "Mostre este código", one sentence ("Fale o código para quem administra o app..."), the code very large in
`font-display` as `XXXX-XXXX`, a `pill-warn` "Aguardando aprovação", the person and device ("Convidado B · iPhone"),
"O código vale por 15 minutos" and **Cancelar pedido**. The screen changes by itself on approval; rejected or expired
shows the reason and **Pedir de novo**.

### Convidados (phone 390 wide; desktop 1440 × 900)

- Title and **+ Convidado** (main action; the sync bar comes from the shell). Stat tiles that filter
  (`components/kpi-tile`): Convidados, Adultos, Crianças, Confirmados, Pendentes, Não vão, the same six on desktop;
  tapping one shows only what it counts, tapping it again shows everyone. The RSVP bar (`ok-fill` / `warn-fill` /
  `bad-fill`) and a note from `headcount`: "3 bebês até 3 anos não pagam. 13 crianças pagam o menu infantil. 2 da
  equipe não contam aqui."
- Search "Buscar por nome, restrição ou família" (name, dietary, notes, the family box name, accents ignored), chips
  (`components/filter-chip`) Todos · Adultos · Crianças · Sem família, combined with "any". "Sem família" leaves out
  the hosts' families (they are close to everyone). A link **Afinidade** ("Famílias e ligações para as mesas") opens
  `/convidados/afinidade`.
- The list groups a **family** (`families()`: couple + children, and an adult child with her partner and children
  under her parents) in one card: each row links to the guest and has the name, a "Dono da festa" pill for a host,
  the family box pill ("Família A"; "Sem família" in a muted pill), a line such as "Casal com Convidado B · 2
  filhos" (once, on the first adult shown), "Criança · só vale com um dos pais", "Bebê · até 3 anos", "Criança · os
  pais não vão", "Casal com Convidado C · Pais: Convidado A" for an adult child, the effective status pill
  (`components/status-pill`) and "aguardando envio" while a change waits. The crew is a small section apart
  ("Equipe" pill), hidden while a filter is on.
- Desktop: a wide table (Nome, Tipo, Confirmação, Família, Casal e filhos, Telefone), crew rows typed "Equipe"; the name
  selects the guest into a side panel (300 px) next to the table, which says "Escolha alguém na tabela" until then.
- Guest detail (phone: `/convidados/:id`, own screen with a way back; desktop: the side panel): name, effective status,
  segmented RSVP **Confirmar / Pendente / Não vai** with the parents' note for children, children (adults), table
  (pinned or automatic), then every field editable and saved when you leave it: name, age group, partner, parents (up
  to 2, for anyone but the crew; never the partner or an own child), "Dono(a) da festa" (adults), **Família (afinidade)**
  (a select: "Sem família" and the boxes), phone (a `tel:` link only when it looks like a phone), dietary, notes;
  **Excluir convidado** asks first. Under the family select: the families it is linked to ("Ligada a: Família B
  (Amigos)…", "Ligada a todas as famílias" for the hosts' box, "Ainda sem ligação…") and, when the unit has others,
  "Vale para a família toda: …": the couple, children and an adult child share the box, so choosing it on one sets all
  of them; pairing or adding a parent moves the others into the edited person's box. With no box yet: "Nenhuma
  família ainda: crie em Convidados › Afinidade.". The host mark is shared by the couple.
- Empty: "Nenhum convidado ainda" with **+ Convidado**; before the first copy: "Carregando…" with placeholders.

### Afinidade

Route `/convidados/afinidade` (`pages/affinity`), reached from Convidados (and from Mesas, "Colocar em famílias").
Back link to Convidados, title "Afinidade", one sentence ("Cada caixa é uma família. Ligue as famílias que se
conhecem: as mesas juntam quem tem mais ligações."), **+ Família** (creates "Família N" and opens it), segmented
**Desenho | Lista**, and "N pessoas sem família.".

- **Desenho** (`affinity-canvas`, SVG, `role="img"` with a label that counts boxes and lines and points to the
  list): each box is a `card`-like rect with the name (cut at 22 characters on the canvas only) and its people; the
  hosts' box carries "liga a todos" and is **always green** (`fill-ok-bg stroke-ok`; in the list a `bg-ok-bg` card
  with a `pill-ok` mark; the legend says "em verde"), and its panel has no delete. **Nobody places a box**: `affinity-layout.ts` arranges them in three bands (the hosts' box centred on top; the linked families, settled from a few starting grids and keeping the try whose lines cross the fewest boxes and lines; the families without lines in a grid underneath), lines faint (`stroke-muted`) until a box is picked (its lines `stroke-ink`, the others fade) (linked boxes close,
  none overlapping, deterministic), the drawing keeps the screen width (one canvas unit = one CSS pixel, at least two
  boxes across, a phone scales that down a little) and grows downwards as families are added; a saved `position` is
  ignored. Lines run from the edge of one box to the edge of the other: **thick = Família**, **solid = Amigos**, **dashed = Conhecidos**,
  in `stroke-ink`, never by colour alone; a legend in words under it. Tap (or click) a box to open it. Press a box
  and pull (touch or mouse, pointer events, 6 px before it counts as a pull): a dotted line follows the pointer, the
  box under it is outlined, and letting go on another box opens a chooser right there (Família / Amigos / Conhecidos, Desligar
  when already linked, Cancelar; Esc closes it). Let go anywhere else and nothing happens. The selected box has a
  thick outline; the box a line starts from is filled.
- **Lista:** one card per box with its units and its lines ("Família B (Amigos)"), the same panel for editing: the
  keyboard and screen-reader way to do everything the drawing does.
- **Panel** (`group-panel`; phone: under the drawing, desktop: a side panel): name (saved on leave, 1 to 60
  characters, `role="alert"` otherwise), the hosts note, **Pessoas** (each family unit with **Tirar**), **Adicionar
  pessoa (vem com a família)** (a select of the units in no box), **Ligações** (each line with a kind select Família / Amigos /
  Conhecidos and **Desligar**), **Ligar a…** (then "Toque na outra família no desenho, ou escolha aqui." with a
  select; once the other box is picked, "Como Família A e Família B se conhecem?" with **Família** / **Amigos** / **Conhecidos** and
  **Cancelar**; disabled when it is linked to every other box), and **Excluir família** asked first ("As pessoas ficam
  sem família e as ligações somem. Fica na lixeira por 7 dias.").
- Empty: "Nenhuma família ainda." with how to start. Desktop: drawing and panel side by side.

### Mais › Admin

Route `/mais` (`pages/more`); the desktop sidebar calls it "Admin" on an admin device. Header: "Mais" and a
`pill-info` with the signed-in person and role ("Convidado A · Admin"). Admin sections, in this order (state in
`core/admin-state.ts`, online only; the API checks the role on every call):

- **Pedidos de acesso:** name, device, "há 2 minutos", the code in large type, "Confira se o código é o mesmo que
  aparece no aparelho da pessoa.", **Aprovar como usuário** (ok tone), **Recusar**, and a secondary **Aprovar como
  admin** that asks first. Fetched every 5 s while visible (paused when hidden); empty: "Nenhum pedido agora."; the
  count is announced in a polite live region.
- **Dados** (`pages/more/data-tools`): **Importar arquivo** (link to `/mais/importar`), **Exportar backup**
  (`GET /api/export` saved as `festa-backup-YYYY-MM-DD.json`: share sheet on a touch device, download elsewhere) and
  **Convidados em CSV** (built on the device by `core/guests-csv.ts`: `;`, UTF-8 BOM, effective RSVP, the family
  box name, cells starting with `= + - @`, tab or CR prefixed with `'`). The result goes to a polite live region.
- **Aparelhos:** name · device, role · "visto agora / ontem", `pill-ok` "Este aparelho"; **Tornar admin / usuário**
  and **Revogar**, each asked first. `last-admin` refusals shown translated; revoking this device signs it out.
- **Atividade:** behind **Ver atividade**, the last 50 lines (action, who, when, `pill-ok` Feito / `pill-bad`
  Recusado · status).
- **Festa** (every device): **Lixeira** with its count (`GET /api/trash` when Mais opens) and, for admins,
  **Configurações da festa**.

Everyone sees **App** (a "Progresso do app" link to `/progresso`) and **Este aparelho**: **Procurar atualização**
(`AppUpdate.check()`, the result in a live region), **Atualizar dados** and **Sair deste aparelho** (asked first).
**Atualizar dados** (`pages/more/refresh-data` over `core/data-refresh.ts`, SPEC section 8): hint "Apaga a cópia deste
aparelho e baixa tudo de novo. O acesso continua o mesmo."; asked first (ok tone: nothing changes on the server). While
it runs the button reads "Atualizando…" and a polite live region says "Enviando as alterações deste aparelho…", then
"Baixando todos os dados…"; it ends with "Pronto: os dados foram baixados de novo." (`ok`) or, in `warn`, "2 alterações
ainda não foram enviadas, então nada foi apagado…", no internet, or a failed download (nothing dropped in each case).
Offline the button is disabled and its hint says why ("Sem internet: os dados só são atualizados com conexão, e nada é
apagado offline."). Confirmations are an inline row (`components/confirm-row`) under the action:
it takes focus, Escape cancels, focus goes back to the button. Desktop: the page is `max-w-2xl`.

### Offline e conflito

- Sync bar in `warn`: "Offline". A card "Sem conexão. Você pode editar. As alterações ficam salvas neste aparelho e
  sobem quando a internet voltar.", "3 alterações aguardando", "Última sincronização há 12 min".
- **Fila:** each pending change ("Convidado A · Confirmado · aguardando envio").
- **Conflict card** after reconnecting, one per field: "Convidado D · restrição alimentar", "Outra pessoa mudou o
  mesmo campo enquanto você estava offline.", **Sua versão** vs **Versão do Convidado A**, buttons **Manter a minha**
  / **Usar a dele**. Footnote: different fields merge by themselves.

### Orçamentos

- Title + **+ Novo**. A total card: "Total previsto da festa € 2.943 a € 3.865", the explanation ("Bolo escolhido +
  espaço entre ... Teto: € 5.500."), tiles **Pago** and **Falta pagar**.
- One group per category ("Espaço e buffet", "Bolo e doces", "Fotografia"): a status pill (Sem escolha / Escolhido),
  "3 opções · de € 2.763 a € 3.685 com 46 adultos", then each option (vendor · title, status line such as "Recebido ·
  mínimo 50 adultos", total, warning pill "Abaixo do mínimo", **Escolher**), and **Comparar as 3**. An empty category
  says "Nenhum orçamento ainda. Adicione o primeiro para comparar."

### Detalhe do orçamento

Vendor, title · category, status pill and warning pills. Then, top to bottom:

1. **Simular convidados:** stepper for adults with "13 crianças pagam · 3 bebês grátis" and "O simulador não grava
   nada."
2. **Cálculo**, line by line: "46 adultos × € 62,00", "13 crianças × € 18,00", staff, "Extras incluídos", "IVA 15%",
   **Total**, and a note on the tier in use.
3. **Faixas por adultos** (editable): "Até 49 adultos", "50 a 79 adultos", "80 ou mais"; minimum and kids menu note.
4. **Pagamentos:** "Sinal na adjudicação · € 575 · pendente", "Restante · o que faltar", mark as paid.
5. **Inclui / Não inclui** lists, **Contato** (from the budget, placeholders in fixtures), notes.
6. **Escolher esta opção** (main) and **Descartar**.

### Comparar

Title "Comparar espaços", category · number of options, the stepper ("Número de adultos (13 crianças pagam, 3 bebês
grátis, 2 da equipe)", "Não grava nada."), then a table with one column per option (up to 4, horizontally scrollable on
phones with the first column sticky): Total (lowest highlighted in `ok`), Por adulto, Criança, Mínimo, Duração, Hora
extra, Sinal, Equipe, Menu, Inclui, Falta, Status. Under it: which options are below the minimum, **Escolher o mais
barato**, **Descartar**, and a note on which values are examples.

### Tarefas

Title + **+ Tarefa** (opens the inline form), progress "2 de 9 feitas · faltam 7" with an `ok-fill` bar, then the
sections of SPEC 7.3 that have items: **Atrasadas** (`pill-bad` "há 3 dias"), **Esta semana** (`pill-warn` "em 5
dias"), **Depois** (neutral "em 44 dias"), **Sem prazo** (neutral "sem data") and **Feitas** collapsed, muted and
struck through. Relative days come from `Intl.RelativeTimeFormat` ("ontem", "amanhã"). Each row: a 44 px checkbox
that patches `done`, the title (tap: inline edit with title, due date, notes, linked budget category and **Excluir
tarefa**, asked first), the assignee and the due pill. An empty list offers **Adicionar sugestões** (spec 7.3, due
dates from the party date) once the device has synced. The five sections follow SPEC 7.3 (open question there).

### Mesas

Title + `pill-info` **Automático**. A warning card while the capacity is not confirmed with the venue, with
**Confirmei** (admins only). The layout and the seats per table are event settings: a user device sees them disabled,
with "Só um administrador muda o layout e os lugares.". Segmented **Como as pessoas sentam no espaço: Lugar marcado | Lugar livre** (free seating shows only people and
chairs) and one sentence ("As pessoas são
distribuídas sozinhas e se reorganizam quando alguém confirma ou desiste. Toque numa pessoa só para fixá-la."). Summary
"38 com mesa · 21 sem mesa", "Estimativa: 7 mesas de 10 para 59 pessoas". Then the blocks: **Donos da festa** (Mesa dos donos), **Famílias** (always shown, with
**Criar mesa**, no level to pick), **Sem família** (tables where nobody is in a box) and **Equipe** (Mesa da equipe).
Each table shows its occupancy ("9 de 10", over capacity in `bad` with "Uma pessoa acima da capacidade."), the families
people **in one box per family** (a bordered box with the family name on top and its people inside, in seat order; the people in no family last, in a "Sem família" box; a table where nobody is in a family, like the crew's, stays a plain list) (infants marked "bebê", pinned ones "fixado", "sem ligação" for
someone with no box or line in common with anyone else at the table, plus a `warn` line "Guest G: sem família ou
ligação com mais ninguém nesta mesa."). A **Sem família** card lists the people in no box ("Quem não está numa família
completa as mesas que sobram.") with a link **Colocar em famílias** to Afinidade. Footnote: each family sits together,
near the families linked to it; the crew without a box sits together at the staff table.
The view is `autoSeat` in a `computed` (`pages/tables/seating-view.ts` only groups and names it). Pins: tap a person's
chip, choose a table and **Fixar** (`tableId` + `tableLocked: true`; a table the algorithm opened is stored first), or
**Soltar** (both fields cleared). Pending people are dashed chips; a table is `ok` when it fits, `warn` while someone
has to confirm, `bad` over capacity. Desktop: tables in a 2-3 column grid.

### Importar arquivo

Route `/mais/importar` (admin; `core/import-state.ts`). "Só você, como admin, pode importar". **Escolher arquivo
.json** (refused unread over 2 MB, the API's body limit) or paste the text. The device checks the file first with the
shared `validateImport` and lists the issues by path, translated ("O arquivo tem problemas: nada foi importado"); only
a clean file goes to the API as a dry run. **O que vai entrar**: tiles Novos / Atualizados / Sem mudança (and Para a
lixeira with replace), what the file holds (convidados, equipe, orçamentos, tarefas, mesas), the event change, and a
warning card for what was fixed on the way in. Segmented **Juntar com o que existe | Substituir tudo** ("Juntar
atualiza pelo id e mantém o resto. Substituir manda o que existe para a lixeira por 7 dias."; changing the mode asks
the dry run again), the main button **Importar 4 itens** (created + updated; replace asks first), then "Importado: 4
itens. Sincronizando…" and a sync. A 400 `import-invalid` shows the API's issues; a 429 shows the translated rate
limit with **Tentar de novo**. "Nada é gravado até você confirmar. O app não guarda PDFs nem os .md originais, só os
dados do JSON." The file content lives in memory only: never logged or stored.

### Lixeira

Route `/mais/lixeira` (every device; `core/trash-state.ts`). What was deleted in the last 7 days, newest first: label,
kind pill, "Excluído por Convidado A · há 2 horas", "some em 3 dias" and **Restaurar** (then a sync; an entry already
gone shows `trash-not-found` and the list reloads). Admins also get **Esvaziar lixeira**, asked first.

### Configurações

Route `/mais/festa` (admins only; the API refuses any event change from a user device with `event-admin-only`): **A
festa** (name, date, venue note), **Orçamento** (ceiling `plannedBudget`, empty = none), **Contagem** (segmented
headcount basis) and **Mesas** (segmented layout "Lugar marcado | Lugar livre"; for assigned seats also seats per table, seats confirmed, the
maximum tables and how people with no line to anyone are placed: "Quem não tem ligação com ninguém"). Checked with the shared
`EVENT_FIELD_READERS` before anything is queued; only changed fields are patched, a cleared optional field as null.
The old affinity levels and their labels are not edited or shown (affinity is by families). No theme or language
switch.
**Atualizar dados** is not here: it lives in Mais › Este aparelho, for every device.
