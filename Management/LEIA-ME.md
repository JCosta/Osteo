# Gestão — Pacientes, Vouchers e Assimetrias Cranianas

Área reservada em `https://osteojoana.bistrobit.fyi/Management/`, com um único login (email + palavra-passe) guardado no Supabase.

```
Management/
├── index.html                 Painel + login
├── shared/config.js           URL e chave pública do Supabase, nome da clínica
├── shared/auth.js             Sessão comum (todas as páginas exigem login de administradora)
├── shared/theme.css           Tema (cores e tipo de letra Plus Jakarta Sans) — carregado por último em todas as páginas
├── shared/brand.js            Barra de topo (logótipo, Feedback, Sair) e menu lateral recolhível com todas as áreas
├── shared/monitor.js          Monitorização de erros (Sentry), opcional e desligada por omissão
├── shared/passa.js            Acesso às Notas Clínicas (osteo_referrals) e às partilhas de fichas
├── shared/feedback.js         Botão 💬 Feedback na barra de topo (envia para a página Feedback/)
├── shared/tasks.js / .css     Lembretes da página inicial (tarefas com datas e notas, recolhíveis)
├── shared/templates.js        Botão "📋 Modelos" (textos reutilizáveis) por cima dos campos de texto
├── shared/offline.js          Cópia local + fila de envio (gravar com Wi-Fi instável ou sem rede)
├── sw.js                      Service worker: as páginas da gestão abrem sem rede
├── Pacientes/
│   ├── index.html             Lista de pacientes (todos os perfis), filtros, revisões a marcar
│   ├── resumo.html            Página pública do resumo da consulta para os pais (link com token)
│   ├── ficha.html / ficha.js  Ficha clínica: resumo, dados, anamnese, diário, avaliação, assimetria, fotos, consentimentos
│   ├── forms.js               Perfis e perguntas da anamnese / avaliação (acrescentar campos aqui, sem migrações)
│   └── data.js, common.js     Acesso ao Supabase e compressão de fotos no browser
├── Vouchers/
│   ├── index.html             Gestão de vales (registo, agendamentos, configurações)
│   └── generator.html         Gerador de vales
├── Assimetrias/               Assimetrias Cranianas — evolução craniana (ver Assimetrias/LEIA-ME.md)
├── Plagiocefalias/            só redirecionamentos (links antigos já enviados aos pais)
├── Definicoes/               Perfil profissional (cédula), contactos profissionais e modelos de texto
├── Auditoria/                Registo de tudo o que é criado, alterado ou apagado
├── Utilizadores/             Só a administradora: pessoas, perfis e matriz de acessos (leitura/escrita por módulo)
├── NotasClinicas/            Notas Clínicas: notas sobre pacientes entre a equipa (encaminhamento clínico / recado para a receção)
├── PassaPalavra/             só redirecionamento (nome antigo das Notas Clínicas)
├── Feedback/                 Erros, melhorias e dúvidas da homologação (cada pessoa vê os seus; a equipa técnica trata todos)
└── supabase/
    ├── schema.sql             Tabelas, regras de acesso (RLS), configuração inicial
    ├── functions/osteo-publish-voucher/index.ts   Publica o HTML do vale no GitHub Pages
    └── functions/osteo-users/index.ts             Cria contas, repõe palavras-passe e apaga contas (só administradora)
```

Os vales publicados continuam em `Vouchers/{clínica}/generated/`, com os mesmos endereços de sempre. Os endereços antigos (`/Vouchers/management.html`, `/Vouchers/generator.html` e as cópias em `reikizen/`) redirecionam para as páginas novas.

## Onde ficam os dados

| O quê | Antes | Agora |
|---|---|---|
| Login | Token do GitHub colado no browser | Email + palavra-passe (Supabase Auth) |
| Configuração (serviços, clínicas, terapeutas, validades) | `Vouchers/data/config.json` (público) | Tabela `osteo_config`, chave `vouchers` |
| Registo de vales | `registry.json` no GitHub | Tabela `osteo_vouchers` |
| Ficheiro HTML do vale | Publicado pelo browser com o token | Publicado pela Edge Function `osteo-publish-voucher` (o token fica só no Supabase) |
| Pacientes (ficha) | Google Docs por paciente | `plg_patients` + `osteo_anamnesis`, `osteo_sessions`, `osteo_assessments`, `osteo_consents`, `osteo_photos`, `osteo_templates` |
| Assimetrias Cranianas | — | Tabelas `plg_*` + bucket privado `plg-photos` (fotos das medições e da ficha) |

## Num projeto Supabase já existente

O plano gratuito do Supabase só permite 2 projetos ativos, por isso este sistema foi pensado para **partilhar um projeto que já tenhas**:

- Todas as tabelas, funções e o bucket têm prefixo próprio (`osteo_*`, `plg_*`, `plg-photos`, `osteo-publish-voucher`), por isso não colidem com as tabelas da outra aplicação.
- Os utilizadores (Authentication) são partilhados entre as aplicações do projeto, mas só quem estiver em `osteo_admins` tem acesso a estes dados. Uma conta da outra aplicação não vê nada daqui, e vice-versa, desde que essa aplicação também tenha as suas próprias regras de acesso.
- Se a outra aplicação precisar de registos públicos ligados, podes deixá-los ligados: quem se registar não tem acesso a nada daqui.

## Ativar

1. **Esquema**: no projeto Supabase que vais usar, abre o *SQL Editor* e corre `supabase/schema.sql`. Já traz a configuração atual dos vales e não toca em tabelas de outras aplicações.
2. **Vale já emitido**: corre também o ficheiro `importar-vale-JT-502787.sql`, que te foi enviado à parte e não está no repositório por ter nomes de clientes.
3. **Utilizadora**: em *Authentication → Users → Add user*, cria o teu email e palavra-passe (ou usa uma conta que já exista no projeto). Se a outra aplicação não precisar de registos públicos, desliga "Allow new users to sign up" em *Sign In / Providers*.
4. **Administradora**:
   ```sql
   insert into public.osteo_admins (user_id)
   select id from auth.users where email = 'o-teu-email@exemplo.pt';
   ```
5. **Edge Function**: em *Edge Functions → Deploy a new function → Via Editor*, dá-lhe o nome `osteo-publish-voucher`, cola o conteúdo de `supabase/functions/osteo-publish-voucher/index.ts` e faz *Deploy* (deixa "Verify JWT" ligado).
6. **Token do GitHub (só no servidor)**: cria em github.com/settings/tokens um token *fine-grained* apenas para o repositório `JCosta/Osteo`, com a permissão *Contents: Read and write*. Em *Edge Functions → Secrets*, adiciona `GITHUB_TOKEN` com esse valor.
7. **Site**: em *Project Settings → API*, copia o **Project URL** e a **anon public key** para `shared/config.js` e faz commit.
8. **Limpeza**: revoga o token antigo que usavas no browser. As páginas novas já o apagam do armazenamento local do browser.

**Pacientes (ficha clínica)**: um registo para todos os pacientes — bebés, crianças, adolescentes, grávidas/pós-parto e adultos. O perfil é sugerido pela data de nascimento e define as perguntas da anamnese e da avaliação. A ficha tem: resumo com linha do tempo; dados e anamnese por perfil (o que não muda de consulta para consulta); diário clínico por sessão, com o motivo e encaminhamento de cada consulta (motivo, desde quando, encaminhado por, desenvolvimento motor observado, expectativas) e as notas da sessão (subjetivo, objetivo, tratamento, resposta, plano); avaliações ao longo do tempo com gráfico (rotação cervical, tummy time, dor 0–10…); próxima revisão com lembrete automático no painel; consentimentos RGPD com histórico e revogação; fotos comprimidas e comparação lado a lado. A "Assimetria craniana" é uma parte da ficha, ativada só quando é relevante — o módulo Assimetrias Cranianas mostra apenas esses pacientes. Para ativar num projeto existente, corre **`supabase/migracoes/2026-12-02-pacientes.sql`** (os pacientes que já existiam ficam marcados com acompanhamento de assimetria) e depois **`2026-12-10-motivo-por-sessao.sql`** (passa o motivo já escrito na anamnese para a primeira sessão de cada paciente). `supabase/exemplo-pacientes.sql` cria uma grávida e um adulto fictícios e completa a ficha do bebé de exemplo.

**Idade corrigida (prematuros)**: quando a anamnese indica menos de 37 semanas de gestação, a plataforma mostra, até aos 2 anos, a idade corrigida ao lado da idade real (contada a partir das 40 semanas) — no cabeçalho da ficha, na lista de pacientes, nas sessões, avaliações, fotos e nas Assimetrias Cranianas — e a etiqueta "Prematuro · N semanas".

**Resumo da consulta para os pais**: em cada sessão do Diário clínico, **📨 Enviar aos pais** prepara um resumo com as indicações para casa (vem do "Plano"), os sinais de alerta (texto sugerido por perfil, editável) e, se marcada, a próxima consulta. Confirma-se o consentimento (vem marcado se estiver registado na ficha), escolhe-se a validade e é criado um link privado para enviar por WhatsApp ou email. Os pais veem só esse texto — nunca as notas clínicas — numa página com o cabeçalho da Joana, que podem guardar em PDF. Cada envio guarda uma cópia do texto enviado; a sessão mostra quando foi enviado, quantas vezes foi aberto, e permite copiar ou revogar o link. Criar o link precisa de ligação. Num projeto existente, corre **`supabase/migracoes/2026-12-14-resumo-pais.sql`**.

**Fotos**: são reduzidas no próprio dispositivo antes do envio (lado maior 1280 px, WebP — ou JPEG no Safari — normalmente 100–250 KB) e é criada uma miniatura de ~15–40 KB para as galerias. Ficam no armazenamento privado (`plg-photos`), nunca na base de dados, e só são vistas através de links temporários.

**Ligação instável / sem rede**: em Pacientes e Assimetrias Cranianas, cada gravação (ficha, anamnese, sessão, avaliação, consentimento, foto, medição, próxima revisão) fica primeiro guardada no próprio dispositivo (IndexedDB) e é enviada para o Supabase por ordem logo que haja ligação — também depois de fechar e reabrir o browser. Os registos novos levam um identificador criado no browser e são enviados como "upsert", por isso um reenvio nunca duplica nada. Sem rede, as páginas mostram a cópia local (com o que ainda não foi enviado) e um indicador no canto inferior esquerdo diz quantas alterações estão por enviar; tocar nele mostra a lista e permite "Enviar agora". Se o servidor recusar uma alteração (dados inválidos), a fila pára nela e o indicador fica vermelho, com "Tentar de novo" ou "Descartar". Os formulários de sessão, avaliação, dados/anamnese e medição guardam um rascunho enquanto se escreve e recuperam-no se a página fechar antes de gravar. O service worker (`sw.js`) guarda as páginas e bibliotecas, por isso a gestão abre mesmo sem rede depois da primeira visita (procura sempre a versão mais recente quando há ligação). Os pedidos que precisam do servidor no momento — partilhar relatórios, lembretes do painel, vales, definições — continuam a precisar de ligação. Não limpes os dados do browser enquanto houver alterações por enviar; ao sair da conta com alterações pendentes, é pedido confirmação.

**Alerta de utilização**: o painel mostra a percentagem usada da base de dados (500 MB) e do armazenamento de ficheiros (1 GB) do plano gratuito, e um aviso a partir de 70% (vermelho a partir de 90%). Os limites e a percentagem estão em `shared/config.js` (`DB_LIMIT_MB`, `STORAGE_LIMIT_MB`, `USAGE_WARN_PCT`) — ajusta-os se mudares de plano.

**Modelos de texto**: em Definições → Modelos de texto (ou no botão "📋 Modelos" de qualquer campo, que também permite guardar o texto atual como modelo).

**Auditoria**: a base de dados regista automaticamente cada criação, alteração e remoção (quem, quando, o que mudou) e cada abertura de um relatório partilhado. O registo só pode ser lido pelas administradoras e não pode ser alterado nem apagado pela aplicação. Os códigos dos links nunca são guardados por inteiro.

**Partilha com profissionais de saúde**: na ficha do paciente, "Partilhar" → "Profissional de saúde". Escolhe-se o contacto (guardado em Definições), se incluem as notas clínicas, e é obrigatório confirmar o consentimento dos pais. O profissional recebe a versão clínica do relatório (medições detalhadas). Num projeto existente, corre `supabase/migracoes/2026-12-02-auditoria-partilha.sql`.

**Lembretes**: na página inicial (recolhível — o estado fica guardado no browser), tarefas por tipo (fatura, relatório clínico, contactar, remarcar, revisão, outro), ligadas ou não a um paciente, com data planeada, prazo e notas de acompanhamento. Num projeto existente, corre `supabase/migracoes/2026-12-02-lembretes.sql`. Para demonstrar, `supabase/exemplo-lembretes.sql` cria 7 lembretes fictícios (todos os grupos e tipos, com notas) — o próprio ficheiro tem a linha para os apagar.

**Perfil profissional**: em Gestão → ⚙ Definições preenches o n.º da cédula profissional, que passa a aparecer nos relatórios. Num projeto que já tinha o esquema, corre antes `supabase/migracoes/2026-12-02-perfil-profissional.sql`.

**Paciente de exemplo**: `supabase/exemplo-plagiocefalia.sql` cria um bebé fictício com 4 medições, para testes. Pode ser corrido várias vezes e apagado quando quiseres.

Sem `shared/config.js` preenchido, as Assimetrias Cranianas abrem em modo demonstração, e os Pacientes e os Vouchers mostram um aviso.

## Segurança

- Todas as tabelas têm RLS: só utilizadores presentes em `osteo_admins` leem ou escrevem. A chave `anon` é pública por natureza e, sozinha, não dá acesso a nada.
- O token do GitHub nunca chega ao browser. A Edge Function confirma que quem pede é administradora e só escreve ficheiros em `Vouchers/{clínica}/generated/*.html`.
- Anamnese, diário clínico, avaliações, consentimentos e fotos têm as mesmas regras (só administradoras) e ficam na auditoria. Nada da ficha clínica aparece nos relatórios partilhados, exceto as medições cranianas e as notas para os pais.
- Os pais só acedem ao relatório de assimetria craniana através de um link com token aleatório, validade e possibilidade de revogação. Esse link nunca mostra notas internas, contactos nem fotos.

## Aspeto

- **Tema:** as cores e o tipo de letra vivem em `shared/theme.css` (variáveis `--sage`, `--paper`, `--cream`, `--font-head`, `--font-body`…). Mudar o aspeto de todas as páginas = mudar esse ficheiro. Tipo de letra: *Plus Jakarta Sans*.
- **Logótipo e menu:** `shared/brand.js` desenha, em todas as páginas da gestão, a barra de topo (logótipo, 💬 Feedback, utilizador e Sair) e o **menu lateral** com todas as áreas, agrupadas em Clínica · Negócio · Administração. No computador o menu pode ser **recolhido** só para ícones (fica lembrado neste dispositivo); em ecrãs com menos de 1024 px abre como gaveta no botão ☰. Cada pessoa só vê as entradas a que tem acesso. Nada disto aparece na impressão. Para acrescentar uma área nova ao menu, basta uma linha na lista `LINKS` de `brand.js`. As páginas dos pais (`resumo.html`, `relatorio.html`) mantêm o seu cabeçalho próprio com o logótipo e as letras Arapey/Montserrat.
- **Vales:** o desenho do vale gerado não muda — a pré-visualização é uma página à parte, com as suas próprias cores e letras.
- **Dados e anamnese:** cada secção recolhe-se com um toque e mostra quantos campos estão preenchidos ("3 de 8 preenchidos"). Por omissão só *Identificação e contactos* fica aberta; o que abrir ou fechar fica lembrado neste dispositivo. Há *Expandir tudo* / *Recolher tudo*. Os campos de secções fechadas continuam a ser guardados normalmente.

## Monitorização de erros (opcional)

Desligada por omissão. Para receber um email quando algo falha no browser da Joana:

1. Criar conta em sentry.io escolhendo **Data Storage Location: EU** (dados na UE).
2. Criar um projeto *Browser JavaScript* e copiar o **DSN**.
3. Colar o DSN em `shared/config.js` → `SENTRY_DSN: 'https://…'`.

O que é enviado: só a mensagem técnica do erro, a página (sem parâmetros nem tokens) e o browser. **Não** é enviado: IP, cookies, gravação de ecrã, cliques, conteúdo de formulários, desempenho. Emails, telefones/NIF e tokens são apagados das mensagens antes de sair do browser (`beforeSend` em `shared/monitor.js`). Erros de rede quando o Wi-Fi cai são ignorados (a fila offline trata deles). As páginas dos pais não carregam a monitorização. O SDK é carregado com verificação de integridade (SRI).

Avaliado e **não** usado:
- **PostHog (análise de utilização / gravação de sessões):** com uma ou duas utilizadoras não há estatística útil, e a gravação de sessões só mascara campos de texto — nomes e dados clínicos mostrados no ecrã podiam sair. Não compensa o risco com dados de saúde.
- **Vercel:** o plano gratuito é só para uso pessoal/não comercial; uso profissional exige o plano Pro pago. O GitHub Pages já serve bem um site estático.

## Utilizadores e permissões

**Modelo.** A administradora (tabela `osteo_admins`) tem acesso total e é a única que vê o menu **Utilizadores**. As outras pessoas (`osteo_members`) têm um **perfil** (`osteo_roles`) e, se for preciso, **exceções** só para elas. Em cada módulo o nível é *Sem acesso*, *Leitura* ou *Escrita*: nível efetivo = exceção da pessoa › perfil › sem acesso.

| Módulo | O que controla |
|---|---|
| Lembretes | lembretes do painel (as revisões marcadas no Diário criam lembrete na mesma) |
| Pacientes · Lista e identificação | nome, contactos, alertas, notas internas, alta |
| Pacientes · Anamnese / Diário clínico / Avaliação / Fotos / Consentimentos | cada separador da ficha |
| Assimetrias Cranianas | medições, gráficos, relatórios e links para os pais |
| Vales | gestão, gerador (precisa de escrita) e configuração |
| Definições | alterar perfil profissional, contactos e modelos (usar modelos e contactos é para todos) |
| Agenda | ver as marcações da BUK (só leitura; marcar continua a ser na BUK) |
| Auditoria | só leitura |
| Feedback | ver e tratar o feedback de todos (enviar e ver o seu é para todos) |

- **Onde é aplicado:** na base de dados (RLS, funções `osteo_can()` / `osteo_perm()`), em cada pedido. O ecrã só esconde o que não serve (menus, separadores, botões); se algo escapar, a base de dados recusa e aparece "Sem permissão para esta alteração".
- Apagar uma ficha de paciente inteira (apaga tudo o que está ligado) é só da administradora.
- Perfis de partida: *Osteopata colaboradora*, *Receção / secretariado*, *Só consulta* — editáveis em Utilizadores → Perfis.
- Todas as mudanças de acessos ficam na Auditoria, com quem as fez.

**Ativar:**
1. Correr `supabase/migracoes/2026-12-16-utilizadores-permissoes.sql` no SQL Editor (antes de integrar o PR). Nada muda para a administradora.
2. Correr também `supabase/migracoes/2026-12-16-service-role.sql` (dá permissões à chave de serviço das Edge Functions — sem isto, criar contas dá *permission denied for table osteo_members*).
2. Publicar a Edge Function `osteo-users` (Edge Functions → Deploy new function → colar `supabase/functions/osteo-users/index.ts`). Não precisa de secrets. Sem ela, as permissões funcionam, mas as contas novas têm de ser criadas em Authentication → Users e depois dadas em Utilizadores.
3. Voltar a publicar `osteo-publish-voucher` (passa a aceitar quem tem *Vales: escrita*).

**Criar um acesso:** Utilizadores → + Novo utilizador → nome, email, perfil e palavra-passe provisória (gerada). Enviar a palavra-passe por outro canal (ex.: SMS). Para cortar o acesso a alguém, **Desativar** (imediato, guarda o histórico).

## Feedback (homologação)

Em todas as páginas há um botão **💬 Feedback** na barra de topo: tipo (erro, melhoria, dúvida, outro), resumo, detalhes, impacto e **até 3 imagens** — anexar ficheiro, colar uma captura (Ctrl+V) ou **📷 Capturar ecrã** (computador). Cada imagem pode ser **✏️ tapada** antes de enviar (arrastar sobre nomes ou dados de pacientes; o que fica tapado não se recupera). As imagens são reduzidas no browser (JPEG, máx. 1800 px) e guardadas no bucket **privado** `osteo-feedback`, numa pasta por pessoa: só quem enviou e a equipa técnica as veem, por links temporários. Migração: `supabase/migracoes/2026-12-16-feedback-anexos.sql`. Junta automaticamente a página e o separador (sem o `?id=` do paciente), o browser, o tamanho do ecrã e o último erro técnico (com emails, telefones e tokens apagados) — nunca o conteúdo do ecrã. Sem rede, o texto fica guardado no dispositivo e é enviado quando a rede voltar (as imagens não).

A página **Feedback/** mostra a cada pessoa "Os meus pedidos", com o estado e a resposta. Quem tem o módulo *Feedback* (a administradora, ou a equipa técnica com esse acesso) vê todos, filtra por estado/tipo e responde: *Novo → Em análise → Planeado → Resolvido / Não avança*, com **resposta** (vista por quem enviou) e **notas técnicas** (internas).

## Pacientes por profissional

Cada paciente (e cada lembrete) tem um **responsável** (`owner_id`): quem o criou. Os que já existiam ficaram da administradora.

- **Administradora:** vê todos. Na lista de Pacientes escolhe *Os meus pacientes* (por omissão), *Todos os profissionais* ou uma pessoa; os pacientes de outra pessoa mostram 👤 nome.
- **Utilizadores:** em Utilizadores → *Pacientes visíveis*: **🔒 Só os seus** (por omissão — ex.: uma terapeuta da fala) ou **👥 Todos** (ex.: a receção da clínica). Dentro disso, os módulos continuam a decidir o que veem de cada ficha.
- A regra está na base de dados em todas as tabelas da ficha, nos lembretes e nas fotos: uma colaboradora não abre uma ficha tua nem por link direto.
- Só a administradora muda o responsável de um paciente (ou no SQL Editor).
- A cópia offline do browser é de uma pessoa: se outra pessoa entrar no mesmo browser, a cópia anterior é apagada.

## 📝 Notas Clínicas

Notas sobre um paciente para outra pessoa da plataforma — botão **📝 Nota clínica** no topo da ficha. (Chamavam-se “Passa-palavra”; o endereço antigo redireciona.) Dois tipos:

| | 🩺 Encaminhamento clínico | 📋 Nota administrativa |
|---|---|---|
| Para quem | uma colega (ex.: terapia da fala) | a receção |
| Conteúdo | motivo do encaminhamento, o que observei, o que gostava de saber de volta | mensagem (ex.: “vai precisar de muitas consultas — considerar o valor por consulta”) |
| Do paciente | nome, idade (corrigida), semanas de gestação, EE, contacto (opcional) | nome, EE, contacto (opcional) — nada clínico |
| Autorização | obrigatório confirmar que os pais autorizaram a partilha | não pede (a base de dados recusa campos clínicos neste tipo) |

- Quem recebe vê **só a nota**, nunca a ficha. O menu mostra quantas notas estão por ler.
- Página **Notas Clínicas**: *Recebidas* e *Enviadas*. Quem recebe pode **responder** (a resposta aparece no Resumo da ficha de quem enviou), **arquivar** e, num encaminhamento clínico, **criar uma ficha sua** com o nome, a data de nascimento e o contacto (fica ligada à nota; a ficha de quem enviou continua só dela).
- Quem envia pode anular a nota enquanto não for lida. Depois de enviada, ninguém muda o destinatário nem o paciente; quem recebe não altera o que foi escrito.
- Precisa de rede (não entra na fila offline). Tudo fica na Auditoria.
- Migração: `supabase/migracoes/2026-12-16-passa-palavra.sql`.

## 👥 Partilha de fichas

Como “Partilhar” no Jira: na ficha, botão **👥 Partilhar** (e painel *Partilhado com* no Resumo).

- **Com quem / como:** uma pessoa concreta da plataforma; **👁 só ver** ou **✎ ver e editar**; opcionalmente **até** uma data (depois disso deixa de ver sozinha). Exige confirmar que os pais/paciente autorizaram. Retira-se no ✕ do painel; quem recebeu também pode sair.
- **Quem pode partilhar:** a administradora, sempre; as outras pessoas só com a permissão **“Partilhar fichas de pacientes” = ✓ Sim** (Utilizadores → Perfis ou exceção na Matriz) e só fichas de que são responsáveis. Uma ficha partilhada contigo não se volta a partilhar.
- **Sem permissão:** o botão abre *“Partilhar precisa de autorização”* e permite **enviar um pedido à administradora** (com quem, nível, até quando e porquê). A administradora vê o número de pedidos no menu (Utilizadores) e decide em **Utilizadores → Pedidos de partilha**: *Aprovar* cria a partilha; *Recusar* pede o motivo, que quem pediu vê na ficha.
- **Quem recebe:** vê a ficha na lista com 👥 *nome de quem partilhou · só ver/editar* e, dentro da ficha, a etiqueta *Partilhada contigo*. Continua limitado pelos módulos do seu perfil. Em “só ver”, tudo fica só de leitura.
- Regras na base de dados (`osteo_patient_shares`, `osteo_share_requests`, funções `osteo_patient_visible` / `osteo_patient_writable` / `osteo_can_share`). Tudo fica na Auditoria. Migração: `supabase/migracoes/2026-12-16-partilha-fichas.sql`.

## Dados de exemplo

Os scripts `supabase/exemplo-*.sql` criam pacientes e lembretes fictícios com ids reservados (`00000000-0000-4000-8000-…`). Em **Pacientes** e nos **Lembretes** do painel ficam **escondidos por omissão**; um filtro (*Sem exemplos* / *Com exemplos* / *Só exemplos*) mostra-os quando for preciso, e a escolha fica lembrada neste dispositivo. Para os apagar de vez, ver o fim de cada script de exemplo.

## Lista de pacientes e nova sessão

- **Lista de pacientes:** uma linha por paciente — *Nome* (com marcas pequenas: ⚠ alerta, ◐ assimetria, Alta, exemplo, 👥 partilhada, 👤 de outra profissional), *Perfil* (Bebé, Criança, Adolescente, Grávida, Adulto), *Idade* (corrigida nos prematuros), *Nascimento*, *Clínica* e *Última consulta* (com a revisão, se estiver atrasada ou nos próximos 7 dias). Clicar no título de uma coluna ordena; clicar outra vez inverte. No telemóvel cada paciente ocupa duas a três linhas compactas.
- **Nova sessão / editar sessão:** no topo, **Sessão anterior** (data, há quantos dias, tipo, clínica, revisão marcada e o motivo, objetivo, desenvolvimento motor, tratamento, resposta e plano da sessão mais recente antes desta). Depois, cada bloco (Data, tipo e clínica · **Motivo e subjetivo** — uma só caixa de texto livre · Objetivo, com o *desenvolvimento motor* nos bebés e crianças · Tratamento · Resposta · Plano · Próxima revisão) recolhe-se com um toque e mostra se está preenchido. *Expandir tudo* / *Recolher tudo* no topo. O que fica aberto ou fechado é lembrado neste dispositivo; os campos de blocos fechados são guardados na mesma. Ao editar uma sessão antiga, o que estava em *subjetivo*, *desde quando*, *encaminhado por* e *expectativas* junta-se ao texto do motivo (nada se perde). O 1.º parágrafo do motivo passa a ser a queixa principal na ficha.

## Colunas nas listas, avisos de respostas e edição de utilizadores

- **Colunas ▾** (Pacientes e Assimetrias Cranianas): escolher as colunas da tabela; a escolha fica lembrada neste dispositivo e *↺ Repor* volta às habituais. No telemóvel abre como painel no fundo do ecrã.
  - Pacientes — habituais: Perfil, Idade, Nascimento, Clínica, Última consulta; mais: Próxima revisão, Nº de consultas, Queixa principal, Diagnóstico, Encarregado de educação, Contacto, Email, Encaminhado por, Responsável.
  - Assimetrias — habituais: Idade, Diagnóstico, CVAI, Índice cefálico, Gravidade, Tendência, Medições, Última medição, Clínica; mais: Nascimento, 1.ª medição, Variação desde a 1.ª, Encarregado de educação, Contacto, Notas. A lista das Assimetrias passou a tabela (uma linha por paciente, ordenação nas colunas) e também esconde os exemplos por omissão.
- **Notas Clínicas — avisos:** o número no menu conta as notas recebidas por ler **e** as respostas novas às notas que enviei (separador *Enviadas*, marca “● Nova resposta”; também no Resumo da ficha). Se quem enviou alterar o texto de uma nota já lida, volta a ficar por ler para quem a recebeu. Migração: `supabase/migracoes/2026-12-16-notas-respostas.sql`.
- **Utilizadores → Pessoas:** cartões com *Editar* (nome, email de acesso, perfil, pacientes visíveis, conta ativa), *Palavra-passe*, *Desativar*, *Apagar*. Mudar o email de acesso passa pela função `osteo-users` (ação `update`) — é preciso voltar a publicá-la. No telemóvel, a *Matriz* e os *Perfis* mostram uma pessoa (ou perfil) de cada vez, escolhida numa lista.

## 📅 Agenda (marcações da BUK)

A BUK sincroniza as marcações com o **Google Calendar** da Joana. A gestão lê esse calendário (só leitura) através da Edge Function `osteo-agenda`, que guarda o endereço secreto — nunca chega ao browser nem ao GitHub. Marcar, reagendar e cancelar continua a ser na app da BUK.

- **Agenda** (menu Clínica): *Próximos dias* (7 dias úteis + sábado, por omissão), *Semana* e *Dia*. Bloqueios à parte (podem esconder-se); os bloqueios que só repetem uma marcação são juntados. Em cada consulta: ficha associada, **＋ Sessão** (abre "Nova sessão" já com a data), **＋ Criar ficha** (nome e telefone preenchidos) e 📞.
- **Painel:** cartão Agenda com as consultas de hoje e do próximo dia útil.
- **Pacientes:** coluna **Próxima consulta** (até 60 dias à frente).
- **Ligação marcação ↔ ficha:** primeiro pelo **telefone** (últimos 9 dígitos, em *Telefone* ou *Contacto do EE*), depois pelo **nome** (só se houver uma única ficha com esse nome). Quando o nome na BUK é o do pai/mãe e não há telefone na ficha, a ligação não se faz — basta pôr o telefone na ficha.
- **Quem vê:** só quem tem o módulo *Agenda* (Utilizadores). Atenção: aparecem **todos** os eventos desse calendário — se lá houver eventos pessoais, também aparecem como bloqueios.

**Vários calendários (BUK + outras clínicas):** em **Definições → Calendários da Agenda** (só a administradora) juntas cada calendário com **nome**, **link iCal**, **cor** e **tipo**:
- *BUK* — consultas reconhecidas pelo serviço; o resto são bloqueios.
- *Cada evento é uma consulta* — para o calendário de outra clínica onde cada evento é um paciente.
- *Só ocupado* — mostra o tempo como bloqueado.

Botão **Testar** para confirmar o link. Na Agenda, cada calendário tem a sua cor e há botões para mostrar/esconder cada um. Um bloqueio da BUK com o nome de outra clínica (ex.: "Clipharma 9–12") deixa de aparecer quando o calendário dessa clínica tem eventos lá dentro. Os links ficam na tabela `osteo_calendars`: só a administradora os vê (a auditoria regista que mudaram, sem o link). Se não houver nenhum calendário definido, a Agenda usa o secret `GCAL_ICS_URL`, se existir.

**Ativar:**
1. Correr `supabase/migracoes/2026-12-16-agenda.sql` e `supabase/migracoes/2026-12-22-calendarios.sql` no SQL Editor (antes de integrar o PR).
2. Publicar (ou atualizar) a Edge Function `osteo-agenda` com os dois ficheiros de `supabase/functions/osteo-agenda/` (`index.ts` e `ics.ts`) — no editor do Supabase, abrir a função → colar o `index.ts` novo → *Deploy*; ou `supabase functions deploy osteo-agenda`.
3. Em cada calendário: no Google Calendar, ⚙ Definições → escolher o calendário → **Integrar calendário** → copiar o **Endereço secreto no formato iCal** (Outlook: Definições → Calendário → Calendários partilhados → *Publicar um calendário* → link ICS).
4. **Definições → Calendários da Agenda → ＋ Novo calendário**: colar o link, dar nome e cor.
5. Abrir **Agenda**. Se um link for alguma vez partilhado por engano, no Google Calendar há **Repor** — gera um novo (atualizar em Definições).
