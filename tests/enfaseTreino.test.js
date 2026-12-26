import test from "node:test";
import assert from "node:assert/strict";
import { exerciciosPermitidos, diasDeTreino, validarTreino, sanitizarTreino, SEM_VIDEO } from "../src/services/bibliotecaExercicios.js";
import { EXERCICIOS, GRUPOS, LESOES as LESOES_VALIDAS, conferirVideos } from "../src/services/catalogoExercicios.js";
import { montarPlanoSemanal, aplicarEnfase, contarSeries, ENFASES } from "../src/services/enfaseTreino.js";
import { calcularPlanoEnergetico, normalizarPerfil, validarNutrientesPorGenero, dicaPorGenero } from "../src/services/calculosNutricionais.js";

const ESTRATEGIAS = [
  { caso: "EMAGRECIMENTO", semMetabolico: false, objetivo: "emagrecimento" },
  { caso: "RECOMPOSIÇÃO CORPORAL", semMetabolico: false, objetivo: "hipertrofia" },
  { caso: "BULKING LIMPO", semMetabolico: true, objetivo: "hipertrofia" },
  { caso: "PERFORMANCE / MANUTENÇÃO", semMetabolico: false, objetivo: "manutencao" },
];
const NIVEIS = ["Iniciante", "Intermediário", "Avançado"];
const LESOES = ["", "joelho", "lombar", "ombro", "punho", "tornozelo", "quadril", "joelho e lombar", "ombro e punho"];

// "IA" que escolhe qualquer exercício permitido, ignorando a divisão e a ênfase
let semente = 7;
const sorteio = (n) => { semente = (semente * 16807) % 2147483647; return semente % n; };
const treinoAleatorio = (dias, permitidos) => dias.map((dia) => ({
  dia, foco: "qualquer",
  exercicios: Array.from({ length: 6 }, () => ({ nome: permitidos[sorteio(permitidos.length)], series: 1 + sorteio(6), reps: "10", descanso: "60s", obs: "" })),
}));

const cenarios = function* () {
  for (const genero of Object.keys(ENFASES))
    for (let n = 1; n <= 7; n++)
      for (const estrategia of ESTRATEGIAS)
        for (const nivel of NIVEIS)
          for (const lesoes of LESOES) {
            const dias = diasDeTreino(n);
            const { permitidos } = exerciciosPermitidos(lesoes, { semMetabolico: estrategia.semMetabolico, nivel });
            const plano = montarPlanoSemanal(genero, dias, estrategia, permitidos, nivel);
            for (const daIA of [[], treinoAleatorio(dias, permitidos)]) {
              const semana = sanitizarTreino(aplicarEnfase(daIA, plano, { permitidos, nivel, objetivo: estrategia.objetivo }), permitidos);
              yield { genero, n, nivel, lesoes, dias, permitidos, plano, semana, quem: JSON.stringify({ genero, n, caso: estrategia.caso, nivel, lesoes, semana }) };
            }
          }
};

test("a semana respeita a ênfase do gênero mesmo quando a IA ignora a divisão", () => {
  for (const { plano, semana, quem } of cenarios()) {
    const { fatiaInferior, porGrupo } = contarSeries(semana);
    assert.ok(fatiaInferior >= plano.inferior.min && fatiaInferior <= plano.inferior.max, `${fatiaInferior} ${quem}`);
    for (const [g, s] of Object.entries(porGrupo)) if (!["Core", "Metabólico"].includes(g)) assert.ok(s <= plano.maxSeriesGrupo, `${g} ${s} ${quem}`);
  }
});

test("todos os cenários passam na conferência do treino e só usam exercício com vídeo", () => {
  for (const { plano, semana, dias, permitidos, quem } of cenarios()) {
    assert.deepEqual(validarTreino({ treinoSemanal: semana }, dias, permitidos, plano.minimos), [], quem);
    for (const e of semana.flatMap((s) => s.exercicios)) assert.ok(!SEM_VIDEO.includes(e.nome), quem);
  }
});

test("mulher treina glúteo 2x ou mais na semana e não perde os superiores; homem não perde as pernas", () => {
  for (const { genero, n, lesoes, semana, quem } of cenarios()) {
    if (n < 3 || lesoes) continue;
    const { porGrupo } = contarSeries(semana);
    for (const g of ["Quadríceps", "Posterior", "Costas", "Peito", "Ombros", "Bíceps", "Tríceps"]) assert.ok(porGrupo[g] >= 2, `${g} ${quem}`);
    const diasDeGluteo = semana.filter((s) => contarSeries([s]).porGrupo["Glúteos"]).length;
    if (genero === "Feminino") assert.ok(diasDeGluteo >= (n >= 5 ? 3 : 2), quem);
  }
});

test("aproveita as escolhas da IA que cabem na divisão", () => {
  const dias = diasDeTreino(3);
  const { permitidos } = exerciciosPermitidos("");
  const plano = montarPlanoSemanal("Feminino", dias, ESTRATEGIAS[0], permitidos);
  const daIA = [{ dia: "Segunda", foco: "x", exercicios: [{ nome: "Gluteo na Maquina", series: 4, reps: "15", descanso: "40s", obs: "minha dica" }] }];
  const segunda = aplicarEnfase(daIA, plano, { permitidos })[0];
  assert.equal(segunda.exercicios[0].nome, "Gluteo na Maquina");
  assert.equal(segunda.exercicios[0].obs, "minha dica");
});

test("dieta por gênero: piso, proteína, gordura e gênero não informado", () => {
  const base = { peso: 65, altura: 1.65, idade: 30, meta: "Emagrecimento", diasTreino: "4" };
  const de = (genero, extra = {}) => { const p = normalizarPerfil({ ...base, genero, ...extra }); return { p, plano: calcularPlanoEnergetico(p) }; };
  const m = de("Feminino"), h = de("Masculino"), x = de("");
  assert.equal(m.plano.proteinas, 117); // 1,8 g/kg
  assert.equal(h.plano.proteinas, 130); // 2,0 g/kg
  assert.ok(m.plano.calorias < x.plano.calorias && x.plano.calorias < h.plano.calorias);
  assert.equal(x.p.genero, "Não informado");
  assert.ok(x.p.alertas.some((a) => a.includes("Gênero não informado")));
  assert.equal(normalizarPerfil(x.p).alertas.length, x.p.alertas.length); // pode chamar de novo
  for (const [entrada, saida] of [["Mulher", "Feminino"], ["f", "Feminino"], ["Homem", "Masculino"], ["M", "Masculino"], ["Outro", "Não informado"]])
    assert.equal(normalizarPerfil({ ...base, genero: entrada }).genero, saida);
  assert.ok(de("Feminino", { peso: 45, altura: 1.5, idade: 65 }).plano.calorias >= 1190);
});

test("mulher: confere ferro e cálcio em cada dia; homem não muda", () => {
  const dia = (alimentos) => ({ refeicoes: [{ nome: "Almoço", opcoes: alimentos.map((a) => ({ itens: a.map((alimento) => ({ alimento, gramas: 100 })) })) }] });
  const bom = ["Feijão carioca cozido", "Iogurte natural integral"], vegano = ["Tofu"], ruim = ["Arroz branco cozido", "Tilápia grelhada"];
  assert.deepEqual(validarNutrientesPorGenero(dia([bom, vegano, bom]), { genero: "Feminino" }), []);
  assert.equal(validarNutrientesPorGenero(dia([bom, vegano, ruim]), { genero: "Feminino" }).length, 2);
  assert.deepEqual(validarNutrientesPorGenero(dia([ruim, ruim, ruim]), { genero: "Masculino" }), []);
  assert.match(dicaPorGenero({ genero: "Feminino", idade: 30 }), /18 mg/);
  assert.doesNotMatch(dicaPorGenero({ genero: "Feminino", idade: 60 }), /Ferro/);
});

test("catálogo: cada linha tem grupo e lesões válidos, sem nome repetido", () => {
  const nomes = EXERCICIOS.map((e) => e.nome);
  assert.equal(new Set(nomes).size, nomes.length);
  for (const e of EXERCICIOS) {
    assert.ok(GRUPOS.includes(e.grupo), `${e.nome}: grupo "${e.grupo}" não existe`);
    for (const l of e.evitar) assert.ok(LESOES_VALIDAS.includes(l), `${e.nome}: lesão "${l}" não existe`);
  }
});

test("conferência de vídeos avisa os dois lados", () => {
  const todos = EXERCICIOS.filter((e) => e.video).map((e) => e.video);
  assert.deepEqual(conferirVideos(todos).semArquivo, []);
  const r = conferirVideos([...todos.slice(1), "remada-alta.mp4", "remada-alta-2.mp4", "crucifixo-reto.mp4"]);
  assert.equal(r.semArquivo.length, 1);
  assert.deepEqual(r.semExercicio, ["remada-alta.mp4"]);
  assert.deepEqual(r.jaTemVideo, ["Crucifixo Reto"]);
});

test("avançada de 6 dias: glúteo no sábado, 7 exercícios e até 24 séries; os outros não mudam", () => {
  const dias = diasDeTreino(6);
  const semanaDe = (genero, nivel, d = dias) => {
    const { permitidos } = exerciciosPermitidos("", { nivel });
    const plano = montarPlanoSemanal(genero, d, ESTRATEGIAS[1], permitidos, nivel);
    return { plano, semana: aplicarEnfase([], plano, { permitidos, nivel, objetivo: "hipertrofia" }) };
  };
  const { plano, semana } = semanaDe("Feminino", "Avançado");
  assert.equal(plano.maxSeriesGrupo, 24);
  assert.equal(semana[5].exercicios.length, 7);
  assert.equal(contarSeries([semana[5]]).porGrupo["Glúteos"] > 0, true);
  assert.ok(contarSeries(semana).porGrupo["Glúteos"] > 20);
  for (const r of [semanaDe("Feminino", "Iniciante"), semanaDe("Feminino", "Intermediário"), semanaDe("Masculino", "Avançado"), semanaDe("Feminino", "Avançado", diasDeTreino(5))]) {
    assert.equal(r.plano.maxSeriesGrupo, 20);
  }
  assert.equal(semanaDe("Feminino", "Intermediário").plano.semana[5].grupos["Glúteos"], undefined);
});
