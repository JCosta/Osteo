# Plagiocefalias — Evolução Craniana

Módulo do site `osteojoana.bistrobit.fyi` para registar medições cranianas, acompanhar a evolução e partilhar relatórios com os pais.

| Ficheiro | Para quê |
|---|---|
| `index.html` | Área reservada: pacientes, medições, gráficos, previsão, links para os pais |
| `relatorio.html` | Relatório A4 (imprimir / guardar PDF). Abre com `?p=<id>` (área reservada) ou `?t=<token>` (pais) |
| `calc.js` | Fórmulas, escalas de gravidade, tendência e previsão |
| `db.js` | Acesso ao Supabase (ou modo demonstração) |
| `config.js` | URL e chave pública do Supabase + nome da clínica |
| `plg.css` | Estilos (mesma paleta do management.html) |
| `supabase/schema.sql` | Tabelas, regras de segurança (RLS), bucket de fotos e função do relatório |

## Ativar (≈10 minutos)

1. **Supabase** — no projeto (região UE, de preferência), abrir *SQL Editor* e correr `supabase/schema.sql`.
2. *Authentication → Users → Add user*: criar o teu utilizador (email + palavra-passe forte).
3. *Authentication → Sign In / Providers*: **desligar "Allow new users to sign up"**.
4. No SQL Editor, tornar-te administradora:
   ```sql
   insert into public.plg_admins (user_id)
   select id from auth.users where email = 'o-teu-email@exemplo.pt';
   ```
5. *Project Settings → API*: copiar **Project URL** e **anon public key** para `config.js`.
6. Fazer commit da pasta `Plagiocefalia/` no repositório `JCosta/Osteo`. Fica em `https://osteojoana.bistrobit.fyi/Plagiocefalia/`.

Com `config.js` vazio, as páginas abrem em **modo demonstração** (3 bebés fictícios, nada é gravado).

## Fórmulas

- **CVA** = |diagonal maior − diagonal menor| (mm)
- **CVAI** = CVA ÷ diagonal maior × 100. Normal < 3,5 · Leve 3,5–6,25 · Moderada 6,25–8,75 · Severa 8,75–11 · Muito severa > 11
- **Índice cefálico** = largura ÷ comprimento × 100. Alongada < 75 · Normal 75–85 · Limite 85–90 · Braquicefalia leve 90–93 · moderada 93–97 · severa > 97
- **Tendência** entre consultas: variação ≥ 0,5 pontos conta como "Melhorou" ou "Piorou"; abaixo disso, "Estável" (`TREND_THRESHOLD` em `calc.js`). Para o IC, melhorar = aproximar-se de 75–85.
- **Previsão**: regressão linear sobre as últimas 4 medições (índice vs. idade), extrapolada até CVAI < 3,5 (ou IC ≤ 85 nas braquicefalias). Só aparece se houver tendência de descida; avisa se a idade prevista passar dos 18 meses.
- **Lado do achatamento** (sugerido, só com CVAI ≥ 3,5): a diagonal mais curta termina no occipital achatado.

## Segurança

- Só utilizadores em `plg_admins` leem ou escrevem (RLS em todas as tabelas). A chave `anon` é pública por natureza e, sozinha, não dá acesso a nada.
- Os pais só veem dados através da função `plg_get_report(token)`: um token aleatório de 64 caracteres, com validade e revogável. Recebem apenas o nome, a data de nascimento, as medições e as notas para os pais. Nunca recebem notas internas, contactos ou fotos.
- As fotos ficam num bucket privado (`plg-photos`) e só abrem com URLs assinados de 10 minutos.
- Todas as páginas têm `noindex`. O relatório usa `no-referrer` para o token não sair noutros pedidos.
