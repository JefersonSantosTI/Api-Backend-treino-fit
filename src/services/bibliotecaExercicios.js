// =========================================================
// BIBLIOTECA ÚNICA DE EXERCÍCIOS (usada pelo usuário comum E pelo personal)
// Os nomes precisam ser EXATAMENTE os nomes dos vídeos do app.
// Gravou um vídeo novo? Adicione o nome aqui e pronto: a IA passa a poder usar.
// =========================================================

export const BIBLIOTECA = {
  musculacao: [
    "Supino Reto", "Supino Inclinado", "Crucifixo Reto", "Crucifixo Inclinado",
    "Puxada Frontal", "Remada Curvada", "Remada Baixa", "Remada Cavalinho",
    "Elevacao Lateral", "Desenvolvimento",
    "Agachamento Livre", "Leg Press", "Cadeira Extensora", "Mesa Flexora", "Afundo",
    "Elevacao Pelvica", "Panturrilha em Pe",
    "Rosca Direta", "Triceps Testa", "Triceps Corda",
  ],
  metabolico: [
    "Burpees", "Polichinelos", "Agachamento Salto", "Corrida Estacionaria", "Escalador",
  ],
  core: ["Prancha Isometrica", "Abdominal Infra", "Flexao Corporal"],
  potencia: ["Levantamento Terra", "Stiff", "Barra Fixa"],
};

export const TODOS_EXERCICIOS = [
  ...BIBLIOTECA.musculacao, ...BIBLIOTECA.metabolico, ...BIBLIOTECA.core, ...BIBLIOTECA.potencia,
];

// Mesmo enum do Model Aluno (RotinaDiariaSchema.dia)
export const DIAS_SEMANA = ["Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado", "Domingo"];

// Distribuição fixa dos dias: a IA não "inventa" dias e sempre sobra descanso entre sessões
const DIAS_POR_FREQUENCIA = {
  1: ["Segunda"],
  2: ["Segunda", "Quinta"],
  3: ["Segunda", "Quarta", "Sexta"],
  4: ["Segunda", "Terça", "Quinta", "Sexta"],
  5: ["Segunda", "Terça", "Quarta", "Quinta", "Sexta"],
  6: ["Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"],
  7: DIAS_SEMANA,
};

export function diasDeTreino(frequencia) {
  const n = Math.min(Math.max(Math.round(Number(frequencia)) || 3, 1), 7);
  return DIAS_POR_FREQUENCIA[n];
}

// =========================================================
// TRAVA DE LESÕES (conservadora). Se o aluno relata dor, o exercício
// some da lista que a IA pode escolher — não depende da IA "lembrar".
// ⚠️ Revise com um profissional e ajuste à sua realidade.
// =========================================================
const RESTRICOES_POR_LESAO = [
  {
    termos: ["joelho", "patela", "menisco", "lca", "ligamento cruzado", "condromalacia"],
    evitar: ["Agachamento Salto", "Burpees", "Corrida Estacionaria", "Afundo", "Polichinelos"],
  },
  {
    termos: ["lombar", "coluna", "hernia", "ciatico", "costas", "protrusao"],
    evitar: ["Levantamento Terra", "Stiff", "Remada Curvada", "Agachamento Livre", "Agachamento Salto", "Burpees"],
  },
  {
    termos: ["ombro", "manguito", "bursite", "tendinite no ombro"],
    evitar: ["Desenvolvimento", "Triceps Testa", "Barra Fixa", "Burpees", "Supino Inclinado"],
  },
  {
    termos: ["punho", "pulso", "tunel do carpo"],
    evitar: ["Flexao Corporal", "Burpees", "Escalador", "Triceps Testa"],
  },
  {
    termos: ["tornozelo", "calcanhar", "fascite", "canela"],
    evitar: ["Agachamento Salto", "Burpees", "Polichinelos", "Corrida Estacionaria"],
  },
];

export const semAcento = (txt = "") =>
  String(txt).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function exerciciosPermitidos(lesoes = "", { semMetabolico = false } = {}) {
  const texto = semAcento(lesoes);
  const removidos = new Set();
  const semLesao = !texto.trim() || /^(nenhuma?|nao|n\/a|-)$/.test(texto.trim());

  if (!semLesao) {
    for (const regra of RESTRICOES_POR_LESAO) {
      if (regra.termos.some((t) => texto.includes(t))) regra.evitar.forEach((e) => removidos.add(e));
    }
  }
  if (semMetabolico) BIBLIOTECA.metabolico.forEach((e) => removidos.add(e));

  return {
    permitidos: TODOS_EXERCICIOS.filter((e) => !removidos.has(e)),
    removidos: [...removidos],
  };
}

// Converte nomes "parecidos" (ex.: "Elevação Lateral") para o nome oficial do vídeo
export function nomeCanonico(nome) {
  const alvo = semAcento(nome).replace(/[^a-z ]/g, "").trim();
  return TODOS_EXERCICIOS.find((e) => semAcento(e) === alvo) || null;
}

// =========================================================
// JSON SCHEMA (Structured Outputs da OpenAI): a resposta SEMPRE vem
// no formato certo, com dias e nomes de exercícios válidos.
// =========================================================
export function schemaTreino(permitidos, dias) {
  return {
    type: "object",
    additionalProperties: false,
    required: ["fase", "estrategia", "treinoSemanal"],
    properties: {
      fase: { type: "string", description: "Nome estratégico da fase (ex.: Recomposição - Força e Queima)" },
      estrategia: { type: "string", description: "2 a 4 frases explicando a lógica do plano para o personal/aluno" },
      treinoSemanal: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["dia", "foco", "exercicios"],
          properties: {
            dia: { type: "string", enum: dias },
            foco: { type: "string" },
            exercicios: {
              type: "array",
              items: {
                type: "object",
                additionalProperties: false,
                required: ["nome", "series", "reps", "descanso", "obs"],
                properties: {
                  nome: { type: "string", enum: permitidos },
                  series: { type: "integer" },
                  reps: { type: "string" },
                  descanso: { type: "string" },
                  obs: { type: "string" },
                },
              },
            },
          },
        },
      },
    },
  };
}

// =========================================================
// EQUILÍBRIO DA SEMANA: cada grande grupo precisa aparecer, e o mesmo
// grupo não pode ser treinado pesado em dois dias seguidos (recuperação).
// =========================================================
export const GRUPOS_MUSCULARES = {
  Peito: ["Supino Reto", "Supino Inclinado", "Crucifixo Reto", "Crucifixo Inclinado", "Flexao Corporal"],
  Costas: ["Puxada Frontal", "Remada Curvada", "Remada Baixa", "Remada Cavalinho", "Barra Fixa"],
  Ombros: ["Elevacao Lateral", "Desenvolvimento"],
  "Pernas (quadríceps)": ["Agachamento Livre", "Leg Press", "Cadeira Extensora", "Afundo"],
  "Posterior e glúteos": ["Mesa Flexora", "Elevacao Pelvica", "Stiff", "Levantamento Terra"],
};
const GRUPOS_GRANDES = ["Peito", "Costas", "Pernas (quadríceps)", "Posterior e glúteos"];
const contarGrupo = (dia, grupo) => (dia?.exercicios || []).filter((e) => GRUPOS_MUSCULARES[grupo].includes(e.nome)).length;

export function validarEquilibrio(lista, diasEsperados, permitidos) {
  const erros = [];
  const minimo = diasEsperados.length >= 3 ? 2 : 1;
  for (const grupo of Object.keys(GRUPOS_MUSCULARES)) {
    if (!GRUPOS_MUSCULARES[grupo].some((e) => permitidos.includes(e))) continue; // bloqueado por lesão
    const min = grupo === "Ombros" ? 1 : minimo;
    const total = lista.reduce((t, d) => t + contarGrupo(d, grupo), 0);
    if (total < min) erros.push(`Semana desequilibrada: ${grupo} aparece em ${total} exercício(s); precisa de pelo menos ${min} na semana.`);
  }
  // Dias seguidos no calendário (ex.: Segunda e Terça) não podem repetir o mesmo grupo grande com 2+ exercícios
  const porDia = Object.fromEntries(lista.map((d) => [d.dia, d]));
  for (let i = 0; i < DIAS_SEMANA.length - 1; i++) {
    const a = porDia[DIAS_SEMANA[i]], b = porDia[DIAS_SEMANA[i + 1]];
    if (!a || !b) continue;
    for (const grupo of GRUPOS_GRANDES) {
      if (contarGrupo(a, grupo) >= 2 && contarGrupo(b, grupo) >= 2) {
        erros.push(`${grupo} está pesado em ${a.dia} e ${b.dia} seguidos. Alterne os grupos para dar 48h de recuperação.`);
      }
    }
  }
  return erros;
}

export function validarTreino(treino, diasEsperados, permitidos) {
  const erros = [];
  const lista = Array.isArray(treino?.treinoSemanal) ? treino.treinoSemanal : [];
  const diasRecebidos = lista.map((d) => d.dia);

  for (const dia of diasEsperados) {
    if (!diasRecebidos.includes(dia)) erros.push(`Falta o treino de ${dia}.`);
  }
  for (const d of lista) {
    if (!diasEsperados.includes(d.dia)) erros.push(`${d.dia} não é dia de treino. Use apenas: ${diasEsperados.join(", ")}.`);
    const qtd = d.exercicios?.length || 0;
    if (qtd < 5 || qtd > 7) erros.push(`${d.dia} tem ${qtd} exercícios; precisa ter de 5 a 7.`);
    const nomes = (d.exercicios || []).map((e) => e.nome);
    const repetidos = nomes.filter((n, i) => nomes.indexOf(n) !== i);
    if (repetidos.length) erros.push(`${d.dia} repete exercício(s): ${[...new Set(repetidos)].join(", ")}.`);
    for (const e of d.exercicios || []) {
      if (!permitidos.includes(e.nome)) erros.push(`"${e.nome}" não é permitido para este aluno.`);
      if (!(e.series >= 1 && e.series <= 6)) erros.push(`${e.nome} em ${d.dia}: séries devem ficar entre 1 e 6.`);
    }
  }
  if (!erros.length) erros.push(...validarEquilibrio(lista, diasEsperados, permitidos));
  return erros;
}

// Exercícios de carga alta na lombar: repetição alta aumenta o risco (técnica cai com a fadiga)
const PESADOS = ["Levantamento Terra", "Stiff"];
function repsSeguras(nome, reps) {
  const txt = String(reps || "10-12");
  if (!PESADOS.includes(nome) || /s|min/i.test(txt)) return txt;
  const maior = Math.max(...(txt.match(/\d+/g) || [10]).map(Number));
  return maior > 12 ? "8-10" : txt;
}

// Última barreira antes de salvar no Mongo (evita erro de validação do Schema)
export function sanitizarTreino(treinoSemanal = [], permitidos = TODOS_EXERCICIOS) {
  const ordem = (dia) => DIAS_SEMANA.indexOf(dia);
  return treinoSemanal
    .filter((d) => DIAS_SEMANA.includes(d.dia))
    .sort((a, b) => ordem(a.dia) - ordem(b.dia))
    .map((d) => {
      const vistos = new Set();
      const exercicios = (d.exercicios || [])
        .map((e) => ({ ...e, nome: permitidos.includes(e.nome) ? e.nome : nomeCanonico(e.nome) }))
        .filter((e) => e.nome && permitidos.includes(e.nome) && !vistos.has(e.nome) && vistos.add(e.nome))
        .slice(0, 7)
        .map((e) => ({
          nome: e.nome,
          series: Math.min(Math.max(parseInt(e.series, 10) || 3, 1), 6),
          reps: repsSeguras(e.nome, e.reps),
          descanso: String(e.descanso || ""),
          obs: String(e.obs || ""),
        }));
      return { dia: d.dia, foco: String(d.foco || ""), exercicios };
    });
}
