import mongoose from 'mongoose';
import { diaSP, extrairMlDaMeta, assinaturasDoAluno, servicoDoPush, enviarPushParaAparelhos, montarPayloadAgua } from "../services/lembreteAgua.service.js";
import Aluno from '../controllers/Aluno.js';
import Personal, { licencaAtiva } from '../controllers/Personal.js';
import { alturaEmMetros } from '../services/calculosNutricionais.js';
import obterRespostaReceitas from '../services/openai.service.js';
import {
  guardarRascunho, publicarRascunho, descartarRascunho, alunoParaPainelAntigo,
  registrarAvaliacao, fotoDaAvaliacao, lerDobras,
} from '../services/rascunhoPlano.service.js';

const LIMITE_ALUNOS_TESTE = Number(process.env.LIMITE_ALUNOS_TESTE || 2);

// =========================================================
// HELPERS
// =========================================================

// Guarda só dígitos, sem o 55 do Brasil (ex.: "11987654321")
export const normalizarWhatsapp = (valor) => {
  const digitos = String(valor || '').replace(/\D/g, '');
  return digitos.startsWith('55') && digitos.length >= 12 ? digitos.slice(2) : digitos;
};

// Busca tolerante a formatos antigos ("(11) 98765-4321", "+55...", sem o 9...)
// Retorna { aluno } ou { ambiguo: true } quando 2+ alunos batem nos 8 últimos dígitos
const buscarAlunoPorWhatsapp = async (valor) => {
  const sem55 = normalizarWhatsapp(valor);
  if (sem55.length < 8) return {};

  const exato = await Aluno.findOne({ whatsapp: { $in: [sem55, `55${sem55}`] } });
  if (exato) return { aluno: exato };

  // Últimos 8 dígitos, permitindo traços/espaços/parênteses entre eles, ancorado no fim
  const ultimos8 = sem55.slice(-8).split('').join('\\D*');
  const candidatos = await Aluno.find({ whatsapp: { $regex: `${ultimos8}\\D*$` } }).limit(2);
  if (candidatos.length > 1) return { ambiguo: true };
  return { aluno: candidatos[0] || null };
};

// Aceita o _id do Personal (padrão) ou, por compatibilidade, googleId/email
const buscarPersonal = (id) => {
  if (!id) return null;
  if (mongoose.isValidObjectId(id)) return Personal.findById(id);
  return Personal.findOne({ $or: [{ googleId: id }, { email: String(id).toLowerCase() }] });
};

// 🔒 Trava de plano: personal sem assinatura só pode ter LIMITE_ALUNOS_TESTE alunos
const verificarPlanoDoPersonal = async (personalId) => {
  const personal = await buscarPersonal(personalId);
  if (!personal) return { erro: 400, mensagem: 'Link inválido ou treinador não encontrado.' };
  // ✅ Antes olhava só assinaturaAtiva; agora também confere se a licença não venceu
  if (!licencaAtiva(personal)) {
    const total = await Aluno.countDocuments({ personalId: String(personalId) });
    if (total >= LIMITE_ALUNOS_TESTE) {
      return { erro: 403, mensagem: 'Limite de alunos do período de teste atingido.', limiteExcedido: true };
    }
  }
  return { personal };
};

// Monta o texto das medidas para a IA
const medidasEmTexto = (medidas) => {
  if (!medidas || Object.keys(medidas).length === 0) return '';
  const partes = Object.entries(medidas)
    .filter(([k, v]) => k !== 'percentualGordura' && k !== '_id' && v)
    .map(([k, v]) => `${k}: ${v}cm`);
  const bf = medidas.percentualGordura ? `BF estimado: ${medidas.percentualGordura}%. ` : '';
  return `${bf}${partes.length ? `Perímetros: ${partes.join(', ')}.` : ''}`.trim();
};

// Gera o plano IA e guarda como RASCUNHO no documento do aluno (sem salvar).
// O aluno só vê depois que o personal aprovar.
const aplicarPlanoIA = async (aluno, observacoes = '') => {
  const dadosIA = {
    nome: aluno.nome, peso: aluno.peso, altura: aluno.altura, idade: aluno.idade,
    meta: aluno.objetivo, genero: aluno.genero, nivel: aluno.nivel, diasTreino: aluno.diasTreino,
    horarioTreino: aluno.horarioTreino, trabalhoInicio: aluno.trabalhoInicio, trabalhoFim: aluno.trabalhoFim, rotinaDia: aluno.rotinaDia, restricoes: aluno.restricoes, lesoes: aluno.lesoes,
    percentualGordura: aluno.medidas?.percentualGordura,
  };
  const textoMedidas = medidasEmTexto(aluno.medidas);
  const mensagens = [{
    role: 'user',
    content: [textoMedidas && `Medidas atuais: ${textoMedidas}`, observacoes].filter(Boolean).join('\n') || `Plano completo para ${aluno.nome}.`,
  }];

  const plano = await obterRespostaReceitas(mensagens, dadosIA, 'personal_ia');

  guardarRascunho(aluno, plano);
  return plano;
};

// =========================================================
// CRUD / PORTAL
// =========================================================
export const criarAluno = async (req, res) => {
  try {
    const { nome, whatsapp, objetivo, personalId } = req.body;
    if (!nome || !whatsapp || !personalId) {
      return res.status(400).json({ mensagem: 'Nome, WhatsApp e Identificação do Treinador são obrigatórios.' });
    }

    const whats = normalizarWhatsapp(whatsapp);
    const { aluno: existe } = await buscarAlunoPorWhatsapp(whats);
    if (existe) return res.status(400).json({ mensagem: 'Este WhatsApp já está cadastrado na assessoria.' });

    const plano = await verificarPlanoDoPersonal(personalId);
    if (plano.erro) return res.status(plano.erro).json({ mensagem: plano.mensagem, limiteExcedido: plano.limiteExcedido });

    const novoAluno = await Aluno.create({
      personalId: String(personalId), nome, whatsapp: whats,
      objetivo: objetivo || 'Emagrecimento', statusTreino: 'Pendente', statusConta: 'Ativo',
      treinoSemanal: [], dietaPrescrita: [], checkins: []
    });
    res.status(201).json(novoAluno);
  } catch (error) { res.status(500).json({ mensagem: 'Erro ao criar aluno.', erro: error.message }); }
};

export const obterAlunosAssessoria = async (req, res) => {
  try {
    const { personalId } = req.query;
    if (!personalId) return res.status(400).json({ message: 'Acesso negado. ID do Personal ausente.' });

    // pushSubscription não precisa ir para o navegador do personal
    const alunos = await Aluno.find({ personalId }).select('-lembreteAgua.pushSubscription +planoRascunho').sort({ updatedAt: -1 });
    const lista = alunos.map((a) => a.toObject());
    res.status(200).json(req.query.rascunho === '1' ? lista : lista.map(alunoParaPainelAntigo));
  } catch (error) {
    res.status(500).json({ message: 'Erro.', erro: error.message });
  }
};

// LOGIN DO ALUNO NO PORTAL (por WhatsApp)
export const loginAluno = async (req, res) => {
  try {
    const valorDigitado = req.query.whatsapp || req.query.nome;
    if (!valorDigitado) return res.status(400).json({ mensagem: 'Parâmetro obrigatório.' });

    const { aluno, ambiguo } = await buscarAlunoPorWhatsapp(valorDigitado);
    if (ambiguo) {
      return res.status(409).json({ mensagem: 'Encontramos mais de um cadastro parecido. Digite o número completo com DDD.' });
    }
    if (!aluno) {
      return res.status(404).json({ mensagem: 'Aluno não encontrado. Peça para o Personal verificar seu cadastro.' });
    }
    if (aluno.statusConta === 'Off') {
      return res.status(403).json({ mensagem: 'Seu acesso está pausado. Fale com seu Personal.' });
    }
    res.status(200).json(aluno);
  } catch (error) {
    console.error("Erro no login:", error);
    res.status(500).json({ erro: error.message });
  }
};

export const prescreverTreino = async (req, res) => {
  try {
    const { id } = req.params;
    const { treinoSemanal, dietaPrescrita, metaAgua } = req.body;
    // Se havia rascunho da IA, o que o personal está enviando é ele (revisado): os números vão junto
    const comRascunho = await Aluno.findById(id).select('+planoRascunho').lean();
    const resumoDoRascunho = comRascunho?.planoRascunho ? { resumoIA: comRascunho.planoRascunho.resumoIA || null } : {};
    const alunoAtualizado = await Aluno.findByIdAndUpdate(
      id,
      { treinoSemanal, dietaPrescrita, metaAgua, statusTreino: 'Enviado', planoRascunho: null, ...resumoDoRascunho },
      { returnDocument: 'after', runValidators: true }
    );
    if (!alunoAtualizado) return res.status(404).json({ mensagem: 'Não encontrado.' });
    res.status(200).json(alunoAtualizado);
  } catch (error) { res.status(500).json({ erro: error.message }); }
};

// =========================================================
// FILA DE REVISÃO: aprovar publica o rascunho da IA; rejeitar descarta e mantém o plano atual
// body.geradoEm (opcional) = rascunho que o personal viu; se já houver outro mais novo, avisa
// =========================================================
const decidirRascunho = (acao) => async (req, res) => {
  try {
    const aluno = await Aluno.findById(req.params.id).select('+planoRascunho');
    if (!aluno) return res.status(404).json({ mensagem: 'Aluno não encontrado.' });
    if (aluno.statusTreino !== 'Rascunho IA') return res.status(409).json({ mensagem: 'Este plano já foi revisado. Atualize a lista.' });
    const { geradoEm } = req.body || {};
    if (geradoEm && geradoEm !== aluno.planoRascunho?.geradoEm) {
      return res.status(409).json({ mensagem: 'A IA gerou um plano mais novo para este aluno. Atualize a lista e revise de novo.' });
    }
    acao(aluno);
    await aluno.save();
    res.status(200).json(aluno);
  } catch (error) { res.status(500).json({ erro: error.message }); }
};
export const aprovarPlanoIA = decidirRascunho(publicarRascunho);
export const rejeitarPlanoIA = decidirRascunho(descartarRascunho);

export const registrarCheckin = async (req, res) => {
  try {
    const { id } = req.params;
    const { data, diaSemana, feedback } = req.body;

    const aluno = await Aluno.findById(id);
    if (!aluno) return res.status(404).json({ mensagem: 'Não encontrado.' });
    if (aluno.checkins.some(c => c.data === data)) return res.status(400).json({ mensagem: 'Check-in já realizado.' });

    aluno.checkins.unshift({ data, diaSemana, feedback });
    await aluno.save();
    res.status(200).json(aluno);
  } catch (error) { res.status(500).json({ erro: error.message }); }
};

export const atualizarStatusConta = async (req, res) => {
  try {
    const { id } = req.params;
    const { statusConta } = req.body;
    const alunoAtualizado = await Aluno.findByIdAndUpdate(id, { statusConta }, { returnDocument: 'after', runValidators: true });
    if (!alunoAtualizado) return res.status(404).json({ mensagem: 'Não encontrado.' });
    res.status(200).json(alunoAtualizado);
  } catch (error) { res.status(500).json({ erro: error.message }); }
};

export const deletarAluno = async (req, res) => {
  try {
    const { id } = req.params;
    await Aluno.findByIdAndDelete(id);
    res.status(200).json({ mensagem: 'Removido.' });
  } catch (error) { res.status(500).json({ erro: error.message }); }
};

// =========================================================
// MATRÍCULA PELO LINK DO PERSONAL (Anamnese + IA)
// ✅ Agora o aluno é salvo ANTES da IA. Se a OpenAI falhar, o cadastro
//    não se perde: fica "Pendente" e o personal usa o Botão Mágico depois.
// =========================================================
export const matricularViaLinkIA = async (req, res) => {
  try {
    const { nome, whatsapp, peso, altura, idade, genero, objetivo, nivel, diasTreino, horarioTreino, trabalhoInicio, trabalhoFim, rotinaDia, restricoes, lesoes, personalRef } = req.body;
    if (!nome || !whatsapp || !personalRef) return res.status(400).json({ mensagem: "Dados obrigatórios ou link inválido." });

    const whats = normalizarWhatsapp(whatsapp);
    const { aluno: existe } = await buscarAlunoPorWhatsapp(whats);
    if (existe) return res.status(400).json({ mensagem: "Já possui cadastro." });

    const plano = await verificarPlanoDoPersonal(personalRef);
    if (plano.erro) return res.status(plano.erro).json({ mensagem: plano.mensagem, limiteExcedido: plano.limiteExcedido });

    const novoAluno = new Aluno({
      personalId: String(personalRef),
      nome, whatsapp: whats, objetivo: objetivo || 'Emagrecimento',
      statusTreino: 'Pendente', statusConta: 'Ativo', checkins: [],
      genero, nivel, diasTreino, horarioTreino, trabalhoInicio, trabalhoFim, rotinaDia, restricoes, lesoes, peso, altura: alturaEmMetros(altura) || undefined, idade
    });
    registrarAvaliacao(novoAluno);
    await novoAluno.save();

    try {
      await aplicarPlanoIA(novoAluno);
      await novoAluno.save();
      // Quem recebe esta resposta é o aluno: o rascunho fica só com o personal
      const { planoRascunho, ...alunoSemRascunho } = novoAluno.toObject();
      return res.status(201).json({ mensagem: "Concluído!", aluno: alunoSemRascunho, emRevisao: Boolean(planoRascunho) });
    } catch (erroIA) {
      console.error("⚠️ Matrícula salva, mas a IA falhou:", erroIA.message);
      return res.status(201).json({
        mensagem: "Cadastro concluído! Seu personal vai finalizar seu plano em breve.",
        aluno: novoAluno, planoPendente: true
      });
    }
  } catch (error) { res.status(500).json({ erro: error.message }); }
};

// SALVA BIOMETRIA E MEDIDAS SEM APAGAR O TREINO MANUAL
export const atualizarBiometria = async (req, res) => {
  try {
    const { id } = req.params;
    const novosDados = req.body;

    const aluno = await Aluno.findById(id);
    if (!aluno) return res.status(404).json({ mensagem: "Aluno não encontrado no banco de dados." });

    const antes = fotoDaAvaliacao(aluno, aluno.resumoIA?.geradoEm || aluno.createdAt || new Date());

    aluno.peso = novosDados.peso !== undefined ? novosDados.peso : aluno.peso;
    aluno.altura = novosDados.altura !== undefined ? alturaEmMetros(novosDados.altura) || undefined : aluno.altura;
    aluno.idade = novosDados.idade !== undefined ? novosDados.idade : aluno.idade;
    aluno.objetivo = novosDados.meta || novosDados.objetivo || aluno.objetivo;
    aluno.nivel = novosDados.nivel || aluno.nivel;
    aluno.diasTreino = novosDados.diasTreino || aluno.diasTreino;
    aluno.horarioTreino = novosDados.horarioTreino ?? aluno.horarioTreino;
    aluno.trabalhoInicio = novosDados.trabalhoInicio ?? aluno.trabalhoInicio;
    aluno.trabalhoFim = novosDados.trabalhoFim ?? aluno.trabalhoFim;
    aluno.rotinaDia = novosDados.rotinaDia ?? aluno.rotinaDia;
    // ?? permite o personal APAGAR uma restrição/lesão (string vazia); com || isso não era possível
    aluno.restricoes = novosDados.restricoes ?? aluno.restricoes;
    aluno.lesoes = novosDados.lesoes ?? aluno.lesoes;
    aluno.genero = novosDados.genero || aluno.genero;

    if (novosDados.medidas) {
      aluno.medidas = novosDados.medidas;
      aluno.markModified('medidas'); // Mixed precisa disso para salvar alterações internas
    }
    registrarAvaliacao(aluno, antes, lerDobras(novosDados.dobras));

    await aluno.save();
    res.status(200).json(aluno);
  } catch (error) {
    console.error("Erro ao salvar biometria:", error);
    res.status(500).json({ erro: error.message });
  }
};

// BOTÃO MÁGICO IA (personal) — aceita req.body.observacoes (ex.: "aluno trabalha à noite")
export const gerarPlanoIAPersonal = async (req, res) => {
  try {
    const { id } = req.params;
    const aluno = await Aluno.findById(id).select('+planoRascunho');
    if (!aluno) return res.status(404).json({ mensagem: "Aluno não encontrado." });

    await aplicarPlanoIA(aluno, String(req.body?.observacoes || '').slice(0, 1000));
    await aluno.save();

    const rascunho = aluno.planoRascunho;
    res.status(200).json({
      treinoSemanal: rascunho.treinoSemanal,
      dietaPrescrita: rascunho.dietaPrescrita,
      metaAgua: rascunho.metaAgua,
      resumoIA: rascunho.resumoIA,
      planoRascunho: rascunho
    });
  } catch (error) {
    console.error("Erro Crítico no Botão Mágico IA:", error);
    res.status(500).json({ erro: error.message });
  }
};

// Lista de aparelhos do aluno (sem repetir o mesmo aparelho, no máximo os 5 mais recentes)
async function guardarAparelho(id, subscription) {
  await Aluno.updateOne({ _id: id }, { $pull: { 'lembreteAgua.pushSubscriptions': { endpoint: subscription.endpoint } } });
  await Aluno.updateOne({ _id: id }, { $push: { 'lembreteAgua.pushSubscriptions': { $each: [subscription], $slice: -5 } } });
}

export const configurarLembreteAgua = async (req, res) => {
  try {
    const { id } = req.params;
    const { ativo, horaInicio, horaFim, intervaloHoras, tipoFrequencia, subscription } = req.body;

    const updateFields = {
      'lembreteAgua.ativo': Boolean(ativo),
      'lembreteAgua.horaInicio': Number(horaInicio),
      'lembreteAgua.horaFim': Number(horaFim),
      'lembreteAgua.intervaloHoras': Number(intervaloHoras),
      'lembreteAgua.tipoFrequencia': tipoFrequencia || 'Definitivo'
    };
    if (subscription?.endpoint) updateFields['lembreteAgua.pushSubscription'] = subscription;
    // Marca quando foi ativado: "Apenas Hoje" desliga à meia-noite e "Mensal" depois de 30 dias
    if (ativo) updateFields['lembreteAgua.ativadoEm'] = new Date();
    // Endereço desta API, para o botão "✅ Bebi" da notificação registrar direto aqui
    updateFields['lembreteAgua.apiBase'] = enderecoDaApi(req);

    const alunoAtualizado = await Aluno.findByIdAndUpdate(
      id, { $set: updateFields }, { returnDocument: 'after', runValidators: true }
    );
    if (!alunoAtualizado) return res.status(404).json({ mensagem: 'Aluno não encontrado.' });
    // Guarda também na lista de aparelhos: ativar em outro celular não apaga o primeiro
    if (subscription?.endpoint) await guardarAparelho(id, subscription);
    res.status(200).json(alunoAtualizado);
  } catch (error) {
    res.status(500).json({ erro: error.message });
  }
};

export const responderCheckin = async (req, res) => {
  try {
    const { id } = req.params;
    const { dataCheckin, resposta } = req.body;

    const aluno = await Aluno.findById(id);
    if (!aluno) return res.status(404).json({ mensagem: 'Aluno não encontrado.' });

    const checkin = aluno.checkins.find(c => c.data === dataCheckin);
    if (!checkin) return res.status(404).json({ mensagem: 'Check-in não encontrado.' });

    checkin.respostaPersonal = resposta;
    await aluno.save();
    res.status(200).json(aluno);
  } catch (error) {
    console.error("Erro ao responder check-in:", error);
    res.status(500).json({ erro: error.message });
  }
};

export const salvarProgressaoCarga = async (req, res) => {
  try {
    const { alunoId, exercicioNome, carga, esforco } = req.body;
    const cargaNum = Number(String(carga ?? '').replace(',', '.'));
    if (!alunoId || !exercicioNome || !Number.isFinite(cargaNum)) {
      return res.status(400).json({ erro: "Informe aluno, exercício e uma carga numérica." });
    }

    const alunoAtualizado = await Aluno.findByIdAndUpdate(
      alunoId,
      {
        $push: {
          historicoCargas: {
            $each: [{ data: new Date(), exercicio: exercicioNome, carga: cargaNum, esforco }],
            $slice: -1000 // guarda os 1000 registros mais recentes (documento não cresce sem limite)
          }
        }
      },
      { returnDocument: 'after' }
    );
    if (!alunoAtualizado) return res.status(404).json({ erro: "Aluno não encontrado no banco de dados." });

    return res.status(200).json({ mensagem: "Carga salva com sucesso!" });
  } catch (erro) {
    console.error("Erro ao salvar carga:", erro);
    return res.status(500).json({ erro: "Falha ao salvar a carga." });
  }
};

export const salvarAssinaturaPush = async (req, res) => {
  try {
    const { id } = req.params;
    const { subscription } = req.body;
    if (!subscription?.endpoint) return res.status(400).json({ erro: "Assinatura inválida." });

    await Aluno.findByIdAndUpdate(id, {
      'lembreteAgua.pushSubscription': subscription,
      'lembreteAgua.ativo': true,
      'lembreteAgua.ativadoEm': new Date()
    });
    await guardarAparelho(id, subscription);
    res.status(200).json({ mensagem: "Assinatura salva com sucesso!" });
  } catch (error) {
    res.status(500).json({ erro: error.message });
  }
};

// =========================================================
// 💧 CONTADOR DE ÁGUA DO DIA ("✅ Bebi")
// O aluno marca no app ou no botão da notificação. O lembrete usa esse
// número para dividir o que FALTA pelos avisos que ainda restam no dia.
// =========================================================
export function enderecoDaApi(req) {
  if (process.env.API_PUBLIC_URL) return process.env.API_PUBLIC_URL.replace(/\/+$/, "");
  const protocolo = String(req.get("x-forwarded-proto") || req.protocol || "https").split(",")[0].trim();
  return `${protocolo}://${req.get("host")}`;
}

export function resumoAgua(aluno, hoje) {
  const meta = extrairMlDaMeta(aluno.metaAgua);
  const ml = aluno.aguaHoje?.data === hoje ? aluno.aguaHoje.ml || 0 : 0;
  return { data: hoje, ml, meta, falta: Math.max(meta - ml, 0), metaBatida: ml >= meta };
}

export const registrarAguaBebida = async (req, res) => {
  try {
    const { id } = req.params;
    const ml = Math.round(Number(req.body?.ml));
    // aceita de -1000 (desfazer) a 2000ml por toque
    if (!Number.isFinite(ml) || ml === 0 || ml < -1000 || ml > 2000) {
      return res.status(400).json({ erro: "Quantidade inválida." });
    }
    const hoje = diaSP(new Date());

    // Mesmo dia: soma. Dia novo: começa do zero.
    let r = await Aluno.updateOne({ _id: id, "aguaHoje.data": hoje }, { $inc: { "aguaHoje.ml": ml } });
    if (!r.matchedCount) {
      r = await Aluno.updateOne({ _id: id }, { $set: { aguaHoje: { data: hoje, ml: Math.max(ml, 0) } } });
      if (!r.matchedCount) return res.status(404).json({ erro: "Aluno não encontrado." });
    }
    const aluno = await Aluno.findById(id).select("metaAgua aguaHoje").lean();
    if (aluno.aguaHoje.ml < 0) {
      await Aluno.updateOne({ _id: id }, { $set: { "aguaHoje.ml": 0 } });
      aluno.aguaHoje.ml = 0;
    }
    res.status(200).json(resumoAgua(aluno, hoje));
  } catch (error) {
    res.status(500).json({ erro: error.message });
  }
};

export const obterAguaHoje = async (req, res) => {
  try {
    const aluno = await Aluno.findById(req.params.id).select("metaAgua aguaHoje").lean();
    if (!aluno) return res.status(404).json({ erro: "Aluno não encontrado." });
    res.status(200).json(resumoAgua(aluno, diaSP(new Date())));
  } catch (error) {
    res.status(500).json({ erro: error.message });
  }
};

// =========================================================
// 🔔 TESTE DO LEMBRETE: manda um aviso AGORA para todos os aparelhos do aluno
// e devolve o resultado de cada um (serviço de push + código de resposta).
// GET  /api/aluno/:id/agua/aparelhos -> lista os aparelhos salvos
// POST /api/aluno/:id/agua/teste     -> envia o teste
// =========================================================
export const listarAparelhosAgua = async (req, res) => {
  try {
    const aluno = await Aluno.findById(req.params.id).select("nome lembreteAgua").lean();
    if (!aluno) return res.status(404).json({ erro: "Aluno não encontrado." });
    const cfg = aluno.lembreteAgua || {};
    res.status(200).json({
      ativo: Boolean(cfg.ativo),
      horaInicio: cfg.horaInicio, horaFim: cfg.horaFim, intervaloHoras: cfg.intervaloHoras,
      tipoFrequencia: cfg.tipoFrequencia, ultimoEnvio: cfg.ultimoEnvio || null,
      aparelhos: assinaturasDoAluno(cfg).map((s) => ({ servico: servicoDoPush(s.endpoint), final: s.endpoint.slice(-8) })),
    });
  } catch (error) {
    res.status(500).json({ erro: error.message });
  }
};

export const testarLembreteAgua = async (req, res) => {
  try {
    const aluno = await Aluno.findById(req.params.id).select("nome lembreteAgua").lean();
    if (!aluno) return res.status(404).json({ erro: "Aluno não encontrado." });
    if (!assinaturasDoAluno(aluno.lembreteAgua).length) {
      return res.status(400).json({ erro: "Nenhum aparelho salvo. Ative o lembrete no app primeiro." });
    }
    const base = (process.env.API_PUBLIC_URL || aluno.lembreteAgua?.apiBase || enderecoDaApi(req)).replace(/\/+$/, "");
    const primeiroNome = String(aluno.nome || "").split(" ")[0] || "atleta";
    const payload = montarPayloadAgua(aluno, { ml: 0, texto: `🔔 Teste, ${primeiroNome}: se você está vendo isso, o lembrete de água chega neste aparelho.`, base });
    const resultados = await enviarPushParaAparelhos(aluno, payload);
    console.log(`🔔 [Água TESTE] ${aluno.nome} (${aluno._id}) | aparelhos: ${resultados.map((r) => `${r.servico}=${r.status} ${r.resultado}`).join(", ")}`);
    res.status(200).json({ enviados: resultados.filter((r) => r.resultado === "ok").length, resultados });
  } catch (error) {
    res.status(500).json({ erro: error.message });
  }
};
