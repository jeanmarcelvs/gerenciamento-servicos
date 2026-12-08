/**
 * Módulo de Geração e Filtragem do Relatório de Instalações & Tarefas
 * Jean Marcel - Engenheiro Eletricista
 */

// 1. Função Utilitária para Normalização de Texto (ignora acentos e maiúsculas/minúsculas)
function normalizarTexto(texto) {
    if (!texto) return "";
    return texto
        .toString()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toUpperCase()
        .trim();
}

// 2. Estado Global / Dados da Aplicação (Exemplo de estrutura de dados)
const estadoAplicacao = {
    obras: [],          // Lista completa de obras vindas do banco/localStorage
    filtroStatus: "",   // Status selecionado no filtro
    periodoInicio: null,
    periodoFim: null
};

// 3. Função Principal de Filtragem dos Dados
function obterObrasFiltradas(obras, filtroStatus, dataInicio, dataFim) {
    const statusBuscado = normalizarTexto(filtroStatus);

    return obras.filter(obra => {
        // Normaliza o status da obra cadastrada
        const statusObra = normalizarTexto(obra.status);

        // Validação do Filtro de Status:
        // Passa se o filtro for vazio, "TODOS", ou se corresponder exatamente após normalizar acentos
        const passaStatus = !statusBuscado || 
                            statusBuscado === "TODOS" || 
                            statusObra === statusBuscado;

        // Validação do Filtro de Período (caso aplicável)
        let passaData = true;
        if (obra.dataEmissao || obra.dataConclusao) {
            const dataReferencia = new Date(obra.dataConclusao || obra.dataEmissao);
            if (dataInicio && dataReferencia < new Date(dataInicio)) passaData = false;
            if (dataFim && dataReferencia > new Date(dataFim)) passaData = false;
        }

        return passaStatus && passaData;
    });
}

// 4. Função de Renderização da Tabela de Registros no PDF / Tela
function renderizarTabelaRelatorio(obrasFiltradas, statusFiltroAplicado) {
    const containerTabela = document.getElementById("container-tabela-obras");
    const labelFiltro = document.getElementById("info-filtro-status");
    const labelContador = document.getElementById("info-registros-listados");

    // Atualiza cabeçalho do filtro
    if (labelFiltro) labelFiltro.textContent = statusFiltroAplicado || "TODOS";
    if (labelContador) labelContador.textContent = obrasFiltradas.length;

    // Caso não haja registros filtrados
    if (!obrasFiltradas || obrasFiltradas.length === 0) {
        containerTabela.innerHTML = `
            <div class="sem-registros">
                <p>Nenhum registro encontrado para o filtro e período selecionados.</p>
            </div>
        `;
        return;
    }

    // Monta a tabela com os registros encontrados
    let htmlTabela = `
        <table class="tabela-relatorio">
            <thead>
                <tr>
                    <th>ID</th>
                    <th>Cliente / Obra</th>
                    <th>Endereço / Local</th>
                    <th>Data</th>
                    <th>Status</th>
                </tr>
            </thead>
            <tbody>
    `;

    obrasFiltradas.forEach(obra => {
        htmlTabela += `
            <tr>
                <td>#${obra.id || 'N/A'}</td>
                <td><strong>${obra.cliente || obra.nome}</strong></td>
                <td>${obra.endereco || 'N/A'}</td>
                <td>${obra.data ? new Date(obra.data).toLocaleDateString('pt-BR') : 'N/A'}</td>
                <td><span class="badge status-${normalizarTexto(obra.status).toLowerCase()}">${obra.status}</span></td>
            </tr>
        `;
    });

    htmlTabela += `
            </tbody>
        </table>
    `;

    containerTabela.innerHTML = htmlTabela;
}

// 5. Atualização dos Indicadores / KPI Cards do Topo do Relatório
function atualizarIndicadoresKPI(obras) {
    const total = obras.length;
    const concluidas = obras.filter(o => normalizarTexto(o.status) === "CONCLUIDA").length;
    const emAndamento = obras.filter(o => normalizarTexto(o.status) === "EM ANDAMENTO").length;
    const agendadas = obras.filter(o => normalizarTexto(o.status) === "AGENDADA").length;
    const ociosas = obras.filter(o => normalizarTexto(o.status) === "OCIOSA").length;
    const canceladas = obras.filter(o => normalizarTexto(o.status) === "CANCELADA").length;

    const taxaConclusao = total > 0 ? Math.round((concluidas / total) * 100) : 0;

    // Atualiza elementos no DOM/HTML
    if (document.getElementById("kpi-total")) document.getElementById("kpi-total").textContent = total;
    if (document.getElementById("kpi-concluidas")) document.getElementById("kpi-concluidas").textContent = concluidas;
    if (document.getElementById("kpi-andamento")) document.getElementById("kpi-andamento").textContent = emAndamento;
    if (document.getElementById("kpi-agendadas")) document.getElementById("kpi-agendadas").textContent = agendadas;
    if (document.getElementById("kpi-ociosas")) document.getElementById("kpi-ociosas").textContent = ociosas;
    if (document.getElementById("kpi-canceladas")) document.getElementById("kpi-canceladas").textContent = canceladas;
    if (document.getElementById("kpi-taxa-conclusao")) document.getElementById("kpi-taxa-conclusao").textContent = `${taxaConclusao}%`;
}

// 6. Listener / Evento de Troca do Filtro de Status
function inicializarEventosFiltro() {
    const selectFiltro = document.getElementById("filtroStatus");
    
    if (selectFiltro) {
        selectFiltro.addEventListener("change", (e) => {
            const statusSelecionado = e.target.value;
            estadoAplicacao.filtroStatus = statusSelecionado;
            
            const filtradas = obterObrasFiltradas(
                estadoAplicacao.obras, 
                statusSelecionado, 
                estadoAplicacao.periodoInicio, 
                estadoAplicacao.periodoFim
            );
            
            renderizarTabelaRelatorio(filtradas, statusSelecionado);
        });
    }
}

// 7. Função de Gerar/Exportar PDF do Relatório
function gerarRelatorioPDF() {
    const filtroAtual = document.getElementById("filtroStatus") ? document.getElementById("filtroStatus").value : "";
    const obrasFiltradas = obterObrasFiltradas(estadoAplicacao.obras, filtroAtual);
    
    // Atualiza a visualização antes de disparar o print/PDF
    atualizarIndicadoresKPI(estadoAplicacao.obras);
    renderizarTabelaRelatorio(obrasFiltradas, filtroAtual);

    // Dispara a impressão / salvamento em PDF
    window.print();
}

// Inicialização automática ao carregar
document.addEventListener("DOMContentLoaded", () => {
    inicializarEventosFiltro();
});