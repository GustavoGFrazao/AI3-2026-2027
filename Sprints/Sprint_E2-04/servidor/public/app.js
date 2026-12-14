
import {
    abrirBD,
    obterCidadao,
    guardarCategorias,
    lerPendentesDe,
    lerMinhas,
    lerOcorrencias
} from './bd.js';

import {
    iniciarFormulario
} from './formulario.js';

let cidadao;
let registoSW;

let falhas = 0;
let temporizador;

async function pedirPersistenciaArmazenamento() {
    if (!navigator.storage?.persist) {
        console.warn(
            'O browser não suporta o pedido de persistência.'
        );
        return false;
    }

    try {
        const concedida = await navigator.storage.persist();

        console.info(
            'Persistência do armazenamento:',
            concedida ? 'concedida' : 'não concedida'
        );

        return concedida;

    } catch (erro) {
        console.error(
            'Não foi possível pedir persistência:',
            erro
        );

        return false;
    }
}

function atualizarLigacao() {
    document.getElementById(
        'estado-ligacao'
    ).textContent = navigator.onLine
        ? 'Online'
        : 'Offline';
}

// Registar sincronização em segundo plano
async function pedirSync() {
    if (!registoSW) {
        return;
    }

    try {
        if (registoSW.sync) {
            await registoSW.sync.register(
                'sincronizar-reporta'
            );

            console.info(
                'Background Sync registado.'
            );

            return;
        }
    } catch (erro) {
        console.warn(
            'Não foi possível registar Background Sync:',
            erro
        );
    }

    // Plano B: sincronização pela página,
    // apenas quando existe ligação
    if (navigator.onLine) {
        const worker =
            navigator.serviceWorker.controller ||
            registoSW.active;

        worker?.postMessage({
            tipo: 'sincronizar'
        });
    }
}

async function atualizarComunicacoes() {
    const pendentes = await lerPendentesDe(cidadao);
    const minhas = await lerMinhas(cidadao);
    const ocorrencias = await lerOcorrencias();

    const lista = document.getElementById(
        'lista-comunicacoes'
    );

    const estadoSync = document.getElementById(
        'estado-sincronizacao'
    );

    const porEnviar = pendentes.filter(
        p => p.estado !== 'erro'
    ).length;

    const totalErros = pendentes.filter(
        p => p.estado === 'erro'
    ).length;

    if (!navigator.onLine) {
        estadoSync.textContent =
            `Sem ligação. Por enviar: ${porEnviar}`;

    } else if (falhas > 0) {
        estadoSync.textContent =
            `Falha temporária de sincronização. ` +
            `Por enviar: ${porEnviar}`;

    } else if (porEnviar > 0) {
        estadoSync.textContent =
            `A aguardar sincronização. ` +
            `Por enviar: ${porEnviar}`;

    } else {
        estadoSync.textContent =
            'Sincronizado. Por enviar: 0';
    }

    if (totalErros > 0) {
        estadoSync.textContent +=
            ` | Com erro: ${totalErros}`;
    }

    lista.replaceChildren();

    function acrescentarCartao(titulo, detalhe, classe) {
        const cartao = document.createElement('article');
        cartao.className = `comunicacao ${classe}`;

        const h3 = document.createElement('h3');
        h3.textContent = titulo;

        const p = document.createElement('p');
        p.textContent = detalhe;

        cartao.append(h3, p);
        lista.appendChild(cartao);
    }

    for (const pendente of pendentes) {
        const erro = pendente.estado === 'erro';

        acrescentarCartao(
            erro
                ? `Erro: ${pendente.erro}`
                : `Por enviar (${pendente.tentativas} tentativas)`,

            pendente.descricao ||
            `Ocorrência n.º ${pendente.ocorrenciaId}`,

            erro ? 'erro' : 'pendente'
        );
    }

    for (const minha of minhas) {
        const ocorrencia = ocorrencias.find(
            o => o.id === minha.ocorrenciaId
        );

        let titulo;

        if (minha.resultado === 'criada') {
            titulo = `Criada — n.º ${minha.ocorrenciaId}`;

        } else if (minha.resultado === 'reforcada') {
            titulo =
                `Juntada à n.º ${minha.ocorrenciaId} ` +
                `(${ocorrencia?.comunicacoes ?? '?'} comunicações)`;

        } else {
            titulo = 'Já tinha comunicado';
        }

        acrescentarCartao(
            titulo,
            `${ocorrencia?.descricao || ''} — ` +
            `Estado: ${ocorrencia?.estado || 'Desconhecido'}`,
            'confirmada'
        );
    }

    if (!pendentes.length && !minhas.length) {
        lista.textContent = 'Ainda não tens comunicações.';
    }
}

function tempoDeEspera(falhas) {
    return Math.min(
        60000,
        1000 * 2 ** Math.min(falhas, 6)
    ) + Math.random() * 1000;
}

async function iniciar() {
    try {
        await abrirBD();

        await pedirPersistenciaArmazenamento();

        cidadao = await obterCidadao();

        atualizarLigacao();

        if ('serviceWorker' in navigator) {
            navigator.serviceWorker.addEventListener(
                'message', async evento => {

                    const dados = evento.data;

                    if (dados.tipo === 'sincronizado') {
                        falhas = 0;

                        clearTimeout(temporizador);

                    } else if (
                        dados.tipo === 'erro-sincronizacao'
                    ) {
                        falhas++;

                        clearTimeout(temporizador);

                        temporizador = setTimeout(
                            pedirSync,
                            tempoDeEspera(falhas)
                        );
                    }

                    await atualizarComunicacoes();
                }
            );

            await navigator.serviceWorker.register(
                'sw.js', { type: 'module' }
            );

            registoSW = await navigator.serviceWorker.ready;
        }

        try {
            const resposta = await fetch('/v1/categorias', {
                cache: 'no-store'
            });

            if (resposta.ok) {
                await guardarCategorias(
                    await resposta.json()
                );
            }

        } catch (erro) {
            console.log(
                'Sem ligação. A utilizar dados locais.'
            );
        }

        await iniciarFormulario(cidadao, async () => {
            await atualizarComunicacoes();
            await pedirSync();
        });

        await atualizarComunicacoes();

        window.addEventListener('online', async () => {
            atualizarLigacao();

            await atualizarComunicacoes();
            await pedirSync();
        });

        window.addEventListener('offline', async () => {
            atualizarLigacao();

            await atualizarComunicacoes();
        });

        document.addEventListener(
            'visibilitychange', async () => {
                if (document.visibilityState === 'visible') {
                    await atualizarComunicacoes();
                    await pedirSync();
                }
            }
        );

        document.getElementById('sincronizar')
            .addEventListener('click', pedirSync);

        await pedirSync();

    } catch (erro) {
        console.error(
            'Erro ao iniciar a aplicação:', erro
        );
    }
}

window.addEventListener('load', iniciar);
