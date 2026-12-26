import test from "node:test";
import assert from "node:assert/strict";
import {
  ALIMENTOS, CONFIG, alturaEmMetros, normalizarPerfil, calcularPlanoEnergetico, distribuirRefeicoes,
  ajustarPorcoes, incluirAzeiteDoPreparo, prepararDieta, validarDieta, totaisPorOpcao, limparExtras,
} from "../src/services/calculosNutricionais.js";

const planoDe = (d) => calcularPlanoEnergetico(normalizarPerfil({ meta: "Emagrecimento", idade: 35, diasTreino: "5", ...d }));
const mulher = { genero: "Feminino", peso: 70, altura: 1.62 };

test("emagrecimento: déficit entre 15% e 25%, acima do piso, e macros fecham com as calorias", () => {
  for (const genero of ["Feminino", "Masculino"])
    for (let peso = 50; peso <= 150; peso += 5)
      for (const altura of [1.5, 1.6, 1.7, 1.8, 1.9])
        for (const idade of [18, 35, 60, 75])
          for (const diasTreino of ["0", "3", "5", "6"])
            for (const percentualGordura of [undefined, 25, 40]) {
              const p = planoDe({ genero, peso, altura, idade, diasTreino, percentualGordura });
              const quem = JSON.stringify({ genero, peso, altura, idade, diasTreino, percentualGordura, p });
              assert.ok(Math.abs(p.proteinas * 4 + p.carboidratos * 4 + p.gorduras * 9 - p.calorias) <= 5, quem);
              assert.ok((p.gorduras * 9) / p.calorias >= 0.19, quem);
              if (p.objetivoAplicado !== "emagrecimento") continue;
              assert.ok(p.calorias >= Math.min(CONFIG.pisoKcal[genero], p.get) - 10, quem);
              const deficit = (p.get - p.calorias) / p.get;
              assert.ok(deficit <= 0.255, quem);
              if (!p.alertas.some((a) => a.includes("mínimo seguro"))) assert.ok(deficit >= 0.13, quem);
            }
});

test("usa Katch-McArdle com % de gordura coerente e Mifflin quando o valor é impossível", () => {
  assert.match(planoDe({ ...mulher, percentualGordura: 34 }).formula, /Katch/);
  const errado = planoDe({ ...mulher, percentualGordura: 6.9 }); // só 1 dobra preenchida
  assert.equal(errado.formula, "Mifflin-St Jeor");
  assert.equal(errado.alertas.length, 1);
});

test("rotina do dia muda o gasto; valor desconhecido é ignorado", () => {
  const get = (rotinaDia) => planoDe({ ...mulher, rotinaDia }).get;
  assert.ok(get("pesado") > get("em_pe") && get("em_pe") > get("sentado"));
  assert.equal(get("sentado"), get(undefined));
  assert.equal(get("toString"), get(undefined));
});

test("sem déficit para menor de 18 ou IMC abaixo de 18,5", () => {
  for (const d of [{ ...mulher, idade: 16 }, { ...mulher, peso: 45 }]) {
    const p = planoDe(d);
    assert.ok(p.calorias >= p.get - 10);
  }
});

// Cardápios plausíveis com gramas erradas, como a IA costuma devolver
const PRINCIPAL = [
  ["Arroz branco cozido", 150, "Feijão carioca cozido", 100, "Peito de frango grelhado", 150, "Brócolis cozido", 100],
  ["Batata inglesa cozida", 200, "Patinho grelhado", 120, "Cenoura cozida", 80, "Azeite de oliva", 5],
  ["Macarrão cozido", 150, "Tilápia grelhada", 150, "Abobrinha refogada", 100],
];
const LANCHE = [
  ["Iogurte natural desnatado", 170, "Banana prata", 70, "Aveia em flocos", 30, "Castanha de caju", 15],
  ["Pão de forma integral", 50, "Ovo cozido ou mexido", 100, "Maçã", 130],
  ["Tapioca (goma hidratada)", 60, "Frango desfiado (peito cozido)", 80, "Abacate", 80],
];
const itens = (l, f) => Array.from({ length: l.length / 2 }, (_, i) => ({ alimento: l[i * 2], gramas: Math.round(l[i * 2 + 1] * f) }));

test("as 3 opções fecham com a meta mesmo quando a IA erra as gramas em até 60%", () => {
  for (const d of [mulher, { ...mulher, peso: 60, diasTreino: "3" }, { genero: "Masculino", peso: 95, altura: 1.75 }, { genero: "Masculino", peso: 70, altura: 1.8, meta: "Hipertrofia" }])
    for (const horarioTreino of ["", "06:00", "19:00"])
      for (const erro of [0.6, 1, 1.6]) {
        const plano = planoDe(d);
        const metas = distribuirRefeicoes(plano, horarioTreino);
        const daIA = {
          refeicoes: metas.map((m) => ({ nome: m.nome, opcoes: (/Almoço|Jantar/.test(m.nome) ? PRINCIPAL : LANCHE).map((l) => ({ itens: itens(l, erro), extrasSemCaloria: "" })) })),
          dicas: [],
        };
        const copia = structuredClone(daIA);
        const dieta = prepararDieta(ajustarPorcoes(incluirAzeiteDoPreparo(daIA, metas), metas), metas);
        assert.deepEqual(daIA, copia, "não pode alterar a resposta recebida");
        for (const t of totaisPorOpcao(dieta)) assert.ok(Math.abs(t.kcal - plano.calorias) / plano.calorias <= CONFIG.toleranciaDia, JSON.stringify({ d, horarioTreino, erro, t, meta: plano.calorias }));
        for (const r of dieta.refeicoes) for (const o of r.opcoes) for (const it of o.itens) {
          assert.ok(it.gramas <= (ALIMENTOS[it.alimento].max || 400), `${it.alimento} ${it.gramas}g`);
        }
        assert.deepEqual(validarDieta(dieta, plano, metas).filter((e) => /kcal|proteína dá|gordura dá/.test(e)), []);
      }
});

test("azeite do preparo entra em todo almoço e jantar e é contado nas calorias", () => {
  const plano = planoDe(mulher);
  const metas = distribuirRefeicoes(plano, "19:00");
  const daIA = { refeicoes: metas.map((m) => ({ nome: m.nome, opcoes: PRINCIPAL.map((l) => ({ itens: itens(l, 1) })) })) };
  const dieta = prepararDieta(ajustarPorcoes(incluirAzeiteDoPreparo(daIA, metas, "Gosta de azeite"), metas), metas);
  for (const r of dieta.refeicoes.filter((x) => /Almoço|Jantar/.test(x.nome))) for (const o of r.opcoes) {
    assert.equal(o.itens.filter((it) => it.alimento === "Azeite de oliva").length, 1);
    assert.match(o.descricao, /colher(es)? de chá de azeite/);
    const semAzeite = o.itens.filter((it) => it.alimento !== "Azeite de oliva").reduce((t, it) => t + (ALIMENTOS[it.alimento].kcal * it.gramas) / 100, 0);
    assert.ok(o.kcal - semAzeite >= 43);
  }
  assert.equal(incluirAzeiteDoPreparo(daIA, metas, "Alergia a azeite"), daIA);
});

test("extras sem caloria não escondem calorias", () => {
  assert.equal(limparExtras("salada de folhas com azeite + café com leite"), "salada de folhas à vontade + café preto sem açúcar");
  assert.equal(limparExtras("café preto sem açúcar"), "café preto sem açúcar");
  assert.equal(limparExtras("suco de laranja"), "");
});

// ---- Hipertrofia com peso alto (recomposição corporal) ----
const hiper = (d) => planoDe({ meta: "Hipertrofia", idade: 25, ...d });

test("hipertrofia com IMC >= 25: calorias abaixo do gasto, proteína alta e objetivo mantido", () => {
  for (const genero of ["Feminino", "Masculino"])
    for (let peso = 60; peso <= 160; peso += 5)
      for (const altura of [1.5, 1.6, 1.7, 1.8, 1.9])
        for (const diasTreino of ["2", "4", "6"]) {
          const p = hiper({ genero, peso, altura, diasTreino });
          const imc = peso / altura ** 2;
          const quem = JSON.stringify({ genero, peso, altura, diasTreino, p });
          assert.equal(p.objetivoAplicado, "hipertrofia", quem);
          if (imc < 25) {
            assert.equal(p.ajusteObjetivo, null, quem);
            assert.ok(p.calorias > p.get, quem);
            continue;
          }
          const deficit = (p.get - p.calorias) / p.get;
          assert.equal(p.ajusteObjetivo.faixa, imc >= 30 ? "moderado" : "leve", quem);
          assert.ok(deficit > 0.07 && deficit < 0.16, quem);
          assert.ok(p.get - p.calorias <= 510 && p.calorias >= p.tmb - 5, quem);
          assert.ok((p.proteinas * 4) / p.calorias >= 0.2, quem);
        }
});

test("hipertrofia: % de gordura normal fica na manutenção; menor de 18 não entra em déficit", () => {
  const forte = hiper({ genero: "Masculino", peso: 88, altura: 1.78, percentualGordura: 14 });
  assert.equal(forte.ajusteObjetivo.faixa, "manutencao");
  assert.ok(Math.abs(forte.get - forte.calorias) <= 10);
  assert.equal(hiper({ genero: "Masculino", peso: 88, altura: 1.78, percentualGordura: 29 }).ajusteObjetivo.faixa, "leve");
  const menor = hiper({ genero: "Masculino", peso: 95, altura: 1.75, idade: 16 });
  assert.equal(menor.ajusteObjetivo, null);
  assert.ok(menor.calorias >= menor.get - 10);
});

test("altura em metros ou centímetros dá o mesmo resultado", () => {
  for (const v of [160, "160", "160 cm", "1,60", "1.60", "1,60 m", "1m60", 1.6]) assert.equal(alturaEmMetros(v), 1.6, String(v));
  const base = { genero: "Feminino", peso: 68, diasTreino: "6" };
  assert.deepEqual(hiper({ ...base, altura: 160 }), hiper({ ...base, altura: 1.6 }));
  assert.ok(Number.isNaN(alturaEmMetros("")));
});
