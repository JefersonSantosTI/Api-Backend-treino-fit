import express from "express";
import { autenticarPersonal, processarWebhookKiwify } from "../controllers/personal.controller.js";
import verificarWebhookKiwify from "../middlewares/verificarWebhookKiwify.js";

const router = express.Router();

router.post("/personal/auth", autenticarPersonal);

// ✅ Agora protegido: sem chave/assinatura válida, ninguém libera assinatura de graça
router.post('/webhook-personal', verificarWebhookKiwify, processarWebhookKiwify);

export default router;
