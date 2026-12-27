import Usuario from "../controllers/Usuario.js";
import { responderChatUsuario } from "../services/openai.service.js";
import gerarDadosTreino from "../services/geradorTreinoIA.js";
import { normalizarPerfil, alturaEmMetros } from "../services/calculosNutricionais.js";
import { montarPerfil, perfilAtual, planoDoUsuario, vipAtivo } from "../services/perfilUsuario.js";
import { MAX_HISTORICO, atualizarCardapioPendente, contextoDaConversa, temCardapio } from "../services/cardapioReavaliacao.service.js";

// Mensagens grátis no chat (o front mostra 5 + a mensagem automática de boas-vindas)
const LIMITE_CHAT_GRATIS = Number(process.env.LIMITE_CHAT_GRATIS || 6);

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

    const perfil = perfilAtual(perfilExtraido, user);

    // ✅ Dados do quiz que vão para o banco: na próxima conversa a IA já sabe tudo.
    // Com o cadastro já feito, quem muda os dados é a reavaliação (o aparelho pode estar com o perfil antigo)
    const camposPerfil = {};
    if (perfilExtraido && !user.peso) {
      for (const campo of ["nome", "meta", "genero", "nivel", "diasTreino", "horarioTreino", "trabalhoInicio", "trabalhoFim", "rotinaDia", "restricoes", "lesoes"]) {
        if (perfilExtraido[campo]) camposPerfil[campo] = String(perfilExtraido[campo]).slice(0, 500);
      }
      for (const campo of ["peso", "altura", "idade"]) {
        const n = campo === "altura" ? alturaEmMetros(perfilExtraido[campo]) : Number(String(perfilExtraido[campo] ?? "").replace(",", "."));
        if (n > 0) camposPerfil[campo] = n;
      }
    }

    const historico = user.historico || [];
    const { mensagens: mensagensParaEnviar, ...contexto } = contextoDaConversa(user, mensagemAtual);

    const { texto: respostaIA, cardapio, horarioTreino, trabalhoInicio, trabalhoFim } = await responderChatUsuario(mensagensParaEnviar, {
      ...perfil,
      ...contexto,
      primeiraMensagem: historico.length === 0,
    });
    // ✅ Se a pessoa disse o horário do treino no chat ("19:00"), guarda no perfil
    if (horarioTreino) camposPerfil.horarioTreino = horarioTreino;
    if (trabalhoInicio && trabalhoFim) Object.assign(camposPerfil, { trabalhoInicio, trabalhoFim });
    // O cardápio novo já saiu nesta resposta: não precisa refazer de novo ao abrir o chat
    if (cardapio) camposPerfil["atualizacaoCardapio.status"] = "";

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

    const dadosParaIA = perfilAtual(perfil || perfilExtraido, user);
    dadosParaIA.meta = objetivo || dadosParaIA.meta;

    // ✅ Trava no servidor: o Treino com IA é do plano Premium (antes só a tela travava)
    if (!vipAtivo(user)) {
      return res.status(403).json({ erro: "🔒 O Treino com IA é do plano Premium. Assine para liberar.", requerPremium: true });
    }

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
      altura: alturaEmMetros(usuario.altura || usuario.dadosBiometricos?.altura) || 0, // cadastros antigos podem ter 160 (cm)
      idade: usuario.idade || usuario.dadosBiometricos?.idade || 25,
      meta: usuario.meta || usuario.dadosBiometricos?.meta || "Emagrecimento",
      genero: usuario.genero || "",
      nivel: usuario.nivel || "Intermediário",
      diasTreino: usuario.diasTreino || "5",
      horarioTreino: usuario.horarioTreino || "",
      trabalhoInicio: usuario.trabalhoInicio || "",
      trabalhoFim: usuario.trabalhoFim || "",
      rotinaDia: usuario.rotinaDia || "",
      restricoes: usuario.restricoes || "",
      lesoes: usuario.lesoes || "",
      treinoIA: treinoSalvoEmLista(usuario),
      historicoPeso: (usuario.historicoPeso || []).slice(-12),
      plano: usuario.peso ? planoDoUsuario(usuario) : null,
      cardapioPendente: vipAtivo(usuario) && Boolean(usuario.atualizacaoCardapio?.status),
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

    const campos = { nome, peso: Number(peso), altura: alturaEmMetros(altura), idade: Number(idade), meta, WhatsApp: whatsappLimpo };
    // ✅ Antes só nome/peso/altura/idade/meta eram salvos: o resto do quiz se perdia
    for (const campo of ["genero", "nivel", "diasTreino", "horarioTreino", "trabalhoInicio", "trabalhoFim", "rotinaDia", "restricoes", "lesoes"]) {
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

// --- 4b. REAVALIAÇÃO (usuário comum) ---
// O usuário atualiza peso, objetivo, dias, nível e lesões. O sistema recalcula
// calorias/água, gera um treino novo e devolve o "antes e depois".
const OBJETIVOS_VALIDOS = ["Emagrecimento", "Hipertrofia", "Manutenção"];
const kg = (n) => `${Math.abs(n).toFixed(1).replace(".", ",")} kg`;

function sugestaoDaReavaliacao({ meta, imc, variacao, primeira, recomposicao }) {
  const obj = /emagre/i.test(meta) ? "emagrecimento" : /hipertrof/i.test(meta) ? "hipertrofia" : "manutencao";
  if (obj === "emagrecimento" && imc < 25) {
    return `🎉 Você chegou ao peso saudável (IMC ${imc.toFixed(1).replace(".", ",")}). Que tal mudar o objetivo para Manutenção ou Hipertrofia e focar em ganhar músculo?`;
  }
  if (primeira && Math.abs(variacao) < 0.3) return "📌 Primeira reavaliação registrada. Na próxima, você vai ver quanto evoluiu.";
  if (obj === "emagrecimento") {
    if (variacao <= -0.3) return `🔥 Você perdeu ${kg(variacao)} desde a última avaliação. As calorias foram recalculadas para o novo peso. Continue assim!`;
    if (variacao >= 0.3) return `⚠️ O peso subiu ${kg(variacao)} desde a última avaliação. A meta foi recalculada: siga o cardápio novo, marque a água todo dia e mantenha os treinos.`;
    return "⚖️ O peso ficou estável. A meta foi recalculada; capriche na constância do cardápio e dos treinos nas próximas semanas.";
  }
  if (obj === "hipertrofia" && recomposicao) {
    if (variacao >= 0.3) return `⚠️ O peso subiu ${kg(variacao)} desde a última avaliação. Nesta fase de recomposição, a ideia é o peso ficar estável ou cair devagar enquanto a força aumenta. Siga as calorias do plano.`;
    if (variacao <= -0.3) return `💪 Você perdeu ${kg(variacao)} desde a última avaliação, como esperado na recomposição. Mantenha a proteína e a progressão de carga para preservar e ganhar músculo.`;
    return "💪 O peso ficou estável, o que é normal na recomposição: dá para perder gordura e ganhar músculo ao mesmo tempo. Acompanhe também as cargas e as medidas.";
  }
  if (obj === "hipertrofia") {
    if (variacao >= 0.3) return `💪 Você ganhou ${kg(variacao)} desde a última avaliação. Treino e calorias foram atualizados para continuar evoluindo.`;
    return "⚠️ O peso não subiu desde a última avaliação. As calorias foram recalculadas; garanta todas as refeições do cardápio, principalmente as proteínas.";
  }
  return "✅ Plano atualizado para manter o peso e melhorar o condicionamento.";
}

export const reavaliarUsuario = async (req, res) => {
  try {
    const whats = limparWhats(req.body.whatsapp);
    if (!whats) return res.status(400).json({ erro: "WhatsApp obrigatório." });
    const user = await buscarUsuario(whats);
    if (!user || !user.peso) return res.status(404).json({ erro: "Faça o cadastro inicial primeiro." });

    const peso = Number(String(req.body.peso ?? "").replace(",", "."));
    if (!(peso >= 30 && peso <= 300)) return res.status(400).json({ erro: "Informe um peso válido (em kg)." });

    const sets = { peso };
    if (OBJETIVOS_VALIDOS.includes(req.body.meta)) sets.meta = req.body.meta;
    if (["Masculino", "Feminino"].includes(req.body.genero)) sets.genero = req.body.genero;
    if (String(req.body.altura ?? "").trim()) {
      const altura = alturaEmMetros(req.body.altura);
      if (!(altura >= 1.2 && altura <= 2.3)) return res.status(400).json({ erro: "Confira a altura: digite em metros (1,60) ou em centímetros (160)." });
      sets.altura = altura;
    }
    for (const campo of ["diasTreino", "nivel", "lesoes", "horarioTreino", "trabalhoInicio", "trabalhoFim", "rotinaDia", "restricoes"]) {
      if (typeof req.body[campo] === "string") sets[campo] = req.body[campo].slice(0, 500);
    }

    const antigo = user.toObject();
    const atualizado = { ...antigo, ...sets };
    const historico = antigo.historicoPeso || [];
    const pesoAnterior = historico.length ? historico[historico.length - 1].peso : antigo.peso;

    // Treino novo com o perfil atualizado (mesmo motor do personal)
    const treino = await gerarDadosTreino(atualizado.meta, montarPerfil({}, atualizado));

    // Na 1ª reavaliação, guarda também o peso do cadastro como ponto de partida
    const entradas = historico.length ? [] : [{ data: antigo.createdAt || new Date(), peso: antigo.peso, meta: antigo.meta }];
    entradas.push({ data: new Date(), peso, meta: atualizado.meta });

    // 🍽️ Quem já tem cardápio no chat recebe um novo, com estes dados, ao abrir o chat
    const cardapioPendente = vipAtivo(antigo) && temCardapio(antigo.historico);

    await Usuario.updateOne({ _id: user._id }, {
      $set: {
        ...sets, treinoCustomizado: JSON.stringify(treino),
        ...(cardapioPendente && { atualizacaoCardapio: { status: "pendente", iniciadoEm: null } }),
      },
      $push: { historicoPeso: { $each: entradas, $slice: -100 } },
    });

    const perfilNovo = normalizarPerfil(montarPerfil({}, atualizado));
    const planoAntes = planoDoUsuario(antigo), planoDepois = planoDoUsuario(atualizado);
    const variacao = Number((peso - pesoAnterior).toFixed(1));

    res.status(200).json({
      antes: { peso: pesoAnterior, meta: antigo.meta, calorias: planoAntes?.calorias, aguaLitros: planoAntes?.aguaLitros },
      depois: { peso, meta: atualizado.meta, calorias: planoDepois?.calorias, aguaLitros: planoDepois?.aguaLitros },
      variacao,
      sugestao: sugestaoDaReavaliacao({
        meta: atualizado.meta, variacao, primeira: !historico.length, recomposicao: Boolean(planoDepois?.ajusteObjetivo),
        imc: perfilNovo.peso / (perfilNovo.altura * perfilNovo.altura),
      }),
      plano: planoDepois,
      cardapioPendente,
      fase: treino.fase,
      treinoSemanal: treino.treinoSemanal,
      exerciciosRemovidosPorLesao: treino.exerciciosRemovidosPorLesao,
    });
  } catch (err) {
    console.error("❌ ERRO REAVALIAÇÃO:", err.message);
    res.status(500).json({ erro: "Não foi possível reavaliar agora. Tente de novo." });
  }
};

// --- 4c. CARDÁPIO DEPOIS DA REAVALIAÇÃO ---
// O chat chama ao abrir. Quando responde { atualizado: true }, o cardápio novo já está no histórico.
export const atualizarCardapio = async (req, res) => {
  try {
    const user = await buscarUsuario(limparWhats(req.body.whatsapp));
    if (!user) return res.status(404).json({ erro: "Usuário não encontrado." });
    if (!vipAtivo(user)) return res.status(403).json({ erro: "🔒 O cardápio automático é do plano Premium.", requerPremium: true });
    res.status(200).json({ atualizado: await atualizarCardapioPendente(user._id) });
  } catch (err) {
    console.error("❌ ERRO CARDÁPIO DA REAVALIAÇÃO:", err.message);
    res.status(500).json({ erro: "Não foi possível atualizar o cardápio agora." });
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

    // ✅ Avisos de assinatura cancelada/atrasada podem vir com order_status "paid":
    // não são pagamento novo, então não renovam o VIP (ele vence sozinho no expiraEm)
    const tipoEvento = String(req.body.webhook_event_type || "").toLowerCase();
    const libera = STATUS_LIBERA.includes(status) && !["subscription_canceled", "subscription_late"].includes(tipoEvento);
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

    // ✅ Renovação antecipada: soma ao que ainda sobra do plano (antes começava do zero e perdia os dias)
    // ✅ A Kiwify pode reenviar o mesmo aviso: o mesmo pedido não soma duas vezes
    const chavePedido = req.body.order_id
      ? [req.body.order_id, tipoEvento, req.body.approved_date || req.body.updated_at].filter(Boolean).join("|") : "";
    let atualizacao = { pago: false };
    if (libera) {
      const atual = await Usuario.findOne({ $or: filtros }).select("pago expiraEm ultimoPedidoKiwify").lean();
      const repetido = Boolean(chavePedido) && atual?.ultimoPedidoKiwify === chavePedido;
      const restante = vipAtivo(atual) && atual.expiraEm ? new Date(atual.expiraEm).getTime() : 0;
      const base = Math.max(Date.now(), restante);
      atualizacao = repetido
        ? { pago: true }
        : {
          pago: true, dataPagamento: new Date(), expiraEm: new Date(base + diasPlano * 24 * 60 * 60 * 1000),
          ...(chavePedido && { ultimoPedidoKiwify: chavePedido }), ...(emailCliente && { email: emailCliente }),
        };
      if (repetido) console.log(`🔁 [Kiwify] Aviso repetido do pedido ${req.body.order_id}: não somou dias de novo`);
      else if (restante > Date.now()) console.log(`➕ [Kiwify] Renovação antecipada: somou ${diasPlano} dias ao que sobrava`);
    }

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
