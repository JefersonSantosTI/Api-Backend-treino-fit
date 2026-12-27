import mongoose from 'mongoose';

const usuarioSchema = new mongoose.Schema({
    WhatsApp: { type: String, unique: true, required: true },
    nome: { type: String, default: "Guerreiro(a)" },
    pago: { type: Boolean, default: false },
    email: { type: String, default: "" },
    expiraEm: Date,
    dataPagamento: Date, // ✅ o webhook já gravava, mas o campo não existia no Schema
    ultimoPedidoKiwify: { type: String, default: "" }, // ✅ evita somar dias duas vezes se a Kiwify reenviar o mesmo aviso
    meta: { type: String, default: "Emagrecimento" },

    tipoConta: { type: String, enum: ["comum", "aluno"], default: "comum" },
    personalId: { type: mongoose.Schema.Types.ObjectId, ref: 'Personal', default: null },
    statusTreino: { type: String, enum: ["nenhum", "rascunho_ia", "enviado_personal"], default: "nenhum" },
    dietaCustomizada: { type: String, default: "" },

    peso: { type: Number, default: 0 },
    altura: { type: Number, default: 0 },
    idade: { type: Number, default: 25 },
    genero: { type: String, default: "" }, // vazio = não informado (treino equilibrado + aviso)

    nivel: { type: String, default: "Intermediário" },
    diasTreino: { type: String, default: "5" },
    horarioTreino: { type: String, default: "" }, // ✅ NOVO: "HH:MM" para a IA montar pré/pós-treino
    trabalhoInicio: { type: String, default: "" }, // ✅ NOVO: expediente "HH:MM"
    trabalhoFim: { type: String, default: "" },
    rotinaDia: { type: String, default: "" }, // "sentado" | "em_pe" | "pesado": ajusta o gasto diário
    restricoes: { type: String, default: "" },
    lesoes: { type: String, default: "" },

    dadosBiometricos: {
        peso: Number,
        altura: Number,
        idade: Number,
        meta: String
    },

    // ✅ NOVO: cada reavaliação guarda o peso (para mostrar a evolução)
    historicoPeso: [{
        _id: false,
        data: { type: Date, default: Date.now },
        peso: Number,
        meta: String
    }],

    // 💧 Lembrete de água (só plano pago). Mesmos campos do Aluno.
    lembreteAgua: {
        ativo: { type: Boolean, default: false },
        horaInicio: { type: Number, default: 8, min: 0, max: 23 },
        horaFim: { type: Number, default: 22, min: 0, max: 23 },
        intervaloHoras: { type: Number, default: 2, min: 1, max: 12 },
        tipoFrequencia: { type: String, enum: ['Diário', 'Mensal', 'Definitivo'], default: 'Definitivo' },
        // select: false -> as chaves dos aparelhos nunca saem nas respostas da API
        pushSubscriptions: { type: [mongoose.Schema.Types.Mixed], default: [], select: false },
        ultimoEnvio: { type: Date, default: null },
        ativadoEm: { type: Date, default: null },
        apiBase: { type: String, default: "" }
    },
    // Quanto já bebeu HOJE (zera sozinho quando muda o dia, no fuso de São Paulo)
    aguaHoje: {
        data: { type: String, default: "" },
        ml: { type: Number, default: 0 }
    },

    // ✨ Radar da IA (só plano pago): a análise do dia fica salva aqui e vale até a meia-noite de São Paulo
    radarIA: {
        data: { type: String, default: "" }, // "AAAA-MM-DD"
        status: { type: String, default: "" }, // "gerando" | "pronto" | "falhou"
        iniciadoEm: { type: Date, default: null },
        objetivo: { type: String, default: "" },
        assinatura: { type: String, default: "" }, // dados usados na análise: se mudarem (ex.: peso novo), ela é refeita
        geracoes: { type: Number, default: 0 }, // quantas vezes a IA escreveu hoje (tem limite)
        foco: { type: String, default: "" },
        dica: { type: String, default: "" },
        analise: { type: String, default: "" }
    },

    // 🍽️ Depois da reavaliação, o cardápio do chat é refeito com os dados novos quando a pessoa abre o chat
    atualizacaoCardapio: {
        status: { type: String, default: "" }, // "" | "pendente" | "gerando"
        iniciadoEm: { type: Date, default: null }
    },

    treinoCustomizado: { type: String, default: "" },
    treinoIA: { type: String, default: "" },
    planoEscolhido: String,
    historico: [
        {
            role: String,
            content: String,
            timestamp: { type: Date, default: Date.now }
        }
    ]
}, { timestamps: true });

export default mongoose.model('Usuario', usuarioSchema, 'usuários');
