// =========================================================
// RASCUNHO DO PLANO DA IA
// O que a IA gera fica em aluno.planoRascunho. Só vai para treinoSemanal,
// dietaPrescrita e metaAgua (o que o aluno vê) quando o personal aprova.
// =========================================================

const MAX_AVALIACOES = 100;

const resumoParaComparar = (resumo) => (resumo?.calorias ? {
  peso: resumo.peso ?? null,
  percentualGordura: resumo.percentualGordura ?? null,
  calorias: resumo.calorias,
  proteinas: resumo.macros?.proteinas ?? null,
} : null);

const temPlanoPublicado = (aluno) => Boolean(aluno.treinoSemanal?.length || aluno.dietaPrescrita?.length);

export function guardarRascunho(aluno, plano) {
  const resumoIA = plano.resumoTecnico ? {
    ...plano.resumoTecnico,
    peso: aluno.peso ?? null,
    percentualGordura: Number(aluno.medidas?.percentualGordura) || null,
  } : null;
  const publicado = temPlanoPublicado(aluno);
  aluno.planoRascunho = {
    geradoEm: new Date().toISOString(),
    origem: publicado ? "recalculo" : "cadastro",
    treinoSemanal: plano.treinoSemanal || [],
    dietaPrescrita: plano.dieta || [],
    metaAgua: plano.agua || "",
    resumoIA,
    antes: publicado ? resumoParaComparar(aluno.resumoIA) : null,
    depois: resumoParaComparar(resumoIA),
  };
  aluno.statusTreino = "Rascunho IA";
}

// Copia o rascunho para o plano que o aluno vê. Uma parte vazia não apaga a que já existe.
export function publicarRascunho(aluno) {
  const r = aluno.planoRascunho;
  if (r) {
    if (r.treinoSemanal?.length) aluno.treinoSemanal = r.treinoSemanal;
    if (r.dietaPrescrita?.length) aluno.dietaPrescrita = r.dietaPrescrita;
    if (r.metaAgua) aluno.metaAgua = r.metaAgua;
    aluno.resumoIA = r.resumoIA || null;
    aluno.planoRascunho = null;
  }
  aluno.statusTreino = "Enviado";
}

// O plano atual do aluno continua como estava
export function descartarRascunho(aluno) {
  aluno.planoRascunho = null;
  aluno.statusTreino = temPlanoPublicado(aluno) ? "Enviado" : "Pendente";
}

// Painel antigo (sem ?rascunho=1, ex.: app ainda em cache) lê o plano direto do aluno:
// para ele o rascunho vai no lugar do plano, como era antes.
export function alunoParaPainelAntigo(aluno) {
  const { planoRascunho: r, ...resto } = aluno;
  if (!r) return resto;
  return {
    ...resto,
    treinoSemanal: r.treinoSemanal, dietaPrescrita: r.dietaPrescrita,
    metaAgua: r.metaAgua || resto.metaAgua, resumoIA: r.resumoIA,
  };
}

// ---- Histórico de avaliações (peso, dobras e medidas) ----
const fotoDaAvaliacao = (aluno, data, dobras = null) => ({
  data, peso: aluno.peso ?? null, objetivo: aluno.objetivo || "",
  medidas: { ...(aluno.medidas || {}) }, ...(dobras ? { dobras } : {}),
});
const assinatura = (a) => JSON.stringify([
  a.peso ?? null,
  Object.entries(a.medidas || {}).filter(([, v]) => v !== "" && v != null).map(([k, v]) => [k, String(v)]).sort(),
]);

const DOBRAS = ["triceps", "torax", "subescapular", "axilar", "iliaca", "abdominal", "coxa"];
export function lerDobras(dobras) {
  const lidas = DOBRAS.map((k) => [k, Number(String(dobras?.[k] ?? "").replace(",", "."))]);
  return lidas.every(([, v]) => v > 0 && v < 200) ? Object.fromEntries(lidas) : null;
}

// Só registra quando peso ou medidas mudaram (ou quando vieram dobras novas).
// `antes` = foto do aluno antes da mudança: vira o ponto de partida do histórico.
export function registrarAvaliacao(aluno, antes = null, dobras = null) {
  const lista = [...(aluno.avaliacoes || [])];
  const nova = fotoDaAvaliacao(aluno, new Date(), dobras);
  if (!lista.length && antes?.peso && assinatura(antes) !== assinatura(nova)) lista.push(antes);
  const ultima = lista[lista.length - 1];
  if (ultima && assinatura(ultima) === assinatura(nova) && !dobras) return;
  if (!nova.peso && !Object.keys(nova.medidas).length) return;
  lista.push(nova);
  aluno.avaliacoes = lista.slice(-MAX_AVALIACOES);
}
export { fotoDaAvaliacao };
