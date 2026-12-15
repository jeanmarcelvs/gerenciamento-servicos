# Atualização v3.17.0 — faturamento por tarefa de instalação e Kanban só de tarefas

## O que mudou na lógica

- **Cadastro de cliente é só o agrupador.** O cadastro não tem mais status de etapa no Kanban
  nem precisa ser marcado como "instalação concluída". O que se move e conclui são as
  **atividades/tarefas**.
- **Removido o "Concluir instalação"** do menu "⋯" do cartão e o botão "Concluir instalação"
  no cartão de tarefa. Não existe mais a etapa extra de marcar a instalação do cliente.
- **Faturamento direto da tarefa:** cada tarefa do tipo **Instalação** que é movida para a
  coluna **Concluída** soma **R$ 100,00** no ciclo (06 → 05) pela data de conclusão da
  própria tarefa. O valor fixo de R$ 3.800,00 continua igual.
- **Kanban só com tarefas:** cadastros sem tarefas não viram cartões de coluna; o cabeçalho
  do grupo mostra apenas código/nome, contadores e o botão de criar tarefa. Os indicadores
  do topo (Tarefas, Concluídas, Em andamento, Agendadas, A agendar, Canceladas) passaram a
  contar tarefas.
- **Detalhe do cadastro:** removido o bloco "Status operacional" com botões de etapa; as
  datas e o restante do cadastro continuam iguais.
- **Conferência do faturamento:** removido o aviso de "tarefa concluída sem instalação
  concluída"; agora mostra instalações concluídas no período, sem data e fora do período.

## Preservado

- Reset seguro de movimentações (senha exata 18192320, frase ZERAR ESTOQUE) continua
  apagando só movimentações/camadas e zerando saldos, mantendo cadastros de produtos,
  clientes, status, observações e posições.
- Cadastros antigos com `installationStatus` continuam válidos; o faturamento usa as tarefas
  e, para cadastros legados sem tarefa de instalação, mantém a contagem pela data do cadastro.
