import express from 'express';
import {
  perguntaReceita,
  tornarVip,
  obterHistorico,
  obterDadosUsuario,
  gerarTreinoIA,
  webhookKiwify,
  atualizarDadosOnboarding,
  reavaliarUsuario,
  atualizarCardapio
} from '../controllers/receitas.controller.js';
import {
  loginGooglePersonal,
  listarAlunosDoPersonal,
  onboardingAlunoDoPersonal,
  aprovarTreinoEDietaDoPersonal
} from '../controllers/personal.controller.js';
import { registrarAguaBebida, obterAguaHoje } from '../controllers/aluno.controller.js';
import {
  exigirVip,
  obterAguaUsuario,
  configurarLembreteUsuario,
  registrarAguaUsuario,
  testarLembreteUsuario
} from '../controllers/aguaUsuario.controller.js';
import { obterRadarIA } from '../controllers/radarIA.controller.js';
import verificarWebhookKiwify from '../middlewares/verificarWebhookKiwify.js';

const router = express.Router();

// USUÁRIO COMUM (treinofit.app.br)
router.post('/receitas/perguntar', perguntaReceita);
router.post('/receitas/atualizar-cardapio', atualizarCardapio); // 🍽️ refaz o cardápio depois da reavaliação
router.get('/receitas/historico/:whatsapp', obterHistorico);
router.get('/usuarios/:whatsapp', obterDadosUsuario);
router.post('/usuarios/atualizar', atualizarDadosOnboarding);
router.post('/usuarios/ativar-vip', tornarVip);
router.post('/usuarios/gerar-treino-ia', gerarTreinoIA);
router.post('/usuarios/reavaliar', reavaliarUsuario); // ✅ atualiza peso/objetivo e gera treino novo
router.post('/webhook-aluno', verificarWebhookKiwify, webhookKiwify); // ✅ protegido

// 💧 Água do usuário comum: 🔒 exigirVip barra quem está no plano grátis ou vencido
router.get('/usuarios/:whatsapp/agua', exigirVip, obterAguaUsuario);
router.put('/usuarios/:whatsapp/agua', exigirVip, configurarLembreteUsuario);
router.post('/usuarios/:whatsapp/agua/bebi', exigirVip, registrarAguaUsuario);
router.post('/usuarios/:whatsapp/agua/teste', exigirVip, testarLembreteUsuario);

// ✨ Radar da IA: uma análise por dia (🔒 o controller barra o plano grátis ou vencido)
router.get('/usuarios/:whatsapp/radar', obterRadarIA);

// 💧 Contador de água do aluno do personal ("✅ Bebi" no app e na notificação)
router.get('/aluno/:id/agua/hoje', obterAguaHoje);
router.post('/aluno/:id/agua/bebi', registrarAguaBebida);

// ⚠️ Rotas antigas que só devolvem respostas vazias ("Em desenvolvimento").
// As rotas reais estão em aluno.routes.js e personal.routes.js.
// Se o front não usa mais nenhuma delas, pode apagar este bloco.
router.post('/personal/auth-google', loginGooglePersonal);
router.get('/personal/:personalId/alunos', listarAlunosDoPersonal);
router.post('/personal/aluno-onboarding', onboardingAlunoDoPersonal);
router.post('/personal/aprovar-plano', aprovarTreinoEDietaDoPersonal);

export default router;
