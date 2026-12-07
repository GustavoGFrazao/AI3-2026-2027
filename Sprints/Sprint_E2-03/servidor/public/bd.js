const NOME_BD = 'reporta-bd';
const VERSAO_BD = 1;

let promessaBD;

// Abrir ou criar a base de dados IndexedDB
export function abrirBD() {
    if (!promessaBD) {
        promessaBD = new Promise((resolve, reject) => {
            const pedido = indexedDB.open(NOME_BD, VERSAO_BD);

            pedido.onupgradeneeded = () => {
                const bd = pedido.result;

                const ocorrencias = bd.createObjectStore(
                    'ocorrencias',
                    { keyPath: 'id' }
                );

                ocorrencias.createIndex(
                    'porEstado',
                    'estado'
                );

                const pendentes = bd.createObjectStore(
                    'pendentes',
                    {
                        keyPath: 'idLocal',
                        autoIncrement: true
                    }
                );

                pendentes.createIndex(
                    'porCidadao',
                    'cidadao'
                );

                const minhas = bd.createObjectStore(
                    'minhas',
                    { keyPath: 'idLocal' }
                );

                minhas.createIndex(
                    'porOcorrencia',
                    'ocorrenciaId'
                );

                bd.createObjectStore('meta');
            };

            pedido.onsuccess = () => {
                const bd = pedido.result;

                bd.onversionchange = () => {
                    bd.close();
                    promessaBD = null;
                };

                resolve(bd);
            };

            pedido.onerror = () => {
                promessaBD = null;
                reject(pedido.error);
            };
        });
    }

    return promessaBD;
}

// Executar uma transação
async function transacao(lojas, modo, operacao) {
    const bd = await abrirBD();

    return new Promise((resolve, reject) => {
        const tx = bd.transaction(lojas, modo);

        let resultado;

        tx.oncomplete = () => resolve(resultado);

        tx.onerror = () => reject(tx.error);

        tx.onabort = () => reject(
            tx.error || new Error('Transação cancelada.')
        );

        try {
            operacao(tx, valor => {
                resultado = valor;
            });
        } catch (erro) {
            tx.abort();
            reject(erro);
        }
    });
}

// Ler um valor da loja meta
export function lerMeta(chave) {
    return transacao(
        ['meta'],
        'readonly',
        (tx, devolver) => {
            const pedido = tx
                .objectStore('meta')
                .get(chave);

            pedido.onsuccess = () => {
                devolver(pedido.result);
            };
        }
    );
}

// Guardar um valor na loja meta
export function guardarMeta(chave, valor) {
    return transacao(
        ['meta'],
        'readwrite',
        tx => {
            tx.objectStore('meta').put(valor, chave);
        }
    );
}

// Obter ou gerar o UUID do cidadão
export function obterCidadao() {
    return transacao(
        ['meta'],
        'readwrite',
        (tx, devolver) => {
            const loja = tx.objectStore('meta');
            const pedido = loja.get('cidadao');

            pedido.onsuccess = () => {
                let cidadao = pedido.result;

                if (!cidadao) {
                    cidadao = crypto.randomUUID();

                    loja.put(cidadao, 'cidadao');
                }

                devolver(cidadao);
            };
        }
    );
}

// Guardar as categorias recebidas do servidor
export function guardarCategorias(categorias) {
    return guardarMeta('categorias', categorias);
}

// Ler as categorias guardadas localmente
export async function lerCategorias() {
    return await lerMeta('categorias') || [];
}

// Ler o cursor do cidadão
export async function lerCursor(cidadao) {
    return await lerMeta(`cursor:${cidadao}`) || 0;
}

// Acrescentar uma comunicação à fila de saída
export function acrescentarPendente(dados, cidadao) {
    return transacao(
        ['pendentes'],
        'readwrite',
        (tx, devolver) => {
            const pendente = {
                ...dados,
                cidadao,
                chave: crypto.randomUUID(),
                tentativas: 0,
                estado: 'pendente',
                erro: null,
                criadaEm: new Date().toISOString()
            };

            const pedido = tx
                .objectStore('pendentes')
                .add(pendente);

            pedido.onsuccess = () => {
                devolver(pedido.result);
            };
        }
    );
}

// Ler as pendentes de um cidadão
export async function lerPendentesDe(cidadao) {
    const pendentes = await transacao(
        ['pendentes'],
        'readonly',
        (tx, devolver) => {
            const pedido = tx
                .objectStore('pendentes')
                .index('porCidadao')
                .getAll(cidadao);

            pedido.onsuccess = () => {
                devolver(pedido.result);
            };
        }
    );

    return pendentes.sort(
        (a, b) => a.idLocal - b.idLocal
    );
}

// Registar uma tentativa de envio
export function registarTentativa(idLocal) {
    return transacao(
        ['pendentes'],
        'readwrite',
        tx => {
            const loja = tx.objectStore('pendentes');
            const pedido = loja.get(idLocal);

            pedido.onsuccess = () => {
                const pendente = pedido.result;

                if (!pendente) {
                    return;
                }

                pendente.tentativas++;
                pendente.ultimaTentativa =
                    new Date().toISOString();

                loja.put(pendente);
            };
        }
    );
}

// Marcar uma pendente com erro definitivo
export function marcarErro(idLocal, mensagem) {
    return transacao(
        ['pendentes'],
        'readwrite',
        tx => {
            const loja = tx.objectStore('pendentes');
            const pedido = loja.get(idLocal);

            pedido.onsuccess = () => {
                const pendente = pedido.result;

                if (!pendente) {
                    return;
                }

                pendente.estado = 'erro';
                pendente.erro = mensagem;

                loja.put(pendente);
            };
        }
    );
}

// Confirmar uma comunicação enviada
export function confirmarPendente(
    idLocal,
    resultado,
    ocorrencia
) {
    return transacao(
        ['pendentes', 'minhas', 'ocorrencias'],
        'readwrite',
        tx => {
            const pendentes = tx.objectStore('pendentes');
            const minhas = tx.objectStore('minhas');
            const ocorrencias = tx.objectStore('ocorrencias');

            const pedido = pendentes.get(idLocal);

            pedido.onsuccess = () => {
                const pendente = pedido.result;

                if (!pendente) {
                    return;
                }

                minhas.put({
                    idLocal,
                    cidadao: pendente.cidadao,
                    ocorrenciaId: ocorrencia.id,
                    resultado,
                    criadaEm: pendente.criadaEm
                });

                ocorrencias.put(ocorrencia);

                pendentes.delete(idLocal);
            };
        }
    );
}

// Aplicar alterações recebidas do servidor
export function aplicarAlteracoes(
    cidadao,
    alteracoes,
    cursor
) {
    return transacao(
        ['ocorrencias', 'meta'],
        'readwrite',
        tx => {
            const ocorrencias =
                tx.objectStore('ocorrencias');

            for (const ocorrencia of alteracoes) {
                ocorrencias.put(ocorrencia);
            }

            tx.objectStore('meta').put(
                cursor,
                `cursor:${cidadao}`
            );
        }
    );
}

// Ler todas as ocorrências locais
export function lerOcorrencias() {
    return transacao(
        ['ocorrencias'],
        'readonly',
        (tx, devolver) => {
            const pedido = tx
                .objectStore('ocorrencias')
                .getAll();

            pedido.onsuccess = () => {
                devolver(pedido.result);
            };
        }
    );
}

// Ler as comunicações confirmadas do cidadão
export async function lerMinhas(cidadao) {
    const minhas = await transacao(
        ['minhas'],
        'readonly',
        (tx, devolver) => {
            const pedido = tx
                .objectStore('minhas')
                .getAll();

            pedido.onsuccess = () => {
                devolver(pedido.result);
            };
        }
    );

    return minhas.filter(
        comunicacao => comunicacao.cidadao === cidadao
    );
}

// Remover uma pendente
export function removerPendente(idLocal) {
    return transacao(
        ['pendentes'],
        'readwrite',
        tx => {
            tx.objectStore('pendentes').delete(idLocal);
        }
    );
}