import Usuario from "../controllers/Usuario.js";
import { responderChatUsuario } from "./openai.service.js";
import { montarPerfil } from "./perfilUsuario.js";

// =========================================================
// 🍽️ CARDÁPIO DO CHAT DEPOIS DA REAVALIAÇÃO
// A reavaliação marca o cardápio como "pendente". Quando a pessoa abre o chat, ele é
// refeito com os dados novos e entra na conversa, sem ela precisar pedir nem repetir nada.
// Passa pela mesma IA do chat: ela lê a conversa e respeita as preferências e as regras
// de segurança (gestante, menor de idade etc.).
// =========================================================

export const MAX_HISTORICO = 40; // mensagens guardadas no banco por usuário
const ESPERA_MAX_MS = 100_000;
const GERACAO_PERDIDA_MS = 5 * 60 * 1000; // o servidor reiniciou no meio: pode tentar de novo

const PEDIDO = "Fiz minha reavaliação no app e meu cadastro já está atualizado. Refaça meu cardápio agora com os dados novos, mantendo as preferências que já combinamos nesta conversa.";

const kg = (n) => `${Number(n).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} kg`;

// Todo cardápio do sistema traz esta linha (formatarDietaMarkdown)
export const temCardapio = (historico) =>
  (historico || []).some((h) => h.role === "assistant" && String(h.content).includes("Resumo do dia (Opção 1)"));

const resumoDaReavaliacao = (usuario) => {
  const [antes, depois] = (usuario.historicoPeso || []).slice(-2);
  if (!antes?.peso || !depois?.peso) return "";
  return antes.peso === depois.peso ? `peso mantido em ${kg(depois.peso)}` : `peso de ${kg(antes.peso)} para ${kg(depois.peso)}`;
};

// O que a IA recebe da conversa, separando o que foi dito antes e depois da última reavaliação
export function contextoDaConversa(usuario, mensagemAtual) {
  const conversa = (usuario.historico || []).slice(-8);
  const pesagens = usuario.historicoPeso || [];
  const reavaliadoEm = pesagens.length ? new Date(pesagens[pesagens.length - 1].data) : null;
  const antiga = (h) => Boolean(reavaliadoEm) && new Date(h.timestamp || 0) < reavaliadoEm;
  return {
    mensagens: [...conversa.map((h) => ({ role: h.role || "user", content: h.content || "" })), { role: "user", content: mensagemAtual }],
    reavaliacao: resumoDaReavaliacao(usuario),
    textosAntesDaReavaliacao: conversa.filter(antiga).map((h) => h.content),
    textosRecentes: [...conversa.filter((h) => h.role === "user" && !antiga(h)).map((h) => h.content), mensagemAtual],
  };
}

const pausa = (ms) => new Promise((r) => { setTimeout(r, ms).unref?.(); });

// Outra aba ou aparelho já pediu: espera o cardápio entrar no histórico
async function esperarOutraGeracao(_id) {
  const limite = Date.now() + ESPERA_MAX_MS;
  while (Date.now() < limite) {
    const atual = await Usuario.findById(_id).select("atualizacaoCardapio").lean();
    if (atual?.atualizacaoCardapio?.status !== "gerando") return !atual?.atualizacaoCardapio?.status;
    await pausa(1500);
  }
  return false;
}

// true = o histórico tem cardápio novo; false = não havia nada pendente ou ainda não terminou
export async function atualizarCardapioPendente(_id) {
  const iniciadoEm = new Date();
  // Reserva numa operação só: duas aberturas ao mesmo tempo não geram dois cardápios
  const usuario = await Usuario.findOneAndUpdate(
    {
      _id,
      $or: [
        { "atualizacaoCardapio.status": "pendente" },
        { "atualizacaoCardapio.status": "gerando", "atualizacaoCardapio.iniciadoEm": { $lt: new Date(iniciadoEm - GERACAO_PERDIDA_MS) } },
      ],
    },
    { $set: { atualizacaoCardapio: { status: "gerando", iniciadoEm } } },
    { returnDocument: "after" }
  ).lean();
  if (!usuario) {
    const atual = await Usuario.findById(_id).select("atualizacaoCardapio").lean();
    return atual?.atualizacaoCardapio?.status === "gerando" ? esperarOutraGeracao(_id) : false;
  }

  // Se a pessoa reavaliar de novo no meio, a reserva muda e este cardápio (já velho) é descartado
  const reserva = { _id, "atualizacaoCardapio.status": "gerando", "atualizacaoCardapio.iniciadoEm": iniciadoEm };
  try {
    const { mensagens, ...contexto } = contextoDaConversa(usuario, PEDIDO);
    const { texto } = await responderChatUsuario(mensagens, { ...montarPerfil({}, usuario), ...contexto, primeiraMensagem: false });
    const mudanca = contexto.reavaliacao ? `: ${contexto.reavaliacao}` : "";
    const salvo = await Usuario.updateOne(reserva, {
      $set: { "atualizacaoCardapio.status": "" },
      $push: {
        historico: {
          $each: [{ role: "assistant", content: `📋 **Reavaliação registrada${mudanca}.**\n\n${texto}`, timestamp: new Date() }],
          $slice: -MAX_HISTORICO,
        },
      },
    });
    return salvo.modifiedCount > 0;
  } catch (err) {
    await Usuario.updateOne(reserva, { $set: { "atualizacaoCardapio.status": "pendente" } }).catch(() => {});
    throw err;
  }
}
