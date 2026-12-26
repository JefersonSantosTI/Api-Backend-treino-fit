import Usuario from "./Usuario.js";
import { enderecoDaApi, resumoAgua } from "./aluno.controller.js";
import { metaAguaDoUsuario, vipAtivo } from "../services/perfilUsuario.js";
import { diaSP, enviarPushParaAparelhos, lembreteExpirou, montarPayloadAgua, PUBLICO_USUARIO } from "../services/lembreteAgua.service.js";

// =========================================================
// 💧 LEMBRETE DE ÁGUA DO USUÁRIO COMUM (somente plano pago)
// Mesmo funcionamento do aluno do personal: configura os horários, marca o
// que bebeu e o agendador (lembreteAgua.service.js) manda os avisos.
// =========================================================

const FREQUENCIAS = ["Diário", "Mensal", "Definitivo"];
const MAX_APARELHOS = 5;

// 🔒 A trava do plano fica no servidor: esconder o cartão na tela não basta
export const exigirVip = async (req, res, next) => {
  try {
    const whatsapp = String(req.params.whatsapp || "").replace(/\D/g, "");
    const usuario = whatsapp ? await Usuario.findOne({ WhatsApp: whatsapp }).select(PUBLICO_USUARIO.campos).lean() : null;
    if (!usuario) return res.status(404).json({ erro: "Usuário não encontrado." });
    if (!vipAtivo(usuario)) {
      return res.status(403).json({ erro: "🔒 O lembrete de água é do plano Premium.", requerPremium: true });
    }
    req.usuario = usuario;
    next();
  } catch (error) {
    res.status(500).json({ erro: error.message });
  }
};

const resumoDoUsuario = (usuario) => {
  const cfg = usuario.lembreteAgua || {};
  const metaAgua = metaAguaDoUsuario(usuario);
  return {
    metaAgua,
    agua: resumoAgua({ metaAgua, aguaHoje: usuario.aguaHoje }, diaSP(new Date())),
    lembrete: {
      ativo: Boolean(cfg.ativo) && !lembreteExpirou(cfg),
      horaInicio: cfg.horaInicio ?? 8,
      horaFim: cfg.horaFim ?? 22,
      intervaloHoras: cfg.intervaloHoras ?? 2,
      tipoFrequencia: cfg.tipoFrequencia || "Definitivo",
    },
  };
};

export const obterAguaUsuario = (req, res) => res.status(200).json(resumoDoUsuario(req.usuario));

const inteiroEntre = (valor, min, max) => {
  const n = Number(valor);
  return valor !== "" && valor !== null && Number.isInteger(n) && n >= min && n <= max ? n : null;
};

export const configurarLembreteUsuario = async (req, res) => {
  try {
    const { _id } = req.usuario;
    const { ativo, subscription, tipoFrequencia = "Definitivo" } = req.body || {};
    const horaInicio = inteiroEntre(req.body?.horaInicio, 0, 23);
    const horaFim = inteiroEntre(req.body?.horaFim, 0, 23);
    const intervaloHoras = inteiroEntre(req.body?.intervaloHoras, 1, 12);
    if (horaInicio === null || horaFim === null || intervaloHoras === null || !FREQUENCIAS.includes(tipoFrequencia)) {
      return res.status(400).json({ erro: "Confira os horários: use horas de 0 a 23." });
    }

    const campos = {
      "lembreteAgua.ativo": Boolean(ativo),
      "lembreteAgua.horaInicio": horaInicio,
      "lembreteAgua.horaFim": horaFim,
      "lembreteAgua.intervaloHoras": intervaloHoras,
      "lembreteAgua.tipoFrequencia": tipoFrequencia,
      "lembreteAgua.apiBase": enderecoDaApi(req),
    };
    // "Apenas Hoje" e "Mensal" contam o prazo a partir daqui
    if (ativo) campos["lembreteAgua.ativadoEm"] = new Date();

    // Um registro por aparelho: tira o repetido e guarda os 5 mais recentes
    if (typeof subscription?.endpoint === "string") {
      await Usuario.updateOne({ _id }, { $pull: { "lembreteAgua.pushSubscriptions": { endpoint: subscription.endpoint } } });
      await Usuario.updateOne({ _id }, { $push: { "lembreteAgua.pushSubscriptions": { $each: [subscription], $slice: -MAX_APARELHOS } } });
    }
    const atualizado = await Usuario.findByIdAndUpdate(_id, { $set: campos }, { returnDocument: "after" }).lean();
    res.status(200).json(resumoDoUsuario(atualizado));
  } catch (error) {
    res.status(500).json({ erro: error.message });
  }
};

export const registrarAguaUsuario = async (req, res) => {
  try {
    const ml = Math.round(Number(req.body?.ml));
    // aceita de -1000 (desfazer) a 2000ml por toque
    if (!Number.isFinite(ml) || ml === 0 || ml < -1000 || ml > 2000) {
      return res.status(400).json({ erro: "Quantidade inválida." });
    }
    const hoje = diaSP(new Date());
    // Numa operação só: soma se for o mesmo dia, começa do zero se virou o dia, nunca fica negativo
    const bebidoHoje = { $cond: [{ $eq: ["$aguaHoje.data", hoje] }, { $ifNull: ["$aguaHoje.ml", 0] }, 0] };
    const atualizado = await Usuario.findOneAndUpdate(
      { _id: req.usuario._id },
      [{ $set: { aguaHoje: { data: hoje, ml: { $max: [0, { $add: [bebidoHoje, ml] }] } } } }],
      { returnDocument: "after", updatePipeline: true }
    ).lean();
    // Resposta no mesmo formato do aluno: é o que o botão "✅ Bebi" da notificação espera
    res.status(200).json(resumoDoUsuario(atualizado).agua);
  } catch (error) {
    res.status(500).json({ erro: error.message });
  }
};

// 🔔 Manda um aviso agora para todos os aparelhos salvos (diagnóstico)
export const testarLembreteUsuario = async (req, res) => {
  try {
    const { usuario } = req;
    if (!usuario.lembreteAgua?.pushSubscriptions?.length) {
      return res.status(400).json({ erro: "Nenhum aparelho salvo. Ative o lembrete no app primeiro." });
    }
    const primeiroNome = String(usuario.nome || "").split(" ")[0] || "atleta";
    const texto = `🔔 Teste, ${primeiroNome}: se você está vendo isso, o lembrete de água chega neste aparelho.`;
    const payload = montarPayloadAgua(usuario, { ml: 0, texto, base: enderecoDaApi(req), publico: PUBLICO_USUARIO });
    const resultados = await enviarPushParaAparelhos(usuario, payload, Usuario);
    res.status(200).json({ enviados: resultados.filter((r) => r.resultado === "ok").length, resultados });
  } catch (error) {
    res.status(500).json({ erro: error.message });
  }
};
