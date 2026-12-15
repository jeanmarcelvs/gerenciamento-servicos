# Atualização v3.15.1 — reset de estoque + clareza de uso

Este pacote é uma **versão nova** do sistema (v3.15.1). O selo de versão aparece no
cabeçalho, ao lado do título: **v3.15.1**. Se ainda aparecer v3.13.0/v3.14.0, o
navegador está com o pacote antigo.

## 1. Contador do card (“Movimentar estoque (18)”)

O número no menu do card é a contagem de lançamentos de estoque daquele
cliente/atividade. Ele é derivado da tabela `estoque_movimentacoes`. Nesta versão:

- o reset apaga as movimentações no **D1** e no **navegador**;
- antes de limpar o D1, a fila de sincronização é limpa e qualquer envio em curso
  é aguardado — nenhum lançamento antigo volta para o D1 depois do reset;
- o Kanban escuta alterações do estoque feitas em outra aba e se atualiza sozinho;
- o menu do card agora mostra o rótulo claro **“Estoque desta atividade/instalação”**
  com a descrição “Sem lançamentos — saldo zerado” e badge **0** quando zerado.

Se depois de publicar esta versão o número ainda aparecer, rode o reset novamente
(Mov. estoque → Relatório de movimentações → Zerar movimentações, senha `18192320`)
para limpar o D1 que ainda tem os lançamentos antigos.

## 2. O que mudou na interface (UX)

- **Navegação renomeada e mais óbvia**: Kanban, Lista, Gantt, Cronograma, Estoque,
  Mov. estoque.
- **Botão Ajuda** no cabeçalho: abre o guia “Como usar” com o passo a passo dos
  fluxos principais (Kanban, estoque, relatório e reset seguro).
- **Faixa “Comece por aqui”** na primeira abertura, com 4 atalhos e opção de ocultar.
- **Menu “⋯” do cartão reorganizado em seções**: Estoque, Registro, Etapas e
  atividades, Organização — cada ação com uma frase curta explicando o que faz.
- **Selo de versão** no cabeçalho para confirmar qual build está publicado.
- Botões “Como usar” também no módulo Estoque e no relatório de movimentações.

## 3. Como publicar

```bash
npm install
npm run db:migrate:remote   # aplica a migration 0004 (auditoria do reset)
npm run deploy              # publica Worker + front-end v3.15.1
```

Depois de publicar, abra o sistema e confirme **v3.15.1** no cabeçalho. Se o
navegador insistir na versão antiga, force a atualização com Ctrl+F5 (ou
Cmd+Shift+R).

## 4. Cadastros de produtos preservados

- O reset **não apaga nem altera cadastros de produtos/materiais**: descrição, preço unitário, estoque mínimo, categoria, unidade e conversões continuam iguais. Só o saldo (`qtd_estoque`) vai para zero.
- Produtos recém-cadastrados que ainda estavam na fila de sincronização não são descartados: a fila mantém o cadastro e zera apenas o saldo antes de enviar ao D1.
- A prévia do reset mostra “Produtos/materiais cadastrados (preservados)”.

## 5. Reset seguro (continua igual)

- Tela: **Mov. estoque → Relatório de movimentações → Zerar movimentações**
  (ou módulo Estoque → Histórico → “Zerar estoque (senha)”).
- Confirmações: frase `ZERAR ESTOQUE`, justificativa com 10+ caracteres e senha
  **exatamente `18192320`**.
- Apaga: movimentações, camadas de custo e zera o saldo dos materiais.
- Preserva: cadastros de clientes/materiais, status, observações, Kanban/Gantt e
  posições.
