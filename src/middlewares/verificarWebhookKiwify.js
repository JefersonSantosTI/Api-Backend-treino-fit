import crypto from "crypto";

// =========================================================
// Protege os webhooks da Kiwify. Sem isso, QUALQUER pessoa pode mandar
// um POST com { order_status: "paid", Customer: { email } } e virar VIP.
//
// Aceita a requisição se passar em UMA das checagens:
//  1) Chave secreta na URL (recomendado, funciona sempre):
//     cadastre na Kiwify a URL  https://SUA-API/api/webhook-aluno?chave=SUA_CHAVE
//     e coloque WEBHOOK_CHAVE_SECRETA=SUA_CHAVE no .env
//  2) Assinatura da Kiwify (?signature=...): HMAC-SHA1 do corpo com o token
//     do webhook (KIWIFY_WEBHOOK_TOKEN). Confirme o formato na documentação
//     da Kiwify e teste com o botão "Testar webhook" antes de depender só dela.
//
// Requer no server.js:
//   app.use(express.json({ verify: (req, _res, buf) => { req.rawBody = buf; } }));
// =========================================================

const iguais = (a, b) => {
  const A = Buffer.from(String(a));
  const B = Buffer.from(String(b));
  return A.length === B.length && crypto.timingSafeEqual(A, B);
};

export default function verificarWebhookKiwify(req, res, next) {
  const chave = process.env.WEBHOOK_CHAVE_SECRETA;
  const token = process.env.KIWIFY_WEBHOOK_TOKEN;

  if (!chave && !token) {
    console.error("❌ [Webhook] Configure WEBHOOK_CHAVE_SECRETA e/ou KIWIFY_WEBHOOK_TOKEN no .env");
    return res.status(500).send("Webhook não configurado");
  }

  if (chave && req.query.chave && iguais(req.query.chave, chave)) return next();

  if (token && req.query.signature && req.rawBody) {
    const esperado = crypto.createHmac("sha1", token).update(req.rawBody).digest("hex");
    if (iguais(esperado, req.query.signature)) return next();
  }

  console.warn(`🚫 [Webhook] Requisição rejeitada (sem chave/assinatura válida) - IP ${req.ip}`);
  return res.status(401).send("Não autorizado");
}
