const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { distanciaEmMetros } = require('./geo');

// Ficheiro onde os dados ficam guardados
const ARQUIVO_DADOS = path.join(__dirname, 'dados.json');

// Dados iniciais do servidor
const DADOS_INICIAIS = {
    ocorrencias: [],
    versao: 0
};

// Ler os dados quando o servidor inicia
function carregarDados() {
    if (!fs.existsSync(ARQUIVO_DADOS)) {
        fs.writeFileSync(
            ARQUIVO_DADOS,
            JSON.stringify(DADOS_INICIAIS, null, 2)
        );

        return { ...DADOS_INICIAIS, ocorrencias: [] };
    }

    return JSON.parse(
        fs.readFileSync(ARQUIVO_DADOS, 'utf8')
    );
}

// Guardar os dados no ficheiro JSON
function guardarDados() {
    fs.writeFileSync(
        ARQUIVO_DADOS,
        JSON.stringify(dados, null, 2)
    );
}

// Dados mantidos em memória
const dados = carregarDados();

// Armazenar pedidos idempotentes
const idempotencias = new Map();


// Verificar a chave de idempotência
function verificarIdempotencia(req, res) {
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

    const identificador = `${req.cidadao}:${chave}`;
    const corpo = JSON.stringify(req.body);
    const anterior = idempotencias.get(identificador);

    // Remover chaves com mais de 24 horas
    if (anterior && Date.now() - anterior.criadaEm >= 86400000) {
        idempotencias.delete(identificador);
    } else if (anterior) {
        // Verificar se o corpo é igual
        if (anterior.corpo !== corpo) {
            res.status(409).json({
                codigo: 'CONFLICT',
                mensagem: 'A chave já foi utilizada com dados diferentes.'
            });
            return null;
        }

        // Devolver a resposta anterior
        res.set('Idempotent-Replayed', 'true');
        res.status(anterior.status).json(anterior.resposta);
        return null;
    }

    return { identificador, corpo };
}

// Guardar uma resposta bem-sucedida
function guardarIdempotencia(info, status, resposta) {
    idempotencias.set(info.identificador, {
        corpo: info.corpo,
        status,
        resposta,
        criadaEm: Date.now()
    });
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

app.use(express.json({ limit: '500kb' }));

// Servir os ficheiros da PWA
app.use(express.static(path.join(__dirname, 'public')));

// Resposta provisória para as operações ainda não implementadas
function naoImplementado(req, res) {
    return res.status(501).json({
        codigo: 'NOT_IMPLEMENTED',
        mensagem: 'Operação ainda não implementada neste sprint.'
    });
}

// 1. GET /v1/categorias
// 1. GET /v1/categorias

 // Categorias e respetivos raios de deteção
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

// Procurar ocorrências semelhantes
function procurarSemelhantes(categoria, localizacao, excluir = []) {
    const categoriaInfo = CATEGORIAS.find(c => c.id === categoria);

    if (!categoriaInfo) {
        return [];
    }

    return dados.ocorrencias
        .filter(ocorrencia =>
            ocorrencia.categoria === categoria &&
            ocorrencia.estado !== 'resolvida' &&
            !excluir.includes(ocorrencia.id) &&
            distanciaEmMetros(localizacao, ocorrencia.localizacao) <= categoriaInfo.raio
        )
        .map(ocorrencia => ({
            ocorrencia,
            distancia: distanciaEmMetros(localizacao, ocorrencia.localizacao)
        }))
        .sort((a, b) => a.distancia - b.distancia)
        .slice(0, 5);
}



app.get('/v1/ocorrencias/semelhantes', exigirCidadao, (req, res) => {
    const { categoria, lat, lng } = req.query;

    if (!categoria || lat === undefined || lng === undefined) {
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
        latitude < -90 || latitude > 90 ||
        longitude < -180 || longitude > 180
    ) {
        return res.status(400).json({
            codigo: 'PARAMETROS_INVALIDOS',
            mensagem: 'A localização indicada é inválida.'
        });
    }

    const candidatas = procurarSemelhantes(
        categoria,
        { lat: latitude, lng: longitude }
    );

    res.json({ candidatas });
});

// 3. GET /v1/ocorrencias
// 3. GET /v1/ocorrencias
app.get('/v1/ocorrencias', (req, res) => {
    res.json({
        ocorrencias: dados.ocorrencias,
        versao: dados.versao
    });
});

// 4. POST /v1/ocorrencias
app.post('/v1/ocorrencias', exigirCidadao, (req, res) => {
    const {
    categoria,
    descricao,
    localizacao,
    fotografia,
    recusadas = []
} = req.body;

    // Validar os dados recebidos
    const categoriaValida = CATEGORIAS.some(c => c.id === categoria);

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

    // Validar fotografia, quando enviada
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

    const imagemBase64 = fotografia.slice(prefixo.length);
    const tamanhoFotografia = Buffer.from(imagemBase64, 'base64').length;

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

    // Procurar ocorrências semelhantes
    const candidatas = procurarSemelhantes(
        categoria,
        localizacao,
        recusadas
    );

    // Verificar se já existe uma ocorrência semelhante
if (candidatas.length > 0) {
    const ocorrencia = candidatas[0].ocorrencia;

    // Verificar se este cidadão já comunicou a ocorrência
    if ((ocorrencia.cidadaos || []).includes(req.cidadao)) {
        return res.status(200).json({
            resultado: 'ja-comunicada',
            ocorrencia
        });
    }

    // Registar o novo cidadão
    if (!ocorrencia.cidadaos) {
        ocorrencia.cidadaos = [];
    }

    ocorrencia.cidadaos.push(req.cidadao);

    // Atualizar o número de comunicações
    ocorrencia.comunicacoes++;

    // Atualizar versão e data
    dados.versao++;
    ocorrencia.versao = dados.versao;
    ocorrencia.atualizadaEm = new Date().toISOString();

    guardarDados();

    return res.status(200).json({
        resultado: 'reforcada',
        ocorrencia
    });
}

    // Criar uma nova ocorrência
const agora = new Date().toISOString();

dados.versao++;

const novaOcorrencia = {
    id: crypto.randomUUID(),
    categoria,
    descricao: descricao.trim(),
    localizacao,
    temFotografia: Boolean(fotografia),
    fotografia: fotografia || null,
    estado: 'por tratar',
    comunicacoes: 1,
    criadaEm: agora,
    atualizadaEm: agora,
    versao: dados.versao,
    cidadaos: [req.cidadao]
};

// Guardar a ocorrência
dados.ocorrencias.push(novaOcorrencia);
guardarDados();

// Responder com a ocorrência criada
return res.status(201).json({
    resultado: 'criada',
    ocorrencia: novaOcorrencia
});

});

// 5. POST /v1/ocorrencias/:id/reforcos
app.post('/v1/ocorrencias/:id/reforcos', exigirCidadao, (req, res) => {
    const { id } = req.params;

    // Procurar a ocorrência
    const ocorrencia = dados.ocorrencias.find(o => o.id === id);

    // Verificar se existe
    if (!ocorrencia) {
        return res.status(404).json({
            codigo: 'NOT_FOUND',
            mensagem: 'Ocorrência não encontrada.'
        });
    }

    // Verificar se já está resolvida
    if (ocorrencia.estado === 'resolvida') {
        return res.status(410).json({
            codigo: 'GONE',
            mensagem: 'Esta ocorrência já foi resolvida.'
        });
    }

    // Verificar se o cidadão já comunicou
    if ((ocorrencia.cidadaos || []).includes(req.cidadao)) {
        return res.status(200).json({
            resultado: 'ja-comunicada',
            ocorrencia
        });
    }

    // Registar o cidadão
    if (!ocorrencia.cidadaos) {
        ocorrencia.cidadaos = [];
    }

    ocorrencia.cidadaos.push(req.cidadao);

    // Atualizar comunicações, versão e data
    ocorrencia.comunicacoes++;
    dados.versao++;
    ocorrencia.versao = dados.versao;
    ocorrencia.atualizadaEm = new Date().toISOString();

    guardarDados();

    return res.status(201).json({
        resultado: 'reforcada',
        ocorrencia
    });
});

// 6. GET /v1/ocorrencias/:id/fotografia
app.get('/v1/ocorrencias/:id/fotografia', (req, res) => {
    const { id } = req.params;

    // Procurar a ocorrência
    const ocorrencia = dados.ocorrencias.find(o => o.id === id);

    if (!ocorrencia || !ocorrencia.fotografia) {
        return res.status(404).json({
            codigo: 'NOT_FOUND',
            mensagem: 'Fotografia não encontrada.'
        });
    }

    // Extrair os dados da fotografia
    const imagemBase64 = ocorrencia.fotografia.split(',')[1];
    const imagem = Buffer.from(imagemBase64, 'base64');

    // Enviar a fotografia como JPEG
    res.set('Content-Type', 'image/jpeg');
    res.set('Cache-Control', 'no-store');

    return res.send(imagem);
});

// 7. GET /v1/ocorrencias/alteracoes
app.get('/v1/ocorrencias/alteracoes', exigirCidadao, (req, res) => {
    const desde = Number(req.query.desde || 0);

    // Validar o cursor
    if (!Number.isInteger(desde) || desde < 0) {
        return res.status(400).json({
            codigo: 'PARAMETROS_INVALIDOS',
            mensagem: 'O cursor indicado é inválido.'
        });
    }

    // Procurar alterações das ocorrências deste cidadão
    const alteracoes = dados.ocorrencias.filter(ocorrencia =>
        (ocorrencia.cidadaos || []).includes(req.cidadao) &&
        ocorrencia.versao > desde
    );

    // Determinar o cursor seguinte
    const cursor = alteracoes.reduce(
        (maior, ocorrencia) => Math.max(maior, ocorrencia.versao),
        desde
    );

    res.set('Cache-Control', 'no-store');

    return res.json({
        alteracoes,
        cursor
    });
});

// 8. PATCH /v1/admin/ocorrencias/:id
// 8. PATCH /v1/admin/ocorrencias/:id
app.patch('/v1/admin/ocorrencias/:id', (req, res) => {
    // Verificar o token de administrador
    const token = req.get('X-Admin-Token');

    if (!process.env.ADMIN_TOKEN || token !== process.env.ADMIN_TOKEN) {
        return res.status(403).json({
            codigo: 'FORBIDDEN',
            mensagem: 'Acesso administrativo não autorizado.'
        });
    }

    // Procurar a ocorrência
    const { id } = req.params;
    const ocorrencia = dados.ocorrencias.find(o => o.id === id);

    if (!ocorrencia) {
        return res.status(404).json({
            codigo: 'NOT_FOUND',
            mensagem: 'Ocorrência não encontrada.'
        });
    }

    // Validar o novo estado
    const { estado } = req.body;

    if (typeof estado !== 'string' || !estado.trim()) {
        return res.status(400).json({
            codigo: 'PARAMETROS_INVALIDOS',
            mensagem: 'É necessário indicar um estado válido.'
        });
    }

    // Atualizar o estado, versão e data
    ocorrencia.estado = estado.trim();
    dados.versao++;
    ocorrencia.versao = dados.versao;
    ocorrencia.atualizadaEm = new Date().toISOString();

    // Guardar os dados
    guardarDados();

    res.set('Cache-Control', 'no-store');

    return res.status(200).json(ocorrencia);
});

// Resposta para rotas inexistentes
app.use((req, res) => {
    res.status(404).json({
        codigo: 'NOT_FOUND',
        mensagem: 'Rota não encontrada.'
    });
});

// Iniciar servidor
app.listen(PORT, () => {
    console.log(`Servidor Reporta a funcionar em http://localhost:${PORT}`);
});