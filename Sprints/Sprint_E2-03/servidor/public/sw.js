import {
    executarSincronizacao
} from './sincronizacao.js';

const CACHE_INTERFACE = 'interface-v1';

const FICHEIROS_INTERFACE = [
    '/',
    '/index.html',
    '/estilos.css',
    '/app.js',
    '/bd.js',
    '/formulario.js',
    '/sincronizacao.js',
    '/sw.js',
    '/manifest.webmanifest',
    '/icones/icon-192.png',
    '/icones/icon-512.png'
];

// Instalação: guardar a interface em cache
self.addEventListener('install', evento => {
    evento.waitUntil(
        (async () => {
            const cache = await caches.open(
                CACHE_INTERFACE
            );

            await cache.addAll(FICHEIROS_INTERFACE);

            await self.skipWaiting();

            console.log('Interface guardada em cache.');
        })()
    );
});

// Ativação: eliminar versões anteriores da cache
self.addEventListener('activate', evento => {
    evento.waitUntil(
        (async () => {
            const nomes = await caches.keys();

            await Promise.all(
                nomes
                    .filter(nome =>
                        nome.startsWith('interface-') &&
                        nome !== CACHE_INTERFACE
                    )
                    .map(nome => caches.delete(nome))
            );

            await self.clients.claim();

            console.log('Service Worker ativado.');
        })()
    );
});

// Intercetar pedidos
self.addEventListener('fetch', evento => {
    const pedido = evento.request;
    const url = new URL(pedido.url);

    // API: nunca utilizar a Cache API
    if (url.pathname.startsWith('/v1/')) {
        return;
    }

    // Recursos externos e mosaicos do mapa:
    // utilizar exclusivamente a rede
    if (url.origin !== self.location.origin) {
        return;
    }

    // Não intercetar pedidos diferentes de GET
    if (pedido.method !== 'GET') {
        return;
    }

    // Interface: estratégia cache-first
    evento.respondWith(
        (async () => {
            const cache = await caches.open(
                CACHE_INTERFACE
            );

            const guardado = await cache.match(pedido);

            if (guardado) {
                return guardado;
            }

            try {
                return await fetch(pedido);
            } catch (erro) {
                if (pedido.mode === 'navigate') {
                    const pagina = await cache.match(
                        '/index.html'
                    );

                    if (pagina) {
                        return pagina;
                    }
                }

                throw erro;
            }
        })()
    );
});

// Avisar todas as páginas abertas
async function avisarPaginas(mensagem) {
    const paginas = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true
    });

    for (const pagina of paginas) {
        pagina.postMessage(mensagem);
    }
}

// Impedir sincronizações simultâneas
let sincronizacaoAtual = null;

function sincronizar() {
    if (!sincronizacaoAtual) {
        sincronizacaoAtual = (async () => {
            try {
                const resultado =
                    await executarSincronizacao();

                await avisarPaginas(resultado);

                return resultado;

            } catch (erro) {
                await avisarPaginas({
                    ...erro.resultado,
                    tipo: 'erro-sincronizacao',
                    mensagem: erro.message
                });

                throw erro;

            } finally {
                sincronizacaoAtual = null;
            }
        })();
    }

    return sincronizacaoAtual;
}

// Background Sync
self.addEventListener('sync', evento => {
    if (evento.tag === 'sincronizar-reporta') {
        evento.waitUntil(sincronizar());
    }
});

// Plano B: sincronização pedida pela página
self.addEventListener('message', evento => {
    if (evento.data?.tipo === 'sincronizar') {
        evento.waitUntil(
            sincronizar().catch(erro => {
                console.error(
                    'Falha na sincronização:',
                    erro
                );
            })
        );
    }
});