const express = require('express');
const path = require('path');
const mongoose = require('mongoose');
const { distanciaEmMetros } = require('./geo');

const {
    Ocorrencia,
    Fotografia,
    ChaveIdempotencia,
    Contador
} = require('./modelos');

// Serializar operações de escrita
let fila = Promise.resolve();

function serializar(fn) {
    const tarefa = fila.then(fn);
    fila = tarefa.catch(() => {});
    return tarefa;
}

function emFila(fn) {
    return (req, res) => serializar(() => fn(req, res));
}

// Gerar identificadores e versões atomicamente
async function proximo(nome) {
    const contador = await Contador.findOneAndUpdate(
        { _id: nome },
        { $inc: { valor: 1 } },
        { upsert: true, new: true }
    );

    return contador.valor;
}

// Converter uma ocorrência para o formato público da API
function publica(o) {
    const {
        id,
        categoria,
        descricao,
        localizacao,
        temFotografia,
        estado,
        comunicacoes,
        criadaEm,
        atualizadaEm,
        versao
    } = o;

    return {
        id,
        categoria,
        descricao,
        localizacao: {
            lat: localizacao.lat,
            lng: localizacao.lng,
            ...(localizacao.precisao === undefined
                ? {}
                : { precisao: localizacao.precisao })
        },
        temFotografia,
        estado,
        comunicacoes,
        criadaEm,
        atualizadaEm,
        versao
    };
}

// Reforçar uma ocorrência atomicamente
async function reforcar(id, cidadao) {
    const versao = await proximo('versao');

    const resultado = await Ocorrencia.updateOne(
        {
            id,
            estado: { $ne: 'resolvida' },
            cidadaos: { $ne: cidadao }
        },
        {
            $inc: { comunicacoes: 1 },
            $addToSet: { cidadaos: cidadao },
            $set: {
                versao,
                atualizadaEm: new Date()
            }
        }
    );

    const ocorrencia = await Ocorrencia.findOne({ id }).lean();

    if (!ocorrencia) {
        return {
            status: 404,
            resposta: {
                codigo: 'NOT_FOUND',
                mensagem: 'Ocorrência não encontrada.'
            }
        };
    }

    if (ocorrencia.estado === 'resolvida') {
        return {
            status: 410,
            resposta: {
                codigo: 'GONE',
                mensagem: 'Esta ocorrência já foi resolvida.'
            }
        };
    }

    return {
        status: resultado.modifiedCount ? 201 : 200,
        resposta: {
            resultado: resultado.modifiedCount
                ? 'reforcada'
                : 'ja-comunicada',
            ocorrencia: publica(ocorrencia)
        }
    };
}

// Simulação de perda da primeira resposta
let perdaRespostaSimulada = false;

function enviarResposta(req, res, status, resposta) {
    if (
        process.env.SIMULAR_PERDA_RESPOSTA === '1' &&
        !perdaRespostaSimulada
    ) {
        perdaRespostaSimulada = true;
        return req.socket.destroy();
    }

    return res.status(status).json(resposta);
}

// Verificar a chave de idempotência
async function verificarIdempotencia(req, res) {
    const chave = req.get('Idempotency-Key');

    const uuidValido =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

    if (!chave || !uuidValido.test(chave)) {
        res.status(400).json({
            codigo: 'PARAMETROS_INVALIDOS',
            mensagem: 'É necessário indicar uma chave de idempotência válida.'
        });

        return null;
    }

    const filtro = {
        cidadao: req.cidadao,
        chave
    };

    const corpo = JSON.stringify([
        req.method,
        req.path,
        req.body ?? {}
    ]);

    // Remover chaves expiradas
    await ChaveIdempotencia.deleteOne({
        ...filtro,
        criadaEm: {
            $lte: new Date(Date.now() - 86400000)
        }
    });

    const anterior = await ChaveIdempotencia
        .findOne(filtro)
        .lean();

    if (anterior) {
        repetir(res, anterior, corpo);
        return null;
    }

    return {
        ...filtro,
        corpo
    };
}

// Repetir uma resposta anteriormente guardada
function repetir(res, anterior, corpo) {
    if (anterior.corpo !== corpo) {
        return res.status(409).json({
            codigo: 'CONFLICT',
            mensagem: 'A chave já foi utilizada com dados diferentes.'
        });
    }

    return res
        .set('Idempotent-Replayed', 'true')
        .status(anterior.status)
        .json(anterior.resposta);
}

// Guardar a chave depois de uma operação bem-sucedida
async function guardarEEnviar(req, res, info, status, resposta) {
    try {
        await ChaveIdempotencia.create({
            ...info,
            status,
            resposta
        });
    } catch (erro) {
        if (erro.code !== 11000) {
            throw erro;
        }

        const anterior = await ChaveIdempotencia.findOne({
            cidadao: info.cidadao,
            chave: info.chave
        }).lean();

        if (!anterior) {
            throw erro;
        }

        return repetir(res, anterior, info.corpo);
    }

    return enviarResposta(req, res, status, resposta);
}

// Validar a identificação do cidadão
function exigirCidadao(req, res, next) {
    const cidadao = req.get('X-Cidadao');

    const uuidValido =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

    if (!cidadao || !uuidValido.test(cidadao)) {
        return res.status(401).json({
            codigo: 'UNAUTHORIZED',
            mensagem: 'É necessário um identificador de cidadão válido.'
        });
    }

    req.cidadao = cidadao;
    next();
}

const app = express();
const PORT = process.env.PORT || 3000;

// Não guardar respostas da API na cache
app.use('/v1', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
});

app.use(express.json({ limit: '500kb' }));

// Simular respostas 503
let pedidos503Restantes = Math.max(
    0,
    Number.parseInt(process.env.SIMULAR_503 || '0', 10) || 0
);

app.use((req, res, next) => {
    if (
        req.method === 'POST' &&
        req.path.startsWith('/v1/') &&
        pedidos503Restantes > 0
    ) {
        pedidos503Restantes--;

        res.set('Retry-After', '2');

        return res.status(503).json({
            codigo: 'SERVICO_INDISPONIVEL',
            mensagem: 'Serviço temporariamente indisponível. Tente novamente.'
        });
    }

    next();
});

// Servir os ficheiros da PWA
app.use(express.static(path.join(__dirname, 'public')));

// Categorias e raios de deteção
const CATEGORIAS = [
    { id: 'buraco', nome: 'Buraco', raio: 15 },
    { id: 'semaforo', nome: 'Semáforo', raio: 40 },
    { id: 'iluminacao', nome: 'Iluminação', raio: 20 },
    { id: 'sinalizacao', nome: 'Sinalização', raio: 20 },
    { id: 'outro', nome: 'Outro', raio: 10 }
];

// 1. GET /v1/categorias
app.get('/v1/categorias', (req, res) => {
    res.json(CATEGORIAS);
});

// Função pura para procurar ocorrências semelhantes
function procurarSemelhantes(
    categoria,
    localizacao,
    excluir = [],
    ocorrencias = []
) {
    const categoriaInfo = CATEGORIAS.find(
        c => c.id === categoria
    );

    if (!categoriaInfo) {
        return [];
    }

    return ocorrencias
        .filter(ocorrencia =>
            ocorrencia.categoria === categoria &&
            ocorrencia.estado !== 'resolvida' &&
            !excluir.includes(ocorrencia.id) &&
            distanciaEmMetros(
                localizacao,
                ocorrencia.localizacao
            ) <= categoriaInfo.raio
        )
        .map(ocorrencia => ({
            ocorrencia: publica(ocorrencia),
            distancia: distanciaEmMetros(
                localizacao,
                ocorrencia.localizacao
            )
        }))
        .sort((a, b) => a.distancia - b.distancia)
        .slice(0, 5);
}

// 2. GET /v1/ocorrencias/semelhantes
app.get(
    '/v1/ocorrencias/semelhantes',
    exigirCidadao,
    async (req, res) => {
        const { categoria, lat, lng } = req.query;

        if (
            !categoria ||
            lat === undefined ||
            lng === undefined
        ) {
            return res.status(400).json({
                codigo: 'PARAMETROS_INVALIDOS',
                mensagem: 'É necessário indicar categoria, latitude e longitude.'
            });
        }

        const latitude = Number(lat);
        const longitude = Number(lng);

        if (
            !Number.isFinite(latitude) ||
            !Number.isFinite(longitude) ||
            latitude < -90 ||
            latitude > 90 ||
            longitude < -180 ||
            longitude > 180
        ) {
            return res.status(400).json({
                codigo: 'PARAMETROS_INVALIDOS',
                mensagem: 'A localização indicada é inválida.'
            });
        }

        const ocorrencias = await Ocorrencia.find({
            categoria,
            estado: { $ne: 'resolvida' }
        }).lean();

        const candidatas = procurarSemelhantes(
            categoria,
            { lat: latitude, lng: longitude },
            [],
            ocorrencias
        );

        res.json({ candidatas });
    }
);

// 3. GET /v1/ocorrencias
app.get('/v1/ocorrencias', async (req, res) => {
    const bbox = req.query.bbox;

    if (!bbox) {
        return res.status(400).json({
            codigo: 'PARAMETROS_INVALIDOS',
            mensagem: 'É necessário indicar os limites geográficos (bbox).'
        });
    }

    const limites = bbox.split(',').map(Number);

    if (
        limites.length !== 4 ||
        !limites.every(Number.isFinite)
    ) {
        return res.status(400).json({
            codigo: 'PARAMETROS_INVALIDOS',
            mensagem: 'Os limites geográficos são inválidos.'
        });
    }

    const [minLng, minLat, maxLng, maxLat] = limites;

    if (
        minLng < -180 || minLng > 180 ||
        maxLng < -180 || maxLng > 180 ||
        minLat < -90 || minLat > 90 ||
        maxLat < -90 || maxLat > 90 ||
        minLng > maxLng ||
        minLat > maxLat
    ) {
        return res.status(400).json({
            codigo: 'PARAMETROS_INVALIDOS',
            mensagem: 'Os limites geográficos são inválidos.'
        });
    }

    const ocorrencias = await Ocorrencia.find({
        estado: { $ne: 'resolvida' },
        'localizacao.lng': {
            $gte: minLng,
            $lte: maxLng
        },
        'localizacao.lat': {
            $gte: minLat,
            $lte: maxLat
        }
    }).lean();

    return res.status(200).json(
        ocorrencias.map(publica)
    );
});

// 4. POST /v1/ocorrencias
app.post(
    '/v1/ocorrencias',
    exigirCidadao,
    emFila(async (req, res) => {
        const infoIdempotencia =
            await verificarIdempotencia(req, res);

        if (!infoIdempotencia) {
            return;
        }

        const {
            categoria,
            descricao,
            localizacao,
            fotografia,
            recusadas = []
        } = req.body ?? {};

        const categoriaValida = CATEGORIAS.some(
            c => c.id === categoria
        );

        // Validar os dados da ocorrência
        if (
            !categoriaValida ||
            typeof descricao !== 'string' ||
            descricao.trim().length < 10 ||
            descricao.trim().length > 500 ||
            !localizacao ||
            !Number.isFinite(localizacao.lat) ||
            !Number.isFinite(localizacao.lng) ||
            localizacao.lat < -90 ||
            localizacao.lat > 90 ||
            localizacao.lng < -180 ||
            localizacao.lng > 180 ||
            !Array.isArray(recusadas)
        ) {
            return res.status(400).json({
                codigo: 'PARAMETROS_INVALIDOS',
                mensagem: 'Os dados da ocorrência são inválidos.'
            });
        }

        // Validar fotografia
        if (fotografia !== undefined) {
            const prefixo = 'data:image/jpeg;base64,';

            if (
                typeof fotografia !== 'string' ||
                !fotografia.startsWith(prefixo)
            ) {
                return res.status(400).json({
                    codigo: 'FOTOGRAFIA_INVALIDA',
                    mensagem: 'A fotografia deve estar no formato JPEG.'
                });
            }

            const imagemBase64 = fotografia.slice(
                prefixo.length
            );

            const tamanhoFotografia = Buffer.from(
                imagemBase64,
                'base64'
            ).length;

            if (
                !imagemBase64 ||
                !/^[A-Za-z0-9+/]*={0,2}$/.test(imagemBase64) ||
                tamanhoFotografia > 300 * 1024
            ) {
                return res.status(400).json({
                    codigo: 'FOTOGRAFIA_INVALIDA',
                    mensagem: 'A fotografia não pode ultrapassar 300 KB.'
                });
            }
        }

        // Consultar possíveis duplicados no MongoDB
        const ocorrencias = await Ocorrencia.find({
            categoria,
            estado: { $ne: 'resolvida' }
        }).lean();

        const candidatas = procurarSemelhantes(
            categoria,
            localizacao,
            recusadas,
            ocorrencias
        );

        // Reforçar uma ocorrência semelhante
        if (candidatas.length > 0) {
            const resultado = await reforcar(
                candidatas[0].ocorrencia.id,
                req.cidadao
            );

            if (resultado.status >= 400) {
                return res
                    .status(resultado.status)
                    .json(resultado.resposta);
            }

            return guardarEEnviar(
                req,
                res,
                infoIdempotencia,
                200,
                resultado.resposta
            );
        }

        // Criar uma nova ocorrência
        const id = await proximo('id');
        const versao = await proximo('versao');
        const agora = new Date();

        // Guardar fotografia numa coleção separada
        if (fotografia) {
            await Fotografia.create({
                ocorrenciaId: id,
                imagem: Buffer.from(
                    fotografia.split(',')[1],
                    'base64'
                )
            });
        }

        let novaOcorrencia;

        try {
            novaOcorrencia = await Ocorrencia.create({
                id,
                categoria,
                descricao: descricao.trim(),
                localizacao,
                temFotografia: Boolean(fotografia),
                estado: 'por tratar',
                comunicacoes: 1,
                criadaEm: agora,
                atualizadaEm: agora,
                versao,
                cidadaos: [req.cidadao]
            });
        } catch (erro) {
            if (fotografia) {
                await Fotografia.deleteOne({
                    ocorrenciaId: id
                });
            }

            throw erro;
        }

        return guardarEEnviar(
            req,
            res,
            infoIdempotencia,
            201,
            {
                resultado: 'criada',
                ocorrencia: publica(novaOcorrencia)
            }
        );
    })
);

// 5. POST /v1/ocorrencias/:id/reforcos
app.post(
    '/v1/ocorrencias/:id/reforcos',
    exigirCidadao,
    emFila(async (req, res) => {
        const infoIdempotencia =
            await verificarIdempotencia(req, res);

        if (!infoIdempotencia) {
            return;
        }

        const id = Number(req.params.id);

        if (!Number.isSafeInteger(id) || id < 1) {
            return res.status(404).json({
                codigo: 'NOT_FOUND',
                mensagem: 'Ocorrência não encontrada.'
            });
        }

        const resultado = await reforcar(
            id,
            req.cidadao
        );

        if (resultado.status >= 400) {
            return res
                .status(resultado.status)
                .json(resultado.resposta);
        }

        return guardarEEnviar(
            req,
            res,
            infoIdempotencia,
            resultado.status,
            resultado.resposta
        );
    })
);

// 6. GET /v1/ocorrencias/:id/fotografia
app.get(
    '/v1/ocorrencias/:id/fotografia',
    async (req, res) => {
        const id = Number(req.params.id);

        const fotografia = Number.isSafeInteger(id)
            ? await Fotografia.findOne({
                ocorrenciaId: id
            })
            : null;

        if (!fotografia) {
            return res.status(404).json({
                codigo: 'NOT_FOUND',
                mensagem: 'Fotografia não encontrada.'
            });
        }

        return res
            .type('image/jpeg')
            .send(Buffer.from(fotografia.imagem));
    }
);

// 7. GET /v1/ocorrencias/alteracoes
app.get(
    '/v1/ocorrencias/alteracoes',
    exigirCidadao,
    emFila(async (req, res) => {
        const desde = Number(req.query.desde || 0);

        if (!Number.isInteger(desde) || desde < 0) {
            return res.status(400).json({
                codigo: 'PARAMETROS_INVALIDOS',
                mensagem: 'O cursor indicado é inválido.'
            });
        }

        const ocorrencias = await Ocorrencia.find({
            cidadaos: req.cidadao,
            versao: { $gt: desde }
        })
            .sort({ versao: 1 })
            .lean();

        const alteracoes = ocorrencias.map(publica);

        const cursor = alteracoes.reduce(
            (maior, ocorrencia) =>
                Math.max(maior, ocorrencia.versao),
            desde
        );

        return res.json({
            alteracoes,
            cursor
        });
    })
);

// 8. PATCH /v1/admin/ocorrencias/:id
app.patch(
    '/v1/admin/ocorrencias/:id',
    emFila(async (req, res) => {
        const token = req.get('X-Admin-Token');

        if (
            !process.env.ADMIN_TOKEN ||
            token !== process.env.ADMIN_TOKEN
        ) {
            return res.status(403).json({
                codigo: 'FORBIDDEN',
                mensagem: 'Acesso administrativo não autorizado.'
            });
        }

        const id = Number(req.params.id);

        const ocorrencia = Number.isSafeInteger(id)
            ? await Ocorrencia.findOne({ id })
            : null;

        if (!ocorrencia) {
            return res.status(404).json({
                codigo: 'NOT_FOUND',
                mensagem: 'Ocorrência não encontrada.'
            });
        }

        const { estado } = req.body ?? {};

        if (
            typeof estado !== 'string' ||
            !estado.trim()
        ) {
            return res.status(400).json({
                codigo: 'PARAMETROS_INVALIDOS',
                mensagem: 'É necessário indicar um estado válido.'
            });
        }

        ocorrencia.estado = estado.trim();
        ocorrencia.versao = await proximo('versao');
        ocorrencia.atualizadaEm = new Date();

        await ocorrencia.save();

        return res.status(200).json(
            publica(ocorrencia)
        );
    })
);

// Resposta para rotas inexistentes
app.use((req, res) => {
    res.status(404).json({
        codigo: 'NOT_FOUND',
        mensagem: 'Rota não encontrada.'
    });
});

// Tratamento de erros
app.use((erro, req, res, next) => {
    if (res.headersSent) {
        return next(erro);
    }

    console.error(erro);

    const status =
        erro.status === 400 || erro.status === 413
            ? 400
            : 500;

    res.status(status).json({
        codigo: status === 400
            ? 'PARAMETROS_INVALIDOS'
            : 'ERRO_INTERNO',
        mensagem: status === 400
            ? 'Pedido inválido.'
            : 'Erro interno do servidor.'
    });
});

// Ligar ao MongoDB e iniciar o servidor
async function iniciar() {
    try {
        if (!process.env.MONGODB_URI) {
            throw new Error('MONGODB_URI não definida');
        }

        await mongoose.connect(
            process.env.MONGODB_URI,
            {
                serverSelectionTimeoutMS: 5000
            }
        );

        // Garantir que os índices estão criados
        await Promise.all([
            Ocorrencia,
            Fotografia,
            ChaveIdempotencia,
            Contador
        ].map(modelo => modelo.init()));

        app.listen(PORT, () => {
            console.log(
                `Servidor Reporta a funcionar em http://localhost:${PORT}`
            );
        });
    } catch (erro) {
        console.error(
            'Não foi possível iniciar o servidor com MongoDB:',
            erro.message
        );

        process.exit(1);
    }
}

iniciar();