
import {
    acrescentarPendente,
    lerCategorias,
    lerOcorrencias
} from './bd.js';

let localizacao = null;
let fotografia = null;
let categorias = [];
let mapa = null;
let marcador = null;

function atualizarMapa() {
    const elemento = document.getElementById('mapa');

    if (!navigator.onLine || !window.L || !localizacao) {
        elemento.hidden = true;
        return;
    }

    elemento.hidden = false;

    const ponto = [localizacao.lat, localizacao.lng];

    if (!mapa) {
        mapa = L.map('mapa').setView(ponto, 18);

        L.tileLayer(
            'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
            {
                maxZoom: 19,
                attribution: '&copy; OpenStreetMap contributors'
            }
        ).addTo(mapa);

        marcador = L.marker(ponto, {
            draggable: true
        }).addTo(mapa);

        marcador.on('dragend', () => {
            if (!localizacao) {
                return;
            }

            const posicao = marcador.getLatLng();

            localizacao.lat = posicao.lat;
            localizacao.lng = posicao.lng;

            document.getElementById(
                'estado-localizacao'
            ).textContent =
                `Latitude: ${localizacao.lat.toFixed(6)} | ` +
                `Longitude: ${localizacao.lng.toFixed(6)} | ` +
                `Precisão GPS: ${Math.round(localizacao.precisao)} m`;
        });

    } else {
        marcador.setLatLng(ponto);
        mapa.setView(ponto, 18);
    }

    mapa.invalidateSize();
}

window.addEventListener('offline', () => {
    document.getElementById('mapa').hidden = true;
});

window.addEventListener('online', atualizarMapa);


// Comprimir fotografia até 300 KB
async function comprimirFotografia(ficheiro) {
    const imagem = await createImageBitmap(ficheiro);
    const canvas = document.createElement('canvas');

    const escala = Math.min(
        1, 1600 / Math.max(imagem.width, imagem.height)
    );

    canvas.width = Math.max(
        1, Math.round(imagem.width * escala)
    );

    canvas.height = Math.max(
        1, Math.round(imagem.height * escala)
    );

    const contexto = canvas.getContext('2d');

    let qualidade = 0.9;

    try {
        while (true) {
            contexto.fillStyle = '#ffffff';

            contexto.fillRect(
                0, 0, canvas.width, canvas.height
            );

            contexto.drawImage(
                imagem, 0, 0, canvas.width, canvas.height
            );

            const blob = await new Promise(resolve => {
                canvas.toBlob(
                    resolve, 'image/jpeg', qualidade
                );
            });

            if (!blob) {
                throw new Error('Erro ao converter fotografia.');
            }

            if (blob.size <= 300000) {
                return blob;
            }

            if (qualidade > 0.3) {
                qualidade -= 0.1;
            } else {
                canvas.width = Math.max(
                    1, Math.round(canvas.width * 0.8)
                );

                canvas.height = Math.max(
                    1, Math.round(canvas.height * 0.8)
                );

                qualidade = 0.8;
            }
        }
    } finally {
        imagem.close();
    }
}


// Consultar ocorrências semelhantes no servidor
async function procurarSemelhantes(dados, cidadao) {
    if (!navigator.onLine) {
        return [];
    }

    const controlador = new AbortController();

    const temporizador = setTimeout(() => {
        controlador.abort();
    }, 3000);

    try {
        const parametros = new URLSearchParams({
            categoria: dados.categoria,
            lat: dados.localizacao.lat,
            lng: dados.localizacao.lng
        });

        const resposta = await fetch(
            `/v1/ocorrencias/semelhantes?${parametros}`,
            {
                method: 'GET',
                cache: 'no-store',
                headers: {
                    'X-Cidadao': cidadao
                },
                signal: controlador.signal
            }
        );

        if (!resposta.ok) {
            throw new Error(
                `Erro HTTP ${resposta.status}`
            );
        }

        const resultado = await resposta.json();

        if (!Array.isArray(resultado.candidatas)) {
            throw new Error('Resposta inválida da API.');
        }

        return resultado.candidatas;

    } catch (erro) {
        console.warn(
            'Não foi possível consultar semelhantes:',
            erro.message
        );

        return [];

    } finally {
        clearTimeout(temporizador);
    }
}


// Calcular a distância entre duas localizações GPS
function calcularDistancia(a, b) {
    const raioTerra = 6371000;

    const radianos = graus => graus * Math.PI / 180;

    const diferencaLat = radianos(b.lat - a.lat);
    const diferencaLng = radianos(b.lng - a.lng);

    const latitudeA = radianos(a.lat);
    const latitudeB = radianos(b.lat);

    const calculo =
        Math.sin(diferencaLat / 2) ** 2 +
        Math.cos(latitudeA) *
        Math.cos(latitudeB) *
        Math.sin(diferencaLng / 2) ** 2;

    return 2 * raioTerra * Math.atan2(
        Math.sqrt(calculo),
        Math.sqrt(1 - calculo)
    );
}


// Procurar ocorrências semelhantes guardadas localmente
async function procurarSemelhantesLocais(dados) {
    const ocorrencias = await lerOcorrencias();

    const categoriaSelecionada = categorias.find(
        item => item.id === dados.categoria
    );

    if (!categoriaSelecionada) {
        return [];
    }

    return ocorrencias
        .filter(ocorrencia =>
            ocorrencia.categoria === dados.categoria &&
            ocorrencia.estado !== 'resolvida' &&
            !(dados.recusadas || []).includes(ocorrencia.id)
        )
        .map(ocorrencia => ({
            ocorrencia,
            distancia: calcularDistancia(
                dados.localizacao,
                ocorrencia.localizacao
            )
        }))
        .filter(candidata =>
            candidata.distancia <= categoriaSelecionada.raio
        )
        .sort((a, b) => a.distancia - b.distancia);
}


// Inicializar formulário
export async function iniciarFormulario(
    cidadao,
    depoisDeGravar
) {
    const formulario = document.getElementById(
        'formulario-ocorrencia'
    );

    const categoria = document.getElementById('categoria');
    const descricao = document.getElementById('descricao');
    const inputFoto = document.getElementById('fotografia');

    const previsualizacao = document.getElementById(
        'previsualizacao'
    );

    const estadoFoto = document.getElementById(
        'estado-fotografia'
    );

    const estadoLocalizacao = document.getElementById(
        'estado-localizacao'
    );

    const avisoPrecisao = document.getElementById(
        'aviso-precisao'
    );

    const mensagem = document.getElementById(
        'mensagem-formulario'
    );

    const botao = document.getElementById('comunicar');

    const botaoGPS = document.getElementById(
        'obter-localizacao'
    );

    const secaoCandidatas = document.getElementById(
        'secao-candidatas'
    );

    const listaCandidatas = document.getElementById(
        'lista-candidatas'
    );

    let aComprimir = false;
    let aProcessar = false;
    let urlFoto = null;

    categorias = await lerCategorias();

    for (const item of categorias) {
        const opcao = document.createElement('option');

        opcao.value = item.id;
        opcao.textContent = item.nome;

        categoria.appendChild(opcao);
    }

    function bloquearFormulario(bloquear) {
        categoria.disabled = bloquear;
        descricao.disabled = bloquear;
        inputFoto.disabled = bloquear;
        botaoGPS.disabled = bloquear;
        botao.disabled = bloquear || aComprimir;

        if (marcador) {
            if (bloquear) {
                marcador.dragging.disable();
            } else {
                marcador.dragging.enable();
            }
        }
    }

    function verificarPrecisao() {
        const selecionada = categorias.find(
            item => item.id === categoria.value
        );

        avisoPrecisao.textContent = '';

        if (
            localizacao &&
            selecionada &&
            localizacao.precisao > selecionada.raio
        ) {
            avisoPrecisao.textContent =
                'A precisão do GPS é inferior à necessária ' +
                'para detetar ocorrências semelhantes.';
        }
    }

    categoria.addEventListener(
        'change', verificarPrecisao
    );


    // Limpar formulário depois de guardar
    function limparFormulario() {
        formulario.reset();

        fotografia = null;
        localizacao = null;

        previsualizacao.hidden = true;
        previsualizacao.removeAttribute('src');

        document.getElementById('mapa').hidden = true;

        if (urlFoto) {
            URL.revokeObjectURL(urlFoto);
            urlFoto = null;
        }

        estadoFoto.textContent = '';
        avisoPrecisao.textContent = '';

        estadoLocalizacao.textContent =
            'Localização ainda não obtida.';

        secaoCandidatas.hidden = true;
        listaCandidatas.replaceChildren();
    }


    // Guardar comunicação na IndexedDB
    async function guardarComunicacao(dados) {
        try {
            await acrescentarPendente(dados, cidadao);

        } catch (erro) {
            mensagem.textContent =
                'Erro ao guardar: ' + erro.message;

            secaoCandidatas.hidden = true;
            listaCandidatas.replaceChildren();

            aProcessar = false;
            bloquearFormulario(false);

            return;
        }

        limparFormulario();

        mensagem.textContent =
            dados.tipo === 'reforco'
                ? 'Reforço guardado no dispositivo.'
                : 'Comunicação guardada no dispositivo.';

        try {
            await depoisDeGravar();

        } catch (erro) {
            console.warn(
                'Comunicação guardada, mas falhou a atualização:',
                erro
            );

            mensagem.textContent +=
                ' A sincronização será tentada posteriormente.';

        } finally {
            aProcessar = false;
            bloquearFormulario(false);
        }
    }


    // Apresentar ocorrências candidatas
    function mostrarCandidatas(candidatas, dados) {
        listaCandidatas.replaceChildren();
        secaoCandidatas.hidden = false;

        mensagem.textContent =
            'Verifica se alguma das ocorrências corresponde ' +
            'ao problema que pretendes comunicar.';

        let decisaoTomada = false;

        async function escolher(comunicacao) {
            if (decisaoTomada) {
                return;
            }

            decisaoTomada = true;

            for (const elemento of
                listaCandidatas.querySelectorAll('button')
            ) {
                elemento.disabled = true;
            }

            await guardarComunicacao(comunicacao);
        }

        for (const candidata of candidatas) {
            const ocorrencia = candidata.ocorrencia;

            const cartao = document.createElement('article');
            cartao.className = 'candidata';

            const titulo = document.createElement('h3');

            const categoriaInfo = categorias.find(
                item => item.id === ocorrencia.categoria
            );

            titulo.textContent =
                `${categoriaInfo?.nome || ocorrencia.categoria}` +
                ` — n.º ${ocorrencia.id}`;

            cartao.appendChild(titulo);

            const texto = document.createElement('p');
            texto.textContent = ocorrencia.descricao;

            cartao.appendChild(texto);

            const distancia = document.createElement('p');

            distancia.textContent =
                `Distância: ${Math.round(candidata.distancia)} m`;

            cartao.appendChild(distancia);

            const comunicacoes = document.createElement('p');

            comunicacoes.textContent =
                `Comunicações: ${ocorrencia.comunicacoes}`;

            cartao.appendChild(comunicacoes);

            if (ocorrencia.temFotografia && navigator.onLine) {
                const imagem = document.createElement('img');

                imagem.src =
                    `/v1/ocorrencias/${ocorrencia.id}/fotografia`;

                imagem.alt = 'Fotografia da ocorrência';

                imagem.addEventListener('error', () => {
                    imagem.remove();
                });

                cartao.appendChild(imagem);
            }

            const botaoEsta = document.createElement('button');

            botaoEsta.type = 'button';
            botaoEsta.textContent = 'É esta';

            botaoEsta.addEventListener('click', () => {
                escolher({
                    tipo: 'reforco',
                    ocorrenciaId: ocorrencia.id
                });
            });

            const botaoOutra = document.createElement('button');

            botaoOutra.type = 'button';
            botaoOutra.textContent = 'É outra';
            botaoOutra.className = 'secundario';

            botaoOutra.addEventListener('click', () => {
                escolher({
                    ...dados,
                    recusadas: [
                        ...(dados.recusadas || []),
                        ocorrencia.id
                    ]
                });
            });

            cartao.appendChild(botaoEsta);
            cartao.appendChild(botaoOutra);

            listaCandidatas.appendChild(cartao);
        }

        const cancelar = document.createElement('button');

        cancelar.type = 'button';
        cancelar.textContent = 'Voltar ao formulário';
        cancelar.className = 'secundario';

        cancelar.addEventListener('click', () => {
            if (decisaoTomada) {
                return;
            }

            secaoCandidatas.hidden = true;
            listaCandidatas.replaceChildren();

            mensagem.textContent = '';

            aProcessar = false;
            bloquearFormulario(false);
        });

        listaCandidatas.appendChild(cancelar);

        secaoCandidatas.scrollIntoView({
            behavior: 'smooth'
        });
    }


    // Selecionar e comprimir fotografia
    inputFoto.addEventListener('change', async () => {
        fotografia = null;
        previsualizacao.hidden = true;

        if (urlFoto) {
            URL.revokeObjectURL(urlFoto);
            urlFoto = null;
        }

        const ficheiro = inputFoto.files[0];

        if (!ficheiro) {
            estadoFoto.textContent = '';
            return;
        }

        aComprimir = true;
        botao.disabled = true;
        inputFoto.disabled = true;

        estadoFoto.textContent = 'A comprimir fotografia...';

        try {
            fotografia = await comprimirFotografia(ficheiro);

            urlFoto = URL.createObjectURL(fotografia);

            previsualizacao.src = urlFoto;
            previsualizacao.hidden = false;

            estadoFoto.textContent =
                `Fotografia: ${Math.round(
                    fotografia.size / 1000
                )} KB`;

        } catch (erro) {
            estadoFoto.textContent =
                'Não foi possível processar a fotografia.';

            inputFoto.value = '';

        } finally {
            aComprimir = false;
            botao.disabled = aProcessar;
            inputFoto.disabled = aProcessar;
        }
    });


    // Obter localização GPS
    botaoGPS.addEventListener('click', () => {
        if (!navigator.geolocation) {
            estadoLocalizacao.textContent =
                'Geolocalização indisponível.';
            return;
        }

        botaoGPS.disabled = true;

        estadoLocalizacao.textContent =
            'A obter localização GPS...';

        navigator.geolocation.getCurrentPosition(
            posicao => {
                localizacao = {
                    lat: posicao.coords.latitude,
                    lng: posicao.coords.longitude,
                    precisao: posicao.coords.accuracy
                };

                estadoLocalizacao.textContent =
                    `Latitude: ${localizacao.lat.toFixed(6)} | ` +
                    `Longitude: ${localizacao.lng.toFixed(6)} | ` +
                    `Precisão: ${Math.round(
                        localizacao.precisao
                    )} m`;

                verificarPrecisao();
                atualizarMapa();

                botaoGPS.disabled = aProcessar;

                if (aProcessar && marcador) {
                    marcador.dragging.disable();
                }
            },

            erro => {
                estadoLocalizacao.textContent =
                    'Não foi possível obter a localização: ' +
                    erro.message;

                botaoGPS.disabled = aProcessar;
            },

            {
                enableHighAccuracy: true,
                timeout: 15000,
                maximumAge: 0
            }
        );
    });


    // Submeter formulário
    formulario.addEventListener('submit', async evento => {
        evento.preventDefault();

        if (aComprimir || aProcessar || botaoGPS.disabled) {
            return;
        }

        const texto = descricao.value.trim();

        if (
            !categorias.some(c => c.id === categoria.value) ||
            texto.length < 10 ||
            texto.length > 500
        ) {
            mensagem.textContent =
                'Verifica a categoria e a descrição.';
            return;
        }

        if (!localizacao) {
            mensagem.textContent =
                'É necessário obter a localização GPS.';
            return;
        }

        aProcessar = true;
        bloquearFormulario(true);

        const dados = {
            tipo: 'ocorrencia',
            categoria: categoria.value,
            descricao: texto,
            localizacao: { ...localizacao },
            fotografia,
            recusadas: []
        };


        // Sem rede: procurar ocorrências semelhantes localmente
        if (!navigator.onLine) {
            try {
                const candidatas =
                    await procurarSemelhantesLocais(dados);

                if (candidatas.length > 0) {
                    mostrarCandidatas(candidatas, dados);
                } else {
                    await guardarComunicacao(dados);
                }

            } catch (erro) {
                mensagem.textContent =
                    'Erro ao procurar ocorrências locais: ' +
                    erro.message;

                aProcessar = false;
                bloquearFormulario(false);
            }

            return;
        }


        mensagem.textContent =
            'A procurar ocorrências semelhantes...';

        try {
            const candidatas = await procurarSemelhantes(
                dados,
                cidadao
            );

            if (candidatas.length > 0) {
                mostrarCandidatas(candidatas, dados);
            } else {
                await guardarComunicacao(dados);
            }

        } catch (erro) {
            mensagem.textContent =
                'Erro: ' + erro.message;

            aProcessar = false;
            bloquearFormulario(false);
        }
    });
}
