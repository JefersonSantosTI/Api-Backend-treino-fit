import mongoose from 'mongoose';

const usuarioSchema = new mongoose.Schema({
    WhatsApp: { type: String, unique: true, required: true },
    nome: { type: String, default: "Guerreiro(a)" },
    pago: { type: Boolean, default: false },
    email: { type: String, default: "" },
    expiraEm: Date,
    dataPagamento: Date, // ✅ o webhook já gravava, mas o campo não existia no Schema
    meta: { type: String, default: "Emagrecimento" },

    tipoConta: { type: String, enum: ["comum", "aluno"], default: "comum" },
    personalId: { type: mongoose.Schema.Types.ObjectId, ref: 'Personal', default: null },
    statusTreino: { type: String, enum: ["nenhum", "rascunho_ia", "enviado_personal"], default: "nenhum" },
    dietaCustomizada: { type: String, default: "" },

    peso: { type: Number, default: 0 },
    altura: { type: Number, default: 0 },
    idade: { type: Number, default: 25 },
    genero: { type: String, default: "Masculino" },

    nivel: { type: String, default: "Intermediário" },
    diasTreino: { type: String, default: "5" },
    horarioTreino: { type: String, default: "" }, // ✅ NOVO: "HH:MM" para a IA montar pré/pós-treino
    trabalhoInicio: { type: String, default: "" }, // ✅ NOVO: expediente "HH:MM"
    trabalhoFim: { type: String, default: "" },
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
