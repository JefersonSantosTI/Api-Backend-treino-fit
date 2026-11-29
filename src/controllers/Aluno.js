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
  opcoes: [{ type: String, required: true }],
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
  genero: { type: String, default: 'Masculino' },
  nivel: { type: String, default: 'Intermediário' },
  diasTreino: { type: String, default: '5' },
  horarioTreino: { type: String, default: '' }, // ✅ NOVO: melhora o posicionamento de pré/pós-treino
  restricoes: { type: String, default: '' },
  lesoes: { type: String, default: '' },

  medidas: { type: mongoose.Schema.Types.Mixed, default: {} },

  treinoSemanal: [RotinaDiariaSchema],
  dietaPrescrita: [RefeicaoSchema],
  metaAgua: { type: String, default: 'Não calculada' },

  // ✅ NOVO: números e alertas que a IA usou (TMB, GET, macros, alertas, avisos)
  // Mostre isso no painel do personal para ele revisar antes de enviar.
  resumoIA: { type: mongoose.Schema.Types.Mixed, default: null },

  lembreteAgua: {
    ativo: { type: Boolean, default: false },
    horaInicio: { type: Number, default: 8, min: 0, max: 23 },
    horaFim: { type: Number, default: 22, min: 0, max: 23 },
    intervaloHoras: { type: Number, default: 2, min: 1, max: 12 },
    tipoFrequencia: { type: String, enum: ['Diário', 'Mensal', 'Definitivo'], default: 'Definitivo' },
    pushSubscription: { type: mongoose.Schema.Types.Mixed, default: null },
    ultimoEnvio: { type: Date, default: null } // ✅ NOVO: evita notificação duplicada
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
