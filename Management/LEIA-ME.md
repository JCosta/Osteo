# Gestão — Pacientes, Vouchers e Assimetrias Cranianas

Área reservada em `https://osteojoana.bistrobit.fyi/Management/`, com um único login (email + palavra-passe) guardado no Supabase.

```
Management/
├── index.html                 Painel + login
├── shared/config.js           URL e chave pública do Supabase, nome da clínica
├── shared/auth.js             Sessão comum (todas as páginas exigem login de administradora)
├── shared/tasks.js / .css     Lembretes da página inicial (tarefas com datas e notas)
├── Vouchers/
│   ├── index.html             Gestão de vales (registo, agendamentos, configurações)
│   └── generator.html         Gerador de vales
├── Assimetrias/               Assimetrias Cranianas — evolução craniana (ver Assimetrias/LEIA-ME.md)
├── Plagiocefalias/            só redirecionamentos (links antigos já enviados aos pais)
├── Definicoes/               Perfil profissional (cédula) e contactos profissionais (pediatras…)
├── Auditoria/                Registo de tudo o que é criado, alterado ou apagado
└── supabase/
    ├── schema.sql             Tabelas, regras de acesso (RLS), configuração inicial
    └── functions/osteo-publish-voucher/index.ts   Publica o HTML do vale no GitHub Pages
```

Os vales publicados continuam em `Vouchers/{clínica}/generated/`, com os mesmos endereços de sempre. Os endereços antigos (`/Vouchers/management.html`, `/Vouchers/generator.html` e as cópias em `reikizen/`) redirecionam para as páginas novas.

## Onde ficam os dados

| O quê | Antes | Agora |
|---|---|---|
| Login | Token do GitHub colado no browser | Email + palavra-passe (Supabase Auth) |
| Configuração (serviços, clínicas, terapeutas, validades) | `Vouchers/data/config.json` (público) | Tabela `osteo_config`, chave `vouchers` |
| Registo de vales | `registry.json` no GitHub | Tabela `osteo_vouchers` |
| Ficheiro HTML do vale | Publicado pelo browser com o token | Publicado pela Edge Function `osteo-publish-voucher` (o token fica só no Supabase) |
| Assimetrias Cranianas | — | Tabelas `plg_*` + bucket privado `plg-photos` |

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

**Auditoria**: a base de dados regista automaticamente cada criação, alteração e remoção (quem, quando, o que mudou) e cada abertura de um relatório partilhado. O registo só pode ser lido pelas administradoras e não pode ser alterado nem apagado pela aplicação. Os códigos dos links nunca são guardados por inteiro.

**Partilha com profissionais de saúde**: na ficha do paciente, "Partilhar" → "Profissional de saúde". Escolhe-se o contacto (guardado em Definições), se incluem as notas clínicas, e é obrigatório confirmar o consentimento dos pais. O profissional recebe a versão clínica do relatório (medições detalhadas). Num projeto existente, corre `supabase/migracoes/2026-12-02-auditoria-partilha.sql`.

**Lembretes**: na página inicial, tarefas por tipo (fatura, relatório clínico, contactar, remarcar, outro), ligadas ou não a um paciente, com data planeada, prazo e notas de acompanhamento. Num projeto existente, corre `supabase/migracoes/2026-12-02-lembretes.sql`. Para demonstrar, `supabase/exemplo-lembretes.sql` cria 7 lembretes fictícios (todos os grupos e tipos, com notas) — o próprio ficheiro tem a linha para os apagar.

**Perfil profissional**: em Gestão → ⚙ Definições preenches o n.º da cédula profissional, que passa a aparecer nos relatórios. Num projeto que já tinha o esquema, corre antes `supabase/migracoes/2026-12-02-perfil-profissional.sql`.

**Paciente de exemplo**: `supabase/exemplo-plagiocefalia.sql` cria um bebé fictício com 4 medições, para testes. Pode ser corrido várias vezes e apagado quando quiseres.

Sem `shared/config.js` preenchido, as Assimetrias Cranianas abrem em modo demonstração e os Vouchers mostram um aviso.

## Segurança

- Todas as tabelas têm RLS: só utilizadores presentes em `osteo_admins` leem ou escrevem. A chave `anon` é pública por natureza e, sozinha, não dá acesso a nada.
- O token do GitHub nunca chega ao browser. A Edge Function confirma que quem pede é administradora e só escreve ficheiros em `Vouchers/{clínica}/generated/*.html`.
- Os pais só acedem ao relatório de plagiocefalia através de um link com token aleatório, validade e possibilidade de revogação. Esse link nunca mostra notas internas, contactos nem fotos.
