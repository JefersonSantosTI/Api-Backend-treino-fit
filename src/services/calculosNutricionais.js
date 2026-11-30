// =========================================================
// CÁLCULOS NUTRICIONAIS (100% em código, sem IA)
// A IA é ótima para montar cardápio, mas erra conta. Por isso TODO número
// (TMB, GET, calorias, macros, água, metas por refeição) é calculado aqui
// e entregue pronto para ela. Assim o resultado é sempre o mesmo para os
// mesmos dados, e o personal pode confiar nos números.
// =========================================================

import { semAcento } from "./bibliotecaExercicios.js";

// ---- Ajustes finos (mude aqui se quiser outra política) ----
export const CONFIG = {
  aguaMlPorKg: 35,          // base diária
  aguaExtraTreinoMl: 500,   // acréscimo para quem treina
  aguaMinMl: 1500,
  aguaMaxMl: 4500,
  deficitPercentual: 0.20,  // emagrecimento: 20% do GET...
  deficitMinKcal: 300,      // ...nunca menos que 300
  deficitMaxKcal: 700,      // ...nem mais que 700
  superavitKcal: 300,       // hipertrofia com IMC normal (bulking limpo)
  imcRecomposicao: 25,      // hipertrofia com IMC >= 25 vira recomposição corporal
  carboMinimoG: 50,
};

const numero = (v) => {
  const n = parseFloat(String(v ?? "").replace(",", "."));
  return Number.isFinite(n) ? n : NaN;
};
const texto = (v, padrao = "", max = 400) => {
  const s = String(v ?? "").trim();
  return (s || padrao).slice(0, max);
};
const arred = (n, passo = 1) => Math.round(n / passo) * passo;

export function classificarObjetivo(meta = "") {
  const m = semAcento(meta);
  if (/emagre|perder|perda|secar|defini|cutting|queima|gordura|reduzir/.test(m)) return "emagrecimento";
  if (/hipertrof|massa|ganh|bulk|volume|crescer/.test(m)) return "hipertrofia";
  return "manutencao"; // Performance, Condicionamento, Saúde, Manutenção...
}

// =========================================================
// 1) NORMALIZA E VALIDA O PERFIL (aceita dados "sujos" do quiz/front)
// Idempotente: pode chamar de novo no resultado sem problema.
// =========================================================
export function normalizarPerfil(d = {}) {
  const alertas = [];

  let peso = numero(d.peso);
  if (!(peso >= 30 && peso <= 300)) {
    alertas.push(`Peso não informado ou inválido (${d.peso ?? "vazio"}); usei 70kg como estimativa.`);
    peso = 70;
  }

  let altura = numero(d.altura);
  if (altura > 3) altura = altura / 100; // digitou 170 em vez de 1.70
  if (!(altura >= 1.2 && altura <= 2.3)) {
    alertas.push(`Altura não informada ou inválida (${d.altura ?? "vazio"}); usei 1,70m como estimativa.`);
    altura = 1.7;
  }

  let idade = numero(d.idade);
  if (!(idade >= 12 && idade <= 100)) {
    alertas.push(`Idade não informada ou inválida (${d.idade ?? "vazio"}); usei 25 anos.`);
    idade = 25;
  }
  idade = Math.round(idade);

  const genero = /^(f|mulher|femin)/.test(semAcento(d.genero)) ? "Feminino" : "Masculino";

  // "3 a 4 dias" -> 3  (antes virava 34 e caía no fator 1.725!)
  const diasMatch = String(d.diasTreino ?? "").match(/\d+/);
  let diasTreino = diasMatch ? Number(diasMatch[0]) : 5;
  if (diasTreino > 7) diasTreino = 7;

  let percentualGordura = numero(d.percentualGordura ?? d.medidas?.percentualGordura);
  if (!(percentualGordura >= 3 && percentualGordura <= 60)) percentualGordura = null;

  const meta = texto(d.meta ?? d.objetivo, "Emagrecimento", 80);

  return {
    nome: texto(d.nome, "Guerreiro(a)", 60),
    peso, altura, idade, genero, diasTreino, percentualGordura,
    meta,                                   // texto original ("Hipertrofia", "Definição"...)
    objetivo: classificarObjetivo(meta),    // emagrecimento | hipertrofia | manutencao
    nivel: texto(d.nivel, "Intermediário", 40),
    restricoes: texto(d.restricoes, "Nenhuma"),
    lesoes: texto(d.lesoes, "Nenhuma"),
    horarioTreino: texto(d.horarioTreino, "", 40),
    focoEspecifico: texto(d.focoEspecifico, "", 120),
    localTreino: texto(d.localTreino, "Academia completa", 60),
    tempoTreino: texto(d.tempoTreino, "60 minutos", 40),
    alertas: [...(d.alertas || []), ...alertas].filter((a, i, arr) => arr.indexOf(a) === i),
  };
}

// =========================================================
// 2) PLANO ENERGÉTICO
// =========================================================
export function calcularPlanoEnergetico(p) {
  const alertas = [];
  const imc = p.peso / (p.altura * p.altura);
  const alturaCm = p.altura * 100;

  // TMB: Katch-McArdle quando tem %BF (mais precisa), senão Mifflin-St Jeor
  let tmb, formula, massaMagra = null;
  if (p.percentualGordura) {
    massaMagra = p.peso * (1 - p.percentualGordura / 100);
    tmb = 370 + 21.6 * massaMagra;
    formula = `Katch-McArdle (BF ${p.percentualGordura}%)`;
  } else {
    tmb = 10 * p.peso + 6.25 * alturaCm - 5 * p.idade + (p.genero === "Feminino" ? -161 : 5);
    formula = "Mifflin-St Jeor";
  }

  let fator = 1.2;
  if (p.diasTreino >= 1 && p.diasTreino <= 3) fator = 1.375;
  else if (p.diasTreino >= 4 && p.diasTreino <= 5) fator = 1.55;
  else if (p.diasTreino >= 6) fator = 1.725;
  const get = tmb * fator;

  let objetivo = p.objetivo;
  if (objetivo === "emagrecimento" && imc < 18.5) {
    objetivo = "manutencao";
    alertas.push(`IMC ${imc.toFixed(1)} (abaixo do peso): não apliquei déficit calórico. Recomende avaliação com nutricionista.`);
  }

  let calorias, estrategia;
  if (objetivo === "emagrecimento") {
    const deficit = Math.min(Math.max(get * CONFIG.deficitPercentual, CONFIG.deficitMinKcal), CONFIG.deficitMaxKcal);
    calorias = get - deficit;
    estrategia = `Déficit de ${arred(deficit, 10)} kcal`;
    if (calorias < tmb) {
      calorias = tmb + 100; // trava de segurança: nunca abaixo da TMB
      estrategia += " (limitado pela TMB)";
    }
  } else if (objetivo === "hipertrofia" && imc >= CONFIG.imcRecomposicao) {
    calorias = Math.max(get * 0.9, tmb + 100);
    estrategia = "Recomposição corporal (leve déficit + treino de força)";
  } else if (objetivo === "hipertrofia") {
    calorias = get + CONFIG.superavitKcal;
    estrategia = `Superávit de ${CONFIG.superavitKcal} kcal (bulking limpo)`;
  } else {
    calorias = get;
    estrategia = "Manutenção / performance";
  }

  if (p.idade < 18) {
    calorias = Math.max(calorias, get);
    estrategia = "Manutenção (menor de 18 anos)";
    alertas.push("Menor de 18 anos: sem déficit calórico. Plano alimentar deve ser acompanhado por nutricionista e responsáveis.");
  }

  // Peso de referência: em obesidade, 2g/kg do peso total exagera a proteína
  const pesoIdeal = 25 * p.altura * p.altura;
  const pesoReferencia = imc > 30 ? pesoIdeal + 0.25 * (p.peso - pesoIdeal) : p.peso;

  const protPorKg = objetivo === "manutencao" ? 1.6 : 2.0;
  let gordPorKg = objetivo === "emagrecimento" ? 0.7 : 0.9;
  const proteinas = Math.round(pesoReferencia * protPorKg);
  let gorduras = Math.round(pesoReferencia * gordPorKg);
  let carboidratos = (calorias - proteinas * 4 - gorduras * 9) / 4;

  // Se sobrou pouco carbo, reduz a gordura até 0,6 g/kg antes de cortar carbo
  if (carboidratos < 100 && gordPorKg > 0.6) {
    gorduras = Math.round(pesoReferencia * 0.6);
    carboidratos = (calorias - proteinas * 4 - gorduras * 9) / 4;
  }
  carboidratos = Math.max(Math.round(carboidratos), CONFIG.carboMinimoG);

  // Calorias finais = soma real dos macros (os números sempre "fecham")
  const caloriasFinais = arred(proteinas * 4 + carboidratos * 4 + gorduras * 9, 10);

  let aguaMl = p.peso * CONFIG.aguaMlPorKg + (p.diasTreino > 0 ? CONFIG.aguaExtraTreinoMl : 0);
  aguaMl = arred(Math.min(Math.max(aguaMl, CONFIG.aguaMinMl), CONFIG.aguaMaxMl), 50);

  return {
    imc: Number(imc.toFixed(1)),
    tmb: Math.round(tmb),
    get: Math.round(get),
    fatorAtividade: fator,
    formula,
    massaMagra: massaMagra ? Number(massaMagra.toFixed(1)) : null,
    objetivoAplicado: objetivo,
    estrategia,
    calorias: caloriasFinais,
    proteinas, carboidratos, gorduras,
    aguaMl,
    aguaLitros: (aguaMl / 1000).toFixed(1).replace(".", ","),
    alertas,
  };
}

// =========================================================
// 3) METAS POR REFEIÇÃO (a IA recebe o alvo de cada horário pronto)
// =========================================================
const MODELO_5 = [
  ["Café da manhã", 0.20], ["Lanche da manhã", 0.10], ["Almoço", 0.30],
  ["Lanche da tarde / Pré-treino", 0.15], ["Jantar", 0.25],
];
const MODELO_4 = [
  ["Café da manhã", 0.25], ["Almoço", 0.35], ["Lanche / Pré-treino", 0.15], ["Jantar", 0.25],
];

export function distribuirRefeicoes(plano) {
  const modelo = plano.calorias < 1700 ? MODELO_4 : MODELO_5;
  return modelo.map(([nome, fracao]) => ({
    nome,
    kcal: arred(plano.calorias * fracao, 10),
    proteinas: Math.round(plano.proteinas * fracao),
  }));
}

// Âncora de valores para a IA não "chutar" macros.
// Valores APROXIMADOS por 100g (base TACO/USDA) — confira na TACO antes de divulgar.
export const TABELA_ALIMENTOS = `
Alimento (100g) | kcal | P | C | G
Arroz branco cozido | 128 | 2,5 | 28 | 0,2
Arroz integral cozido | 124 | 2,6 | 26 | 1
Feijão carioca cozido | 76 | 4,8 | 14 | 0,5
Feijão preto cozido | 77 | 4,5 | 14 | 0,5
Macarrão cozido | 158 | 5,8 | 31 | 0,9
Batata inglesa cozida | 52 | 1,2 | 12 | 0
Batata doce cozida | 77 | 0,6 | 18 | 0,1
Mandioca cozida | 125 | 0,6 | 30 | 0,3
Cuscuz de milho cozido | 113 | 2,2 | 25 | 0,7
Pão francês (1 un = 50g) | 300 | 8 | 59 | 3
Aveia em flocos | 394 | 14 | 67 | 8,5
Peito de frango grelhado | 159 | 32 | 0 | 2,5
Patinho grelhado | 219 | 36 | 0 | 7,3
Tilápia grelhada | 128 | 26 | 0 | 2,7
Ovo cozido (1 un = 50g) | 146 | 13 | 0,6 | 9,5
Queijo minas frescal | 264 | 17 | 3 | 20
Iogurte natural integral | 51 | 4 | 2 | 3
Leite integral | 61 | 3 | 4,5 | 3,2
Banana prata | 98 | 1,3 | 26 | 0,1
Maçã | 56 | 0,3 | 15 | 0
Mamão papaia | 40 | 0,5 | 10 | 0,1
Pasta de amendoim | 600 | 23 | 19 | 50
Azeite (1 colher sopa = 8g) | 884 | 0 | 0 | 100
Whey protein (1 scoop = 30g) | 400 | 80 | 10 | 5`;

// =========================================================
// 4) SCHEMA E VALIDAÇÃO DA DIETA (Structured Outputs)
// =========================================================
export const schemaDieta = {
  type: "object",
  additionalProperties: false,
  required: ["refeicoes", "dicas"],
  properties: {
    refeicoes: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["horario", "nome", "opcoes"],
        properties: {
          horario: { type: "string", description: "HH:MM" },
          nome: { type: "string" },
          opcoes: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["descricao", "kcal", "proteinas", "carboidratos", "gorduras"],
              properties: {
                descricao: { type: "string", description: "Refeição completa com quantidades em g/unidades" },
                kcal: { type: "integer" },
                proteinas: { type: "integer" },
                carboidratos: { type: "integer" },
                gorduras: { type: "integer" },
              },
            },
          },
        },
      },
    },
    dicas: { type: "array", items: { type: "string" } },
  },
};

// Recalcula kcal a partir dos macros (a IA às vezes erra a soma)
export function corrigirKcalPelasMacros(dieta) {
  for (const r of dieta?.refeicoes || []) {
    for (const o of r.opcoes || []) {
      const calc = o.proteinas * 4 + o.carboidratos * 4 + o.gorduras * 9;
      if (calc > 0 && Math.abs(calc - o.kcal) / calc > 0.08) o.kcal = Math.round(calc);
    }
  }
  return dieta;
}

export function validarDieta(dieta, plano, metasRefeicoes) {
  const erros = [];
  const refeicoes = dieta?.refeicoes || [];
  if (refeicoes.length !== metasRefeicoes.length) {
    erros.push(`Use exatamente ${metasRefeicoes.length} refeições (${metasRefeicoes.map((m) => m.nome).join(", ")}).`);
  }
  refeicoes.forEach((r, i) => {
    if ((r.opcoes || []).length !== 3) erros.push(`${r.nome}: precisa ter exatamente 3 opções.`);
    const meta = metasRefeicoes[i];
    if (!meta) return;
    (r.opcoes || []).forEach((o, j) => {
      const desvio = Math.abs(o.kcal - meta.kcal) / meta.kcal;
      if (desvio > 0.15) {
        erros.push(`${r.nome}, opção ${j + 1}: ${o.kcal} kcal, mas o alvo é ${meta.kcal} kcal (±15%). Ajuste as quantidades.`);
      }
    });
  });

  const soma = (campo) => refeicoes.reduce((t, r) => t + (r.opcoes?.[0]?.[campo] || 0), 0);
  const kcalTotal = soma("kcal");
  const protTotal = soma("proteinas");
  if (Math.abs(kcalTotal - plano.calorias) / plano.calorias > 0.10) {
    erros.push(`Somando as opções 1, o dia dá ${kcalTotal} kcal; o alvo é ${plano.calorias} kcal (±10%).`);
  }
  if (protTotal < plano.proteinas * 0.85) {
    erros.push(`Somando as opções 1, a proteína dá ${protTotal}g; o alvo é ${plano.proteinas}g. Aumente as fontes proteicas.`);
  }
  return erros;
}

// Converte para o formato que o app/Mongo já usa: { refeicao, opcoes: [String] }
export function formatarDietaParaApp(dieta) {
  return (dieta?.refeicoes || []).map((r) => ({
    refeicao: `${r.horario} - ${r.nome}`,
    opcoes: (r.opcoes || []).map(
      (o, i) => `Opção ${i + 1}: ${o.descricao} → P: ${o.proteinas}g | C: ${o.carboidratos}g | G: ${o.gorduras}g | ${o.kcal} kcal`
    ),
    horarioFoco: "",
  }));
}

// Cardápio em Markdown para o chat (o componente Mensagem usa ReactMarkdown).
// Os números do resumo são SOMADOS aqui, não escritos pela IA.
export function formatarDietaMarkdown(dieta, plano, { favoritos = false } = {}) {
  const refeicoes = dieta?.refeicoes || [];
  const blocos = refeicoes.map((r) => {
    const opcoes = (r.opcoes || []).map((o, i) => {
      const rotulo = `Opção ${i + 1}`;
      return `- **${rotulo}:** ${o.descricao} → P: ${o.proteinas}g | C: ${o.carboidratos}g | G: ${o.gorduras}g | **${o.kcal} kcal**`;
    });
    return `**⏰ ${r.horario} - ${r.nome}**\n${opcoes.join("\n")}`;
  });

  const soma = (campo) => refeicoes.reduce((t, r) => t + (r.opcoes?.[0]?.[campo] || 0), 0);
  const resumo = `**🔥 Resumo do dia (Opção 1):** Proteínas ${soma("proteinas")}g | Carboidratos ${soma("carboidratos")}g | Gorduras ${soma("gorduras")}g | **${soma("kcal")} kcal** (meta: ${plano.calorias} kcal)`;
  const agua = `💧 **Água:** ${plano.aguaLitros} L por dia (comece com 500ml ao acordar).`;
  const dicas = (dieta?.dicas || []).length ? `**💡 Dicas:**\n${dieta.dicas.map((d) => `- ${d}`).join("\n")}` : "";

  const notaFavoritos = favoritos ? "⭐ Seus alimentos favoritos estão nas **Opções 1**." : "";
  return [notaFavoritos, ...blocos, resumo, agua, dicas].filter(Boolean).join("\n\n");
}
