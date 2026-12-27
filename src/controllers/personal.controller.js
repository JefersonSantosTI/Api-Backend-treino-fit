import mongoose from 'mongoose';
import Personal, { licencaAtiva } from '../controllers/Personal.js'; 

export const autenticarPersonal = async (req, res) => {
  try {
    const { nome, email, cref, googleId, foto } = req.body;

    if (!email || !googleId) {
      return res.status(400).json({ mensagem: 'Falha de segurança. Dados do Google ausentes.' });
    }

    let personal = await Personal.findOne({ email });

    if (!personal) {
      if (!cref) {
        return res.status(200).json({ requerCref: true, mensagem: 'Primeiro acesso identificado. Informe o CREF.' });
      }

      // ✅ BLINDAGEM DE PADRÃO (REGEX): Exige formato oficial do CREF
      // Aceita de 4 a 6 números, traço, letra G ou P, barra, e 2 letras do Estado
      const regexCref = /^\d{4,6}-[GgPp]\/[A-Za-z]{2}$/;
      if (!regexCref.test(cref.trim())) {
        return res.status(400).json({ mensagem: 'CREF Inválido! Use o formato oficial. Ex: 123456-G/SP' });
      }
      
      const crefEmUso = await Personal.findOne({ cref });
      if (crefEmUso) {
        return res.status(400).json({ mensagem: 'Este CREF já está vinculado a outra conta Google.' });
      }

      personal = new Personal({ nome, email, cref: cref.trim().toUpperCase(), googleId, foto });
      await personal.save();
    }

    // ✅ Licença PRO venceu (assinatura cancelada ou renovação não paga): volta ao modo teste
    if (personal.assinaturaAtiva && !licencaAtiva(personal)) {
      personal.assinaturaAtiva = false;
      await personal.save();
      console.log(`[KIWIFY] ⏰ Licença PRO vencida para: ${personal.email}`);
    }

    res.status(200).json(personal);

  } catch (error) {
    res.status(500).json({ mensagem: 'Erro na autenticação.', erro: error.message });
  }
};

export const loginGooglePersonal = async (req, res) => {
  res.status(200).json({ mensagem: "Use a nova rota /api/personal/auth" });
};

export const listarAlunosDoPersonal = async (req, res) => {
  // Retorna uma lista vazia temporariamente para o front-end não quebrar
  res.status(200).json([]); 
};

export const onboardingAlunoDoPersonal = async (req, res) => {
  res.status(200).json({ mensagem: "Em desenvolvimento" });
};

export const aprovarTreinoEDietaDoPersonal = async (req, res) => {
  res.status(200).json({ mensagem: "Em desenvolvimento" });
};

// =========================================================
// ✅ INTEGRAÇÃO KIWIFY: RECEBE E PROCESSA O PAGAMENTO
// =========================================================
// Duração da licença PRO pelo preço (centavos) que a Kiwify manda em Commissions.product_base_price
// Mensal R$49,90 | Anual R$399,00. Se o preço mudar, usa o nome da oferta/produto (anual) ou 31 dias.
const DIAS_POR_PRECO_PERSONAL = { 4990: 31, 39900: 366 };
const DIAS_TOLERANCIA_PERSONAL = 3; // folga para a Kiwify cobrar a renovação
const STATUS_LIBERA_PERSONAL = ['paid', 'approved'];
const STATUS_BLOQUEIA_PERSONAL = ['refunded', 'chargeback', 'chargedback', 'canceled', 'cancelled'];
// Eventos de assinatura que NÃO são pagamento novo (o order_status deles pode vir "paid")
const EVENTOS_SEM_PAGAMENTO = ['subscription_canceled', 'subscription_late'];

export const processarWebhookKiwify = async (req, res) => {
  console.log("🔥 Webhook recebido! Dados:", JSON.stringify(req.body));

  
  
  try {
    const evento = req.body;
    // Captura o email e garante que é minúsculo e sem espaços extras
    const emailComprador = (evento?.Customer?.email || evento?.customer?.email)?.toLowerCase().trim();
    const statusCompra = String(evento?.order_status || evento?.status || "").toLowerCase();
    const tipoEvento = String(evento?.webhook_event_type || "").toLowerCase();

    // ✅ O painel manda o ID do personal no link da Kiwify (?sck=ID). Assim, se ele
    // pagar com um e-mail diferente do Google, ainda achamos a conta certa.
    const rastreio = evento?.TrackingParameters || evento?.tracking_parameters || evento?.tracking || {};
    const idDoLink = [rastreio.sck, rastreio.src].map((v) => String(v || "").trim())
      .find((v) => mongoose.isValidObjectId(v));

    if (!emailComprador && !idDoLink) {
      return res.status(400).send("Webhook recebido, mas sem email do comprador.");
    }

    // BUSCA ROBUSTA: primeiro pelo e-mail exatamente igual, depois pelo ID que veio no link
    let personal = emailComprador ? await Personal.findOne({ email: emailComprador }) : null;
    if (!personal && idDoLink) {
      personal = await Personal.findById(idDoLink);
      if (personal) console.log(`[KIWIFY] 🔗 Personal achado pelo link (e-mail da compra: ${emailComprador || "-"}): ${personal.email}`);
    }

    if (!personal) {
      console.log(`[KIWIFY] ❌ Usuário não encontrado no banco com o email: ${emailComprador}`);
      return res.status(200).send("Conta não encontrada. Webhook ignorado.");
    }

    const bloqueia = STATUS_BLOQUEIA_PERSONAL.includes(statusCompra)
      || ['order_refunded', 'chargeback'].includes(tipoEvento);
    const libera = !bloqueia && STATUS_LIBERA_PERSONAL.includes(statusCompra)
      && !EVENTOS_SEM_PAGAMENTO.includes(tipoEvento);

    // ✅ A Kiwify pode reenviar o mesmo aviso: o mesmo pedido não soma dias duas vezes
    const chavePedido = evento?.order_id
      ? [evento.order_id, tipoEvento, evento.approved_date || evento.updated_at].filter(Boolean).join("|") : "";
    const repetido = libera && Boolean(chavePedido) && personal.ultimoPedidoKiwify === chavePedido;

    // Lógica de liberação/bloqueio
    if (repetido) {
      console.log(`[KIWIFY] 🔁 Aviso repetido do pedido ${evento.order_id}: não somou dias de novo`);
    } else if (libera) {
      if (chavePedido) personal.ultimoPedidoKiwify = chavePedido;
      const nomeProduto = String(evento?.Product?.product_name || evento?.Product?.name || "").toLowerCase();
      const precoCentavos = Number(evento?.Commissions?.product_base_price || 0);
      const dias = DIAS_POR_PRECO_PERSONAL[precoCentavos] || (/anual/.test(nomeProduto) ? 366 : 31);
      // Renovação soma a partir do fim do período atual (sem a folga), para não perder nem acumular dias
      const fimPago = personal.assinaturaExpiraEm
        ? new Date(personal.assinaturaExpiraEm).getTime() - DIAS_TOLERANCIA_PERSONAL * 24 * 60 * 60 * 1000 : 0;
      const base = new Date(licencaAtiva(personal) ? Math.max(Date.now(), fimPago) : Date.now());
      personal.assinaturaAtiva = true;
      personal.assinaturaExpiraEm = new Date(base.getTime() + (dias + DIAS_TOLERANCIA_PERSONAL) * 24 * 60 * 60 * 1000);
      console.log(`[KIWIFY] 💰 Acesso LIBERADO para: ${personal.email} até ${personal.assinaturaExpiraEm.toISOString().slice(0, 10)} (R$${(precoCentavos / 100).toFixed(2)})`);
    } else if (bloqueia) {
      personal.assinaturaAtiva = false;
      console.log(`[KIWIFY] 🚫 Acesso BLOQUEADO para: ${personal.email}`);
    } else if (EVENTOS_SEM_PAGAMENTO.includes(tipoEvento)) {
      // Assinatura cancelada/atrasada: o acesso segue até o fim do período já pago e vence sozinho
      console.log(`[KIWIFY] ⏳ ${tipoEvento} para ${personal.email}: acesso vale até ${personal.assinaturaExpiraEm ? personal.assinaturaExpiraEm.toISOString().slice(0, 10) : "(sem data)"}`);
      // Personal antigo sem data: passa a vencer em alguns dias em vez de nunca
      if (personal.assinaturaAtiva && !personal.assinaturaExpiraEm) {
        personal.assinaturaExpiraEm = new Date(Date.now() + DIAS_TOLERANCIA_PERSONAL * 24 * 60 * 60 * 1000);
      }
    }

    await personal.save();
    if (libera) try {
      const io = req.app.get("io");
      // Usando o e-mail do personal como sala (só avisa quando o pagamento foi aprovado)
      io.to(personal.email).emit("pagamento_aprovado", {
          status: "sucesso",
          tipo: "personal"
      });
      console.log(`📡 Evento emitido para personal via Socket: ${personal.email}`);
  } catch (err) {
      console.error("Erro ao disparar Socket:", err);
  }
    res.status(200).send("Webhook processado com sucesso!");

  } catch (error) {
    console.error("Erro Crítico no Webhook:", error);
    res.status(500).send("Erro interno.");
  }
};