# Birthday Planner (Festa de 1 ano) — especificação v1

Fonte de verdade do produto. Adaptada da especificação original para a arquitetura real decidida com o dono do
projeto (seção 3) e **anonimizada**: o repositório é público, então nenhum nome real (criança, convidados, casais,
fornecedores), telefone, e-mail ou endereço aparece aqui. Exemplos usam `Convidado A`, `Espaço A`, `party-1`.

Regras de trabalho e de código: `CLAUDE.md`. UI: `docs/ui.md`. Execução local e deploy: `docs/local-and-deploy.md`.
Pontos em aberto estão marcados com **[Em aberto]** e listados na seção 16: perguntar antes de implementar a parte
que eles afetam.

---

## 1. Objetivo

PWA para o casal organizar o 1º aniversário do filho, usado num **iPhone** (referência: iPhone 16 Pro) e num
**desktop**, com dados na nuvem, sincronizados entre os aparelhos e funcionando também offline.

Partes da v1:

1. **Convidados**: lista com confirmação, adultos / crianças / bebês / equipe, casais, filhos ligados aos pais,
   afinidade por famílias (caixas ligadas por linhas de família, amigos ou conhecidos, seção 17).
2. **Orçamentos**: vários fornecedores e várias opções por categoria, preço por pessoa com faixas por número de
   adultos, simulador, pagamentos, comparação lado a lado, uma opção escolhida por categoria, total da festa.
3. **Tarefas**: checklist com prazo e responsável.
4. **Mesas**: distribuição automática dos convidados por mesa (seção 20).
5. **Admin**: aprovar aparelhos, papéis, revogar, log de atividade, lixeira, importar/exportar dados.

Fora do escopo da v1: cronograma do dia, convites e RSVP feitos pelos próprios convidados, vários eventos na UI (o
modelo já tem `eventId`), notificações push, anexos de PDF (seção 12).

---

## 2. Projetos de referência

| Área                                                                      | Referência         |
| ------------------------------------------------------------------------- | ------------------ |
| Estrutura (Angular na raiz, `api/` gerenciada pelo SWA, Table Storage)    | scale-tracker      |
| `handle` / `fail(status, code)`, `lib/tables.ts`, fakes de teste, Azurite | scale-tracker      |
| `API_ERRORS` por código + tradução no app (`api-error.i18n.ts`)           | ambos              |
| Auth por aparelho: token aleatório opaco + SHA-256, guard `preInvocation` | price-tracker      |
| Papéis `admin` / `user`, `ADMIN_ONLY`, `LOGGED`, log de atividade         | price-tracker      |
| Fila offline com UUID do cliente, upsert por id, 401 nunca apaga a fila   | price-tracker      |
| Lixeira com desfazer (7 dias), rate limit em memória                      | price-tracker      |
| i18n em runtime sem biblioteca, tabelas `*.i18n.ts`                       | ambos              |
| Tokens de tema, Tailwind v4 via PostCSS, pílulas de status                | mockups (seção 18) |

Diferenças em relação à especificação original: sem Cosmos DB, sem Function App separada, sem CORS, sem
`environment.prod.ts` com URL da API (a API fica na mesma origem, em `/api`), sem `Authorization: Bearer`.

---

## 3. Stack e recursos Azure

- **App:** Angular 22 standalone (signals, control flow, `@Service()`), Tailwind CSS v4, `@angular/service-worker`,
  IndexedDB. Na **raiz** do repositório (não em `frontend/`).
- **API:** Azure Functions v4, TypeScript ESM, em `api/`, **API gerenciada do Static Web App** (sem Function App
  separada). Só gatilhos HTTP (o plano Free não tem timers). Runtime `node:22` no Azure; Node 26 localmente e no CI
  (`.nvmrc`).
- **Banco:** **Azure Table Storage** (conta StorageV2, LRS, TLS 1.2, sem acesso público a blobs).
- **Hospedagem:** **um** Azure Static Web App **Free** em `westeurope`.

Recursos (produção, únicos):

| Recurso         | Nome                   |
| --------------- | ---------------------- |
| Resource group  | `rg-birthday-planner`  |
| Storage account | `stbirthdayplanner`    |
| Static Web App  | `swa-birthday-planner` |

Site: <https://blue-cliff-007a9d703.3.azurestaticapps.net>.

### Regras de custo (inegociáveis)

1. Só plano gratuito: Static Web Apps Free + Table Storage LRS (centavos por mês com poucos MB).
2. **Nenhum recurso Azure novo** (Function App, Cosmos, Key Vault, Blob, domínio próprio, Application Insights...)
   sem perguntar antes e sem justificativa de custo.
3. Toda consulta fica dentro de uma partição (`PartitionKey eq 'party-1'`). Preferir leituras pontuais por RowKey.
   Nada de varrer a tabela inteira.

### Tabelas

| Tabela                                                        | PartitionKey                 | RowKey                                 | Conteúdo                                               |
| ------------------------------------------------------------- | ---------------------------- | -------------------------------------- | ------------------------------------------------------ |
| `Guests`, `Budgets`, `Tasks`, `PartyTables`, `AffinityGroups` | `EVENT_ID` (`party-1`)       | id do doc                              | `doc` (JSON), `updatedAt`, `deletedAt?`                |
| `Meta`                                                        | `EVENT_ID`                   | `event` / `trash:<uuid>`               | documento do evento; cópias da lixeira com `expiresAt` |
| `Auth`                                                        | `device` / `request` / `log` | hash do token / hash do segredo / uuid | aparelhos, pedidos de acesso, log de atividade         |

- O doc inteiro fica numa coluna `doc` (JSON): os arrays de `Budget` não cabem em colunas planas. Limite de 64 KB
  por propriedade: maior que isso responde 413. `updatedAt` também é coluna, para o filtro da sincronização.
- Colunas opcionais escritas pela API, nunca expostas no doc: `fieldUpdatedAt` (JSON `{ campo: { at, by, deviceId } }`,
  para o merge por campo) e `appliedOps` (os últimos 50 `opId`, para o replay). Uma linha sem elas (como as
  importadas direto na tabela) é lida como está: todo campo conta como alterado no `updatedAt` do doc.
- As tabelas são criadas pela API no primeiro uso (`lib/tables.ts`).
- **Table Storage não tem TTL: limpeza preguiçosa.** As leituras da lixeira, dos pedidos e do log apagam, na mesma
  chamada, as linhas que passaram de `expiresAt` (lixeira 7 dias, pedidos 15 min, log 180 dias).

---

## 4. Estrutura de pastas

```
api/src/shared/     # DOMÍNIO, compilado pela API e pelo app (@shared/*): models.ts, auth.ts, errors.ts,
                    #   guests.ts (effectiveRsvp, headcount), budgets.ts (adultPriceFor, computeBudget, partyTotals),
                    #   tables.ts (autoSeat), tasks.ts (seções), import.ts (validação do arquivo). Puro, sem I/O.
api/src/app/        # CASOS DE USO: uma função por ação; recebe portas (interfaces), sem HTTP nem SDK.
api/src/lib/        # ADAPTADORES: tables.ts (único acesso ao Table Storage), auth.ts, http.ts, rate-limit.ts,
                    #   activity.ts, clock.ts.
api/src/functions/  # ENTREGA: handlers finos app.http + guard.ts (um hook preInvocation).
api/tests/          # specs da API: shared/, app/, lib/, functions/, support/ (fake-tables, fake-functions, fixtures).
src/app/core/       # i18n, api-client, api-error, local-db, store, *-state, mutation-queue, sync, identity, network,
                    #   undo, csv.
src/app/components/ # sync-bar, pílulas, segmentado, simulador, cartões reutilizáveis.
src/app/pages/      # access, guests, guest-detail, budgets, budget-detail, budget-compare, tasks, tables, admin,
                    #   import, settings.
src/app/shell/      # barra de abas (celular) e barra lateral (desktop).
tests/              # specs do app (Vitest + jsdom).
public/             # staticwebapp.config.json, manifest, ícones.
docs/               # SPEC.md (este), ui.md, local-and-deploy.md.
```

Dependências apontam para dentro: `shared` ← `app` ← `lib` / `functions`; no app, páginas → componentes / core →
`@shared`.

---

## 5. Modelo de dados

Fonte: **`api/src/shared/models.ts`** (DTOs e enums) e `api/src/shared/auth.ts` (acesso). Código, campos e enums em
inglês; a UI mostra os rótulos no idioma do aparelho. Mudar um formato exige perguntar antes (ver `CLAUDE.md`).

Resumo:

- Tipos base: `Id` (UUID do cliente; ids importados podem ser qualquer string de 1 a 64 `[A-Za-z0-9_-]`,
  `DOC_ID_PATTERN`), `IsoDate` (`yyyy-MM-dd`), `IsoDateTime` (ISO 8601, relógio do servidor), `Money` (EUR, 2 casas).
- `BaseDoc`: `id`, `eventId` (`party-1`), `updatedAt` e `updatedBy` (sempre do servidor, do token), `deletedAt?`
  (soft delete, para a sincronização propagar).
- `EventDoc`: `name`, `date?`, `venueNote?`, `headcountBasis` (`confirmedAndPending` | `confirmedOnly`),
  `plannedBudget?` (teto), `affinityLabels` (rótulos dos antigos níveis; guardado e
  exportado, mas **não usado**: seção 17), `tableLayout` (`separate` = lugar
  marcado | `rows` = lugar livre), `wildcardMode` (`fill-then-group` | `group-only` | `fill-only`),
  `defaultTableCapacity`, `tableCapacityConfirmed`, `maxTables?`. (`infantTakesSeat` saiu: arquivos antigos
  com ele continuam importando, o campo é ignorado.)
- `Guest`: `order`, `name`, `ageGroup` (`adult` | `child` | `infant` | `staff`), `rsvp` (`pending` | `confirmed` |
  `declined`), `partnerId?` (simétrico), `parentIds?` (qualquer um menos `staff`, até 2 adultos), `affinityLevels`
  (`number[]`, antigos níveis: lidos, guardados e exportados, **não usados**), `groupId?` (a família de afinidade, seção
  17; a equipe também pode ter), `host?` (dono da festa, seção 17), `needsSeat?` (só bebê: tem
  cadeira própria, mais de 6 meses), `tableId?` + `tableLocked?` (só
  quando fixado à mão), `phone?`, `dietary?`, `notes?`.
  - Faixas: `infant` = até 3 anos (não paga), `child` = 4 a 12 (menu infantil), `adult` = 13+, `staff` = equipe de
    fornecedor (fotógrafos etc.): **não é convidado**, não entra em mínimos, faixas nem contagens de convidados; tem
    preço próprio por orçamento (`staffPrice`). Nas mesas, a equipe senta **junta**, na "Mesa da equipe" (seção 20).
- `Budget`: `category` (`venue`, `catering`, `cake`, `decor`, `photo`, `entertainment`, `invitations`, `favors`,
  `other`), `vendor`, `title`, `status` (`requested` | `received` | `chosen` | `discarded`), `pricingMode`
  (`perPerson` | `fixed`), `priceTiers` (`{ fromAdults, adultPrice }`, ordenadas, pelo menos 1 em `perPerson`),
  `childPrice`, `staffPrice` (`null` = a confirmar), `infantFree`, `minAdults`, `fixedAmount`, `fixedItems`
  (`{ id, description, amount, optional, included }`), `vatPercent`, `pricesIncludeVat`, `payments`
  (`{ id, description, amount (null = o que faltar), dueDate, paidAt, isDeposit }`), `contact` (`name`, `phone`,
  `email`, `website`, `address`), `includes`, `excludes`, `notes`, `validUntil?`.
- `Task`: `title`, `dueDate`, `assignee` (nome de uma pessoa com aparelho aprovado), `done`, `doneAt?`,
  `budgetCategory?`, `notes?`, `order`.
- `PartyTable`: `name` ("Mesa 1"), `capacity` (lugares), `affinityLevel?` (antigo nível: lido, não usado),
  `forHosts?`, `forStaff?`, `order`.
- `AffinityGroup` (a "família" de afinidade, uma caixa no desenho, seção 17): `name` (até 60), `order`,
  `position?` (antigo: lido e guardado, não usado; o desenho se organiza sozinho), `links`
  (`{ groupId, kind }`, `kind` = `family` | `friends` | `acquaintances`; **simétrico**: a outra família mostra a mesma ligação
  com o mesmo tipo; no máximo uma por par).
- `DocKind` (`guest` | `budget` | `task` | `table` | `group`): nomes usados pela sincronização e pela fila.

---

## 6. Acesso: o aparelho pede, o admin aprova

Sem senha e sem conta externa. Cada aparelho tem o seu token. Modelo do price-tracker com o **pareamento invertido**.
Constantes e DTOs em `api/src/shared/auth.ts`.

### Token

- **Opaco, não JWT:** 32 bytes aleatórios em base64url. O servidor guarda só `sha256(token)` (`Auth`, partição
  `device`). Revogar funciona na hora, não há nada para forjar nem chave de assinatura para vazar.
- Enviado no header **`x-device-token`** (o Static Web App reserva `Authorization` para a autenticação dele). Máximo
  200 caracteres.
- Leitura pontual pelo hash, com cache de 60 s por instância (até 200 entradas); `lastSeenAt` gravado no máximo de
  hora em hora (melhor esforço).
- **Não expira.** Vale até ser revogado; revogar apaga a linha do aparelho e o token para em até 1 min (cache).
- Quem chama (nome, `deviceId`, papel) vem da linha do token, nunca de header ou corpo. Respostas 401 trazem
  `WWW-Authenticate: DeviceToken`.

### Fluxo

1. **Pedido** (aparelho sem token): a tela de acesso pede _Seu nome_ e _Nome do aparelho_ (sugerido a partir do
   User-Agent, ex.: "iPhone").
   - O app gera um `requestSecret` (32 bytes aleatórios) e guarda no IndexedDB.
   - `POST /api/auth/requests { name, deviceLabel, requestSecretHash }` → o servidor cria a linha `request` /
     `<hash>` com um **código de 8 caracteres** do alfabeto sem caracteres parecidos (`ACCESS_CODE_ALPHABET`),
     exibido como `XXXX-XXXX`, status `pending`, **expira em 15 min**.
   - Resposta: `{ requestId, code, expiresAt }`.
2. **Aguardando**: o aparelho mostra o código grande e consulta `POST /api/auth/requests/status { requestSecret }` a
   cada 3 s (backoff até 15 s; pausa com a aba oculta, volta no foco).
3. **Aprovação**: no Admin, o admin vê os pedidos pendentes (nome, aparelho, código, há quanto tempo, IP aproximado),
   **confere se o código bate** com o que a pessoa mostra, escolhe o papel (`user` por padrão) e aprova ou recusa.
4. **Entrega do token**: na próxima consulta de status de um pedido aprovado, o servidor cria a linha do aparelho e
   devolve `{ token, name, deviceId, label, role }` **uma única vez**; o pedido vira `consumed`. O app guarda a
   identidade no IndexedDB e entra.
5. **Recusado / expirado / consumido**: a tela mostra o motivo e oferece _Pedir de novo_. Nunca um token.

O pedido guarda só o hash do `requestSecret`: o código sozinho não entrega o token (quem só viu o código na tela não
consegue pegá-lo).

### Primeiro aparelho (bootstrap)

- `AUTH_ADMIN_KEY`: app setting do Static Web App, ≥ 32 caracteres, **nunca no repositório**. O dono guarda no
  gerenciador de senhas. Comparação em tempo constante (`timingSafeEqual` sobre SHA-256); desligado se o setting
  faltar ou for curto.
- **Pelo app:** na tela "Pedir acesso", link discreto "Sou o administrador" (aparece só se
  `GET /api/auth/bootstrap` responder `{ open: true }`). O app chama `POST /api/auth/bootstrap`
  `{ name, deviceLabel, adminKey }` e recebe o aparelho já como `admin`, sem código nem espera.
  - Só funciona enquanto **não existir nenhum admin ativo**; depois responde 403 `bootstrap-closed` e o link some.
  - Rate limit forte (5 tentativas/hora por IP) e registro no log de atividade.
- **Outros aparelhos do casal:** pedem acesso normalmente e são aprovados como `admin` por um aparelho já aprovado.
- **Recuperação** (perdeu todos os aparelhos admin): `POST /api/auth/requests/{requestId}/approve` com o header
  `x-admin-key` e `{ "role": "admin" }`, que funciona sempre. Comando PowerShell em `docs/local-and-deploy.md`.

### Regras

- **Guard deny-by-default** (`functions/guard.ts`, um `app.hook.preInvocation`): todo nome de função está em
  exatamente um conjunto. Um spec falha se uma função registrada não estiver classificada.
  - `PUBLIC` (sem token): `createAccessRequest`, `accessRequestStatus`, `bootstrapState`, `bootstrapAdmin`.
  - `ADMIN_ONLY` (403 `admin-only` para `user`): listar/aprovar/recusar pedidos, listar/alterar/revogar aparelhos,
    log de atividade, importar, exportar, listar/esvaziar lixeira. `approveAccessRequest` também aceita
    `x-admin-key` (recuperação).
  - O resto exige um token válido.
  - **Configurações da festa só pelo admin, no servidor:** em `POST mutations`, toda op com `target: 'event'`
    (`put`, `patch` ou `delete`) de um aparelho `user` responde `refused` com `event-admin-only`, sem ler nem gravar
    o evento; as outras ops da mesma chamada seguem normalmente. O papel vem da linha do token, nunca do corpo. Esconder
    Configurações e os controles de layout/lugares em Mesas no app é só conveniência.
  - `LOGGED` (log de atividade): criar/aprovar/recusar pedido, bootstrap, revogar aparelho, mudar papel, import,
    export, todo DELETE, restaurar/esvaziar lixeira e toda recusa 401/403 nessas rotas.
- Manter pelo menos um aparelho admin (`last-admin`).
- Rate limits (em memória, por instância; 429 `rate-limited` + `Retry-After`): 5 pedidos por IP a cada 15 min e 20
  no total por hora; status no máximo 1 chamada/s por pedido; bootstrap 5/hora por IP; import 5/hora.
- Audit (`updatedBy`, `updatedAt`) vem sempre do token, no servidor. Nunca confiar em nome ou data do cliente.
- Corpos de erro nunca ecoam a entrada nem stack traces.

---

## 7. Regras de negócio

Todas as regras são **funções puras em `api/src/shared/`**, usadas pelo app e pela API. Exemplos numéricos e casos
de teste: skill `festa-rules`.

### 7.1 Convidados (`shared/guests.ts`)

- **Casal:** `partnerId` sempre simétrico. Formar um casal desfaz o casal anterior de qualquer um dos dois. Excluir
  uma pessoa limpa todos os `partnerId` / `parentIds` que apontam para ela.
- **Filhos:** qualquer convidado menos a equipe pode ter até 2 `parentIds`, cada um outro `adult` ativo que não é o
  seu par nem tem esta pessoa como pai ou mãe (sem ciclo de dois). Um adulto mostra seus filhos. Um **filho adulto**
  (ex.: a filha adulta de um casal da lista) responde por si, mas fica na família de afinidade dos pais e senta com
  eles (seções 17 e 20).
- **Combinações permitidas:** vai o casal com todos os filhos, só com alguns, sem filhos, só um dos pais (com ou sem
  filhos). Cada criança tem a sua própria resposta.
- **Confirmação efetiva** (`effectiveRsvp`), usada em toda contagem, nunca a `rsvp` crua:
  - adulto (mesmo com pais ligados), equipe ou criança sem pais ligados → a própria `rsvp`;
  - criança com **todos** os pais `declined` → `declined` (travado; a UI mostra "os pais não vão");
  - criança `confirmed` sem **nenhum** pai `confirmed` → `pending` (a UI mostra "só vale quando um dos pais
    confirmar");
  - caso contrário → a própria `rsvp`.
- **Contagem** (`headcount(guests, basis)`): `adults`, `payingChildren` (child), `infants` e `staff` (à parte), por
  status efetivo. `confirmedAndPending` soma confirmados + pendentes; `confirmedOnly` só confirmados. Declinados nunca
  contam.
- Busca por nome, restrição, observação e nome da família. Filtros por faixa etária, status efetivo e "Sem família".
  Os números do topo funcionam como filtro.
- CSV de convidados (separador `;`, BOM, para o Excel em português).

### 7.2 Orçamentos (`shared/budgets.ts`)

- Uma **categoria** tem várias opções. Só **uma** fica `chosen` por categoria: escolher rebaixa a anterior para
  `received`. `discarded` sai das comparações e das faixas, mas fica guardado.
- **Preço por pessoa** (`computeBudget(budget, headcount)`):
  - `adultPriceFor(tiers, adults)` = preço da **maior faixa** com `fromAdults <= adults`; abaixo da primeira faixa
    usa a primeira e marca `belowTiers`.
  - `adultsTotal = adults × adultPrice`; `childrenTotal = payingChildren × childPrice` (+ `infants × childPrice`
    quando `infantFree` é falso).
  - `staffTotal = staff × (staffPrice ?? 0)`; `staffPrice` nulo com equipe → aviso "equipe a confirmar". A equipe
    não conta para `minAdults` nem para escolher a faixa.
  - `itemsTotal` = soma dos `fixedItems` com `included`.
  - `subtotal = adultsTotal + childrenTotal + staffTotal + itemsTotal` (modo `fixed`: `fixedAmount + itemsTotal`).
  - `vat = pricesIncludeVat ? 0 : subtotal × vatPercent / 100`; `total = subtotal + vat`. Arredondar só no fim,
    2 casas.
  - Avisos: `belowMinimum` (`adults < minAdults`: "abaixo do mínimo de N adultos; o preço por pessoa pode subir"),
    `belowTiers`, `staffPriceUnknown`, `expired` (passou `validUntil`).
- **Exemplo (fictício):** `Espaço A · Opção I`, faixa `[{ fromAdults: 50, adultPrice: 54 }]`, criança 18, equipe 18,
  bebê grátis, IVA 15 % não incluso, mínimo 50. Com 46 adultos, 13 crianças pagantes, 3 bebês e 2 da equipe:
  `2484 + 234 + 36 = 2754`, IVA `413,10`, **total 3167,10**, avisos `belowMinimum` e `belowTiers`.
- **Simulador:** o detalhe e a comparação aceitam outro número de adultos (e crianças); padrão = contagem atual.
  **Nunca grava nada.**
- **Pagamentos:** `amount = null` = "o que faltar" = `total − soma dos outros pagamentos`. `paid` = soma dos pagos;
  `remaining = total − paid`. Próximo vencimento = menor `dueDate` não pago.
- **Total da festa** (`partyTotals`): por categoria, o total da opção `chosen`; categoria sem escolha entra como
  **faixa** (menor..maior entre as opções não descartadas). Mostrar `chosenTotal`, `range`, `paid`, `remaining` e a
  diferença para o `plannedBudget` do evento.
- **Comparação:** até 4 opções da mesma categoria lado a lado: total, preço por adulto na faixa atual, criança,
  extras, sinal, equipe, inclui / não inclui, status, avisos. Destacar o menor total. Ações: escolher, descartar.

### 7.3 Tarefas (`shared/tasks.ts`)

- Lista ordenável, com prazo, responsável (nome de uma pessoa com aparelho aprovado), feito/não feito e ligação
  opcional a uma categoria de orçamento.
- Seções: Atrasadas (prazo passou, não feita), Esta semana, Depois, Sem prazo, Feitas (recolhidas). **[Em aberto]**
  o mockup mostra só Atrasadas / Próximas / Feitas.
- Sugestões iniciais (botão "Adicionar sugestões", só com a lista vazia): fechar o espaço, pagar o sinal, confirmar
  o número de pessoas (prazo do contrato do espaço), encomendar o bolo, enviar convites, cobrar confirmações, montar
  as mesas, pagar o restante (antes do evento, conforme o contrato).

### 7.4 Mesas

- Organização **sempre automática** (seção 20). Mesas com nome e capacidade (padrão do evento,
  `defaultTableCapacity`, a confirmar com o espaço; `tableCapacityConfirmed: false` mostra aviso).
- O convidado só grava `tableId` + `tableLocked: true` quando é **fixado** à mão; o resto é calculado no cliente.
- Ocupação conta pessoas com status efetivo conforme a base de cálculo. **Bebê com mais de 6 meses tem cadeira
  própria**: marcado `needsSeat` no convidado ("Precisa de cadeira"), ocupa lugar; sem a marca, não ocupa. Criança,
  adulto e equipe sempre ocupam. A equipe senta junta na "Mesa da equipe" (`PartyTable.forStaff`).
- Tela: seletor do layout (Lugar marcado | Lugar livre; lugar livre mostra só pessoas e cadeiras, sem mesas, sem
  lugares por mesa e sem aviso de capacidade),
  indicador "Automático", mesas com ocupação
  (`9 de 10`) e as famílias sentadas em cada uma, aviso "sem ligação" (seção 17), aviso de capacidade, lista "Sem mesa", ações fixar / soltar. Layout, lugares por mesa e "Confirmei"
  mudam o evento: só o admin altera (para `user` aparecem só para leitura; a API recusa com `event-admin-only`).
  Criar mesa e fixar / soltar continuam para todos.

### 7.5 Lixeira e desfazer

- Excluir convidado, orçamento, tarefa, mesa ou família de afinidade: soft delete (`deletedAt`) + cópia `trash:<uuid>` em `Meta` com
  `expiresAt` = agora + 7 dias (limpeza preguiçosa). Aviso "Excluído · Desfazer" por 10 s. Qualquer aparelho pode
  ver a lixeira e restaurar; só o admin esvazia. Restaurar devolve casal e filhos só se o vínculo ainda for válido;
  esvaziar mantém as lápides com menos de 7 dias (os aparelhos ainda precisam sincronizar a exclusão).
- Excluir uma família tira as ligações dela das outras famílias na mesma escrita; quem estava nela fica sem família
  (o `groupId` continua apontando para a caixa excluída, que conta como nenhuma). Restaurar desenha as ligações de novo
  (só com as famílias que ainda existem) e as pessoas voltam para ela.

---

## 8. Offline e sincronização

Detalhes do lado do app: skill `festa-sync`; do lado da API: skill `festa-api`.

- **Cópia local:** o app mantém uma cópia completa do evento (event, guests, budgets, tasks, tables, groups) no
  IndexedDB.
  Abre sempre a partir da cópia e atualiza em segundo plano; sem spinner quando já há cópia.
- **Leitura incremental:** `GET /api/sync?since=<cursor>` devolve todos os docs do evento com `updatedAt` maior que o
  cursor (por tabela, dentro da partição, com os docs excluídos — `deletedAt`) e o novo cursor (maior `updatedAt`
  devolvido, relógio do servidor). Chamado na abertura, ao voltar para o app, ao voltar a internet e a cada 30 s com
  o app visível.
- **Fila de mutações** (`core/mutation-queue.ts`): cada operação `{ opId (UUID), kind, docId, patch, baseUpdatedAt,
at }` vai para a fila **antes** da chamada à API; a tela já mostra o resultado (otimista). Replay em ordem, numa
  fila única, via `POST /api/mutations` (até 200 ops), na abertura, no `online`, no foco, depois de cada
  alteração (500 ms) e com backoff (2 s dobrando até 60 s). Upsert por id: reenviar nunca duplica; um `opId` já aplicado é
  ignorado.
- **Concorrência (servidor):** toda escrita é read-modify-write com ETag (`If-Match`) e até 3 tentativas. O cliente
  manda só os **campos alterados** (`patch`) e o `baseUpdatedAt` que tinha.
  - Mudaram **outros campos** desde `baseUpdatedAt`: o servidor junta (merge por campo) e responde 200.
  - Mudou o **mesmo campo** dos dois lados com valor diferente: 409 `conflict` com o valor do servidor. O app mostra
    o conflito ("Sua versão: Confirmado · Versão do Convidado B: Não vai") com _Manter a minha_ / _Usar a dele_.
  - Escritas de vários docs (casal, ligação entre famílias, escolher orçamento, import) usam um ETag por doc; um
    casal ou uma ligação é gravado dos dois lados ou de nenhum.
  - Uma ligação entre famílias muda por um campo especial do patch, `link: { groupId, kind | null }`, numa op só da
    família editada; o servidor grava as duas. O app mostra as duas pontas na hora (`core/group-links.ts`), e a fila
    nunca junta uma op com `link` a outra.
- **Indicador** no topo: Sincronizado / Salvando / Offline · N alterações / N conflitos / última sincronização.
- Um 401 para o envio sem apagar a fila; como o token cai, o aparelho sai da conta, e sair da conta apaga a cópia,
  a fila e os conflitos daquela pessoa (aparelho compartilhado).
- **Atualizar dados** (Mais › Este aparelho, qualquer aparelho aprovado; `core/data-refresh.ts` sobre
  `Sync.reload`): apaga a cópia local do evento e baixa tudo de novo (`GET /api/sync` sem cursor, `full: true`). Pede
  confirmação. Mantém o token e a identidade (sem nova aprovação), a fila e os conflitos. Antes envia a fila; se ainda
  sobrar alteração aguardando (offline ou falha), **não apaga nada** e diz quantas faltam. Offline o botão fica
  desabilitado com o motivo; nunca apaga offline. A cópia antiga só sai na mesma transação em que a nova entra, então
  uma falha no download deixa a cópia como estava. Mostra o andamento (enviando / baixando) e o resultado; as telas
  leem o `Store` e já mostram os dados novos.
- iPhone: o PWA instalado tem armazenamento separado do Safari. A tela de acesso orienta a instalar primeiro
  (Compartilhar → Adicionar à Tela de Início) e só então pedir acesso.

---

## 9. API (`/api`)

Mesma origem do app (API gerenciada do Static Web App), sem CORS. Token no header `x-device-token`.

| Método e rota                              | Quem                                | Descrição                                                                      |
| ------------------------------------------ | ----------------------------------- | ------------------------------------------------------------------------------ |
| `POST auth/requests`                       | público                             | Cria pedido de acesso, devolve código                                          |
| `POST auth/requests/status`                | público (com `requestSecret`)       | Status; entrega o token uma vez quando aprovado                                |
| `GET auth/bootstrap`                       | público                             | `{ open }`: se o link "Sou o administrador" aparece                            |
| `POST auth/bootstrap`                      | público (com `adminKey`), sem admin | Cria o primeiro aparelho já admin e devolve o token                            |
| `GET auth/requests`                        | admin                               | Pedidos pendentes                                                              |
| `POST auth/requests/{id}/approve`          | admin ou `x-admin-key`              | Aprova com papel                                                               |
| `POST auth/requests/{id}/reject`           | admin                               | Recusa                                                                         |
| `GET auth/devices`                         | admin                               | Aparelhos aprovados (nome, aparelho, papel, visto em)                          |
| `PATCH auth/devices/{deviceId}`            | admin                               | Muda papel                                                                     |
| `DELETE auth/devices/{deviceId}`           | admin                               | Revoga                                                                         |
| `GET auth/me`                              | todos                               | Identidade do token                                                            |
| `GET activity`                             | admin                               | Log de atividade (180 dias)                                                    |
| `GET sync?since=`                          | todos                               | Mudanças desde o cursor; sem cursor válido, tudo (`full: true`)                |
| `POST mutations`                           | todos                               | Replay da fila, em ordem; resultado por op: `applied`, `conflict` ou `refused` |
| `GET trash`                                | todos                               | Lixeira (apaga as entradas vencidas na mesma chamada)                          |
| `POST trash/{undoId}/restore`              | todos                               | Restaura (desfazer); devolve `{ target, doc }`                                 |
| `DELETE trash`                             | admin                               | Esvazia a lixeira                                                              |
| `GET export`                               | admin                               | JSON completo (formato da seção 12)                                            |
| `POST import?mode=merge\|replace&dryRun=1` | admin                               | Importa JSON validado por `shared/import.ts`; `dryRun` só conta                |

- **Toda escrita de doc passa por `POST mutations`** (`api/src/shared/sync.ts`): `{ ops }`, até 200 (mais que isso:
  400 `field-too-many`). Cada op `{ opId, target, docId, action, fields?, baseUpdatedAt? }` com `target` = `guest`,
  `budget`, `task`, `table`, `group` ou `event` (`docId` = `event`) e `action`:
  - `put`: cria pelo id do cliente com os leitores do `shared/` (campos obrigatórios, padrões); se o doc já existe,
    vale como `patch` dos campos enviados (mesmo conteúdo = nada a gravar).
  - `patch`: só os campos alterados + `baseUpdatedAt` (obrigatório). Merge por campo (seção 8): conflito só no mesmo
    campo alterado por outro aparelho depois da base, com valor diferente; nada da op é gravado. `partnerId` (null
    desfaz) passa por `setPartner` / `clearPartner` e grava os dois lados; `status: 'chosen'` passa por
    `chooseBudget` e rebaixa a anterior; `link: { groupId, kind | null }` (só em `group`, sozinho ou com outros
    campos) passa por `linkGroups` e grava as duas famílias (`group-link-invalid` para a própria família, ou uma que
    não existe). `links` nunca entra direto num patch. `groupId` de convidado precisa apontar para uma família ativa
    (`guest-group-invalid`).
  - `delete`: soft delete + lixeira; responde `{ undoId }`. Excluir um convidado limpa os vínculos dos outros. O
    evento não se exclui.
  - Ops com `target: 'event'` só valem para aparelho `admin`; de `user` respondem `refused` com `event-admin-only`
    (o app descarta a op e mostra o motivo, sem reenviar), e o resto da chamada é aplicado.
  - Op inválida responde `refused` com o código; a chamada inteira só falha por erro de armazenamento (o app reenvia, e
    os `opId` já aplicados respondem `applied` sem gravar). Uma chamada com `delete` gera linha no log.
- Import: arquivo com problemas = 400 `import-invalid` com `{ issues, warnings, summary: null }` no corpo; `replace`
  com arquivo vazio = 400 `import-replace-empty`. Resposta `{ dryRun, mode, summary, warnings, changes: { created,
updated, unchanged, deleted }, event }`. 5 imports por hora (simulações: 30).
- Erros: `{ error, code, params? }` com `code` de `api/src/shared/errors.ts` (`API_ERRORS`, texto em inglês); o app
  traduz o código para pt/en em `core/api-error.i18n.ts`. Handlers usam `fail(status, code)`, nunca uma mensagem
  literal.
- Toda rota nova: classificada no guard, validação em `shared/`, função em `lib/tables.ts`, códigos de erro com
  tradução, método no `ApiClient`, linha nesta tabela e spec.

---

## 10. UI

Detalhes, tokens e telas: **`docs/ui.md`**. Referência visual: os mockups das telas (mobile 390 px e desktop
1440 px). **[Em aberto]** os mockups originais têm nomes reais; só entram no repositório como `docs/mockups.html`
depois de anonimizados.

- **Mobile first, iPhone 16 Pro** (402 × 874 pt): barra de abas embaixo com safe area, alvos de toque ≥ 44 px, sem
  zoom em inputs (fonte ≥ 16 px), `viewport-fit=cover`. Abas: **Convidados · Orçamentos · Tarefas · Mesas · Mais**
  (Mais = Admin, Configurações, Backup).
- **Desktop ≥ 1024 px:** barra lateral à esquerda; listas viram tabelas largas; o detalhe abre ao lado da lista.
- **Cor só para status:** verde confirmado/escolhido/pago, âmbar pendente/aviso, vermelho não vai/conflito/atrasado.
  O resto neutro. Tokens em `src/styles.css`, sem hex em componentes.
- **Idioma e tema seguem sempre o aparelho:** pt-BR para qualquer idioma `pt*`, inglês para o resto; claro/escuro por
  `prefers-color-scheme`. Sem seletor no app. Todo texto visível tem pt e en.
- Nome do app: **"Festa de 1 ano"** (en: "1st birthday"); `short_name` **"Festa"**. Ícone simples com "1" (192, 512,
  maskable, apple-touch).
- Frases curtas, botões com verbo ("Aprovar", "Escolher", "Pedir acesso").

### Telas

1. **Acesso:** nome, aparelho, "Pedir acesso" → código `XXXX-XXXX` grande + "Aguardando aprovação" (muda sozinho) +
   "Cancelar pedido". Link "Sou o administrador" enquanto não houver admin. Aviso para instalar no iPhone antes.
2. **Convidados:** totais clicáveis (convidados, adultos, crianças, confirmados, pendentes, não vão; equipe à parte),
   nota de bebês e crianças pagantes, busca, filtros (faixa, "Sem família"), lista agrupando casal + filhos numa
   "família" visual, com a família de afinidade de cada um; cada linha com status; link "Afinidade". Detalhe: faixa
   etária, casal, pais, família de afinidade (e as famílias ligadas a ela), mesa, telefone, restrição, observações,
   Confirmar / Não vai.
   - **Afinidade** (`/convidados/afinidade`): desenho com as famílias em caixas, as pessoas dentro e as ligações
     (grossa = família, contínua = amigos, tracejada = conhecidos, com legenda em palavras; a família dos donos marcada "liga a todos").
     As caixas se organizam sozinhas (ninguém posiciona): famílias ligadas ficam perto, nenhuma caixa cobre outra, e
     o desenho mantém a largura da tela e cresce para baixo conforme entram famílias. Puxar uma linha de uma caixa
     até outra (dedo ou mouse) pergunta ali mesmo "família, amigos ou conhecidos" (ou desliga, se já ligadas). Criar,
     renomear e excluir família; adicionar pessoa (vem com o casal e os filhos) e tirar; "Ligar a…" no painel faz o
     mesmo que puxar; mudar o tipo ou desligar. Uma vista em lista faz o mesmo pelo teclado e leitor de tela.
3. **Orçamentos:** card do total da festa (escolhidos + faixa das categorias sem escolha, pago, falta pagar, teto),
   grupos por categoria com as opções (fornecedor, título, status, total atual, avisos), "+ Novo", "Comparar".
4. **Detalhe do orçamento:** cálculo com a lista atual (linha por linha), simulador, faixas editáveis, extras com
   liga/desliga, pagamentos (marcar pago), contato, inclui / não inclui, notas, escolher / descartar.
5. **Comparar:** tabela lado a lado (seção 7.2), simulador no topo.
6. **Tarefas:** progresso, seções por prazo, adicionar rápido, responsável e prazo.
7. **Mesas:** layout, "Automático", mesas com ocupação e as famílias de cada uma, aviso "sem ligação", "Sem mesa",
   fixar / soltar, resumo "o que mudou".
8. **Admin:** pedidos pendentes (aprovar / recusar, papel), aparelhos (revogar, papel), log de atividade, lixeira,
   Exportar, Importar, CSV.
9. **Importar:** escolher arquivo, resumo do que entra (novos / atualizados por tipo), avisos "a conferir", modo
   Juntar / Substituir, confirmar.
10. **Configurações** (só admin; a API recusa a mudança do evento vinda de `user` com `event-admin-only`): dados do
    evento (nome, data, teto, base da contagem, mesas). Sem tema nem idioma (seguem o aparelho). "Atualizar dados"
    fica em Mais › Este aparelho, para todo aparelho aprovado (seção 8).

---

## 11. PWA e hospedagem

- `manifest.webmanifest`: `name`, `short_name`, `start_url: "/"`, `display: "standalone"`, `theme_color` /
  `background_color` dos tokens, ícones.
- `ngsw-config.json`: app shell em `prefetch`; **não** cachear `/api` no service worker (o cache de dados é o
  IndexedDB do app).
- `public/staticwebapp.config.json`: `platform.apiRuntime: node:22`; `navigationFallback` para `/index.html` exceto
  `/api/*` e arquivos estáticos; `Cache-Control: no-cache` em `index.html`, `ngsw.json`, `ngsw-worker.js`; mime de
  `.webmanifest`; CSP `script-src 'self'` e cabeçalhos de segurança (`nosniff`, `no-referrer`, HSTS,
  `Permissions-Policy`, `frame-ancestors 'none'`).
- `angular.json`: manter `optimization.styles.inlineCritical: false` (o carregador de CSS crítico é um script inline
  que a CSP bloqueia).
- Fontes Inter e Space Grotesk auto-hospedadas (`@fontsource`): funcionam offline e respeitam a CSP.

---

## 12. Import, export e backup

Formato único para importar e exportar:

```json
{
  "app": "birthday-planner",
  "schemaVersion": 1,
  "exportedAt": "2026-12-01T10:00:00.000Z",
  "event": { "id": "party-1", "name": "Festa de 1 ano", "date": null, "headcountBasis": "confirmedAndPending" },
  "guests": [
    {
      "id": "g01",
      "order": 1,
      "name": "Convidado A",
      "ageGroup": "adult",
      "rsvp": "confirmed",
      "partnerId": "g02",
      "groupId": "f1"
    },
    {
      "id": "g02",
      "order": 2,
      "name": "Convidado B",
      "ageGroup": "adult",
      "rsvp": "pending",
      "partnerId": "g01",
      "groupId": "f1"
    },
    {
      "id": "g03",
      "order": 3,
      "name": "Criança C",
      "ageGroup": "child",
      "rsvp": "pending",
      "parentIds": ["g01", "g02"],
      "groupId": "f1"
    }
  ],
  "budgets": [],
  "tasks": [],
  "tables": [],
  "groups": [
    { "id": "f1", "order": 1, "name": "Família A", "links": [{ "groupId": "f2", "kind": "friends" }] },
    { "id": "f2", "order": 2, "name": "Família B", "links": [{ "groupId": "f1", "kind": "friends" }] }
  ]
}
```

- Os docs seguem `api/src/shared/models.ts`, sem `eventId`, `updatedAt`, `updatedBy` (o servidor preenche).
  `affinityLevels` ausente = `[]` (os antigos níveis e `PartyTable.affinityLevel` continuam lidos e exportados, mas não
  são usados). `groups` é opcional (arquivos antigos não têm); cada ligação aponta para outra família do arquivo, que
  mostra a mesma ligação de volta com o mesmo tipo (senão `import-group-link-invalid` /
  `import-group-link-not-mutual`); um `groupId` que não está no arquivo é ignorado com aviso (`import-group-ignored`).
  `schemaVersion` continua 1. Receita para gerar o arquivo a partir de uma proposta `.md` ou de uma lista de
  convidados: skill `festa-json`.
- **Import** (Admin): validar com `shared/import.ts` (`app`, `schemaVersion`, ids únicos e válidos, `partnerId`
  simétrico e existente, `parentIds` apontando para outros adultos do arquivo (nem o par, nem um
  filho; em `staff` são ignorados com aviso), enums válidos, faixas
  ordenadas, valores ≥ 0). Mostrar um resumo antes ("62 convidados, 2 orçamentos", avisos "a conferir") e pedir
  confirmação na própria tela. `merge` faz upsert por id; `replace` manda o que existe para a lixeira e grava o
  arquivo.
- Ids do arquivo podem não ser UUID (`g01`, `b-venue-a-1`): qualquer string de 1 a 64 `[A-Za-z0-9_-]`.
- **Export** (Admin): mesmo formato. No iPhone, folha de compartilhamento (`navigator.share` com arquivo); senão,
  download.
- **Sem anexos de PDF:** sem Blob Storage, upload ou URL SAS. O conteúdo de uma proposta entra por um `.md` que o
  usuário fornece e que vira o JSON de importação. O app não guarda o `.md` nem o PDF, só os dados importados.
- **Dados iniciais:** importar `party-import.json` depois do primeiro acesso de admin. Esse arquivo tem nomes reais:
  **nunca commitar**. `.gitignore` já tem `*-import.json` e `party-*.json`.

---

## 13. Deploy e configuração

Passo a passo e comandos: `docs/local-and-deploy.md` e skill `deploy`.

1. **Recursos** (uma vez, com o OK do dono): resource group, storage account LRS e Static Web App Free em
   `westeurope` (nomes na seção 3). Tabelas criadas pela API no primeiro uso.
2. **App settings** do Static Web App: `STORAGE_CONNECTION_STRING`, `EVENT_ID=party-1`, `AUTH_ADMIN_KEY` (≥ 32
   caracteres, mostrado uma vez ao dono e guardado no gerenciador de senhas).
3. **GitHub:** secret `AZURE_STATIC_WEB_APPS_API_TOKEN`. Um workflow, `.github/workflows/azure-static-web-apps.yml`:
   `check` (lint, Prettier, testes e build do app e da API) em PRs e pushes; `deploy` depois do `check`, em push para
   `main` ou execução manual em `main`. **Sem ambientes de preview** (usariam as mesmas tabelas e settings de
   produção).
4. **Primeiro acesso:** instalar o PWA no iPhone → "Sou o administrador" com a `AUTH_ADMIN_KEY` → importar os dados
   iniciais no Admin → aprovar os outros aparelhos pelo app.

---

## 14. Testes

Vitest nos dois lados; specs em `tests/` (app) e `api/tests/` (API), nunca ao lado do código.

- **shared:** `effectiveRsvp` (todas as combinações da seção 7.1), `headcount` por base, `adultPriceFor` (abaixo,
  dentro e acima das faixas), `computeBudget` (IVA incluso / não incluso, extras, modo fixo, `infantFree`, equipe),
  `partyTotals` (escolhido + faixa), pagamento "o que faltar", seções de tarefas, `autoSeat` (seção 20), validação de
  import.
- **API** (fake de `@azure/data-tables` e de `@azure/functions` em `api/tests/support/`): toda função classificada no
  guard, 401 / 403 por nível de acesso, pedido → aprovação → token entregue uma vez → revogação → 401, expiração,
  rate limit, bootstrap só sem admin, merge por campo (200) e mesmo campo (409), retry de ETag, escolher orçamento
  rebaixa o anterior, casal simétrico, soft delete + restore, import merge/replace, limpeza preguiçosa.
- **App** (jsdom, `fake-indexeddb`): um spec por service / componente / página; textos em pt e en; fila, replay,
  conflitos, 401 mantém a fila.
- **e2e** (Playwright): pedir e aprovar acesso; confirmar um convidado e ver a criança mudar; offline → fila →
  sincronizar; conflito entre dois contextos; orçamento com faixas e o total seguindo o simulador. **[Em aberto]**
  rodar contra Azurite + `func` ou contra um host de desenvolvimento sobre os fakes.

---

## 15. Ordem de implementação

1. Esqueleto (Angular na raiz, `api/`, lint, Prettier, aliases, CI, deploy), `CLAUDE.md` e `docs/`. Feito.
2. `shared/`: models, auth, errors (feito); guests, budgets, tables, tasks, import + testes.
3. API: tables, auth (pedido / aprovação / bootstrap), guard, activity, sync, CRUD de guests + testes.
4. App: shell, i18n e tema do aparelho (feito), tela de acesso, identidade, cópia IndexedDB, fila, indicador.
5. Convidados completo + Admin (aparelhos, pedidos) + import/export.
6. Orçamentos (cálculo, simulador, comparação, pagamentos).
7. Tarefas e Mesas.
8. Lixeira / desfazer, log de atividade, polimento mobile/desktop, e2e.

---

## 16. Decisões tomadas e pontos em aberto

Decidido:

- Um Static Web App Free (`westeurope`) com a API gerenciada em `api/`; Azure Table Storage LRS em vez de Cosmos DB;
  um único workflow, só produção, sem previews.
- Aparelho pede e admin aprova; token aleatório opaco (não JWT) em `x-device-token`, só o hash no servidor, não
  expira, revogável; guard deny-by-default.
- Offline com cópia IndexedDB, fila de mutações e merge por campo.
- Idioma (pt/en) e tema sempre do aparelho, sem seletor; inglês completo desde a v1.
- Domínio padrão `*.azurestaticapps.net` (grátis, HTTPS automático); domínio próprio pode vir depois sem mudar código.
- Sem anexos de PDF; propostas entram como JSON gerado a partir de `.md`.
- Dados iniciais por arquivo de import fora do repositório.

**[Em aberto]** (perguntar antes de implementar a parte afetada):

1. **Capacidade por mesa** (10 a confirmar com o espaço, `tableCapacityConfirmed`). Decidido: bebê com mais de 6
   meses tem cadeira própria (`needsSeat`); lugar marcado ou livre é uma configuração do espaço (`tableLayout`).
2. **Seções de tarefas:** cinco seções (7.3) ou as três do mockup (Atrasadas / Próximas / Feitas). A spec vale até
   decisão em contrário.
3. **Preços abaixo do mínimo de adultos** nas propostas recebidas são exemplos até o espaço confirmar.
4. **Mockups no repositório:** só como `docs/mockups.html` anonimizado (hoje fora do repositório).
5. **Ambiente do e2e:** Azurite + `func` ou host de desenvolvimento sobre os fakes (seção 14).
6. **Rate limit em memória** é por instância da API gerenciada; aceitar ou pedir outra solução antes de qualquer
   recurso novo.

---

## 17. Afinidade

Afinidade é por **famílias** (`AffinityGroup`, `shared/groups.ts`): caixas com pessoas dentro, ligadas por linhas.
Os antigos níveis (`affinityLevels`, `PartyTable.affinityLevel`, `EventDoc.affinityLabels`) saíram da tela
(formulário, filtros, chips, busca, CSV e Mesas): continuam lidos, guardados e no import/export, sem efeito.

- **Família (caixa):** nome, ordem, posição no desenho. Uma pessoa está em **no máximo uma** família
  (`Guest.groupId`). A **unidade familiar** (casal + filhos, e o filho adulto com os pais, como nas mesas, seção 20)
  divide a caixa: colocar ou tirar alguém leva a unidade inteira, e formar um casal ou ligar pais alinha a caixa dos
  outros com a da pessoa editada. A equipe (`staff`) também pode estar numa família, uma pessoa por vez.
- **Ligação** entre duas famílias, de três tipos: **família** (`family`, parentes em outra caixa, a mais forte),
  **amigos** (`friends`, forte) e **conhecidos** (`acquaintances`, mais fraca). Simétrica, no máximo uma por par,
  gravada nos dois lados pelo servidor (seções 8 e 9). Na tela, linha grossa = família, contínua = amigos, tracejada =
  conhecidos, sempre com legenda em palavras.
- **Proximidade** entre duas famílias (`affinityGraph`): mesma família > família > amigos > conhecidos > nenhuma. Quem não
  tem família não tem proximidade com ninguém.
- **Família dos donos desde o começo:** quando alguém é marcado como dono e nenhum dono está numa família, o app cria
  a família "Donos da festa" (id fixo `hosts`, então dois aparelhos escrevem a mesma) e coloca os donos (com a unidade
  deles) nela. Ela aparece **em verde** no desenho e na lista, e **não pode ser excluída**; dá para renomear e colocar
  mais gente nela (quem está nela senta com os donos).
- **Donos da festa** (`host: true`): a família com um dono **liga a todas** como amigos, sem precisar de linhas (o
  desenho marca "liga a todos"). Eles e a família deles (par e filhos) têm **mesa fixa**: a "Mesa dos donos"
  (`PartyTable.forHosts`), montada antes de todas. **Os donos nunca ficam sozinhos:** os lugares que sobram vão
  primeiro para quem está na família (caixa) dos donos, depois para famílias inteiras (todas as pessoas da caixa de
  uma vez, nunca dividida; a mais ligada primeiro, depois a maior) e por fim para quem não tem ligação. A família dos
  donos não aparece em "Sem família".
- **Convidados:** coluna e pílula com a família de cada um, filtro "Sem família", busca pelo nome da família, link
  para **Afinidade** (`/convidados/afinidade`). No formulário: "Família (afinidade)" com as famílias que existem e
  "Sem família", e abaixo as famílias ligadas a ela (com o tipo).
- **Afinidade** (tela): desenho (SVG) com as caixas, as pessoas e as linhas, organizado automaticamente (ligadas
  perto, sem sobreposição, cresce para baixo); puxar uma linha de uma caixa a outra pergunta "família, amigos ou conhecidos";
  criar, renomear e excluir família; adicionar alguém sem família (vem a unidade) ou tirar uma unidade; "Ligar a…" e
  depois um toque em outra caixa faz o mesmo; mudar o tipo ou desligar. A vista em **lista** mostra e edita o mesmo
  sem puxar linhas (teclado e leitor de tela).
- **Mesas:** cada mesa lista as famílias sentadas nela; quem não tem família nem ligação com mais ninguém da mesa
  recebe "sem ligação" (aviso, não erro). Sem seletor de nível ao criar mesa.
- Importação: `groups` (opcional) e `Guest.groupId` (seção 12).

---

## 18. Tailwind: tokens e convenções

Todo o estilo usa utilitários Tailwind v4 (sem CSS por componente). Os tokens ficam em `src/styles.css`: variáveis
em `:root` (claro) redefinidas em `@media (prefers-color-scheme: dark)`, expostas por `@theme inline` como cores
(`canvas`, `surface`, `ink`, `muted`, `line`, `line-strong`, `accent`, `on-accent`, `ok`, `warn`, `bad`, `info`, cada
status com `-bg`, `neutral-pill`) e fontes (`font-sans` Inter, `font-display` Space Grotesk).

- Utilitários prontos: `pill`, `pill-ok`, `pill-warn`, `pill-bad`, `pill-info`, `pill-neutral`, `card`.
- Mobile first: uma coluna com barra de abas inferior; `lg:` troca para barra lateral + tabela larga + painel de
  detalhe.
- Alvos de toque mínimos de 44 px (`min-h-11`), `env(safe-area-inset-*)` no iPhone.
- Nunca hex nem `style` inline em componente. Detalhes em `docs/ui.md`.

---

## 19. Ambientes e região

- **Apenas produção.** Um Static Web App, uma storage account. Sem `dev` / `staging` / previews. Testes locais usam
  Azurite (`api`: `npm run azurite`) e os fakes dos testes.
- **Região:** `westeurope` (Europa, perto de quem usa o app).

---

## 20. Algoritmo automático de mesas

Função pura em `shared/seating.ts` (`autoSeat(guests, groups, tables, settings, previous?)`), sem efeito colateral,
com testes. Pessoas fixadas à mão (`tableLocked`) não são movidas.

**Unidades:** o algoritmo coloca **grupos**, não pessoas soltas: casal + filhos que vão ficam juntos. Um adulto com
pais na lista entra na família do primeiro deles (pela ordem da lista) levando o par e os próprios filhos, em cadeia
(avós → filho adulto → neto); dados com ciclo de pais não travam: quem está no ciclo fica com a própria família. Quem
não vai (`declined` efetivo, incluindo criança sem pai ou mãe indo) fica de fora. Cada pessoa da equipe é uma
unidade sozinha. Lugares = adultos + crianças + bebês com cadeira própria (`needsSeat`, mais de 6 meses). A família
de afinidade da unidade é a do primeiro membro (a unidade divide a caixa, seção 17).

**Uma caixa nunca se separa:** enquanto todas as unidades de uma caixa (os fixados à parte) cabem numa mesa
(`defaultTableCapacity`), elas viram **uma unidade só** e sentam juntas. Só uma caixa maior que uma mesa se divide,
por unidades (casal + filhos nunca se separam). Exceção: no limite de `maxTables`, se nenhuma mesa recebe a caixa
inteira, as unidades dela sentam separadas em vez de ficarem sem mesa. A caixa dos donos segue o passo 0. Uma caixa
com várias unidades conta como "com ligação" (a mesma família), mesmo sem linha para outra caixa.

**Afinidade é uma pontuação, não um clique rígido.** A pontuação de uma unidade numa mesa conta as **famílias
distintas** já sentadas ali: quantas são a **mesma** família, quantas são **amigas**, quantas são **conhecidas**, e
compara nessa ordem (lexicográfica): uma da mesma família vence qualquer número de amigas, uma amiga vence qualquer
número de conhecidas. Uma unidade "tem ligação" quando alguma outra família que vai (fixados incluídos, os donos não)
é a mesma, amiga ou conhecida da dela.

**Passos:**

0. **Donos da festa primeiro:** o grupo com um dono (`host`) vai para a mesa marcada `forHosts` (uma guardada, senão
   uma aberta, "Mesa dos donos"). Depois a mesa dos donos é completada: quem está na caixa dos donos; famílias
   inteiras que cabem por completo (a com mais ligações a outras famílias primeiro, depois a maior, depois a ordem da
   lista); unidades sem ligação (a maior primeiro). Quem senta ali sai dos passos seguintes, e a mesa também.
1. Base de cálculo: a mesma do custo (`headcountBasis`).
2. **Por afinidade** (unidades com ligação, inclusive da equipe que está numa família): quem tem um parente fixado
   senta primeiro na mesa dele, se a unidade inteira couber. Depois, repetidamente, o par unidade-mesa com a **maior
   pontuação positiva** em que a unidade inteira cabe é sentado; empate: a mesa anterior da unidade, depois a ordem
   de semente. Quando nenhuma unidade esperando pontua em nenhuma mesa, a próxima pela **ordem de semente** vai para
   uma mesa sem ninguém próximo. **Sem mesa para dois:** enquanto todos que faltam sentar (as unidades esperando e,
   fora de `group-only`, as sem ligação) couberem nos lugares livres das mesas abertas, ela completa a mesa aberta
   com menos lugares sobrando onde cabe. Senão abre mesa: a mesa anterior dela se ainda estiver vazia, senão uma
   mesa guardada vazia, senão uma nova; no limite de `maxTables` completa a mesa com menos lugares sobrando onde
   cabe, senão vai para "Sem mesa" com aviso.
   - **Ordem de semente:** a família (caixa) com mais lugares primeiro (enche uma mesa própria), depois a menos
     ligada, depois a unidade maior, depois a ordem da lista.
3. **Melhoria:** cada unidade muda para outra mesa com lugar onde a pontuação é **estritamente maior** (ou igual, se
   for a mesa anterior dela), até nada mudar (no máximo 5 rodadas). Assim, quem só conhece uma pessoa numa mesa senta
   ali só se nenhuma outra mesa for mais próxima.
4. **Sem ligação com ninguém = coringa** (`wildcardMode`), grupos maiores primeiro:
   - `fill-then-group` (padrão): primeiro completam as mesas já ocupadas, começando pela que tem **menos lugares
     faltando**, só onde o grupo inteiro cabe; o que sobrar forma mesas próprias.
   - `group-only`: só monta mesas próprias.
   - `fill-only`: só completa mesas; o que sobrar vai para "Sem mesa".
5. **Equipe sem família junta, por último:** quem é `staff`, vai e não está numa família senta na mesa marcada
   `forStaff` ("Mesa da equipe", uma guardada, senão uma aberta); se não couber, abre outra mesa da equipe. Nenhum
   convidado senta nela automaticamente. Por último porque, com `maxTables`, os convidados têm prioridade. Quem da
   equipe está numa família senta pela afinidade (passo 2), como qualquer convidado.
6. **Ajuste final, olhando a festa inteira:** os passos acima vão família por família, e uma escolha cedo pode deixar
   alguém sem ninguém próximo depois. Enquanto uma troca melhora o resultado, a melhor é feita: uma família (ou todas
   as famílias de uma mesma caixa sentadas juntas) muda para outra mesa de convidados já ocupada onde cabe, duas
   trocam de mesa quando cada uma cabe no lugar da outra, ou uma mesa inteira se esvazia (cada família dela, a maior
   primeiro, vai para o lugar livre onde fica melhor). Nenhuma mesa nova abre; uma mesa aberta que esvazia some.
   Mesas dos donos e da equipe, fixados e quem tem parente fixado não mudam; em `group-only` quem não tem ligação
   também não; uma caixa que cabe numa mesa muda sempre inteira. **Melhor** é, nesta ordem de peso: **menos mesas** (duas mesas
   pela metade viram uma, mesmo com famílias que não se conhecem); uma caixa maior que uma mesa no menor número de
   mesas (dividir custa mais que deixar uma pessoa sem ligação); menos pessoas "sem ligação"; sem mesa para dois (pior que uma pessoa sem ligação, melhor que
   duas) e muito menos mesa para um; mais linhas entre as caixas de cada mesa (amigas valem mais que conhecidas);
   empate: quem fica na mesa anterior, depois a troca que muda menos pessoas.
7. Resultado: cada mesa com ocupação, as famílias sentadas nela (`boxIds`), quem está "sem ligação" ali
   (`unlinkedIds`: sem família nem ligação com nenhuma outra família da mesa; uma família sozinha na mesa nunca é
   marcada; mesas dos donos e da equipe não são avaliadas), avisos (passou da capacidade só por fixação manual, grupo
   maior que a mesa), lista "Sem mesa" e "o que mudou" (quem trocou de mesa).

**Exemplos** (mesas de 10):

- A Família A (amiga da B) e a Família B (amiga da A e conhecida da C), cada uma com 4 lugares, e a Família C com 2:
  A abre a mesa 1, B senta com A (amigas), C senta na mesma mesa (conhecida da B): 10 de 10.
- Uma unidade amiga de uma família da mesa 1 e só conhecida de duas da mesa 2 vai para a mesa 1 (uma amiga vence
  qualquer número de conhecidas).
- Uma unidade da Família A vai para a mesa onde já está a Família A, mesmo que outra mesa tenha várias amigas.
- Convidado G sem família: no padrão completa a mesa com menos lugares sobrando; em `group-only` abre uma mesa
  própria.
- Mesas de 3. A amiga de D, B conhecida de C, C (2 pessoas) amiga de D: família por família, D senta com C e sobram A
  e B, que não se conhecem, juntos. O ajuste final troca B e D: C com B, A com D, ninguém sem ligação.

**Determinismo:** mesma entrada, mesma saída (desempate por `order` do convidado, depois id, depois a alocação
anterior). Sem aleatoriedade. Mesas abertas pelo algoritmo têm id `auto-guests-N`, `auto-none-N`, `auto-hosts-N` ou
`auto-staff-N`.

**Testes obrigatórios:** os exemplos acima; mesma família vence amigas, amiga vence conhecidas; casal que não cabe
junto vai para a mesa seguinte; criança vai com os pais; filha adulta senta com os pais e leva o par; criança sem pai
nem mãe indo não é alocada; donos (e a família dos donos) na mesa dos donos; equipe numa família senta por afinidade,
equipe sem família junta na mesa da equipe; sem ligação preenche sobras nos três modos; fixado não se move e puxa a
família; `maxTables`; capacidade padrão vs. por mesa; `unlinkedIds` e `boxIds`; estabilidade; mesma entrada →
mesma saída; uma caixa que cabe numa mesa nunca se divide (e no limite de `maxTables` se divide em vez de ficar
sem mesa); o ajuste final troca famílias para ninguém ficar sem ligação, não deixa mesa para dois quando dá para
evitar e não lista mesa aberta que esvaziou.

### 20.1 Layout do espaço: lugar marcado ou lugar livre

`tableLayout`: `'separate' | 'rows'` (padrão `separate`), uma configuração do espaço. Na tela: "Lugar marcado" e
"Lugar livre" (o valor `rows` ficou pelo histórico dos dados).

- **`separate`:** vale tudo acima, incluindo coringa e mesas próprias de quem não tem ligação.
- **`rows`** (lugar livre): **não há lugar marcado**, cada um senta onde quiser. Ou tem lugar marcado
  (`separate`) ou não tem nada: o algoritmo não aloca ninguém (nem donos, nem fixados), não há "Sem mesa" nem
  avisos. A tela só mostra quantas pessoas vão e quantas cadeiras precisam (bebê só com `needsSeat`; a equipe conta).
- `wildcardMode`, Mesa dos donos, Mesa da equipe, fixação e lugares por mesa só se aplicam a
  `separate`.

### 20.2 Organização sempre automática

- **Não há botão** "Organizar mesas". A organização é derivada e recalculada no cliente sempre que algo muda (RSVP,
  casal / filhos, famílias e ligações, faixa etária, capacidade, `tableLayout`, `wildcardMode`, base de cálculo).
- Só se grava `tableId` + `tableLocked: true` quando alguém **fixa** uma pessoa (arrastar ou escolher). "Soltar" volta
  para o automático.
- Mudanças movem as pessoas sem perguntar, mas a tela mostra um resumo "o que mudou" por 1 dia.
- Estabilidade: preferir manter a pessoa na mesma mesa se ainda for válida (desempate pela alocação anterior).
