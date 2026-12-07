const mongoose = require('mongoose');
const { Schema } = mongoose;

const opcoes = {
    versionKey: false,
    id: false
};

// Modelo de ocorrências
const ocorrencia = new Schema({
    id: {
        type: Number,
        required: true,
        unique: true
    },
    categoria: String,
    descricao: String,
    localizacao: {
        lat: Number,
        lng: Number,
        precisao: Number
    },
    temFotografia: Boolean,
    estado: String,
    comunicacoes: Number,
    criadaEm: Date,
    atualizadaEm: Date,
    versao: {
        type: Number,
        unique: true
    },
    cidadaos: [String]
}, opcoes);

ocorrencia.index({
    categoria: 1,
    estado: 1
});

// Modelo de fotografias
const fotografia = new Schema({
    ocorrenciaId: {
        type: Number,
        unique: true
    },
    imagem: Buffer
}, opcoes);

// Modelo de chaves de idempotência
const chave = new Schema({
    cidadao: String,
    chave: String,
    corpo: String,
    status: Number,
    resposta: Schema.Types.Mixed,
    criadaEm: {
        type: Date,
        default: Date.now
    }
}, opcoes);

chave.index(
    { cidadao: 1, chave: 1 },
    { unique: true }
);

// Eliminar chaves após 24 horas
chave.index(
    { criadaEm: 1 },
    { expireAfterSeconds: 86400 }
);

// Modelo de contadores
const contador = new Schema({
    _id: String,
    valor: Number
}, opcoes);

module.exports = {
    Ocorrencia: mongoose.model('Ocorrencia', ocorrencia),
    Fotografia: mongoose.model('Fotografia', fotografia),
    ChaveIdempotencia: mongoose.model('ChaveIdempotencia', chave),
    Contador: mongoose.model('Contador', contador)
};