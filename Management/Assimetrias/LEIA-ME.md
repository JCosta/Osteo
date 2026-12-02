# Assimetrias Cranianas — Evolução Craniana

Módulo do site `osteojoana.bistrobit.fyi` para registar medições cranianas, acompanhar a evolução e partilhar relatórios com os pais.

| Ficheiro | Para quê |
|---|---|
| `index.html` | Pacientes, medições, gráficos, links para os pais |
| `relatorio.html` | Relatório A4 (imprimir / guardar PDF). Abre com `?p=<id>` (sessão da administradora) ou `?t=<token>` (pais) |
| `calc.js` | Fórmulas, escalas de gravidade e tendência entre consultas |
| `advice.js` | Sugestões de recomendações para casa (CNS/AANS/AAP 2016, AAP 2022) — rascunho editável na janela de medição |
| `db.js` | Acesso ao Supabase (ou modo demonstração) |
| `plg.css` | Estilos |

Ativação, login e esquema Supabase: ver `../LEIA-ME.md` (comum a toda a Gestão).

## Fórmulas

- **CVA** = |diagonal maior − diagonal menor| (mm)
- **CVAI** = CVA ÷ diagonal maior × 100. Normal < 3,5 · Leve 3,5–6,25 · Moderada 6,25–8,75 · Severa 8,75–11 · Muito severa > 11
- **Índice cefálico** = largura ÷ comprimento × 100. Alongada < 75 · Normal 75–85 · Limite 85–90 · Braquicefalia leve 90–93 · moderada 93–97 · severa > 97
- **Tendência** entre consultas: variação ≥ 0,5 pontos conta como "Melhorou" ou "Piorou"; abaixo disso, "Estável" (`TREND_THRESHOLD` em `calc.js`). Para o IC, melhorar = aproximar-se de 75–85.
- **Sem previsões**: o módulo não estima tempos de recuperação. A evolução depende de muitos fatores fora do controlo da terapeuta, por isso só se mostram valores medidos e a tendência entre consultas.
- **Lado do achatamento** (sugerido, só com CVAI ≥ 3,5): a diagonal mais curta termina no occipital achatado.

## Sugestões para casa

Na janela de nova medição, as sugestões mudam conforme o CVAI, o índice cefálico, a idade e o lado achatado. A terapeuta escolhe quais usar e insere-as na nota para os pais, onde as pode editar. As notas clínicas (gravidade, quando referenciar) só aparecem para a terapeuta. Não há previsões de evolução.

## Clínica por medição

Cada medição guarda a clínica onde foi feita (lista das clínicas da configuração dos vales). Aparece no histórico, no relatório e permite filtrar pacientes por clínica. Num projeto existente, correr `../supabase/migracoes/2026-12-02-clinica-medicao.sql`.

## Segurança

- Só utilizadores em `osteo_admins` leem ou escrevem (RLS em todas as tabelas). A chave `anon` é pública por natureza e, sozinha, não dá acesso a nada.
- Os pais só veem dados através da função `plg_get_report(token)`: um token aleatório de 64 caracteres, com validade e revogável. Recebem apenas o nome, a data de nascimento, as medições e as notas para os pais. Nunca recebem notas internas, contactos ou fotos.
- As fotos ficam num bucket privado (`plg-photos`) e só abrem com URLs assinados de 10 minutos.
- Todas as páginas têm `noindex`. O relatório usa `no-referrer` para o token não sair noutros pedidos.
