import {
    obterCidadao,
    lerPendentesDe,
    registarTentativa,
    marcarErro,
    confirmarPendente,
    lerCursor,
    aplicarAlteracoes
} from './bd.js';

// Converter a fotografia Blob para Base64
function fotografiaParaBase64(blob) {
    return new Promise((resolve, reject) => {
        const leitor = new FileReader();

        leitor.onload = () => resolve(leitor.result);
        leitor.onerror = () => reject(leitor.error);

        leitor.readAsDataURL(blob);
    });
}

// Preparar o pedido de uma comunicação pendente
async function prepararPedido(pendente) {
    if (pendente.tipo === 'reforco') {
        return {
            url: `/v1/ocorrencias/${pendente.ocorrenciaId}/reforcos`,
            corpo: {}
        };
    }

    const corpo = {
        categoria: pendente.categoria,
        descricao: pendente.descricao,
        localizacao: pendente.localizacao,
        recusadas: pendente.recusadas || []
    };

    if (pendente.fotografia instanceof Blob) {
        corpo.fotografia = await fotografiaParaBase64(
            pendente.fotografia
        );
    }

    return {
        url: '/v1/ocorrencias',
        corpo
    };
}

// Executar a sincronização
export async function executarSincronizacao() {
    const cidadao = await obterCidadao();

    const resultado = {
        tipo: 'sincronizado',
        criadas: 0,
        reforcadas: 0,
        recusadas: 0,
        recebidas: 0,
        porEnviar: 0
    };

    try {
        const pendentes = await lerPendentesDe(cidadao);

        // PUSH: enviar as comunicações por ordem
        for (const pendente of pendentes) {
            if (pendente.estado === 'erro') {
                continue;
            }

            const { url, corpo } =
                await prepararPedido(pendente);

            await registarTentativa(pendente.idLocal);

            const resposta = await fetch(url, {
                method: 'POST',
                cache: 'no-store',
                headers: {
                    'Content-Type': 'application/json',
                    'X-Cidadao': cidadao,
                    'Idempotency-Key': pendente.chave
                },
                body: JSON.stringify(corpo)
            });

            // Comunicação aceite
            if (
                resposta.status === 200 ||
                resposta.status === 201
            ) {
                const dados = await resposta.json();

                await confirmarPendente(
                    pendente.idLocal,
                    dados.resultado,
                    dados.ocorrencia
                );

                if (dados.resultado === 'criada') {
                    resultado.criadas++;
                } else if (
                    dados.resultado === 'reforcada'
                ) {
                    resultado.reforcadas++;
                }

                continue;
            }

            // Erros definitivos
            if (
                [400, 404, 409, 410].includes(
                    resposta.status
                )
            ) {
                const dados = await resposta.json()
                    .catch(() => ({}));

                await marcarErro(
                    pendente.idLocal,
                    dados.mensagem ||
                    `Erro HTTP ${resposta.status}`
                );

                resultado.recusadas++;

                continue;
            }

            // Falta de autorização: parar sem apagar
            if (resposta.status === 401) {
                return resultado;
            }

            // Falha temporária: manter a pendente
            throw new Error(
                `Erro HTTP ${resposta.status}`
            );
        }

        // PULL: receber alterações do servidor
        const cursor = await lerCursor(cidadao);

        const resposta = await fetch(
            `/v1/ocorrencias/alteracoes?desde=${cursor}`,
            {
                cache: 'no-store',
                headers: {
                    'X-Cidadao': cidadao
                }
            }
        );

        if (resposta.status === 401) {
            return resultado;
        }

        if (!resposta.ok) {
            throw new Error(
                `Erro no pull: HTTP ${resposta.status}`
            );
        }

        const dados = await resposta.json();

        await aplicarAlteracoes(
            cidadao,
            dados.alteracoes,
            dados.cursor
        );

        resultado.recebidas = dados.alteracoes.length;

        return resultado;

    } catch (erro) {
        erro.resultado = resultado;
        throw erro;

    } finally {
        const restantes = await lerPendentesDe(cidadao);

        resultado.porEnviar = restantes.filter(
            p => p.estado !== 'erro'
        ).length;
    }
}