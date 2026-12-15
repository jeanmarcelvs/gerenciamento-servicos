# Atualização v3.19.0 — relatórios com layout em ficha para textos longos

## Problema
Colunas estreitas de "Atividades" e "Observações" nos relatórios quebravam o texto
a cada poucas letras, prejudicando a leitura.

## Solução (modelo de extrato / ficha por registro)
- Cada registro do relatório agora é um **bloco** com:
  - cabeçalho de identificação: código, nome, status em pílula, urgência e dias;
  - grade de metadados: local/endereço, classificação/contato e datas;
  - **Atividades** e **Observações** em **largura total**, com marcadores, entrelinha
    confortável e sem quebra artificial de palavras.
- Aplicado ao **Relatório de Faturamento** (com ou sem agrupamento por cadastro) e ao
  **Relatório Geral de Instalações e Tarefas** (agrupado por local).
- Relatório de Movimentações: coluna "Observação" ampliada para 21% e demais colunas
  redimensionadas.
- Blocos não são cortados no meio da página (`break-inside: avoid`).
