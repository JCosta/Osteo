# Gestão — Vouchers + Plagiocefalias

Área reservada em `https://osteojoana.bistrobit.fyi/Management/`, com um único login (email + palavra-passe) guardado no Supabase.

```
Management/
├── index.html                 Painel + login
├── shared/config.js           URL e chave pública do Supabase, nome da clínica
├── shared/auth.js             Sessão comum (todas as páginas exigem login de administradora)
├── Vouchers/
│   ├── index.html             Gestão de vales (registo, agendamentos, configurações)
│   └── generator.html         Gerador de vales
├── Plagiocefalias/            Evolução craniana (ver Plagiocefalias/LEIA-ME.md)
└── supabase/
    ├── schema.sql             Tabelas, regras de acesso (RLS), configuração inicial
    └── functions/publish-voucher/index.ts   Publica o HTML do vale no GitHub Pages
```

Os vales publicados continuam em `Vouchers/{clínica}/generated/`, com os mesmos endereços de sempre. Os endereços antigos (`/Vouchers/management.html`, `/Vouchers/generator.html` e as cópias em `reikizen/`) redirecionam para as páginas novas.

## Onde ficam os dados

| O quê | Antes | Agora |
|---|---|---|
| Login | Token do GitHub colado no browser | Email + palavra-passe (Supabase Auth) |
| Configuração (serviços, clínicas, terapeutas, validades) | `Vouchers/data/config.json` (público) | Tabela `app_config`, chave `vouchers` |
| Registo de vales | `registry.json` no GitHub | Tabela `vouchers` |
| Ficheiro HTML do vale | Publicado pelo browser com o token | Publicado pela Edge Function `publish-voucher` (o token fica só no Supabase) |
| Plagiocefalias | — | Tabelas `plg_*` + bucket privado `plg-photos` |

## Ativar

1. **Esquema**: no Supabase (de preferência na região UE), abre o *SQL Editor* e corre `supabase/schema.sql`. Já traz a configuração atual dos vales.
2. **Vale já emitido**: corre também o ficheiro `importar-vale-JT-502787.sql`, que te foi enviado à parte e não está no repositório por ter nomes de clientes.
3. **Utilizadora**: em *Authentication → Users → Add user*, cria o teu email e palavra-passe. Em *Sign In / Providers*, **desliga "Allow new users to sign up"**.
4. **Administradora**:
   ```sql
   insert into public.admins (user_id)
   select id from auth.users where email = 'o-teu-email@exemplo.pt';
   ```
5. **Edge Function**: em *Edge Functions → Deploy a new function → Via Editor*, dá-lhe o nome `publish-voucher`, cola o conteúdo de `supabase/functions/publish-voucher/index.ts` e faz *Deploy* (deixa "Verify JWT" ligado).
6. **Token do GitHub (só no servidor)**: cria em github.com/settings/tokens um token *fine-grained* apenas para o repositório `JCosta/Osteo`, com a permissão *Contents: Read and write*. Em *Edge Functions → Secrets*, adiciona `GITHUB_TOKEN` com esse valor.
7. **Site**: em *Project Settings → API*, copia o **Project URL** e a **anon public key** para `shared/config.js` e faz commit.
8. **Limpeza**: revoga o token antigo que usavas no browser. As páginas novas já o apagam do armazenamento local do browser.

Sem `shared/config.js` preenchido, as Plagiocefalias abrem em modo demonstração e os Vouchers mostram um aviso.

## Segurança

- Todas as tabelas têm RLS: só utilizadores presentes em `admins` leem ou escrevem. A chave `anon` é pública por natureza e, sozinha, não dá acesso a nada.
- O token do GitHub nunca chega ao browser. A Edge Function confirma que quem pede é administradora e só escreve ficheiros em `Vouchers/{clínica}/generated/*.html`.
- Os pais só acedem ao relatório de plagiocefalia através de um link com token aleatório, validade e possibilidade de revogação. Esse link nunca mostra notas internas, contactos nem fotos.
