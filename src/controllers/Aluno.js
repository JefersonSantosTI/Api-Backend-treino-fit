import mongoose from 'mongoose';

const ExercicioSchema = new mongoose.Schema({
  nome: { type: String, required: true },
  series: { type: Number, default: 4 },
  reps: { type: String, default: "10" },
  descanso: { type: String, default: "" }, // ✅ NOVO: a IA agora informa o descanso
  obs: { type: String, default: "" }
});

const RotinaDiariaSchema = new mongoose.Schema({
  dia: { type: String, enum: ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo'], required: true },
  foco: { type: String, default: "" }, // ✅ CORREÇÃO: antes o "foco" da IA era descartado pelo Mongoose
  exercicios: [ExercicioSchema]
});

const RefeicaoSchema = new mongoose.Schema({
  refeicao: { type: String, required: true },
  opcoes: [{ type: String }], // ✅ uma string por opção ("Opção 1: ... → P: 30g | ...")
  itens: { type: String, default: "" }, // ✅ compatibilidade com planos antigos feitos à mão
  horarioFoco: { type: String, default: "" }
});

const CheckinSchema = new mongoose.Schema({
  data: { type: String, required: true },
  diaSemana: { type: String, required: true },
  feedback: {
    intensidade: String,
    carga: String,
    comentario: String
  },
  respostaPersonal: { type: String, default: "" }
}, { timestamps: true });

const AlunoSchema = new mongoose.Schema({
  personalId: { type: String, required: true, index: true },
  nome: { type: String, required: true },
  whatsapp: { type: String, required: true, unique: true },
  objetivo: { type: String, default: 'Emagrecimento' },
  statusTreino: { type: String, enum: ['Pendente', 'Rascunho IA', 'Enviado'], default: 'Pendente' },
  statusConta: { type: String, enum: ['Ativo', 'Off'], default: 'Ativo' },

  peso: { type: Number },
  altura: { type: Number },
  idade: { type: Number },
  genero: { type: String, default: '' }, // vazio = não informado (treino equilibrado + aviso)
  nivel: { type: String, default: 'Intermediário' },
  diasTreino: { type: String, default: '5' },
  horarioTreino: { type: String, default: '' }, // ✅ NOVO: melhora o posicionamento de pré/pós-treino
  trabalhoInicio: { type: String, default: '' }, // ✅ NOVO: expediente "HH:MM" (refeições em volta do trabalho)
  trabalhoFim: { type: String, default: '' },
  rotinaDia: { type: String, default: '' }, // "sentado" | "em_pe" | "pesado": ajusta o gasto diário
  restricoes: { type: String, default: '' },
  lesoes: { type: String, default: '' },

  medidas: { type: mongoose.Schema.Types.Mixed, default: {} },

  treinoSemanal: [RotinaDiariaSchema],
  dietaPrescrita: [RefeicaoSchema],
  metaAgua: { type: String, default: 'Não calculada' },

  // ✅ NOVO: números e alertas que a IA usou (TMB, GET, macros, alertas, avisos)
  // Mostre isso no painel do personal para ele revisar antes de enviar.
  resumoIA: { type: mongoose.Schema.Types.Mixed, default: null },

  // Plano gerado pela IA esperando o personal aprovar.
  // select: false -> nunca sai nas respostas que o aluno recebe
  planoRascunho: { type: mongoose.Schema.Types.Mixed, default: null, select: false },

  // Histórico de avaliações: peso, medidas (com % de gordura) e as 7 dobras em mm
  avaliacoes: [{
    _id: false,
    data: { type: Date, default: Date.now },
    peso: Number,
    objetivo: String,
    medidas: { type: mongoose.Schema.Types.Mixed, default: {} },
    dobras: { type: mongoose.Schema.Types.Mixed }
  }],

  lembreteAgua: {
    ativo: { type: Boolean, default: false },
    horaInicio: { type: Number, default: 8, min: 0, max: 23 },
    horaFim: { type: Number, default: 22, min: 0, max: 23 },
    intervaloHoras: { type: Number, default: 2, min: 1, max: 12 },
    tipoFrequencia: { type: String, enum: ['Diário', 'Mensal', 'Definitivo'], default: 'Definitivo' },
    pushSubscription: { type: mongoose.Schema.Types.Mixed, default: null },
    pushSubscriptions: { type: [mongoose.Schema.Types.Mixed], default: [] }, // ✅ NOVO: um por aparelho (celular, PC...)
    ultimoEnvio: { type: Date, default: null }, // ✅ NOVO: evita notificação duplicada
    ativadoEm: { type: Date, default: null },   // ✅ NOVO: conta o prazo de "Apenas Hoje" e "Mensal"
    apiBase: { type: String, default: "" }      // ✅ NOVO: endereço da API para o botão "Bebi" da notificação
  },

  // ✅ NOVO: quanto o aluno já bebeu HOJE (zera sozinho quando muda o dia)
  aguaHoje: {
    data: { type: String, default: "" }, // "AAAA-MM-DD" no fuso de São Paulo
    ml: { type: Number, default: 0 }
  },

  checkins: [CheckinSchema],

  historicoCargas: [{
    data: Date,
    exercicio: String,
    carga: Number,
    esforco: String
  }]
}, { timestamps: true });

export default mongoose.model('Aluno', AlunoSchema, 'alunos');
