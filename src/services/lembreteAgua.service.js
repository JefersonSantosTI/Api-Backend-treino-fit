import "dotenv/config"; // carrega o .env ANTES de ler as chaves (imports ESM rodam antes do dotenv.config() do server.js)
import cron from "node-cron";
import webpush from "web-push";
import Aluno from "../controllers/Aluno.js";
import Usuario from "../controllers/Usuario.js";
import { metaAguaDoUsuario } from "./perfilUsuario.js";

// =========================================================
// LEMBRETE DE ÁGUA (Web Push)
// - Chaves VAPID vêm do .env (NUNCA no código)
// - Roda no minuto 0 de cada hora, no fuso de São Paulo
// - Não manda duas vezes na mesma hora (mesmo se o servidor reiniciar)
// - Assinatura morta (celular desinstalou/limpou) é apagada sozinha
// Modo teste: LEMBRETE_AGUA_TESTE=true no .env -> roda a cada minuto e ignora horários
// =========================================================

const FUSO = "America/Sao_Paulo";
const MODO_TESTE = process.env.LEMBRETE_AGUA_TESTE === "true";
const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_EMAIL } = process.env;

let pushPronto = false;
if (VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY) {
  webpush.setVapidDetails(`mailto:${VAPID_EMAIL || "contato@treinofit.app.br"}`, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
  pushPronto = true;
} else {
  console.error("❌ [Água] VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY ausentes no .env. Lembretes desativados.");
}

const MENSAGENS = [
  (n, ml) => `Fala ${n}! Hora de mandar ${ml}ml de água pra dentro 💧`,
  (n, ml) => `${n}, seus músculos pediram: ${ml}ml de água agora 💪💧`,
  (n, ml) => `Pausa rápida, ${n}: ${ml}ml de água e segue o jogo 🚀`,
  (n, ml) => `Hidratação em dia = resultado em dia. Bora, ${n}: ${ml}ml 💧`,
];

export function horaLocalSP(data = new Date()) {
  const partes = new Intl.DateTimeFormat("en-GB", { timeZone: FUSO, hour: "2-digit", hourCycle: "h23" }).formatToParts(data);
  return Number(partes.find((p) => p.type === "hour").value);
}

// Aceita janela que vira a noite (ex.: 18h às 2h)
export function deveDispararAgora({ horaInicio = 8, horaFim = 22, intervaloHoras = 2 }, hora) {
  const ini = Number(horaInicio), fim = Number(horaFim), intervalo = Math.max(Number(intervaloHoras) || 1, 1);
  const dentro = ini <= fim ? hora >= ini && hora <= fim : hora >= ini || hora <= fim;
  if (!dentro) return false;
  const horasDesdeInicio = (hora - ini + 24) % 24;
  return horasDesdeInicio % intervalo === 0;
}

export function extrairMlDaMeta(metaStr) {
  const n = parseFloat(String(metaStr || "").replace(",", ".").match(/[\d.]+/)?.[0]);
  if (!n) return 3000;
  return n < 100 ? Math.round(n * 1000) : Math.round(n); // "3,5 L" ou "3500ml"
}

// Arredonda de 10 em 10 (antes era de 50 em 50 para cima, e o total passava da meta)
export const PASSO_ML = 10;
// Se o aluno não marca "Bebi", o aviso nunca pede mais que 1,5x o valor normal do dia
export const FATOR_MAX_AUMENTO = 1.5;

export function mlPorLembrete(metaMl, { horaInicio = 8, horaFim = 22, intervaloHoras = 2 }) {
  const horasAcordado = (Number(horaFim) - Number(horaInicio) + 24) % 24;
  const disparos = Math.floor(horasAcordado / Math.max(Number(intervaloHoras) || 1, 1)) + 1;
  return Math.round(metaMl / disparos / 10) * 10;
}

// Quantos avisos ainda faltam HOJE (contando o da hora atual)
export function avisosRestantes(cfg, hora) {
  const ini = Number(cfg.horaInicio ?? 8), fim = Number(cfg.horaFim ?? 22);
  const dentro = (h) => (ini <= fim ? h >= ini && h <= fim : h >= ini || h <= fim);
  let n = 0;
  for (let k = 0; k < 24; k++) {
    const h = (hora + k) % 24;
    if (!dentro(h)) break;
    if (deveDispararAgora(cfg, h)) n += 1;
  }
  return n;
}

// Divide o que FALTA da meta pelos avisos que ainda restam no dia.
// Se o aluno adiantou, o aviso pede menos; se atrasou, pede um pouco mais (no máx. 750ml de uma vez).
export function planoDoAviso(metaMl, bebidoHoje, cfg, hora) {
  const falta = Math.max(Math.round(metaMl - (bebidoHoje || 0)), 0);
  if (falta === 0) return { ml: 0, falta: 0 };
  const restantes = Math.max(avisosRestantes(cfg, hora), 1);
  let ml = Math.ceil(falta / restantes / PASSO_ML) * PASSO_ML;
  // Teto: 1,5x o valor normal de um aviso (evita pedir 750ml quando o aluno só esqueceu de marcar)
  const teto = Math.ceil((mlPorLembrete(metaMl, cfg) * FATOR_MAX_AUMENTO) / PASSO_ML) * PASSO_ML;
  ml = Math.min(Math.max(ml, 150), 750, Math.max(teto, 150), Math.ceil(falta / PASSO_ML) * PASSO_ML);
  return { ml, falta };
}

// "Apenas Hoje" vale até a meia-noite (horário de SP); "Mensal" vale 30 dias; "Definitivo" não expira
export const diaSP = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: FUSO }).format(new Date(d));
export function lembreteExpirou({ tipoFrequencia, ativadoEm } = {}, agora = new Date()) {
  if (!ativadoEm) return false; // ativado antes desta versão: começa a contar agora
  if (tipoFrequencia === "Diário") return diaSP(ativadoEm) !== diaSP(agora);
  if (tipoFrequencia === "Mensal") return agora - new Date(ativadoEm) > 30 * 24 * 60 * 60 * 1000;
  return false;
}

// Todos os aparelhos do aluno: a assinatura principal + as dos outros celulares/navegadores
// (antes só cabia uma: ativar em outro aparelho apagava a do primeiro)
export function assinaturasDoAluno(cfg = {}) {
  const lista = [cfg.pushSubscription, ...(Array.isArray(cfg.pushSubscriptions) ? cfg.pushSubscriptions : [])];
  const vistas = new Set();
  return lista.filter((s) => s?.endpoint && !vistas.has(s.endpoint) && vistas.add(s.endpoint));
}

// "fcm.googleapis.com" = Android/Chrome, "web.push.apple.com" = iPhone, etc. (sem expor o endereço inteiro)
export function servicoDoPush(endpoint = "") {
  try { return new URL(endpoint).host; } catch { return "desconhecido"; }
}

async function removerAssinatura(Modelo, alunoId, endpoint) {
  await Modelo.updateOne({ _id: alunoId }, { $pull: { "lembreteAgua.pushSubscriptions": { endpoint } } });
  await Modelo.updateOne({ _id: alunoId, "lembreteAgua.pushSubscription.endpoint": endpoint }, { $set: { "lembreteAgua.pushSubscription": null } });
}

// Envia para cada aparelho e devolve o resultado de cada um (usado no cron e na rota de teste)
export async function enviarPushParaAparelhos(aluno, payload, Modelo = Aluno) {
  const assinaturas = assinaturasDoAluno(aluno.lembreteAgua);
  const resultados = [];
  for (const sub of assinaturas) {
    const servico = servicoDoPush(sub.endpoint);
    try {
      // urgency "high": no Android, "normal" deixa o aviso preso quando o celular está em economia de bateria
      const r = await webpush.sendNotification(sub, payload, { TTL: 60 * 50, urgency: "high" });
      resultados.push({ servico, status: r?.statusCode || 201, resultado: "ok" });
    } catch (err) {
      // 404/410 = assinatura não existe mais. 401/403 = criada com chaves VAPID antigas.
      if ([401, 403, 404, 410].includes(err.statusCode)) {
        await removerAssinatura(Modelo, aluno._id, sub.endpoint);
        resultados.push({ servico, status: err.statusCode, resultado: "expirada" });
      } else {
        resultados.push({ servico, status: err.statusCode || 0, resultado: "erro", detalhe: String(err.body || err.message).slice(0, 200) });
      }
    }
  }
  return resultados;
}

// Quem recebe o lembrete. As regras de horário, meta e envio são as mesmas para os dois.
export const PUBLICO_ALUNO = {
  nome: "alunos",
  Modelo: Aluno,
  filtro: () => ({ statusConta: "Ativo" }),
  campos: "nome metaAgua lembreteAgua aguaHoje",
  meta: (aluno) => aluno.metaAgua,
  url: "/pro",
  caminhoBebi: (aluno) => `/api/aluno/${aluno._id}/agua/bebi`,
};

// 🔒 Usuário comum: só com o plano pago em dia. Se o plano vencer, os avisos param
// sozinhos; se a pessoa renovar, voltam com os mesmos horários.
export const PUBLICO_USUARIO = {
  nome: "usuários VIP",
  Modelo: Usuario,
  filtro: (agora) => ({ pago: true, $and: [{ $or: [{ expiraEm: null }, { expiraEm: { $gt: agora } }] }] }),
  campos: "-historico -treinoCustomizado -treinoIA +lembreteAgua.pushSubscriptions",
  meta: metaAguaDoUsuario,
  url: "/",
  caminhoBebi: (usuario) => `/api/usuarios/${usuario.WhatsApp}/agua/bebi`,
};

export function montarPayloadAgua(aluno, { ml, texto, base, publico = PUBLICO_ALUNO }) {
  return JSON.stringify({
    title: "💧 Hora da água",
    body: texto,
    icon: "/logo192.png",
    tag: "lembrete-agua",
    url: publico.url, // ✅ aluno abre o app PRO; usuário comum abre o app dele
    ml,
    // Botão "✅ Bebi" (Android/PC). No iPhone o aluno toca na notificação e marca no app.
    bebiUrl: base ? `${base}${publico.caminhoBebi(aluno)}` : "",
  });
}

const mesmaHora = (a, b) => a && b && Math.abs(new Date(a) - new Date(b)) < 55 * 60 * 1000;

async function enviarParaAluno(aluno, agora, hora, publico) {
  const cfg = aluno.lembreteAgua;
  const primeiroNome = String(aluno.nome || "").split(" ")[0] || "atleta";
  const meta = extrairMlDaMeta(publico.meta(aluno));
  const bebido = aluno.aguaHoje?.data === diaSP(agora) ? aluno.aguaHoje.ml || 0 : 0;
  const { ml, falta } = planoDoAviso(meta, bebido, cfg, hora);
  if (!ml) {
    console.log(`   💧 [Água ${hora}h] ${aluno.nome} (${aluno._id}) meta batida (${bebido}/${meta}ml): sem aviso`);
    return "meta_batida"; // já bebeu tudo hoje: não incomoda
  }

  const restante = falta > ml ? ` Faltam ${(falta / 1000).toFixed(1).replace(".", ",")} L para a meta.` : " Esse é o último gole da meta de hoje! 🏆";
  const texto = MENSAGENS[hora % MENSAGENS.length](primeiroNome, ml) + restante;
  const base = (process.env.API_PUBLIC_URL || cfg.apiBase || "").replace(/\/+$/, "");

  const payload = montarPayloadAgua(aluno, { ml, texto, base, publico });

  try {
    const resultados = await enviarPushParaAparelhos(aluno, payload, publico.Modelo);
    // Log por aluno: um item por aparelho (serviço de push + código de resposta)
    const detalhe = resultados.map((r) => `${r.servico}=${r.status}${r.resultado === "ok" ? "" : ` (${r.resultado})`}`).join(", ") || "nenhum aparelho";
    console.log(`   💧 [Água ${hora}h] ${aluno.nome} (${aluno._id}) pediu ${ml}ml | bebido ${bebido}/${meta}ml | aparelhos: ${detalhe}`);
    resultados.filter((r) => r.resultado === "erro").forEach((r) =>
      console.error(`❌ [Água] Falha no push para ${aluno.nome} (${r.servico}): ${r.status} ${r.detalhe || ""}`));

    if (resultados.some((r) => r.resultado === "ok")) {
      await publico.Modelo.updateOne({ _id: aluno._id }, { $set: { "lembreteAgua.ultimoEnvio": agora } });
      return "ok";
    }
    if (resultados.length && resultados.every((r) => r.resultado === "expirada")) {
      console.warn(`🧹 [Água] Assinatura expirada removida: ${aluno.nome}`);
      return "expirada";
    }
    return "erro";
  } catch (err) {
    console.error(`❌ [Água] Falha no push para ${aluno.nome}: ${err.statusCode || ""} ${err.body || err.message}`);
    return "erro";
  }
}

let rodando = false;

export async function processarLembretesDeAgua() {
  if (!pushPronto || rodando) return;
  rodando = true;
  const agora = new Date();
  const hora = horaLocalSP(agora);
  try {
    await processarPublico(PUBLICO_ALUNO, agora, hora);
    await processarPublico(PUBLICO_USUARIO, agora, hora);
  } finally {
    rodando = false;
  }
}

async function processarPublico(publico, agora, hora) {
  const { Modelo } = publico;
  try {
    const alunos = await Modelo.find({
      ...publico.filtro(agora),
      "lembreteAgua.ativo": true,
      $or: [
        { "lembreteAgua.pushSubscription": { $ne: null } },
        { "lembreteAgua.pushSubscriptions.0": { $exists: true } },
      ],
    }).select(publico.campos).lean();

    // Desliga quem escolheu "Apenas Hoje"/"Mensal" e já passou do prazo
    const expirados = alunos.filter((a) => lembreteExpirou(a.lembreteAgua, agora));
    if (expirados.length) {
      await Modelo.updateMany({ _id: { $in: expirados.map((a) => a._id) } }, { $set: { "lembreteAgua.ativo": false } });
      console.log(`⏹️ [Água] Lembretes encerrados pelo prazo escolhido: ${expirados.length}`);
    }
    // Quem ativou antes desta versão (sem data) começa a contar a partir de agora
    const semData = alunos.filter((a) => !a.lembreteAgua.ativadoEm && ["Diário", "Mensal"].includes(a.lembreteAgua.tipoFrequencia));
    if (semData.length) {
      await Modelo.updateMany({ _id: { $in: semData.map((a) => a._id) } }, { $set: { "lembreteAgua.ativadoEm": agora } });
    }
    const ativos = alunos.filter((a) => !expirados.includes(a));

    const alvos = ativos.filter((a) =>
      MODO_TESTE || (deveDispararAgora(a.lembreteAgua, hora) && !mesmaHora(a.lembreteAgua.ultimoEnvio, agora))
    );

    // Envia em lotes de 50 para não travar o servidor
    const resumo = { ok: 0, expirada: 0, erro: 0, meta_batida: 0 };
    for (let i = 0; i < alvos.length; i += 50) {
      const lote = await Promise.allSettled(alvos.slice(i, i + 50).map((a) => enviarParaAluno(a, agora, hora, publico)));
      lote.forEach((r) => (resumo[r.status === "fulfilled" ? r.value : "erro"] += 1));
    }

    if (alvos.length || MODO_TESTE) {
      console.log(`💧 [Água ${hora}h${MODO_TESTE ? " TESTE" : ""}] ${publico.nome} | candidatos: ${alunos.length} | enviados: ${resumo.ok} | meta já batida: ${resumo.meta_batida} | expirados: ${resumo.expirada} | erros: ${resumo.erro}`);
    }
  } catch (error) {
    console.error(`❌ [Água] Erro no processamento (${publico.nome}):`, error.message);
  }
}

cron.schedule(MODO_TESTE ? "* * * * *" : "0 * * * *", processarLembretesDeAgua, { timezone: FUSO });
console.log(`⏰ [Água] Agendador ativo (${MODO_TESTE ? "MODO TESTE: a cada minuto" : "de hora em hora"}, fuso ${FUSO}).`);
