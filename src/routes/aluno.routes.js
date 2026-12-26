import { Router } from 'express';
import {
  criarAluno,
  obterAlunosAssessoria,
  loginAluno,
  prescreverTreino,
  aprovarPlanoIA,
  rejeitarPlanoIA,
  registrarCheckin,
  atualizarStatusConta,
  deletarAluno,
  matricularViaLinkIA,
  atualizarBiometria,
  responderCheckin,
  salvarAssinaturaPush,
  configurarLembreteAgua,
  gerarPlanoIAPersonal,
  salvarProgressaoCarga, // <-- ✅ 1. IMPORTAMOS ELA AQUI!
  registrarAguaBebida,
  obterAguaHoje,
  listarAparelhosAgua,
  testarLembreteAgua
} from '../controllers/aluno.controller.js';

const router = Router();

// MÓDULO ALUNO
router.get('/aluno/login', loginAluno);
router.post('/aluno', criarAluno);
router.post('/aluno/matricula-ia', matricularViaLinkIA); 
router.put('/aluno/:id/atualizar-biometria', atualizarBiometria);
router.post('/aluno/:id/gerar-plano-ia-personal', gerarPlanoIAPersonal); 
router.put('/aluno/:id/agua', configurarLembreteAgua); 
router.put('/aluno/:id/salvar-assinatura', salvarAssinaturaPush);
// 💧 Contador do dia: o app e o botão "✅ Bebi" da notificação chamam estas rotas
// (estavam faltando: o "Bebi" dava 404 e os avisos não se ajustavam)
router.get('/aluno/:id/agua/hoje', obterAguaHoje);
router.post('/aluno/:id/agua/bebi', registrarAguaBebida);
// 🔔 Diagnóstico: ver aparelhos salvos e mandar um aviso de teste agora
router.get('/aluno/:id/agua/aparelhos', listarAparelhosAgua);
router.post('/aluno/:id/agua/teste', testarLembreteAgua);

// ✅ 2. AQUI ESTÁ A ROTA NOVA DO JEITO CERTO! (Note o /aluno na frente para manter o padrão)
router.post('/aluno/progressao-carga', salvarProgressaoCarga);

// MÓDULO PERSONAL
router.get('/personal/alunos', obterAlunosAssessoria);
router.post('/aluno/:id/prescrever', prescreverTreino);
// Fila de revisão dos planos da IA
router.post('/aluno/:id/aprovar-plano', aprovarPlanoIA);
router.post('/aluno/:id/rejeitar-plano', rejeitarPlanoIA);
router.put('/aluno/:id/status', atualizarStatusConta);
router.delete('/aluno/:id', deletarAluno);

// Sincronização e Feedbacks
router.post('/aluno/:id/checkin', registrarCheckin);
router.post('/aluno/:id/responder-checkin', responderCheckin); 

export default router;