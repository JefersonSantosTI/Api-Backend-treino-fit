import test from "node:test";
import assert from "node:assert/strict";
import {
  ALIMENTOS, CONFIG, alturaEmMetros, normalizarPerfil, calcularPlanoEnergetico, distribuirRefeicoes,
  ajustarPorcoes, incluirAzeiteDoPreparo, prepararDieta, validarDieta, totaisPorOpcao, limparExtras,
  limitesDaPorcao, alimentosDisponiveis, criarSchemaDieta, combinacaoEstranha, dicasSemAzeite, ajusteComPersonal,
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
          assert.ok(it.gramas >= limitesDaPorcao(it.alimento).min, `${it.alimento} ${it.gramas}g`);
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

// ---- Porções reais, alimentos comuns e pós-treino ----
const umaRefeicao = (nome, meta, lista, restricoes) => {
  const metas = [{ nome, ...meta }];
  const itensDe = Array.from({ length: lista.length / 2 }, (_, i) => ({ alimento: lista[i * 2], gramas: lista[i * 2 + 1] }));
  return prepararDieta(ajustarPorcoes({ refeicoes: [{ nome, opcoes: [{ itens: itensDe }] }] }, metas, restricoes), metas).refeicoes[0].opcoes[0];
};

test("toda porção mínima cabe na máxima e o mínimo de fruta é de verdade", () => {
  for (const [nome, a] of Object.entries(ALIMENTOS)) {
    const { min, max, passo } = limitesDaPorcao(nome);
    assert.ok(min <= max && min % passo === 0 && max % passo === 0 && max <= (a.max || 400), nome);
    if (a.grupo === "Frutas" && nome !== "Abacate") assert.ok(min >= 70, nome);
  }
});

test("15g de uva, 20g de abacaxi e 15g de abacate viram porção real ou saem da refeição", () => {
  for (const [fruta, gramas] of [["Uva", 15], ["Abacaxi", 20], ["Abacate", 15]]) for (const kcal of [180, 250, 350]) {
    const o = umaRefeicao("Lanche da tarde", { kcal, proteinas: 15, gorduras: 8 }, ["Iogurte natural desnatado", 170, "Aveia em flocos", 30, "Castanha de caju", 10, fruta, gramas]);
    for (const it of o.itens) assert.ok(it.gramas >= limitesDaPorcao(it.alimento).min, o.descricao);
    assert.ok(Math.abs(o.kcal - kcal) <= 35, `${o.descricao} ${o.kcal}`);
  }
  const repetida = umaRefeicao("Lanche da tarde", { kcal: 200, proteinas: 10, gorduras: 3 }, ["Uva", 40, "Iogurte natural desnatado", 170, "Uva", 40]);
  assert.equal(repetida.itens.filter((it) => it.alimento === "Uva").length, 1);
});

test("medida caseira na descrição", () => {
  const d = (alimento, gramas) => prepararDieta({ refeicoes: [{ nome: "Lanche", opcoes: [{ itens: [{ alimento, gramas }] }] }] }).refeicoes[0].opcoes[0].descricao;
  assert.equal(d("Uva", 80), "½ xícara de uva (80g)");
  assert.equal(d("Morango", 225), "1½ xícaras de morango (225g)");
  assert.equal(d("Abacate", 60), "2 colheres de sopa de abacate (60g)");
  assert.equal(d("Leite desnatado", 200), "1 copo de leite desnatado (200ml)");
  assert.equal(d("Arroz branco cozido", 120), "120g de arroz branco cozido");
});

test("fígado, sardinha e tofu só entram quando a pessoa pede", () => {
  const tem = (r, o = "") => alimentosDisponiveis(r, o).filter((n) => ALIMENTOS[n].raro).map((n) => n.split(" ")[0]);
  for (const r of ["", "Nenhuma", "Sem lactose", "Não gosto de fígado", "gordura no fígado", "Esteatose hepática, problema no fígado", "Alergia a camarão, sardinha", "sardinha", "não quero camarão, sardinha"]) assert.deepEqual(tem(r), [], r);
  assert.deepEqual(tem("Gosto de sardinha"), ["Sardinha"]);
  assert.deepEqual(tem("Alimentos OBRIGATÓRIOS na dieta: Frango, Fígado."), ["Fígado"]);
  assert.deepEqual(tem("Não gosto de frango, prefiro sardinha"), ["Sardinha"]);
  assert.deepEqual(tem("", "quero sardinha no almoço"), ["Sardinha"]);
  assert.deepEqual(tem("", "sardinha"), ["Sardinha"]);
  assert.deepEqual(tem("", "sem peixe e sem sardinha"), []);
  assert.deepEqual(tem("Vegano"), ["Tofu"]);
  const nomes = criarSchemaDieta([{}], alimentosDisponiveis("")).$defs.opcao.properties.itens.items.properties.alimento.enum;
  assert.ok(!nomes.some((n) => /Fígado|Sardinha/.test(n)) && nomes.includes("Peito de frango grelhado"));
});

test("pós-treino: 20g ou mais de proteína nas 3 opções, sem mudar o total do dia", () => {
  const FRACAS = [ // cardápios com pouca proteína, como a ceia de 16g
    ["Iogurte natural desnatado", 170, "Banana prata", 70, "Aveia em flocos", 30],
    ["Pão de forma integral", 50, "Queijo minas frescal", 30, "Maçã", 130],
    ["Leite desnatado", 200, "Uva", 15, "Pasta de amendoim", 10],
  ];
  for (const d of [{ ...mulher, peso: 50 }, mulher, { ...mulher, meta: "Hipertrofia" }, { genero: "Masculino", peso: 95, altura: 1.75 }])
    for (const horarioTreino of ["06:00", "12:00", "18:00", "19:30", "21:00"]) {
      const plano = planoDe(d), metas = distribuirRefeicoes(plano, horarioTreino);
      const soma = (campo) => metas.reduce((t, m) => t + m[campo], 0);
      assert.ok(Math.abs(soma("proteinas") - plano.proteinas) <= 3 && Math.abs(soma("kcal") - plano.calorias) <= 30, JSON.stringify(metas));
      const pos = metas.findIndex((m) => m.papel === "pos");
      assert.ok(metas[pos].proteinas >= 25 && metas[pos].proteinaMinima >= 20);
      const daIA = { refeicoes: metas.map((m) => ({ nome: m.nome, opcoes: (/Almoço|Jantar/.test(m.nome) ? PRINCIPAL : FRACAS).map((l) => ({ itens: itens(l, 1) })) })) };
      const dieta = prepararDieta(ajustarPorcoes(daIA, metas), metas);
      for (const o of dieta.refeicoes[pos].opcoes) {
        assert.ok(o.proteinas >= metas[pos].proteinaMinima, `${metas[pos].nome}: ${o.descricao} P${o.proteinas}`);
        assert.equal(combinacaoEstranha(metas[pos].nome, o), null, o.descricao);
      }
      assert.deepEqual(validarDieta(dieta, plano, metas).filter((e) => /pós-treino precisa|pequena demais/.test(e)), []);
    }
});

test("o reforço do pós-treino respeita as restrições", () => {
  const meta = { kcal: 260, proteinas: 25, gorduras: 6, proteinaMinima: 20 };
  const fraca = ["Pão de forma integral", 50, "Banana prata", 70];
  const nomes = (r) => umaRefeicao("Ceia (Pós-treino)", meta, fraca, r).itens.map((it) => it.alimento).join("|");
  assert.match(nomes(""), /Frango|Ovo|Atum|cottage/);
  assert.doesNotMatch(nomes("Vegano"), /Frango|Ovo|Atum|cottage|Iogurte/);
  assert.doesNotMatch(nomes("Vegetariano, sem lactose"), /Frango|Atum|cottage|Iogurte/);
  assert.doesNotMatch(nomes("Alergia a camarão, frango e ovo"), /Frango|Ovo/);
  assert.match(nomes("Sem lactose Alimentos OBRIGATÓRIOS na dieta: Frango, Arroz."), /Frango|Ovo|Atum/);
});

test("azeite no café e nos lanches só com ovo mexido, com 1 colher de chá", () => {
  const meta = { kcal: 370, proteinas: 23, gorduras: 15 };
  const tapioca = ["Tapioca (goma hidratada)", 60, "Frango desfiado (peito cozido)", 70, "Abacaxi", 80, "Azeite de oliva", 15];
  for (const nome of ["Café da manhã", "Lanche da tarde (Pré-treino)", "Ceia (Pós-treino)", "Café ao acordar"]) {
    const o = umaRefeicao(nome, meta, tapioca);
    assert.doesNotMatch(o.descricao, /azeite/, o.descricao);
    assert.ok(Math.abs(o.kcal - meta.kcal) <= 35 && o.gorduras >= 5, `${o.descricao} ${o.kcal} G${o.gorduras}`);
    assert.doesNotMatch(umaRefeicao(nome, meta, tapioca, "Não gosto de abacate").descricao, /abacate|azeite/);
    const ovo = umaRefeicao(nome, meta, ["Pão francês", 50, "Ovo cozido ou mexido", 100, "Azeite de oliva", 15]);
    assert.match(ovo.descricao, /ovos? mexidos? \(\d+g\) com 1 colher de chá de azeite \(5g\)/, ovo.descricao);
  }
  assert.match(umaRefeicao("Almoço", { kcal: 500, proteinas: 35, gorduras: 20 }, PRINCIPAL[1]).descricao, /azeite do preparo/);
  const solto = prepararDieta({ refeicoes: [{ nome: "Café da manhã", opcoes: [{ itens: itens(tapioca, 1) }] }] });
  assert.ok(validarDieta(solto, planoDe(mulher), [{ nome: "Café da manhã", ...meta }]).some((e) => /azeite no café/.test(e)));
});

test("aviso do plano ajustado: números iguais aos do cálculo, com e sem personal", () => {
  for (const genero of ["Feminino", "Masculino"]) for (const [peso, altura] of [[80, 1.6], [70, 1.6], [90, 1.8], [110, 1.75]]) {
    const p = hiper({ genero, peso, altura, diasTreino: "6" });
    const { texto } = p.ajusteObjetivo;
    const kcal = Number(texto.match(/cerca de (\d+) kcal/)[1]);
    assert.ok(Math.abs(kcal - (p.get - p.calorias)) <= 6, `${texto} ${p.get - p.calorias}`);
    assert.ok(texto.includes(`IMC ${p.imc.toFixed(1).replace(".", ",")}`) && texto.includes(`${p.proteinas} g de proteína`), texto);
    assert.doesNotMatch(texto, /personal/);
    assert.match(ajusteComPersonal(p.ajusteObjetivo).texto, /personal acompanha o peso e as dobras/);
  }
  assert.equal(ajusteComPersonal(null), null);
});

test("dicas da IA sobre azeite ou óleo não aparecem", () => {
  assert.deepEqual(dicasSemAzeite(["Use azeite de oliva para temperar ou finalizar as refeições.", "Cozinhe com pouco óleo", "Beba água ao longo do dia"]), ["Beba água ao longo do dia"]);
});

test("no máximo 1 pote de iogurte por opção, completando com cottage ou fruta", () => {
  const meta = { kcal: 270, proteinas: 25, gorduras: 7, proteinaMinima: 20 };
  const tres = ["Iogurte natural integral", 170, "Iogurte natural desnatado", 340, "Banana prata", 70];
  for (const nome of ["Ceia (Pós-treino)", "Café da manhã", "Lanche da tarde"]) {
    const o = umaRefeicao(nome, nome.startsWith("Ceia") ? meta : { kcal: 300, proteinas: 18, gorduras: 8 }, tres);
    const iogurte = o.itens.filter((it) => /^Iogurte/.test(it.alimento));
    assert.ok(iogurte.length <= 1 && iogurte.every((it) => it.gramas === 170), o.descricao);
    assert.ok(o.itens.some((it) => ["Frutas"].includes(ALIMENTOS[it.alimento].grupo) || it.alimento === "Queijo cottage"), o.descricao);
    if (nome.startsWith("Ceia")) assert.ok(o.proteinas >= 20 && Math.abs(o.kcal - meta.kcal) <= 35, `${o.descricao} ${o.kcal} P${o.proteinas}`);
  }
  assert.doesNotMatch(umaRefeicao("Lanche da tarde", { kcal: 300, proteinas: 18, gorduras: 8 }, tres, "Não gosto de queijo").descricao, /cottage/);
});

test("proteína do dia chega a pelo menos 93% da meta mesmo com café e lanches fracos", () => {
  const FRACOS = [
    ["Pão francês", 50, "Queijo minas frescal", 30, "Maçã", 130],
    ["Iogurte natural desnatado", 340, "Banana prata", 70, "Aveia em flocos", 30],
    ["Tapioca (goma hidratada)", 60, "Ovo cozido ou mexido", 50, "Uva", 80],
  ];
  for (const horarioTreino of ["06:00", "18:00", "19:30"]) {
    const plano = hiper({ genero: "Feminino", peso: 80, altura: 1.6, diasTreino: "6" }), metas = distribuirRefeicoes(plano, horarioTreino);
    const daIA = { refeicoes: metas.map((m) => ({ nome: m.nome, opcoes: (/Almoço|Jantar/.test(m.nome) ? PRINCIPAL : FRACOS).map((l) => ({ itens: itens(l, 1) })) })) };
    const dieta = prepararDieta(ajustarPorcoes(incluirAzeiteDoPreparo(daIA, metas), metas), metas);
    for (const t of totaisPorOpcao(dieta)) assert.ok(t.proteinas >= plano.proteinas * 0.93, JSON.stringify({ horarioTreino, t, meta: plano.proteinas }));
  }
});
