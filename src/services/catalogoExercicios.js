// =========================================================
// CATÁLOGO DE EXERCÍCIOS: o ÚNICO lugar para adicionar ou mudar um exercício.
//
// PARA ADICIONAR UM EXERCÍCIO NOVO
// 1. No app (front-end-api), coloque o vídeo em public/videos.
//    O arquivo é o nome em minúsculas, sem acento e com hífens:
//    "Remada Alta" -> remada-alta.mp4 (segundo ângulo, opcional: remada-alta-2.mp4)
// 2. Aqui, inclua uma linha no grupo muscular certo:
//    ex("Remada Alta", "Ombros", { evitar: ["ombro"] }),
// 3. Confira com: npm run videos
//    (avisa exercício sem vídeo e vídeo sem exercício)
//
// OPÇÕES (todas opcionais)
//  evitar:    lesões em que o exercício é bloqueado: joelho, lombar, ombro, punho, tornozelo, quadril
//  parecido:  exercícios com o mesmo texto aqui não caem no mesmo dia
//  avancado:  true = não entra para iniciante
//  categoria: "potencia" ou "core" (o normal é musculação, definido pelo grupo)
//  video:     false = ainda sem vídeo; a IA não escolhe, mas planos antigos continuam valendo
//
// A ordem importa: dentro do grupo, os compostos/preferidos vêm primeiro.
// =========================================================
export const nomeDoVideo = (nome) =>
  nome.toLowerCase().trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, "-");

const ex = (nome, grupo, { video = true, evitar = [], parecido = "", avancado = false, categoria } = {}) => ({
  nome, grupo, evitar, parecido, avancado,
  video: video ? `${nomeDoVideo(nome)}.mp4` : null,
  categoria: categoria || { "Core": "core", "Metabólico": "metabolico" }[grupo] || "musculacao",
});

export const GRUPOS = ["Glúteos", "Quadríceps", "Posterior", "Abdutores", "Panturrilha", "Peito", "Costas", "Ombros", "Bíceps", "Tríceps", "Core", "Metabólico"];
export const LESOES = ["joelho", "lombar", "ombro", "punho", "tornozelo", "quadril"];

export const EXERCICIOS = [
  // ---------- Glúteos ----------
  ex("Elevacao Pelvica", "Glúteos", { parecido: "hip thrust" }),
  ex("Agachamento Sumo", "Glúteos", { evitar: ["quadril"] }),
  ex("Gluteo na Maquina", "Glúteos"),
  ex("Ponte de Gluteo", "Glúteos", { parecido: "hip thrust" }),

  // ---------- Quadríceps ----------
  ex("Agachamento Livre", "Quadríceps", { evitar: ["lombar"], parecido: "agachamento" }),
  ex("Leg Press", "Quadríceps"),
  ex("Agachamento Smith", "Quadríceps", { parecido: "agachamento" }),
  ex("Avanco com Halteres", "Quadríceps", { evitar: ["joelho", "quadril"], parecido: "avanço" }),
  ex("Afundo", "Quadríceps", { evitar: ["joelho", "quadril"], parecido: "avanço" }),
  ex("Cadeira Extensora", "Quadríceps"),
  ex("Agachamento Frontal", "Quadríceps", { evitar: ["joelho", "lombar"], parecido: "agachamento", avancado: true }),

  // ---------- Posterior ----------
  ex("Stiff", "Posterior", { evitar: ["lombar"], parecido: "stiff", categoria: "potencia" }),
  ex("Mesa Flexora", "Posterior"),
  ex("Cadeira Flexora", "Posterior"),
  ex("Stiff com Halteres", "Posterior", { evitar: ["lombar"], parecido: "stiff" }),
  ex("Levantamento Terra", "Posterior", { evitar: ["lombar"], categoria: "potencia", video: false }),

  // ---------- Abdutores ----------
  ex("Cadeira Abdutora", "Abdutores", { evitar: ["quadril"] }),
  ex("Abducao de Quadril em Pe", "Abdutores", { evitar: ["quadril"] }),

  // ---------- Panturrilha ----------
  ex("Panturrilha em Pe", "Panturrilha"),
  ex("Panturrilha Sentado", "Panturrilha"),

  // ---------- Peito ----------
  ex("Supino Reto", "Peito"),
  ex("Supino Inclinado com Halteres", "Peito", { evitar: ["ombro"], parecido: "supino inclinado" }),
  ex("Supino Inclinado", "Peito", { evitar: ["ombro"], parecido: "supino inclinado" }),
  ex("Crossover", "Peito"),
  ex("Flexao de Braco", "Peito", { evitar: ["punho"] }),
  ex("Crucifixo Reto", "Peito", { video: false }),
  ex("Crucifixo Inclinado", "Peito", { video: false }),
  ex("Flexao Corporal", "Peito", { evitar: ["punho"], categoria: "core", video: false }),

  // ---------- Costas ----------
  ex("Puxada Frontal", "Costas", { parecido: "puxada" }),
  ex("Remada Curvada", "Costas", { evitar: ["lombar"] }),
  ex("Remada Cavalinho", "Costas"),
  ex("Remada Unilateral", "Costas", { evitar: ["lombar"] }),
  ex("Puxada na Maquina", "Costas", { parecido: "puxada" }),
  ex("Pullover", "Costas", { evitar: ["ombro"] }),
  ex("Puxada na Barra Fixa", "Costas", { evitar: ["ombro"], avancado: true }),
  ex("Remada Baixa", "Costas", { video: false }),
  ex("Barra Fixa", "Costas", { evitar: ["ombro"], categoria: "potencia", video: false }),

  // ---------- Ombros ----------
  ex("Desenvolvimento com Halteres", "Ombros", { evitar: ["ombro"], parecido: "desenvolvimento" }),
  ex("Elevacao Lateral", "Ombros"),
  ex("Desenvolvimento Militar", "Ombros", { evitar: ["lombar", "ombro"], parecido: "desenvolvimento" }),
  ex("Elevacao Frontal", "Ombros", { evitar: ["ombro"] }),
  ex("Encolhimento de Ombros", "Ombros"),
  ex("Desenvolvimento", "Ombros", { evitar: ["ombro"], video: false }),

  // ---------- Bíceps ----------
  ex("Rosca Direta", "Bíceps"),
  ex("Rosca Martelo", "Bíceps"),
  ex("Rosca Inversa", "Bíceps", { evitar: ["punho"] }),

  // ---------- Tríceps ----------
  ex("Triceps na Polia", "Tríceps", { parecido: "polia" }),
  ex("Triceps Testa", "Tríceps", { evitar: ["ombro", "punho"] }),
  ex("Rosca Francesa", "Tríceps", { evitar: ["ombro"] }),
  ex("Triceps na Polia Alta", "Tríceps", { parecido: "polia" }),
  ex("Mergulho entre Bancos", "Tríceps", { evitar: ["ombro", "punho"] }),
  ex("Triceps Corda", "Tríceps", { video: false }),

  // ---------- Core ----------
  ex("Prancha Isometrica", "Core"),
  ex("Abdominal Infra", "Core"),
  ex("Prancha Lateral", "Core", { evitar: ["ombro", "punho"] }),

  // ---------- Metabólico ----------
  ex("Burpees", "Metabólico", { evitar: ["joelho", "lombar", "ombro", "punho", "tornozelo", "quadril"] }),
  ex("Escalador", "Metabólico", { evitar: ["punho"] }),
  ex("Agachamento Salto", "Metabólico", { evitar: ["joelho", "lombar", "tornozelo", "quadril"] }),
  ex("Polichinelos", "Metabólico", { evitar: ["joelho", "tornozelo"], video: false }),
  ex("Corrida Estacionaria", "Metabólico", { evitar: ["joelho", "tornozelo"], video: false }),
];

// Vídeos que estão no app mas ficam fora de propósito (repetidos ou muito parecidos com outro)
export const VIDEOS_FORA_DO_CATALOGO = [
  "leg-curl", "prancha", "abducao-de-quadril", "elevacao-de-quadril", "elevacao-de-quadril-com-peso",
  "ponte-de-gluteo-com-peso", "avanco", "elevacao-de-panturrilha", "panturrilha-sentada", "puxada-na-barra",
  "remada-unilateral-com-halteres", "trícepstesta", "tricepis-testa",
];

export const nomesDe = (filtro) => EXERCICIOS.filter(filtro).map((e) => e.nome);

// Compara o catálogo com os arquivos de public/videos (lista de nomes de arquivo)
export function conferirVideos(arquivos) {
  const existe = new Set(arquivos.map((a) => a.normalize("NFC")));
  const usados = new Set(EXERCICIOS.map((e) => `${nomeDoVideo(e.nome)}.mp4`));
  const fora = new Set(VIDEOS_FORA_DO_CATALOGO.map((v) => `${v}.mp4`));
  return {
    semArquivo: EXERCICIOS.filter((e) => e.video && !existe.has(e.video)).map((e) => ({ nome: e.nome, video: e.video })),
    jaTemVideo: EXERCICIOS.filter((e) => !e.video && existe.has(`${nomeDoVideo(e.nome)}.mp4`)).map((e) => e.nome),
    aguardandoVideo: EXERCICIOS.filter((e) => !e.video).map((e) => e.nome),
    semExercicio: [...existe].filter((a) => a.endsWith(".mp4") && !a.endsWith("-2.mp4") && !usados.has(a) && !fora.has(a)),
  };
}
