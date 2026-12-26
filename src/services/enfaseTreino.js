// =========================================================
// ÊNFASE DO TREINO POR GÊNERO (em código, não só no prompt)
//  - Feminino: 55% a 65% das séries em inferiores (glúteo, posterior, quadríceps, abdutores)
//  - Masculino: 60% a 70% das séries em superiores (peito, costas, ombros, braços)
//  - Não informado: metade e metade
// A divisão da semana é fixa por gênero e por número de dias. A IA escolhe os exercícios
// de cada grupo; aqui o código confere, completa o que faltar e acerta as séries.
// Core e metabólico não entram na conta de superior/inferior.
// =========================================================
import { BIBLIOTECA } from "./bibliotecaExercicios.js";
import { EXERCICIOS, GRUPOS, nomesDe } from "./catalogoExercicios.js";

// Grupo -> exercícios, na ordem do catálogo (também é a ordem de preferência ao completar)
export const GRUPOS_TREINO = Object.fromEntries(GRUPOS.map((g) => [g, nomesDe((e) => e.grupo === g)]));
const INFERIORES = ["Glúteos", "Quadríceps", "Posterior", "Abdutores", "Panturrilha"];
const SUPERIORES = ["Peito", "Costas", "Ombros", "Bíceps", "Tríceps"];
const PEQUENOS = ["Bíceps", "Tríceps", "Abdutores", "Panturrilha"];
const GRUPO_DE = Object.fromEntries(Object.entries(GRUPOS_TREINO).flatMap(([g, lista]) => lista.map((e) => [e, g])));

// Quase o mesmo movimento ("parecido" igual no catálogo): só um por dia
const PARECIDO = Object.fromEntries(EXERCICIOS.map((e) => [e.nome, e.parecido]));
const parecido = (a, b) => Boolean(PARECIDO[a]) && PARECIDO[a] === PARECIDO[b];

const d = (foco, grupos, core = false) => ({ foco, grupos, core });

// Glúteo aparece 2x na semana com 3 ou 4 dias e 3x com 5 ou mais, sempre com intervalo entre os dias pesados
const DIVISAO_FEMININA = {
  1: [d("Corpo todo com ênfase em inferiores", { "Quadríceps": 1, "Glúteos": 1, "Posterior": 1, Costas: 1, Peito: 1, Ombros: 1 })],
  2: [
    d("Quadríceps, Glúteos e Superiores", { "Quadríceps": 2, "Glúteos": 1, Costas: 1, Peito: 1 }, true),
    d("Glúteos, Posterior e Superiores", { "Glúteos": 1, Posterior: 1, Abdutores: 1, Costas: 1, Ombros: 1 }, true),
  ],
  3: [
    d("Glúteos e Posterior", { "Glúteos": 2, Posterior: 2, Abdutores: 1 }),
    d("Superiores: Costas, Ombros, Braços e Peito leve", { Costas: 2, Peito: 1, Ombros: 1, "Bíceps": 1, "Tríceps": 1 }, true),
    d("Quadríceps, Glúteos e Ombros", { "Quadríceps": 2, "Glúteos": 1, Panturrilha: 1, Ombros: 1 }, true),
  ],
  4: [
    d("Quadríceps e Glúteos", { "Quadríceps": 2, "Glúteos": 1, Abdutores: 1, Panturrilha: 1 }),
    d("Costas, Ombros e Bíceps", { Costas: 2, Peito: 1, Ombros: 1, "Bíceps": 1 }, true),
    d("Glúteos e Posterior", { "Glúteos": 2, Posterior: 2, Abdutores: 1 }),
    d("Ombros, Peito leve e Tríceps", { Ombros: 2, Peito: 1, Costas: 1, "Tríceps": 1 }, true),
  ],
  5: [
    d("Glúteos e Posterior", { "Glúteos": 2, Posterior: 2, Abdutores: 1 }),
    d("Costas, Ombros e Bíceps", { Costas: 2, Ombros: 1, "Bíceps": 2 }, true),
    d("Quadríceps e Glúteos", { "Quadríceps": 3, "Glúteos": 1, Panturrilha: 1 }),
    d("Peito leve, Ombros e Tríceps", { Peito: 2, Ombros: 1, Costas: 1, "Tríceps": 1 }, true),
    d("Glúteos e Inferiores completos", { "Glúteos": 2, "Quadríceps": 1, Posterior: 1, Abdutores: 1 }),
  ],
  6: [
    d("Glúteos e Posterior", { "Glúteos": 2, Posterior: 2, Abdutores: 1 }),
    d("Costas, Ombros e Bíceps", { Costas: 2, Ombros: 1, "Bíceps": 2 }, true),
    d("Quadríceps e Glúteos", { "Quadríceps": 3, "Glúteos": 1, Panturrilha: 1 }),
    d("Peito leve, Ombros e Tríceps", { Peito: 2, Ombros: 1, Costas: 1, "Tríceps": 1 }, true),
    d("Glúteos e Posterior", { "Glúteos": 2, Posterior: 1, "Quadríceps": 1, Abdutores: 1 }),
    d("Quadríceps e Superiores leves", { "Quadríceps": 2, Costas: 1, Ombros: 1, "Tríceps": 1 }),
  ],
};
DIVISAO_FEMININA[7] = [...DIVISAO_FEMININA[6],
  d("Dia leve: Braços, Abdutores e Core", { Ombros: 1, "Bíceps": 1, "Tríceps": 1, Abdutores: 1, Panturrilha: 1 }, true)];

const DIVISAO_MASCULINA = {
  1: [d("Corpo todo com ênfase em superiores", { Peito: 1, Costas: 1, "Quadríceps": 1, Posterior: 1, Ombros: 1, "Tríceps": 1 })],
  2: [
    d("Peito, Costas e Inferiores", { Peito: 2, Costas: 1, "Quadríceps": 1, Posterior: 1 }, true),
    d("Costas, Ombros, Braços e Inferiores", { Costas: 1, Ombros: 1, "Quadríceps": 1, Posterior: 1, "Bíceps": 1 }, true),
  ],
  3: [
    d("Peito, Ombros e Tríceps", { Peito: 2, Ombros: 2, "Tríceps": 1 }, true),
    d("Inferiores completos", { "Quadríceps": 2, Posterior: 2, Panturrilha: 1 }),
    d("Costas e Bíceps", { Costas: 3, "Bíceps": 2 }, true),
  ],
  4: [
    d("Peito, Ombros e Tríceps", { Peito: 2, Ombros: 1, "Tríceps": 2 }, true),
    d("Inferiores completos", { "Quadríceps": 2, Posterior: 2, Panturrilha: 1 }),
    d("Costas e Bíceps", { Costas: 3, "Bíceps": 2 }, true),
    d("Ombros, Peito e Pernas", { Peito: 1, Ombros: 2, "Quadríceps": 1, Posterior: 1 }),
  ],
  5: [
    d("Peito e Tríceps", { Peito: 3, "Tríceps": 2 }, true),
    d("Costas e Bíceps", { Costas: 3, "Bíceps": 2 }),
    d("Quadríceps e Panturrilha", { "Quadríceps": 3, Posterior: 1, Panturrilha: 1 }),
    d("Ombros, Peito e Tríceps", { Ombros: 3, Peito: 1, "Tríceps": 1 }, true),
    d("Posterior, Costas e Bíceps", { Posterior: 2, "Quadríceps": 1, Costas: 1, "Bíceps": 1 }),
  ],
  6: [
    d("Peito, Ombros e Tríceps", { Peito: 2, Ombros: 1, "Tríceps": 2 }, true),
    d("Costas e Bíceps", { Costas: 3, "Bíceps": 2 }),
    d("Quadríceps e Panturrilha", { "Quadríceps": 3, Posterior: 1, Panturrilha: 1 }),
    d("Ombros, Peito e Tríceps", { Peito: 2, Ombros: 2, "Tríceps": 1 }, true),
    d("Costas e Bíceps", { Costas: 3, "Bíceps": 2 }),
    d("Posterior e Quadríceps", { Posterior: 2, "Quadríceps": 2, Panturrilha: 1 }),
  ],
};
DIVISAO_MASCULINA[7] = [...DIVISAO_MASCULINA[6],
  d("Dia leve: Braços, Ombros e Core", { Ombros: 1, "Bíceps": 1, "Tríceps": 1, Peito: 1, Panturrilha: 1 }, true)];

// inferior = fatia das séries (sem core e metabólico) que vai para as pernas e os glúteos
export const ENFASES = {
  Feminino: {
    divisao: DIVISAO_FEMININA, inferior: { min: 0.55, max: 0.65 }, minimos: { Peito: 1 },
    texto: "ALUNA MULHER. Cerca de 60% das séries em glúteos, posterior, quadríceps e abdutores, com elevação pélvica ou outro exercício de glúteo em 2 ou mais dias. Os superiores continuam todas as semanas: costas, ombros, braços e peito leve, além do core.",
  },
  Masculino: {
    divisao: DIVISAO_MASCULINA, inferior: { min: 0.30, max: 0.40 }, minimos: {},
    texto: "ALUNO HOMEM. Cerca de 65% das séries em peito, costas, ombros e braços. As pernas continuam completas todas as semanas: quadríceps, posterior e panturrilha.",
  },
  "Não informado": {
    divisao: DIVISAO_FEMININA, inferior: { min: 0.45, max: 0.55 }, minimos: { Peito: 1 },
    texto: "Gênero não informado: treino equilibrado, metade das séries em superiores e metade em inferiores.",
  },
};

const MAX_EXERCICIOS = 7;
const MAX_SERIES_GRUPO = 20; // por semana

// Aluna avançada que treina 6 dias: glúteo também no dia de quadríceps e mais volume por músculo.
// É 1 exercício só, porque a sexta já é de glúteo (recuperação).
const MAX_SERIES_AVANCADA = 24;
const SABADO_AVANCADA = d("Quadríceps, Glúteos e Superiores leves", { "Quadríceps": 2, "Glúteos": 1, Costas: 1, Ombros: 1, "Tríceps": 1 });
const ehAvancada6Dias = (genero, dias, nivel) => genero === "Feminino" && dias.length === 6 && /avan/i.test(nivel);
const seriesPorNivel = (nivel) => (/inici/i.test(nivel) ? { min: 2, base: 3, max: 3 } : /avan/i.test(nivel) ? { min: 2, base: 4, max: 5 } : { min: 2, base: 3, max: 4 });

// Divisão da semana já com core e finalizador, conforme a estratégia (emagrecimento, bulking...)
export function montarPlanoSemanal(genero, dias, estrategia, permitidos, nivel = "") {
  const enfase = ENFASES[genero] || ENFASES["Não informado"];
  const temMetabolico = !estrategia.semMetabolico && permitidos.some((e) => BIBLIOTECA.metabolico.includes(e));
  // Performance: metabólico só em parte das sessões. Emagrecimento e recomposição: em todas.
  const metabolicoTodoDia = /EMAGRECIMENTO|RECOMPOSI/.test(estrategia.caso);
  const avancada = ehAvancada6Dias(genero, dias, nivel);
  const divisao = avancada ? [...enfase.divisao[6].slice(0, 5), SABADO_AVANCADA] : enfase.divisao[dias.length];
  const semana = divisao.map((modelo, i) => {
    const grupos = { ...modelo.grupos };
    const total = () => Object.values(grupos).reduce((a, b) => a + b, 0);
    const metabolico = temMetabolico && (metabolicoTodoDia || i % 2 === 0);
    if (modelo.core && total() + (metabolico ? 1 : 0) < MAX_EXERCICIOS) grupos.Core = 1;
    if (metabolico) grupos["Metabólico"] = 1;
    return { dia: dias[i], foco: metabolico && metabolicoTodoDia ? `${modelo.foco} + Finisher` : modelo.foco, grupos };
  });
  return { genero, semana, minimos: enfase.minimos, inferior: enfase.inferior, texto: enfase.texto, maxSeriesGrupo: avancada ? MAX_SERIES_AVANCADA : MAX_SERIES_GRUPO };
}

export function textoDoPlano(plano, permitidos) {
  const usados = [...new Set(plano.semana.flatMap((s) => Object.keys(s.grupos)))];
  return [
    ...plano.semana.map((s) => `- ${s.dia} (${s.foco}): ${Object.entries(s.grupos).map(([g, n]) => `${n} de ${g}`).join(", ")}`),
    "Nomes por grupo:",
    ...usados.map((g) => `- ${g}: ${GRUPOS_TREINO[g].filter((e) => permitidos.includes(e)).join(", ") || "(bloqueado para este aluno)"}`),
  ].join("\n");
}

const OBS = {
  "Glúteos": "Contraia o glúteo por 1 segundo no ponto mais alto e desça controlando.",
  "Quadríceps": "Desça controlando e mantenha os joelhos na direção dos pés.",
  "Posterior": "Coluna neutra e descida lenta, sentindo a parte de trás da coxa.",
  "Abdutores": "Movimento lento, sem balançar o tronco.",
  "Panturrilha": "Amplitude completa, com pausa de 1 segundo no alto.",
  "Peito": "Escápulas apoiadas e descida controlada.",
  "Costas": "Puxe com os cotovelos e evite balançar o tronco.",
  "Ombros": "Abdômen firme e carga que permita controlar a descida.",
  "Bíceps": "Cotovelos parados ao lado do corpo.",
  "Tríceps": "Cotovelos fixos e extensão completa.",
  "Core": "Abdômen contraído e respiração constante.",
  "Metabólico": "Ritmo forte, mantendo a boa execução.",
};
function exercicioPadrao(nome, objetivo, series) {
  const grupo = GRUPO_DE[nome];
  const emagrecer = objetivo === "emagrecimento";
  const tempo = grupo === "Metabólico" || /Prancha/.test(nome);
  const reps = tempo ? "40s" : ["Abdutores", "Panturrilha", "Core"].includes(grupo) ? "15-20" : emagrecer ? "12-15" : "8-12";
  return { nome, series: tempo || grupo === "Core" ? 3 : series, reps, descanso: emagrecer || tempo ? "45s" : "90s", obs: OBS[grupo] };
}

const regiao = (nome) => (INFERIORES.includes(GRUPO_DE[nome]) ? "inferior" : SUPERIORES.includes(GRUPO_DE[nome]) ? "superior" : "");

// Séries da semana por grupo e a fatia de inferiores
export function contarSeries(semana = []) {
  const porGrupo = {};
  let inferior = 0, superior = 0;
  for (const e of semana.flatMap((s) => s.exercicios || [])) {
    const grupo = GRUPO_DE[e.nome];
    if (!grupo) continue;
    porGrupo[grupo] = (porGrupo[grupo] || 0) + e.series;
    if (regiao(e.nome) === "inferior") inferior += e.series;
    if (regiao(e.nome) === "superior") superior += e.series;
  }
  return { porGrupo, inferior, superior, fatiaInferior: inferior + superior ? inferior / (inferior + superior) : 0 };
}

// Soma ou tira 1 série por vez até a semana cair na faixa do gênero
function acertarSeries(semana, faixa, nivel, maxGrupo = MAX_SERIES_GRUPO) {
  const { min, max } = seriesPorNivel(nivel);
  const todos = semana.flatMap((s) => s.exercicios).filter((e) => regiao(e.nome));
  for (const e of todos) e.series = Math.min(Math.max(Math.round(Number(e.series)) || 3, min), max);

  for (const lista of Object.values(GRUPOS_TREINO)) {
    const doGrupo = todos.filter((e) => lista.includes(e.nome));
    while (doGrupo.reduce((t, e) => t + e.series, 0) > maxGrupo) {
      const maior = doGrupo.reduce((a, b) => (b.series > a.series ? b : a));
      if (maior.series <= min) break;
      maior.series--;
    }
  }

  for (let volta = 0; volta < 300; volta++) {
    const { fatiaInferior, porGrupo } = contarSeries(semana);
    if (fatiaInferior >= faixa.min && fatiaInferior <= faixa.max) break;
    const sobe = fatiaInferior < faixa.min ? "inferior" : "superior";
    const podeSubir = todos.filter((e) => regiao(e.nome) === sobe && e.series < max && porGrupo[GRUPO_DE[e.nome]] < maxGrupo);
    const podeDescer = todos.filter((e) => regiao(e.nome) && regiao(e.nome) !== sobe && e.series > min);
    if (podeSubir.length) podeSubir.reduce((a, b) => (b.series < a.series ? b : a)).series++;
    else if (podeDescer.length) podeDescer.reduce((a, b) => (b.series > a.series ? b : a)).series--;
    else break;
  }
}

// Recebe o treino da IA e devolve a semana dentro da divisão e da ênfase do gênero.
// Aproveita as escolhas da IA que cabem na divisão e completa o que faltar. Não altera a entrada.
export function aplicarEnfase(treinoSemanal, plano, { permitidos, nivel = "", objetivo = "" }) {
  const daIA = Array.isArray(treinoSemanal) ? treinoSemanal : [];
  const { base } = seriesPorNivel(nivel);
  const usos = {}; // quantas vezes cada exercício já apareceu na semana

  const semana = plano.semana.map((modelo) => {
    const escolhidos = [];
    const cabe = (nome) => permitidos.includes(nome) && !escolhidos.some((e) => e.nome === nome || parecido(e.nome, nome));
    const incluir = (e) => { escolhidos.push(e); usos[e.nome] = (usos[e.nome] || 0) + 1; };
    const completar = (grupo) => {
      const nome = GRUPOS_TREINO[grupo].filter(cabe).sort((a, b) => (usos[a] || 0) - (usos[b] || 0))[0];
      if (nome) incluir(exercicioPadrao(nome, objetivo, base));
      return Boolean(nome);
    };
    const sugeridos = daIA.find((x) => x?.dia === modelo.dia)?.exercicios || [];

    for (const [grupo, qtd] of Object.entries(modelo.grupos)) {
      let faltam = qtd;
      for (const e of sugeridos) {
        if (faltam && GRUPO_DE[e?.nome] === grupo && cabe(e.nome)) { incluir({ ...e }); faltam--; }
      }
      while (faltam && completar(grupo)) faltam--;
      // Grupo sem exercício suficiente (lesão): completa com músculos pequenos da mesma região, depois core
      const mesmaRegiao = PEQUENOS.filter((g) => INFERIORES.includes(g) === INFERIORES.includes(grupo));
      const reservas = grupo === "Core" || grupo === "Metabólico" ? [] : [...mesmaRegiao, "Core"];
      while (faltam && reservas.some(completar)) faltam--;
    }
    // Compostos e isoladores na ordem da divisão; core e metabólico sempre no fim
    const ordem = (e) => (GRUPO_DE[e.nome] === "Metabólico" ? 2 : GRUPO_DE[e.nome] === "Core" ? 1 : 0);
    return { dia: modelo.dia, foco: modelo.foco, exercicios: escolhidos.sort((a, b) => ordem(a) - ordem(b)) };
  });

  acertarSeries(semana, plano.inferior, nivel, plano.maxSeriesGrupo);
  return semana;
}

// Vai junto com o treino para o personal conferir a ênfase
export function resumoDaEnfase(semana, genero) {
  const { porGrupo, inferior, superior, fatiaInferior } = contarSeries(semana);
  const pctInferior = Math.round(fatiaInferior * 100);
  return {
    genero, seriesPorGrupo: porGrupo, seriesInferiores: inferior, seriesSuperiores: superior,
    percentualInferiores: pctInferior, percentualSuperiores: inferior + superior ? 100 - pctInferior : 0,
  };
}
