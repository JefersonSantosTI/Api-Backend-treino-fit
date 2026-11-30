import Usuario from "../controllers/Usuario.js";
import { responderChatUsuario } from "../services/openai.service.js";
import gerarDadosTreino from "../services/geradorTreinoIA.js";
import { normalizarPerfil, calcularPlanoEnergetico } from "../services/calculosNutricionais.js";

const MAX_HISTORICO = 40; // mensagens guardadas no banco por usuário
// Mensagens grátis no chat (o front mostra 5 + a mensagem automática de boas-vindas)
const LIMITE_CHAT_GRATIS = Number(process.env.LIMITE_CHAT_GRATIS || 6);

// ✅ Os mesmos números que a IA usa (para o painel do app mostrar igual ao chat)
const planoDoUsuario = (user) => {
  try {
    const pl = calcularPlanoEnergetico(normalizarPerfil(montarPerfil({}, user || {})));
    return {
      tmb: pl.tmb, get: pl.get, calorias: pl.calorias,
      proteinas: pl.proteinas, carboidratos: pl.carboidratos, gorduras: pl.gorduras,
      aguaLitros: pl.aguaLitros, estrategia: pl.estrategia,
    };
  } catch { return null; }
};

// VIP vale só até a data de expiração
const vipAtivo = (user) => Boolean(user?.pago) && (!user.expiraEm || new Date(user.expiraEm) > new Date());

// Converte o treino salvo (texto JSON) para a lista de dias que o front espera
const treinoSalvoEmLista = (user) => {
  try {
    const t = JSON.parse(user?.treinoCustomizado || "null");
    return Array.isArray(t?.treinoSemanal) ? t.treinoSemanal : null;
  } catch { return null; }
};

const limparWhats = (v) => String(v || "").replace(/\D/g, "").trim();
const buscarUsuario = async (whats) =>
  (await Usuario.findOne({ WhatsApp: whats })) || (await Usuario.findOne({ whatsapp: whats }));

// Junta o que veio do quiz (front) com o que já está salvo no banco
const montarPerfil = (perfilExtraido = {}, user = {}) => ({
  nome: perfilExtraido.nome || user.nome || "Guerreiro(a)",
  peso: perfilExtraido.peso || user.peso || user.dadosBiometricos?.peso,
  altura: perfilExtraido.altura || user.altura || user.dadosBiometricos?.altura,
  idade: perfilExtraido.idade || user.idade || user.dadosBiometricos?.idade,
  meta: perfilExtraido.meta || user.meta || user.dadosBiometricos?.meta || "Emagrecimento",
  genero: perfilExtraido.genero || user.genero || "Masculino",
  nivel: perfilExtraido.nivel || user.nivel || "Intermediário",
  diasTreino: perfilExtraido.diasTreino || user.diasTreino || "5",
  horarioTreino: perfilExtraido.horarioTreino || user.horarioTreino || "",
  restricoes: perfilExtraido.restricoes || user.restricoes || "Nenhuma",
  lesoes: perfilExtraido.lesoes || user.lesoes || "Nenhuma",
});

// --- 1. CHAT DE RECEITAS ---
export const perguntaReceita = async (req, res) => {
  try {
    const { whatsapp: whatsappRaw, mensagemAtual, perfilExtraido } = req.body;
    const whatsLimpo = limparWhats(whatsappRaw);

    if (!whatsLimpo || !mensagemAtual) return res.status(400).json({ erro: "Dados faltando" });
    if (String(mensagemAtual).length > 2000) return res.status(400).json({ erro: "Mensagem muito longa" });

    let user = await buscarUsuario(whatsLimpo);
    if (!user) user = new Usuario({ WhatsApp: whatsLimpo, nome: "Guerreiro(a)", pago: false, historico: [] });

    // 🔒 Limite do plano grátis TAMBÉM no servidor (no front dá para burlar e gastar sua OpenAI)
    const msgsDoUsuario = (user.historico || []).filter((h) => h.role === "user").length;
    if (!vipAtivo(user) && msgsDoUsuario >= LIMITE_CHAT_GRATIS) {
      return res.json({
        resposta: "🔒 Você usou todas as mensagens do teste grátis. Assine o Plano VIP para continuar com dietas ilimitadas e o Mentor de Treino IA!",
        limiteAtingido: true,
      });
    }

    const perfil = montarPerfil(perfilExtraido, user);

    // ✅ Dados do quiz que vão para o banco: na próxima conversa a IA já sabe tudo
    const camposPerfil = {};
    if (perfilExtraido) {
      for (const campo of ["nome", "meta", "genero", "nivel", "diasTreino", "horarioTreino", "restricoes", "lesoes"]) {
        if (perfilExtraido[campo]) camposPerfil[campo] = String(perfilExtraido[campo]).slice(0, 500);
      }
      for (const campo of ["peso", "altura", "idade"]) {
        const n = Number(String(perfilExtraido[campo] ?? "").replace(",", "."));
        if (n > 0) camposPerfil[campo] = n;
      }
    }

    const historico = user.historico || [];
    const mensagensParaEnviar = historico.slice(-8).map((h) => ({ role: h.role || "user", content: h.content || "" }));
    mensagensParaEnviar.push({ role: "user", content: mensagemAtual });

    const { texto: respostaIA, horarioTreino } = await responderChatUsuario(mensagensParaEnviar, {
      ...perfil,
      primeiraMensagem: historico.length === 0,
    });
    // ✅ Se a pessoa disse o horário do treino no chat ("19:00"), guarda no perfil
    if (horarioTreino) camposPerfil.horarioTreino = horarioTreino;

    // ✅ Gravação ATÔMICA ($push direto no banco). Antes era user.save(): se chegassem
    // 2 mensagens ao mesmo tempo, a segunda dava erro de versão ("soluço técnico").
    const atualizacao = {
      $push: {
        historico: {
          $each: [
            { role: "user", content: mensagemAtual, timestamp: new Date() },
            { role: "assistant", content: respostaIA, timestamp: new Date() },
          ],
          $slice: -MAX_HISTORICO, // histórico não cresce para sempre (limite de 16MB do Mongo)
        },
      },
    };
    if (Object.keys(camposPerfil).length) atualizacao.$set = camposPerfil;

    await Usuario.updateOne(
      user.isNew ? { WhatsApp: whatsLimpo } : { _id: user._id },
      atualizacao,
      { upsert: user.isNew } // usuário novo é criado aqui (WhatsApp vem do filtro)
    );

    res.json({
      resposta: respostaIA,
      perfilAtualizado: { nome: perfil.nome, peso: perfil.peso, altura: perfil.altura, idade: perfil.idade },
    });
  } catch (err) {
    console.error("❌ ERRO NO CHAT:", err.message);
    res.status(200).json({ resposta: "Tive um soluço técnico, mas já recuperei seus dados. Pode perguntar de novo!" });
  }
};

// --- 2. MENTOR DE TREINO IA ---
export const gerarTreinoIA = async (req, res) => {
  try {
    const { whatsapp, objetivo, perfil, perfilExtraido } = req.body;
    const whatsappLimpo = limparWhats(whatsapp);
    const user = whatsappLimpo ? await buscarUsuario(whatsappLimpo) : null;

    const dadosParaIA = montarPerfil(perfil || perfilExtraido || {}, user || {});
    dadosParaIA.meta = objetivo || dadosParaIA.meta;

    const treinoData = await gerarDadosTreino(dadosParaIA.meta, dadosParaIA);

    if (user) {
      user.treinoCustomizado = JSON.stringify(treinoData);
      user.markModified("treinoCustomizado");
      await user.save();
    }

    res.json(treinoData);
  } catch (err) {
    console.error("❌ ERRO TREINO:", err.message);
    res.status(500).json({ erro: "Falha ao gerar treino técnico." });
  }
};

// --- 3. DADOS DO USUÁRIO ---
export const obterDadosUsuario = async (req, res) => {
  try {
    const usuario = await buscarUsuario(limparWhats(req.params.whatsapp));

    if (!usuario) {
      return res.status(200).json({ nome: "Guerreiro(a)", peso: 0, altura: 0, idade: 25, meta: "Emagrecimento", pago: false, novo: true });
    }

    // ✅ Agora devolve TUDO que o App.jsx lê (antes gênero, nível, dias, restrições,
    // lesões e o treino IA nunca voltavam e o app usava valores padrão)
    return res.status(200).json({
      nome: usuario.nome || "Guerreiro",
      peso: usuario.peso || usuario.dadosBiometricos?.peso || 0,
      altura: usuario.altura || usuario.dadosBiometricos?.altura || 0,
      idade: usuario.idade || usuario.dadosBiometricos?.idade || 25,
      meta: usuario.meta || usuario.dadosBiometricos?.meta || "Emagrecimento",
      genero: usuario.genero || "Masculino",
      nivel: usuario.nivel || "Intermediário",
      diasTreino: usuario.diasTreino || "5",
      horarioTreino: usuario.horarioTreino || "",
      restricoes: usuario.restricoes || "",
      lesoes: usuario.lesoes || "",
      treinoIA: treinoSalvoEmLista(usuario),
      plano: usuario.peso ? planoDoUsuario(usuario) : null,
      pago: vipAtivo(usuario),
      expiraEm: usuario.expiraEm || null,
    });
  } catch (err) {
    return res.status(500).json({ erro: "Erro interno" });
  }
};

// --- 4. ATUALIZAR ONBOARDING ---
export const atualizarDadosOnboarding = async (req, res) => {
  try {
    const { whatsapp, nome, peso, altura, meta, idade } = req.body;
    const whatsappLimpo = limparWhats(whatsapp);
    if (!whatsappLimpo) return res.status(400).json({ erro: "WhatsApp obrigatório" });

    const campos = { nome, peso: Number(peso), altura: Number(altura), idade: Number(idade), meta, WhatsApp: whatsappLimpo };
    // ✅ Antes só nome/peso/altura/idade/meta eram salvos: o resto do quiz se perdia
    for (const campo of ["genero", "nivel", "diasTreino", "horarioTreino", "restricoes", "lesoes"]) {
      if (req.body[campo] !== undefined) campos[campo] = String(req.body[campo] ?? "").slice(0, 500);
    }

    const usuario = await Usuario.findOneAndUpdate(
      { WhatsApp: whatsappLimpo },
      { $set: campos },
      { upsert: true, returnDocument: "after" }
    );
    res.status(200).json({ mensagem: "Sucesso", usuario, plano: planoDoUsuario(usuario) });
  } catch (err) {
    res.status(500).json({ erro: "Erro ao salvar" });
  }
};

// --- 5. HISTÓRICO ---
export const obterHistorico = async (req, res) => {
  try {
    const user = await Usuario.findOne({ WhatsApp: limparWhats(req.params.whatsapp) });
    res.json(user ? user.historico : []);
  } catch (err) {
    res.status(500).json({ erro: "Erro ao carregar" });
  }
};

// --- 6. ATIVAÇÃO VIP MANUAL ---
// ✅ O código saiu do código-fonte. Defina CODIGO_VIP no .env (ou deixe vazio para desativar).
export const tornarVip = async (req, res) => {
  try {
    const { whatsapp, codigo } = req.body;
    const codigoValido = process.env.CODIGO_VIP;
    if (!codigoValido) return res.status(403).json({ erro: "Ativação manual desativada" });

    if (codigo === codigoValido) {
      await Usuario.findOneAndUpdate({ WhatsApp: limparWhats(whatsapp) }, { pago: true }, { returnDocument: "after" });
      return res.json({ sucesso: true, mensagem: "💎 VIP Ativado!" });
    }
    res.status(401).json({ erro: "Código inválido" });
  } catch (err) {
    res.status(500).json({ erro: "Erro ao ativar VIP" });
  }
};

// --- 7. WEBHOOK KIWIFY (aluno comum) ---
// ✅ Protegido pelo middleware verificarWebhookKiwify (ver routes)
// ✅ Agora também BLOQUEIA em reembolso/chargeback/cancelamento
const STATUS_LIBERA = ["paid", "approved"];
const STATUS_BLOQUEIA = ["refunded", "chargeback", "chargedback", "canceled", "cancelled"];

export const webhookKiwify = async (req, res) => {
  try {
    const { order_status, customer, Customer, status: statusRaiz } = req.body;
    const cliente = customer || Customer || {};
    const status = String(order_status || statusRaiz || "").toLowerCase();

    const libera = STATUS_LIBERA.includes(status);
    const bloqueia = STATUS_BLOQUEIA.includes(status);
    if (!libera && !bloqueia) return res.status(200).send("OK - Evento ignorado");

    const emailCliente = String(cliente.email || "").toLowerCase().trim();
    const whatsappCompleto = limparWhats(cliente.mobile || cliente.phone);
    const whatsappSem55 = whatsappCompleto.startsWith("55") ? whatsappCompleto.slice(2) : whatsappCompleto;

    const filtros = [];
    if (whatsappCompleto) filtros.push({ WhatsApp: whatsappCompleto }, { WhatsApp: whatsappSem55 });
    if (emailCliente) filtros.push({ email: emailCliente });
    if (!filtros.length) return res.status(200).send("OK - Sem identificação do cliente");

    // ✅ Validade conforme o plano comprado (antes todo mundo ganhava 365 dias)
    // Os 3 planos são o mesmo produto ("TREINO FIT"), então o nome não diferencia.
    // Usamos o PREÇO do plano (em centavos) que a Kiwify manda em Commissions.product_base_price.
    const nomeProduto = String(req.body.Product?.product_name || req.body.Product?.name || "").toLowerCase();
    const precoCentavos = Number(req.body.Commissions?.product_base_price || 0);
    const PLANOS_POR_PRECO = { 5370: 92, 7140: 183, 9480: 365 }; // Trimestral R$53,70 | Semestral R$71,40 | Anual R$94,80
    const diasPlano = PLANOS_POR_PRECO[precoCentavos]
      || (/trimestr/.test(nomeProduto) ? 92 : /semestr/.test(nomeProduto) ? 183 : /mensal/.test(nomeProduto) ? 31 : 365);
    if (libera) console.log(`💳 [Kiwify] Plano: R$${(precoCentavos / 100).toFixed(2)} -> ${diasPlano} dias de VIP`);

    const atualizacao = libera
      ? { pago: true, dataPagamento: new Date(), expiraEm: new Date(Date.now() + diasPlano * 24 * 60 * 60 * 1000), ...(emailCliente && { email: emailCliente }) }
      : { pago: false };

    const usuario = await Usuario.findOneAndUpdate({ $or: filtros }, { $set: atualizacao }, { returnDocument: "after" });

    if (!usuario) {
      console.warn(`⚠️ [Kiwify] Usuário não encontrado. WhatsApp:${whatsappCompleto} | Email:${emailCliente} | Status:${status}`);
      return res.status(200).send("OK - Usuário não encontrado");
    }

    console.log(`${libera ? "✅ VIP liberado" : "🚫 VIP bloqueado"}: ${usuario.nome} (${usuario.WhatsApp})`);

    if (libera) {
      try {
        const io = req.app.get("io");
        // O front entra na sala com o WhatsApp SEM o 55; mandamos para todas as variações
        const zap = String(usuario.WhatsApp || "");
        const zapSem55 = zap.startsWith("55") && zap.length >= 12 ? zap.slice(2) : zap;
        for (const sala of [...new Set([usuario.email, zap, zapSem55].filter(Boolean))]) {
          io.to(sala).emit("pagamento_aprovado", { status: "sucesso", tipo: "aluno" });
        }
      } catch (err) {
        console.error("Erro ao disparar Socket:", err);
      }
    }
    return res.status(200).json({ status: "sucesso" });
  } catch (err) {
    console.error("❌ Erro Crítico no Webhook:", err.message);
    return res.status(500).send("Erro interno");
  }
};
