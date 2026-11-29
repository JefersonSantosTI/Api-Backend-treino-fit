import "dotenv/config"; // carrega o .env ANTES de ler as chaves (imports ESM rodam antes do dotenv.config() do server.js)
import cron from "node-cron";
import webpush from "web-push";
import Aluno from "../controllers/Aluno.js";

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

export function mlPorLembrete(metaMl, { horaInicio = 8, horaFim = 22, intervaloHoras = 2 }) {
  const horasAcordado = (Number(horaFim) - Number(horaInicio) + 24) % 24;
  const disparos = Math.floor(horasAcordado / Math.max(Number(intervaloHoras) || 1, 1)) + 1;
  return Math.round(metaMl / disparos / 10) * 10;
}

const mesmaHora = (a, b) => a && b && Math.abs(new Date(a) - new Date(b)) < 55 * 60 * 1000;

async function enviarParaAluno(aluno, agora) {
  const cfg = aluno.lembreteAgua;
  const primeiroNome = String(aluno.nome || "").split(" ")[0] || "atleta";
  const ml = mlPorLembrete(extrairMlDaMeta(aluno.metaAgua), cfg);
  const texto = MENSAGENS[agora.getHours() % MENSAGENS.length](primeiroNome, ml);

  const payload = JSON.stringify({
    title: "💧 Hora da água",
    body: texto,
    icon: "/logo192.png",
    tag: "lembrete-agua",
    url: "/",
  });

  try {
    await webpush.sendNotification(cfg.pushSubscription, payload, { TTL: 60 * 50, urgency: "normal" });
    await Aluno.updateOne({ _id: aluno._id }, { $set: { "lembreteAgua.ultimoEnvio": agora } });
    return "ok";
  } catch (err) {
    // 404/410 = assinatura não existe mais.
    // 401/403 = assinatura criada com as chaves VAPID ANTIGAS (nunca mais vai funcionar).
    // Limpa para o app pedir permissão de novo.
    if ([401, 403, 404, 410].includes(err.statusCode)) {
      await Aluno.updateOne({ _id: aluno._id }, { $set: { "lembreteAgua.pushSubscription": null } });
      console.warn(`🧹 [Água] Assinatura expirada removida: ${aluno.nome}`);
      return "expirada";
    }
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
    const alunos = await Aluno.find({
      statusConta: "Ativo",
      "lembreteAgua.ativo": true,
      "lembreteAgua.pushSubscription": { $ne: null },
    }).select("nome metaAgua lembreteAgua").lean();

    const alvos = alunos.filter((a) =>
      MODO_TESTE || (deveDispararAgora(a.lembreteAgua, hora) && !mesmaHora(a.lembreteAgua.ultimoEnvio, agora))
    );

    // Envia em lotes de 50 para não travar o servidor
    const resumo = { ok: 0, expirada: 0, erro: 0 };
    for (let i = 0; i < alvos.length; i += 50) {
      const lote = await Promise.allSettled(alvos.slice(i, i + 50).map((a) => enviarParaAluno(a, agora)));
      lote.forEach((r) => (resumo[r.status === "fulfilled" ? r.value : "erro"] += 1));
    }

    if (alvos.length || MODO_TESTE) {
      console.log(`💧 [Água ${hora}h${MODO_TESTE ? " TESTE" : ""}] candidatos: ${alunos.length} | enviados: ${resumo.ok} | expirados: ${resumo.expirada} | erros: ${resumo.erro}`);
    }
  } catch (error) {
    console.error("❌ [Água] Erro no processamento:", error.message);
  } finally {
    rodando = false;
  }
}

cron.schedule(MODO_TESTE ? "* * * * *" : "0 * * * *", processarLembretesDeAgua, { timezone: FUSO });
console.log(`⏰ [Água] Agendador ativo (${MODO_TESTE ? "MODO TESTE: a cada minuto" : "de hora em hora"}, fuso ${FUSO}).`);
