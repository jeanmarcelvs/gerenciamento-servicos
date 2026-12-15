# Atualização v3.18.0 — relatórios com acabamento profissional

## Novo sistema visual de relatórios (`css/relatorios.css`)

Os três relatórios da aplicação (Faturamento, Geral de Instalações e Movimentações de
Estoque) foram redesenhados para impressão/PDF em A4 retrato:

- **Cabeçalho institucional** em faixa escura com título, responsável técnico e emissão.
- **Cartões de indicadores** com números em fonte monoespaçada e destaque para o total.
- **Tabelas com colunas dimensionadas** (`table-layout: fixed`), cabeçalho escuro, linhas
  com respiro, zebra striping e repetição do cabeçalho a cada página.
- **Status em pílulas** (Concluída, Em andamento, Agendada, Cancelada) e selo de urgência.
- **Listas de tarefas e observações** com marcadores e entrelinha confortável dentro das células.
- **Rodapé institucional** com assinaturas (responsável técnico e conferência) e nota de emissão.
- **Impressão fiel**: margens A4 de 12/10/14 mm, cores preservadas
  (`print-color-adjust: exact`) e quebras de página que evitam cortar linhas e cartões.

## Ajustes de conteúdo

- Relatório de Faturamento: resumo agora mostra Valor fixo, Instalações concluídas, Valor
  variável e Total a receber; faixa de parâmetros (período, base, escopo) antes da conferência.
- Relatório de Movimentações: resumo em cartões (total unificado, interno, externo, sem
  destino, em estoque), composição por tipo e tabela detalhada com tipo em pílula.
- Relatório Geral: KPIs e tabela de detalhamento com larguras fixas e colunas de
  atividades/observações mais legíveis.
