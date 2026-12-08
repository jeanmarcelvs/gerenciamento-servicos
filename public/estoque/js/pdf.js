/* ============================================================
 * PDFDOC — Gerador de PDF leve, sem bibliotecas externas
 * ------------------------------------------------------------
 * Cria PDFs A4 com texto (Helvetica / Helvetica-Bold), linhas,
 * retângulos, quebra automática de texto e múltiplas páginas.
 * Funciona 100% offline (file:// ou servidor local).
 *
 * Coordenadas: X a partir da esquerda, Y a partir do TOPO (em pt).
 * ============================================================ */
window.PdfDoc = (function () {
    const LARGURA_A4 = 595.28;
    const ALTURA_A4 = 841.89;

    // Larguras dos caracteres ASCII 32..126 (unidades de 1/1000 em)
    const TABELAS = {
        H: '278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584',
        HB: '278 333 474 556 556 889 722 238 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 333 333 584 584 584 611 975 722 722 722 722 667 611 778 722 278 556 722 611 833 722 778 667 778 722 667 611 722 667 944 667 667 611 333 278 333 584 556 333 556 611 556 611 556 333 611 611 278 278 556 278 889 611 611 611 611 389 556 333 611 556 778 556 556 500 389 280 389 556'
    };

    // Converte a tabela em objeto {código: largura}
    const FONTES = {};
    Object.keys(TABELAS).forEach(nome => {
        const larguras = TABELAS[nome].split(' ').map(Number);
        const mapa = {};
        for (let i = 0; i < larguras.length; i++) mapa[32 + i] = larguras[i];
        FONTES[nome] = {
            base: nome === 'HB' ? 'Helvetica-Bold' : 'Helvetica',
            larguras: mapa
        };
    });

    // Caracteres especiais do WinAnsi (o que o PDF usa para acentos)
    const WIN_ANSI = {
        0x20AC: 0x80, 0x201A: 0x82, 0x0192: 0x83, 0x201E: 0x84, 0x2026: 0x85,
        0x2020: 0x86, 0x2021: 0x87, 0x02C6: 0x88, 0x2030: 0x89, 0x0160: 0x8A,
        0x2039: 0x8B, 0x0152: 0x8C, 0x017D: 0x8E, 0x2018: 0x91, 0x2019: 0x92,
        0x201C: 0x93, 0x201D: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97,
        0x02DC: 0x98, 0x2122: 0x99, 0x0161: 0x9A, 0x203A: 0x9B, 0x0153: 0x9C,
        0x017E: 0x9E, 0x0178: 0x9F
    };

    function paraWinAnsi(texto) {
        let saida = '';
        const s = String(texto ?? '');
        for (let i = 0; i < s.length; i++) {
            const cp = s.charCodeAt(i);
            if (WIN_ANSI[cp] !== undefined) saida += String.fromCharCode(WIN_ANSI[cp]);
            else if (cp === 9 || cp === 10 || cp === 13) saida += ' ';
            else if (cp >= 32 && cp <= 255) saida += String.fromCharCode(cp);
            else saida += '?';
        }
        return saida;
    }

    function escaparPdf(texto) {
        return texto.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
    }

    function numero(n) {
        return (Math.round(n * 100) / 100).toString();
    }

    function corPdf(hex) {
        if (!hex) return '0 0 0';
        const h = String(hex).replace('#', '');
        if (h.length !== 6) return '0 0 0';
        const r = parseInt(h.slice(0, 2), 16) / 255;
        const g = parseInt(h.slice(2, 4), 16) / 255;
        const b = parseInt(h.slice(4, 6), 16) / 255;
        return `${numero(r)} ${numero(g)} ${numero(b)}`;
    }

    // Remove acentos apenas para medir (as larguras do Helvetica são as das letras-base)
    function semAcento(texto) {
        return String(texto ?? '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '');
    }

    function larguraTexto(texto, fonte, tamanho) {
        const f = FONTES[fonte] || FONTES.H;
        const s = semAcento(texto);
        let total = 0;
        for (let i = 0; i < s.length; i++) {
            const cp = s.charCodeAt(i);
            total += f.larguras[cp] !== undefined ? f.larguras[cp] : 500;
        }
        return (total / 1000) * tamanho;
    }

    function quebrarTexto(texto, larguraMax, fonte, tamanho) {
        const palavras = String(texto ?? '').replace(/\s+/g, ' ').trim().split(' ');
        const linhas = [];
        let atual = '';

        const empurrar = () => { if (atual) { linhas.push(atual); atual = ''; } };

        palavras.forEach(palavra => {
            if (!palavra) return;
            const tentativa = atual ? atual + ' ' + palavra : palavra;
            if (larguraTexto(tentativa, fonte, tamanho) <= larguraMax) {
                atual = tentativa;
                return;
            }
            empurrar();
            // Palavra sozinha maior que a coluna: quebra no caractere
            if (larguraTexto(palavra, fonte, tamanho) > larguraMax) {
                let pedaco = '';
                for (const letra of palavra) {
                    if (larguraTexto(pedaco + letra, fonte, tamanho) > larguraMax) {
                        if (pedaco) linhas.push(pedaco);
                        pedaco = letra;
                    } else {
                        pedaco += letra;
                    }
                }
                atual = pedaco;
            } else {
                atual = palavra;
            }
        });
        empurrar();
        return linhas.length ? linhas : [''];
    }

    // Trunca com reticências dentro da largura informada
    function truncarTexto(texto, larguraMax, fonte, tamanho) {
        let s = String(texto ?? '');
        if (larguraTexto(s, fonte, tamanho) <= larguraMax) return s;
        while (s.length > 1 && larguraTexto(s + '…', fonte, tamanho) > larguraMax) {
            s = s.slice(0, -1);
        }
        return s + '…';
    }

    function dataPdf(d) {
        const p = n => String(n).padStart(2, '0');
        const off = -d.getTimezoneOffset();
        const sinal = off >= 0 ? '+' : '-';
        const abs = Math.abs(off);
        return `D:${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}${sinal}${p(Math.floor(abs / 60))}'${p(abs % 60)}'`;
    }

    function criar(opcoes = {}) {
        const meta = Object.assign({
            titulo: 'Documento',
            autor: 'Sistema de Gestão de Estoque',
            assunto: '',
            criador: 'Sistema de Gestao de Estoque - Wallbox'
        }, opcoes);

        const paginas = [[]];
        let atual = 0;

        function pagina(opt) {
            const i = (opt && Number.isInteger(opt.pagina)) ? opt.pagina : atual;
            if (!paginas[i]) paginas[i] = [];
            return paginas[i];
        }

        const api = {
            largura: LARGURA_A4,
            altura: ALTURA_A4,
            totalPaginas() { return paginas.length; },

            novaPagina() {
                paginas.push([]);
                atual = paginas.length - 1;
                return atual;
            },

            texto(x, y, texto, opt = {}) {
                const str = String(texto ?? '');
                if (!str) return 0;
                const fonte = FONTES[opt.fonte] ? opt.fonte : 'H';
                const tamanho = Number(opt.tamanho) || 10;
                const largura = larguraTexto(str, fonte, tamanho);
                let px = x;
                if (opt.alinhamento === 'right') px = x - largura;
                else if (opt.alinhamento === 'center') px = x - largura / 2;
                const enc = escaparPdf(paraWinAnsi(str));
                pagina(opt).push(`BT /${fonte} ${numero(tamanho)} Tf ${corPdf(opt.cor || '#0f172a')} rg 1 0 0 1 ${numero(px)} ${numero(ALTURA_A4 - y)} Tm (${enc}) Tj ET`);
                return largura;
            },

            linha(x1, y1, x2, y2, opt = {}) {
                const esp = Number(opt.largura) || 0.7;
                pagina(opt).push(`${corPdf(opt.cor || '#cbd5e1')} RG ${numero(esp)} w ${numero(x1)} ${numero(ALTURA_A4 - y1)} m ${numero(x2)} ${numero(ALTURA_A4 - y2)} l S`);
            },

            retangulo(x, y, w, h, opt = {}) {
                const yPdf = ALTURA_A4 - y - h;
                const partes = [];
                if (opt.fill) partes.push(`${corPdf(opt.fill)} rg ${numero(x)} ${numero(yPdf)} ${numero(w)} ${numero(h)} re f`);
                if (opt.borda) {
                    const esp = Number(opt.largura) || 0.7;
                    partes.push(`${corPdf(opt.borda)} RG ${numero(esp)} w ${numero(x)} ${numero(yPdf)} ${numero(w)} ${numero(h)} re S`);
                }
                if (!partes.length) return;
                pagina(opt).push(partes.join('\n'));
            },

            larguraTexto,
            quebrarTexto,
            truncarTexto,

            // Adiciona rodapé em todas as páginas: cb(api, indice, total)
            rodape(cb) {
                const total = paginas.length;
                for (let i = 0; i < total; i++) cb(api, i, total);
            },

            // Retorna os bytes do PDF (Uint8Array)
            bytes() {
                const totalPaginas = paginas.length;
                const objetos = {};

                const kids = [];
                for (let i = 0; i < totalPaginas; i++) kids.push(`${6 + i * 2} 0 R`);

                objetos[1] = '<< /Type /Catalog /Pages 2 0 R >>';
                objetos[2] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${totalPaginas} >>`;
                objetos[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
                objetos[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
                objetos[5] = `<< /Title (${escaparPdf(paraWinAnsi(meta.titulo))}) /Author (${escaparPdf(paraWinAnsi(meta.autor))}) /Subject (${escaparPdf(paraWinAnsi(meta.assunto))}) /Creator (${escaparPdf(paraWinAnsi(meta.criador))}) /Producer (PDFDoc - Sistema de Gestao de Estoque) /CreationDate (${dataPdf(new Date())}) >>`;

                for (let i = 0; i < totalPaginas; i++) {
                    const conteudo = paginas[i].join('\n');
                    const idPagina = 6 + i * 2;
                    const idConteudo = idPagina + 1;
                    objetos[idPagina] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${LARGURA_A4} ${ALTURA_A4}] /Resources << /Font << /H 3 0 R /HB 4 0 R >> >> /Contents ${idConteudo} 0 R >>`;
                    objetos[idConteudo] = `<< /Length ${conteudo.length} >>\nstream\n${conteudo}\nendstream`;
                }

                const maiorId = 5 + totalPaginas * 2;
                let saida = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
                const offsets = [];

                for (let id = 1; id <= maiorId; id++) {
                    offsets[id] = saida.length;
                    saida += `${id} 0 obj\n${objetos[id]}\nendobj\n`;
                }

                const inicioXref = saida.length;
                saida += `xref\n0 ${maiorId + 1}\n`;
                saida += '0000000000 65535 f \n';
                for (let id = 1; id <= maiorId; id++) {
                    saida += String(offsets[id]).padStart(10, '0') + ' 00000 n \n';
                }
                saida += `trailer\n<< /Size ${maiorId + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${inicioXref}\n%%EOF`;

                const bytes = new Uint8Array(saida.length);
                for (let i = 0; i < saida.length; i++) bytes[i] = saida.charCodeAt(i) & 0xFF;
                return bytes;
            },

            // Baixa o PDF no navegador
            salvar(nomeArquivo) {
                const bytes = api.bytes();
                const blob = new Blob([bytes], { type: 'application/pdf' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = /\.pdf$/i.test(nomeArquivo) ? nomeArquivo : nomeArquivo + '.pdf';
                document.body.appendChild(a);
                a.click();
                a.remove();
                setTimeout(() => URL.revokeObjectURL(url), 2000);
                return bytes.length;
            }
        };

        return api;
    }

    return { criar, larguraTexto, quebrarTexto, truncarTexto, paraWinAnsi };
})();
