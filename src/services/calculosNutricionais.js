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
  imcObesidade: 30,
  deficitRecomposicao: { leve: 0.10, moderado: 0.15 }, // IMC 25 a 29,9 | IMC >= 30
  deficitRecomposicaoMaxKcal: 500,                     // acima disso fica difícil ganhar músculo
  gorduraAlta: { Feminino: 32, Masculino: 25 },        // % a partir do qual o peso extra é gordura (ACE)
  carboMinimoG: 50,
  gorduraPercentual: 0.25,       // gordura = 25% das calorias (ou o mínimo em g/kg, se for maior)
  gorduraPercentualMinimo: 0.20, // nunca abaixo disso, nem quando o carboidrato fica baixo
  toleranciaGordura: { min: 0.85, max: 1.35 }, // soma do dia em relação à meta
  // Piso de calorias no emagrecimento (diretriz AHA/ACC/TOS: 1200-1500 mulher, 1500-1800 homem)
  pisoKcal: { Feminino: 1200, Masculino: 1500, "Não informado": 1350 },
  // Proteína e gordura (g por kg) por gênero e objetivo. A mulher tem menos massa magra por kg,
  // então precisa de um pouco menos de proteína, e de mais gordura (saúde hormonal).
  proteinaPorKg: {
    Feminino: { emagrecimento: 1.8, hipertrofia: 1.8, manutencao: 1.6 },
    Masculino: { emagrecimento: 2.0, hipertrofia: 2.0, manutencao: 1.6 },
  },
  gorduraPorKg: {
    Feminino: { emagrecimento: 0.8, hipertrofia: 1.0, manutencao: 1.0 },
    Masculino: { emagrecimento: 0.7, hipertrofia: 0.9, manutencao: 0.9 },
  },
  gorduraMinimaPorKg: { Feminino: 0.7, Masculino: 0.6 }, // quando o carboidrato fica baixo
  tmbAjuste: { Feminino: -161, Masculino: 5, "Não informado": -78 }, // Mifflin-St Jeor (não informado = média)
  // Gasto diário no emagrecimento: base do dia + um pouco por treino da semana.
  // 1h de musculação gasta ~17% da TMB; dividido por 7 dias dá ~0,025 por treino.
  // É conservador de propósito: superestimar o gasto anula o déficit.
  fatorBaseEmagrecimento: 1.30,
  fatorPorTreino: 0.025,
  // O que a pessoa faz no resto do dia soma ao fator (não informado = sentado)
  rotinaExtra: { sentado: 0, em_pe: 0.10, pesado: 0.25 },
  toleranciaRefeicao: 0.07,    // cada opção: ±7% da meta da refeição...
  toleranciaRefeicaoKcal: 35,  // ...ou ±35 kcal nos lanches pequenos (ovo, fruta e pão são inteiros)
  proteinaMinimaDia: 0.93,     // soma do dia em cada opção: pelo menos 93% da meta de proteína
  toleranciaDia: 0.05,         // soma do dia: ±5%
  // Pós-treino: alvo de proteína (g por kg, entre alvoMin e alvoMax) e o mínimo aceito em CADA opção.
  // O que sobe aqui sai das outras refeições: a proteína total do dia não muda.
  proteinaPosTreino: { alvoPorKg: 0.30, alvoMin: 25, alvoMax: 40, minimoPorKg: 0.25, minimoMin: 20, minimoMax: 30 },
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

// Altura sempre em METROS. Aceita 1.60, "1,60", 160, "160 cm", "1,60 m" e "1m60"
export function alturaEmMetros(v) {
  const n = numero(String(v ?? "").trim().replace(/^(\d)\s*m\s*(\d{2})$/i, "$1.$2"));
  return n > 3 ? Number((n / 100).toFixed(2)) : n;
}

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

  let altura = alturaEmMetros(d.altura);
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

  // Sem gênero informado não vira mais "Masculino" em silêncio: usa a média e avisa
  const g = semAcento(d.genero ?? "").trim();
  const genero = /^(f|mulher)/.test(g) ? "Feminino" : /^(m|homem)/.test(g) ? "Masculino" : "Não informado";
  if (genero === "Não informado") {
    alertas.push("Gênero não informado: usei valores médios e um treino equilibrado. Preencha o gênero na ficha para personalizar treino e dieta.");
  }

  // "3 a 4 dias" -> 3  (antes virava 34 e caía no fator 1.725!)
  const diasMatch = String(d.diasTreino ?? "").match(/\d+/);
  let diasTreino = diasMatch ? Number(diasMatch[0]) : 5;
  if (diasTreino > 7) diasTreino = 7;

  let percentualGordura = numero(d.percentualGordura ?? d.medidas?.percentualGordura);
  if (!(percentualGordura >= 3 && percentualGordura <= 60)) percentualGordura = null;

  const rotinaDia = Object.hasOwn(CONFIG.rotinaExtra, d.rotinaDia) ? d.rotinaDia : "";

  const meta = texto(d.meta ?? d.objetivo, "Emagrecimento", 80);

  return {
    nome: texto(d.nome, "Guerreiro(a)", 60),
    peso, altura, idade, genero, diasTreino, percentualGordura, rotinaDia,
    meta,                                   // texto original ("Hipertrofia", "Definição"...)
    objetivo: classificarObjetivo(meta),    // emagrecimento | hipertrofia | manutencao
    nivel: texto(d.nivel, "Intermediário", 40),
    restricoes: texto(d.restricoes, "Nenhuma"),
    lesoes: texto(d.lesoes, "Nenhuma"),
    horarioTreino: texto(d.horarioTreino, "", 40),
    trabalhoInicio: texto(d.trabalhoInicio, "", 5), // "HH:MM"
    trabalhoFim: texto(d.trabalhoFim, "", 5),
    focoEspecifico: texto(d.focoEspecifico, "", 120),
    localTreino: texto(d.localTreino, "Academia completa", 60),
    tempoTreino: texto(d.tempoTreino, "60 minutos", 40),
    alertas: [...(d.alertas || []), ...alertas].filter((a, i, arr) => arr.indexOf(a) === i),
  };
}

// =========================================================
// 2) PLANO ENERGÉTICO
// =========================================================
// Confere se o % de gordura faz sentido para o corpo da pessoa. Um valor baixo demais
// (ex.: avaliação com só 1 ou 2 dobras preenchidas) aumenta a TMB e a dieta passa do ponto.
function gorduraConfiavel(p, imc) {
  const bf = p.percentualGordura;
  if (!bf) return false;
  const mulher = p.genero === "Feminino";
  if (bf < (mulher ? 10 : 4)) return false;
  const esperadoPeloImc = 1.2 * imc + 0.23 * p.idade - (mulher ? 0 : 10.8) - 5.4; // Deurenberg
  return esperadoPeloImc - bf <= 18;
}

function fatorDeAtividade(p, objetivo) {
  const extra = CONFIG.rotinaExtra[p.rotinaDia] || 0;
  if (objetivo === "emagrecimento") return CONFIG.fatorBaseEmagrecimento + p.diasTreino * CONFIG.fatorPorTreino + extra;
  let fator = 1.2;
  if (p.diasTreino >= 1 && p.diasTreino <= 3) fator = 1.375;
  else if (p.diasTreino >= 4 && p.diasTreino <= 5) fator = 1.55;
  else if (p.diasTreino >= 6) fator = 1.725;
  return fator + extra;
}

// Hipertrofia com peso alto: o objetivo do cadastro não muda, mas as calorias sim.
// Devolve null quando não há o que ajustar (IMC < 25, outro objetivo ou menor de 18).
//  - IMC >= 30: déficit moderado | IMC 25 a 29,9: déficit leve
//  - % de gordura medido e normal: o peso extra é músculo, então fica na manutenção
function ajusteDaHipertrofia(p, objetivo, imc, gorduraOk) {
  if (objetivo !== "hipertrofia" || imc < CONFIG.imcRecomposicao || p.idade < 18) return null;
  const limite = p.genero === "Feminino" ? CONFIG.gorduraAlta.Feminino : CONFIG.gorduraAlta.Masculino;
  if (gorduraOk && p.percentualGordura < limite) return { faixa: "manutencao", percentual: 0 };
  const faixa = imc >= CONFIG.imcObesidade ? "moderado" : "leve";
  return { faixa, percentual: CONFIG.deficitRecomposicao[faixa] };
}

// O aviso que o aluno e o personal leem (texto neutro, serve para os dois)
function explicarAjuste(ajuste, { meta, imc, get, calorias, proteinas }) {
  const imcBR = imc.toFixed(1).replace(".", ",");
  const abaixo = arred(get - calorias, 10);
  const inicio = `O objetivo continua sendo ${meta}.`;
  const texto = ajuste.faixa === "manutencao"
    ? `${inicio} O IMC é ${imcBR}, mas a gordura corporal está em uma faixa normal. Por isso, as calorias ficam perto do gasto diário, com ${proteinas} g de proteína e treino de força, para ganhar músculo sem acumular gordura.`
    : `${inicio} Com IMC ${imcBR}, o foco agora é perder gordura e ganhar músculo ao mesmo tempo: ${abaixo >= 50 ? `cerca de ${abaixo} kcal por dia abaixo do gasto` : "calorias perto do gasto diário"}, ${proteinas} g de proteína e treino de força.`;
  return { titulo: "Plano ajustado: recomposição corporal", faixa: ajuste.faixa, texto };
}

// Aluno de personal: o aviso lembra quem acompanha (o usuário comum do app não tem personal)
export const ajusteComPersonal = (ajuste) => (ajuste
  ? { ...ajuste, texto: `${ajuste.texto} O personal acompanha o peso e as dobras e ajusta o plano conforme a evolução.` }
  : null);

export function calcularPlanoEnergetico(p) {
  const alertas = [];
  const imc = p.peso / (p.altura * p.altura);
  const alturaCm = p.altura * 100;

  // TMB: Katch-McArdle quando tem %BF (mais precisa), senão Mifflin-St Jeor
  let tmb, formula, massaMagra = null;
  const usarGordura = gorduraConfiavel(p, imc);
  if (p.percentualGordura && !usarGordura) {
    alertas.push(`Percentual de gordura de ${p.percentualGordura}% não combina com o peso e a altura. Não usei esse valor no cálculo: refaça a avaliação com as 7 dobras.`);
  }
  if (usarGordura) {
    massaMagra = p.peso * (1 - p.percentualGordura / 100);
    tmb = 370 + 21.6 * massaMagra;
    formula = `Katch-McArdle (BF ${p.percentualGordura}%)`;
  } else {
    tmb = 10 * p.peso + 6.25 * alturaCm - 5 * p.idade + (CONFIG.tmbAjuste[p.genero] ?? CONFIG.tmbAjuste["Não informado"]);
    formula = "Mifflin-St Jeor";
  }

  let objetivo = p.objetivo;
  if (objetivo === "emagrecimento" && imc < 18.5) {
    objetivo = "manutencao";
    alertas.push(`IMC ${imc.toFixed(1)} (abaixo do peso): não apliquei déficit calórico. Recomende avaliação com nutricionista.`);
  }
  if (p.idade < 18 && objetivo === "emagrecimento") objetivo = "manutencao";

  // Na recomposição o gasto usa a mesma conta conservadora do emagrecimento:
  // com o fator alto do ganho de massa, o "déficit" virava superávit na prática.
  const ajuste = ajusteDaHipertrofia(p, objetivo, imc, usarGordura);
  const fator = Number(fatorDeAtividade(p, ajuste ? "emagrecimento" : objetivo).toFixed(3));
  const get = tmb * fator;

  let calorias, estrategia;
  if (ajuste) {
    const piso = Math.min(Math.max(tmb, CONFIG.pisoKcal[p.genero]), get);
    calorias = Math.max(get - Math.min(get * ajuste.percentual, CONFIG.deficitRecomposicaoMaxKcal), piso);
    const nome = { manutencao: "calorias de manutenção", leve: "déficit leve", moderado: "déficit moderado" }[ajuste.faixa];
    estrategia = `Recomposição corporal (${nome} + proteína alta + treino de força)`;
  } else if (objetivo === "emagrecimento") {
    const deficit = Math.min(Math.max(get * CONFIG.deficitPercentual, CONFIG.deficitMinKcal), CONFIG.deficitMaxKcal);
    calorias = get - deficit;
    estrategia = `Déficit de ${arred(deficit, 10)} kcal`;
    // Trava de segurança: nunca abaixo da TMB nem do piso, e nunca acima do gasto
    const piso = Math.min(Math.max(tmb, CONFIG.pisoKcal[p.genero]), get);
    if (calorias < piso) {
      calorias = piso;
      estrategia = `Déficit de ${arred(get - piso, 10)} kcal (limitado pelo mínimo seguro)`;
      alertas.push(`O déficit ficou menor (${arred(get - piso, 10)} kcal) para não passar do mínimo seguro de ${arred(piso, 10)} kcal por dia. A perda de peso tende a ser mais lenta: aumentar passos e cardio ajuda mais do que cortar comida.`);
    }
  } else if (objetivo === "hipertrofia" && imc >= CONFIG.imcRecomposicao) {
    calorias = Math.max(get * 0.9, tmb + 100, Math.min(CONFIG.pisoKcal[p.genero], get));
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

  const tabela = p.genero === "Feminino" ? "Feminino" : "Masculino";
  const protPorKg = CONFIG.proteinaPorKg[tabela][objetivo];
  const gordPorKg = CONFIG.gorduraPorKg[tabela][objetivo];
  const gordMinima = CONFIG.gorduraMinimaPorKg[tabela];
  const proteinas = Math.round(pesoReferencia * protPorKg);
  let gorduras = Math.round(Math.max(pesoReferencia * gordPorKg, (calorias * CONFIG.gorduraPercentual) / 9));
  let carboidratos = (calorias - proteinas * 4 - gorduras * 9) / 4;

  // Se sobrou pouco carbo, reduz a gordura até o mínimo do gênero (e 20% das calorias) antes de cortar carbo
  if (carboidratos < 100 && gordPorKg > gordMinima) {
    gorduras = Math.min(gorduras, Math.round(Math.max(pesoReferencia * gordMinima, (calorias * CONFIG.gorduraPercentualMinimo) / 9)));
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
    rotinaDia: p.rotinaDia || "",
    formula,
    genero: p.genero,
    massaMagra: massaMagra ? Number(massaMagra.toFixed(1)) : null,
    objetivoAplicado: objetivo,
    ajusteObjetivo: ajuste ? explicarAjuste(ajuste, { meta: p.meta, imc, get, calorias: caloriasFinais, proteinas }) : null,
    estrategia,
    calorias: caloriasFinais,
    proteinas, carboidratos, gorduras,
    pesoReferencia: Number(pesoReferencia.toFixed(1)),
    aguaMl,
    aguaLitros: (aguaMl / 1000).toFixed(1).replace(".", ","),
    alertas,
  };
}

// =========================================================
// 3) AGENDA DO DIA (horários, nomes, pré e pós-treino) — feita em CÓDIGO
// A IA não decide horários: ela só escolhe os alimentos.
// Leva em conta o horário do TREINO e o do TRABALHO do aluno.
// =========================================================
const paraMin = (hhmm) => {
  const m = String(hhmm || "").match(/^(\d{1,2}):?(\d{2})?$/);
  return m ? Number(m[1]) * 60 + Number(m[2] || 0) : null;
};
const DIA = 24 * 60;
const paraHora = (min) => {
  const m = ((min % DIA) + DIA) % DIA;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};
const arred30 = (min) => Math.round(min / 30) * 30;

const ACORDAR = 7 * 60;     // 07:00
const ULTIMA = 22 * 60;     // 22:00 (última refeição possível)
const ALMOCO = 12 * 60 + 30;
const JANTAR = 19 * 60 + 30;

function nomePorHorario(min) {
  if (min < 9 * 60 + 30) return "Café da manhã";
  if (min < 11 * 60 + 30) return "Lanche da manhã";
  if (min < 14 * 60 + 30) return "Almoço";
  if (min < 18 * 60) return "Lanche da tarde";
  if (min < 21 * 60) return "Jantar";
  return "Ceia";
}
const PESO = { "Café da manhã": 0.20, "Lanche da manhã": 0.11, "Almoço": 0.28, "Lanche da tarde": 0.13, "Jantar": 0.24, "Ceia": 0.10 };

// Transforma o expediente em horários-base do dia (café, almoço, jantar).
// Quem trabalha de madrugada tem o dia "deslocado": o relógio da agenda começa
// na hora em que a pessoa acorda (07:00 na agenda = hora real de acordar).
function rotinaDoDia(T, trabalho = {}) {
  const base = { cafe: ACORDAR, almoco: ALMOCO, jantar: JANTAR, ultima: ULTIMA, desloca: 0, noturno: false, expediente: null };
  const ini = paraMin(trabalho.inicio), fim = paraMin(trabalho.fim);
  if (ini === null || fim === null || ini >= DIA || fim >= DIA) return base;
  const duracao = (fim - ini + DIA) % DIA;
  if (duracao === 0 || duracao > 16 * 60) return base; // dado sem sentido: ignora

  if (fim < ini || ini < 3 * 60) {
    // Madrugada: chega em casa ~1h depois e dorme ~7h30. Se treina logo ao sair, dorme depois do treino.
    const treinaAoSair = T !== null && (T - fim + DIA) % DIA <= 180;
    const acordar = arred30(treinaAoSair ? fim + ((T - fim + DIA) % DIA) + 510 : fim + 510);
    base.noturno = true;
    base.desloca = acordar - ACORDAR;
    base.ultima = 23 * 60 + 30;
  } else if (ini < 8 * 60) {
    base.cafe = Math.max(2 * 60, Math.floor((ini - 60) / 30) * 30); // café ~1h antes de entrar
  }

  const entra = (((ini - base.desloca) % DIA) + DIA) % DIA;
  const sai = entra + duracao;
  base.expediente = { entra, sai };
  // Almoço antes de entrar (turno da tarde) ou logo depois de sair (turno da manhã)
  if (entra >= 12 * 60 && entra <= 13 * 60) base.almoco = Math.max(11 * 60 + 30, arred30(entra - 60));
  else if (sai > 12 * 60 && sai <= 13 * 60 + 30) base.almoco = Math.max(13 * 60, Math.ceil(sai / 30) * 30);
  // Jantar em casa quando dá tempo; se sair muito tarde, janta no trabalho
  if (entra < JANTAR && sai > 19 * 60 && sai + 60 <= 21 * 60 + 30) base.jantar = Math.ceil((sai + 60) / 30) * 30;
  return base;
}

// Nome que aparece para quem trabalha de madrugada (pela hora real do relógio)
function nomeNoturno(tipo, minReal) {
  const h = (((minReal % DIA) + DIA) % DIA) / 60;
  if (tipo === "Café da manhã") return "Café ao acordar";
  if (tipo === "Ceia") return "Ceia antes de dormir";
  if (tipo === "Almoço" || tipo === "Jantar") {
    if (h < 6 || (tipo === "Jantar" && h >= 23)) return "Jantar da madrugada";
    if (h < 10.5) return "Jantar antes de dormir";
    return h < 18 ? "Almoço" : "Jantar";
  }
  if (h < 5) return "Lanche da madrugada";
  if (h < 12) return "Lanche da manhã";
  return h < 18 ? "Lanche da tarde" : "Lanche da noite";
}

export function montarAgenda(qtdDesejada, horarioTreino, trabalho = {}) {
  const treinoReal = paraMin(horarioTreino);
  const rotina = rotinaDoDia(treinoReal, trabalho);
  const { cafe, almoco, jantar, ultima, noturno, desloca, expediente } = rotina;
  const T = treinoReal === null ? null : noturno ? (((treinoReal - desloca) % DIA) + DIA) % DIA : treinoReal;
  const primeira = Math.min(6 * 60, cafe);

  const refeicoes = []; // { min, papel, tipo? }
  const longeDe = (min, gap) => refeicoes.every((r) => Math.abs(r.min - min) >= gap);
  const noTreino = (min) => T !== null && min > T - 60 && min < T + 45;

  if (T !== null && T >= 5 * 60 && T <= ultima) {
    // PRÉ-TREINO: refeição principal 1h30–2h30 antes, ou lanche 1h30 antes
    const pre = [almoco, jantar].find((m) => m >= T - 150 && m <= T - 90) ?? T - 90;
    if (pre >= Math.min(5 * 60 + 30, cafe)) refeicoes.push({ min: arred30(pre), papel: "pre" });
    // PÓS-TREINO: refeição principal até 2h30 depois, senão lanche ~1h depois
    // (até 1h depois da última refeição normal: quem treina 22h também precisa do pós)
    const pos = [almoco, jantar].find((m) => m >= T + 60 && m <= T + 150) ?? T + 60;
    if (pos <= ultima + 60) refeicoes.push({ min: arred30(pos), papel: "pos" });
  }
  // Refeições principais (se não caírem em cima do treino ou de outra refeição)
  for (const base of [almoco, jantar, cafe]) {
    // (com expediente, um lanche à tarde/noite não pode tomar o lugar do almoço ou do jantar)
    const lancheDepois = (r) => (noturno && r.min > base + 60) || (expediente && base === almoco && r.min >= 14 * 60 + 30);
    const ocupada = (r) => Math.abs(r.min - base) < 120 && !lancheDepois(r);
    if (refeicoes.some(ocupada)) continue;
    const opcoes = [base, base - 30, base + 30, base - 60, base + 60];
    const ok = opcoes.find((m) => !noTreino(m) && longeDe(m, 120) && m >= primeira && m <= ultima);
    if (ok !== undefined) refeicoes.push({ min: ok, papel: "", tipo: base === jantar ? "Jantar" : undefined });
  }
  // Completa nos maiores intervalos até chegar na quantidade desejada
  let seguranca = 10;
  while (refeicoes.length < qtdDesejada && seguranca--) {
    const ord = [...refeicoes].sort((a, b) => a.min - b.min);
    let melhor = null;
    const limites = [{ min: Math.min(cafe, ord[0].min) - 1 }, ...ord, { min: ultima + 150 }];
    for (let i = 0; i < limites.length - 1; i++) {
      const ini = Math.max(limites[i].min, primeira - 120), fim = limites[i + 1].min;
      let meio = arred30((ini + fim) / 2);
      if (meio > ultima) meio = ultima;
      if (noTreino(meio)) meio = arred30(T + 60);
      const gap = Math.min(meio - limites[i].min, fim - meio);
      if (meio >= primeira && meio <= ultima && longeDe(meio, 120) && (!melhor || gap > melhor.gap)) melhor = { min: meio, gap };
    }
    if (!melhor) break;
    refeicoes.push({ min: melhor.min, papel: "" });
  }
  // Se passou da quantidade (dias com pouca caloria), tira lanches sem papel
  while (refeicoes.length > qtdDesejada) {
    const idx = refeicoes.findIndex((r) => !r.papel && !r.tipo && /Lanche|Ceia/.test(nomePorHorario(r.min)));
    if (idx < 0) break;
    refeicoes.splice(idx, 1);
  }

  refeicoes.sort((a, b) => a.min - b.min);
  // Ninguém fica mais de 6h sem comer: se sobrou um buraco, entra um lanche a mais
  for (let i = 0; i < refeicoes.length - 1; i++) {
    const ini = refeicoes[i].min, fim = refeicoes[i + 1].min;
    if (fim - ini <= 6 * 60) continue;
    const meio = [0, -30, 30, -60, 60].map((d) => arred30((ini + fim) / 2) + d).find((m) => !noTreino(m) && longeDe(m, 120));
    if (meio !== undefined) refeicoes.splice(i + 1, 0, { min: meio, papel: "" });
  }
  const tipos = refeicoes.map((r) => r.tipo || nomePorHorario(r.min));
  // Todo dia tem um jantar (quem sai tarde do trabalho janta às 21h, e isso não é "ceia")...
  if (!tipos.includes("Jantar") && tipos.includes("Ceia")) tipos[tipos.indexOf("Ceia")] = "Jantar";
  // ...e só um: o que vier antes dele é lanche
  tipos.forEach((t, i) => { if (t === "Jantar" && i < tipos.lastIndexOf("Jantar")) tipos[i] = "Lanche da tarde"; });
  // Um almoço só: fica o mais perto do horário-base; o outro é lanche
  const almocos = tipos.flatMap((t, i) => (t === "Almoço" && !(refeicoes[i].papel === "pre" && tipos[i + 1] === t) ? [i] : []));
  if (almocos.length > 1) {
    const certo = almocos.reduce((m, i) => (Math.abs(refeicoes[i].min - almoco) < Math.abs(refeicoes[m].min - almoco) ? i : m));
    for (const i of almocos) if (i !== certo) tipos[i] = i < certo ? "Lanche da manhã" : "Lanche da tarde";
  }

  return refeicoes.map((r, i) => {
    let tipo = tipos[i];
    const noTrabalho = Boolean(expediente && r.min >= expediente.entra && r.min < expediente.sai);
    const extra = noTrabalho ? { noTrabalho } : {};
    const horario = paraHora(r.min + desloca);
    // Treino bem cedo: o pré vira um lanche leve antes do café (não "dois cafés")
    if (r.papel === "pre" && tipos[i + 1] === tipo) {
      return { horario, nome: "Lanche leve (Pré-treino)", tipo: "Lanche da manhã", papel: r.papel, ...extra };
    }
    // Quem acorda muito cedo: o segundo "café" do dia é um lanche da manhã
    if (tipo === "Café da manhã" && i > 0 && tipos[i - 1] === tipo && refeicoes[i - 1].papel !== "pre") tipo = "Lanche da manhã";
    const sufixo = r.papel === "pre" ? " (Pré-treino)" : r.papel === "pos" ? " (Pós-treino)" : "";
    const nome = noturno ? nomeNoturno(tipo, r.min + desloca)
      : tipo === "Lanche da tarde" && r.min >= 18 * 60 ? "Lanche da noite" : tipo;
    return { horario, nome: nome + sufixo, tipo, papel: r.papel, ...extra };
  });
}

export function distribuirRefeicoes(plano, horarioTreino = "", trabalho = {}) {
  const qtd = plano.calorias >= 2800 ? 6 : plano.calorias < 1700 ? 4 : 5;
  const agenda = montarAgenda(qtd, horarioTreino, trabalho);
  const pesos = agenda.map((r) => PESO[r.tipo] + (r.papel === "pos" ? 0.04 : 0) + (r.papel === "pre" && /Lanche/.test(r.tipo) ? 0.02 : 0));
  const total = pesos.reduce((a, b) => a + b, 0);
  // Pré-treino leva metade da gordura (digestão mais fácil); o resto vai para as outras refeições
  const pesosGordura = agenda.map((r, i) => pesos[i] * (r.papel === "pre" ? 0.5 : 1));
  const totalGordura = pesosGordura.reduce((a, b) => a + b, 0);
  return reforcarPosTreino(agenda.map((r, i) => ({
    ...r,
    kcal: arred(plano.calorias * pesos[i] / total, 10),
    proteinas: Math.round(plano.proteinas * pesos[i] / total),
    gorduras: Math.round(plano.gorduras * pesosGordura[i] / totalGordura),
  })), plano);
}

// O pós-treino recebe proteína suficiente para recuperar o músculo (mesmo quando é só uma ceia).
// A diferença sai das outras refeições, então calorias e proteína do dia continuam iguais.
function reforcarPosTreino(refeicoes, plano) {
  const pos = refeicoes.findIndex((r) => r.papel === "pos");
  if (pos < 0) return refeicoes;
  const c = CONFIG.proteinaPosTreino;
  const peso = plano.pesoReferencia || plano.proteinas / 1.8;
  const entre = (n, min, max) => Math.round(Math.min(Math.max(n, min), max));
  const atual = refeicoes[pos];
  const proteinas = Math.max(atual.proteinas, entre(peso * c.alvoPorKg, c.alvoMin, c.alvoMax));
  // 9 kcal por grama de proteína: sobra espaço para carboidrato na mesma refeição
  const kcal = Math.max(atual.kcal, arred(proteinas * 9, 10));
  const tirar = (campo, valor, passo) => {
    const outros = refeicoes.reduce((t, r, i) => (i === pos ? t : t + r[campo]), 0);
    let falta = valor - atual[campo], resto = outros;
    return refeicoes.map((r, i) => {
      if (i === pos) return valor;
      const corte = resto > 0 ? arred(falta * r[campo] / resto, passo) : 0;
      falta -= corte; resto -= r[campo];
      return r[campo] - corte;
    });
  };
  const novasP = tirar("proteinas", proteinas, 1), novasK = tirar("kcal", kcal, 10);
  return refeicoes.map((r, i) => ({
    ...r, kcal: novasK[i], proteinas: novasP[i],
    ...(i === pos ? { proteinaMinima: entre(peso * c.minimoPorKg, c.minimoMin, c.minimoMax) } : {}),
  }));
}

// =========================================================
// BANCO DE ALIMENTOS (por 100g, valores APROXIMADOS de TACO/USDA)
// A IA escolhe SÓ o alimento e as gramas; as calorias e macros são
// calculadas aqui. Assim ela não consegue "inventar" números.
// Quer um alimento novo? Adicione uma linha (confira os valores na TACO).
// un = peso de 1 unidade em gramas (para mostrar "2 ovos" em vez de "100g")
// =========================================================
// max = maior porção realista por refeição (em gramas)
// min = menor porção que alguém serve de verdade (sem min, vale o mínimo do grupo, logo abaixo)
// medida = [gramas, singular, plural] da medida caseira; passo = de quanto em quanto a porção muda
// raro = pouco comum: a IA só pode usar se a pessoa pedir (ver alimentosDisponiveis)
const MINIMO_DO_GRUPO = { "Bases": 60, "Pães e cereais": 30, "Proteínas": 50, "Laticínios": 30, "Frutas": 80, "Gorduras e complementos": 5, "Legumes": 50 };
const A = (grupo, kcal, p, c, g, extra = {}) => ({ grupo, kcal, p, c, g, ...extra });

export const ALIMENTOS = {
  // ---------- Bases / carboidratos ----------
  "Arroz branco cozido":           A("Bases", 128, 2.5, 28.1, 0.2),
  "Arroz integral cozido":         A("Bases", 124, 2.6, 25.8, 1.0),
  "Feijão carioca cozido":         A("Bases", 76, 4.8, 13.6, 0.5),
  "Feijão preto cozido":           A("Bases", 77, 4.5, 14.0, 0.5),
  "Macarrão cozido":               A("Bases", 158, 5.8, 30.9, 0.9),
  "Macarrão integral cozido":      A("Bases", 124, 5.3, 26.5, 0.5),
  "Batata inglesa cozida":         A("Bases", 52, 1.2, 11.9, 0.0),
  "Batata doce cozida":            A("Bases", 77, 0.6, 18.4, 0.1),
  "Mandioca cozida":               A("Bases", 125, 0.6, 30.1, 0.3),
  "Inhame cozido":                 A("Bases", 97, 2.1, 23.2, 0.1),
  "Cuscuz de milho cozido":        A("Bases", 113, 2.2, 25.3, 0.7),
  "Milho verde (lata, drenado)":   A("Bases", 98, 3.2, 17.1, 2.4, { max: 150, min: 30 }),
  "Grão-de-bico cozido":           A("Bases", 164, 8.9, 27.4, 2.6),
  "Lentilha cozida":               A("Bases", 93, 6.3, 16.3, 0.5),
  // ---------- Pães e afins (café / lanches) ----------
  "Pão francês":                   A("Pães e cereais", 300, 8.0, 58.6, 3.1, { un: 50, unNome: ["pão francês", "pães franceses"], max: 150 }),
  "Pão de forma integral":         A("Pães e cereais", 253, 9.4, 49.9, 3.7, { un: 25, unNome: ["fatia de pão integral", "fatias de pão integral"], max: 125 }),
  "Tapioca (goma hidratada)":      A("Pães e cereais", 240, 0.0, 59.0, 0.0, { max: 120, medida: [20, "colher de sopa de goma de tapioca", "colheres de sopa de goma de tapioca"], passo: 20, min: 40 }),
  "Aveia em flocos":               A("Pães e cereais", 394, 13.9, 66.6, 8.5, { max: 75, medida: [15, "colher de sopa de aveia em flocos", "colheres de sopa de aveia em flocos"], passo: 15, min: 30 }),
  "Pão de queijo":                 A("Pães e cereais", 363, 5.1, 34.2, 24.6, { un: 25, unNome: ["pão de queijo", "pães de queijo"], max: 100 }),
  "Biscoito cream cracker":        A("Pães e cereais", 432, 10.1, 68.7, 14.4, { un: 6, unNome: ["biscoito cream cracker", "biscoitos cream cracker"], max: 48, min: 24 }),
  // ---------- Proteínas ----------
  "Peito de frango grelhado":      A("Proteínas", 159, 32.0, 0.0, 2.5, { max: 250 }),
  "Frango desfiado (peito cozido)": A("Proteínas", 163, 31.5, 0.0, 3.2, { max: 250 }),
  "Sobrecoxa de frango assada (sem pele)": A("Proteínas", 233, 29.2, 0.0, 12.0, { max: 200 }),
  "Patinho grelhado":              A("Proteínas", 219, 35.9, 0.0, 7.3, { max: 250 }),
  "Carne moída refogada":          A("Proteínas", 212, 26.7, 0.0, 10.9, { max: 200 }),
  "Alcatra grelhada":              A("Proteínas", 241, 31.9, 0.0, 11.6, { max: 200 }),
  "Lombo de porco assado":         A("Proteínas", 210, 35.7, 0.0, 6.4, { max: 200 }),
  "Fígado bovino grelhado":        A("Proteínas", 225, 29.9, 4.2, 9.0, { max: 150, raro: true }),
  "Tilápia grelhada":              A("Proteínas", 128, 26.0, 0.0, 2.7, { max: 250 }),
  "Atum em lata (em água)":        A("Proteínas", 116, 25.5, 0.0, 0.8, { max: 150 }),
  "Sardinha em lata (drenada)":    A("Proteínas", 208, 24.6, 0.0, 11.5, { max: 125, raro: true }),
  "Ovo cozido ou mexido":          A("Proteínas", 146, 13.3, 0.6, 9.5, { un: 50, unNome: ["ovo", "ovos"], max: 200 }),
  "Clara de ovo cozida":           A("Proteínas", 52, 10.9, 0.7, 0.2, { un: 33, unNome: ["clara", "claras"], max: 200, min: 66 }),
  "Peito de peru fatiado":         A("Proteínas", 105, 17.0, 3.0, 2.5, { un: 15, unNome: ["fatia de peito de peru", "fatias de peito de peru"], max: 60, min: 30 }),
  "Tofu":                          A("Proteínas", 64, 6.6, 2.1, 4.0, { max: 250, raro: true, min: 80 }),
  "Whey protein":                  A("Proteínas", 400, 80.0, 10.0, 5.0, { un: 30, unNome: ["scoop de whey", "scoops de whey"], max: 40 }),
  // ---------- Laticínios ----------
  "Leite integral":                A("Laticínios", 61, 2.9, 4.5, 3.2, { max: 400, ml: true, medida: [200, "copo de leite integral", "copos de leite integral"], passo: 100, min: 100 }),
  "Leite desnatado":               A("Laticínios", 35, 3.4, 5.0, 0.1, { max: 400, ml: true, medida: [200, "copo de leite desnatado", "copos de leite desnatado"], passo: 100, min: 100 }),
  "Iogurte natural integral":      A("Laticínios", 51, 4.1, 1.9, 3.0, { un: 170, unNome: ["pote de iogurte natural", "potes de iogurte natural"], max: 170 }),
  "Iogurte natural desnatado":     A("Laticínios", 41, 3.8, 5.8, 0.3, { un: 170, unNome: ["pote de iogurte desnatado", "potes de iogurte desnatado"], max: 170 }),
  "Queijo minas frescal":          A("Laticínios", 264, 17.4, 3.2, 20.2, { max: 60, medida: [30, "fatia de queijo minas frescal", "fatias de queijo minas frescal"], passo: 30, min: 30 }),
  "Queijo muçarela":               A("Laticínios", 330, 22.6, 3.0, 25.2, { un: 20, unNome: ["fatia de muçarela", "fatias de muçarela"], max: 60 }),
  "Ricota":                        A("Laticínios", 140, 12.6, 3.8, 8.1, { max: 90, medida: [30, "fatia de ricota", "fatias de ricota"], passo: 30, min: 30 }),
  "Queijo cottage":                A("Laticínios", 98, 11.1, 3.4, 4.3, { max: 150, medida: [25, "colher de sopa de queijo cottage", "colheres de sopa de queijo cottage"], passo: 25, min: 50 }),
  "Requeijão cremoso":             A("Laticínios", 257, 9.6, 2.4, 23.4, { max: 30, medida: [15, "colher de sobremesa de requeijão cremoso", "colheres de sobremesa de requeijão cremoso"], passo: 15, min: 15 }),
  "Requeijão light":               A("Laticínios", 180, 11.0, 4.0, 13.0, { max: 30, medida: [15, "colher de sobremesa de requeijão light", "colheres de sobremesa de requeijão light"], passo: 15, min: 15 }),
  // ---------- Frutas ----------
  "Banana prata":                  A("Frutas", 98, 1.3, 26.0, 0.1, { un: 70, unNome: ["banana prata", "bananas prata"], max: 210 }),
  "Banana nanica":                 A("Frutas", 92, 1.4, 23.8, 0.1, { un: 120, unNome: ["banana nanica", "bananas nanica"], max: 240 }),
  "Maçã":                          A("Frutas", 56, 0.3, 15.2, 0.0, { un: 130, unNome: ["maçã", "maçãs"], max: 260 }),
  "Pera":                          A("Frutas", 53, 0.6, 14.0, 0.1, { un: 150, unNome: ["pera", "peras"], max: 300 }),
  "Laranja":                       A("Frutas", 37, 1.0, 8.9, 0.1, { un: 150, unNome: ["laranja", "laranjas"], max: 300 }),
  "Mexerica (tangerina)":          A("Frutas", 38, 0.8, 9.6, 0.1, { un: 120, unNome: ["mexerica", "mexericas"], max: 240 }),
  "Mamão papaia":                  A("Frutas", 40, 0.5, 10.4, 0.1, { max: 300, medida: [300, "mamão papaia", "mamões papaia"], passo: 150, min: 150 }),
  "Melancia":                      A("Frutas", 33, 0.9, 8.1, 0.0, { max: 400, medida: [200, "fatia média de melancia", "fatias médias de melancia"], passo: 200, min: 200 }),
  "Abacaxi":                       A("Frutas", 48, 0.9, 12.3, 0.1, { max: 240, medida: [80, "fatia média de abacaxi", "fatias médias de abacaxi"], passo: 80, min: 80 }),
  "Manga":                         A("Frutas", 72, 0.4, 19.4, 0.2, { max: 200, medida: [200, "manga", "mangas"], passo: 100, min: 100 }),
  "Morango":                       A("Frutas", 30, 0.9, 6.8, 0.3, { max: 225, medida: [150, "xícara de morango", "xícaras de morango"], passo: 75, min: 150 }),
  "Uva":                           A("Frutas", 53, 0.7, 13.6, 0.2, { max: 160, medida: [160, "xícara de uva", "xícaras de uva"], passo: 80, min: 80 }),
  "Kiwi":                          A("Frutas", 51, 1.3, 11.5, 0.6, { un: 75, unNome: ["kiwi", "kiwis"], max: 225 }),
  "Abacate":                       A("Frutas", 96, 1.2, 6.0, 8.4, { max: 150, medida: [30, "colher de sopa de abacate", "colheres de sopa de abacate"], passo: 30, min: 60 }),
  // ---------- Gorduras e complementos ----------
  "Pasta de amendoim":             A("Gorduras e complementos", 588, 25.0, 20.0, 50.0, { max: 30, medida: [15, "colher de sopa de pasta de amendoim", "colheres de sopa de pasta de amendoim"], passo: 15, min: 15 }),
  "Castanha-do-pará":              A("Gorduras e complementos", 643, 14.5, 15.1, 63.5, { un: 4, unNome: ["castanha-do-pará", "castanhas-do-pará"], max: 20, min: 8 }),
  "Castanha de caju":              A("Gorduras e complementos", 570, 18.5, 29.1, 46.3, { max: 30, medida: [2.5, "castanha de caju", "castanhas de caju"], passo: 5, min: 10 }),
  "Chia":                          A("Gorduras e complementos", 486, 16.5, 42.1, 30.7, { max: 20, medida: [10, "colher de sopa de chia", "colheres de sopa de chia"], passo: 10, min: 10 }),
  "Azeite de oliva":               A("Gorduras e complementos", 884, 0.0, 0.0, 100.0, { un: 5, unNome: ["colher de chá de azeite do preparo", "colheres de chá de azeite do preparo"], max: 15 }),
  "Manteiga":                      A("Gorduras e complementos", 726, 0.4, 0.1, 82.4, { max: 10, medida: [5, "colher de chá de manteiga", "colheres de chá de manteiga"], passo: 5, min: 5 }),
  "Mel":                           A("Gorduras e complementos", 309, 0.3, 84.0, 0.0, { max: 20, medida: [10, "colher de sobremesa de mel", "colheres de sobremesa de mel"], passo: 10, min: 10 }),
  // ---------- Legumes e verduras (contam calorias) ----------
  "Brócolis cozido":               A("Legumes", 25, 2.1, 4.4, 0.5, { max: 150 }),
  "Cenoura cozida":                A("Legumes", 30, 0.8, 6.7, 0.2, { max: 150 }),
  "Abóbora cabotiá cozida":        A("Legumes", 48, 1.4, 10.8, 0.7, { max: 150 }),
  "Abobrinha refogada":            A("Legumes", 24, 1.1, 4.2, 0.8, { max: 150 }),
  "Beterraba cozida":              A("Legumes", 32, 1.3, 7.2, 0.1, { max: 150 }),
  "Chuchu cozido":                 A("Legumes", 19, 0.4, 4.8, 0.0, { max: 150 }),
  "Vagem cozida":                  A("Legumes", 25, 1.8, 5.4, 0.2, { max: 150 }),
  "Couve refogada":                A("Legumes", 90, 1.7, 8.7, 6.6, { max: 150 }),
};
export const NOMES_ALIMENTOS = Object.keys(ALIMENTOS);

// De quanto em quanto a porção muda, e a menor e a maior porção (sempre múltiplas do passo)
const passoDe = (a) => a.un || a.passo || 5;
export function limitesDaPorcao(nome) {
  const a = ALIMENTOS[nome], passo = passoDe(a);
  return {
    passo,
    min: Math.max(passo, Math.ceil((a.min ?? (a.un ? passo : MINIMO_DO_GRUPO[a.grupo])) / passo) * passo),
    max: Math.max(passo, Math.floor((a.max || 400) / passo) * passo),
  };
}

// Texto da tabela para o prompt (gerado do banco acima)
export function tabelaAlimentos(nomes = NOMES_ALIMENTOS) {
  const grupos = {};
  for (const nome of nomes) {
    const a = ALIMENTOS[nome], { min, max } = limitesDaPorcao(nome);
    const medida = a.un ? ` (1 un ≈ ${a.un}g)` : a.medida ? ` (1 ${a.medida[1]} ≈ ${a.medida[0]}g)` : "";
    (grupos[a.grupo] ||= []).push(`${nome}${medida}: ${a.kcal} kcal | P ${a.p} | C ${a.c} | G ${a.g} | mín ${min}g | máx ${max}g`);
  }
  return "\nValores por 100g (TACO/USDA, aproximados)\n" +
    Object.entries(grupos).map(([g, linhas]) => `[${g}]\n${linhas.join("\n")}`).join("\n");
}
export const TABELA_ALIMENTOS = tabelaAlimentos();

// ---- Alimentos pouco comuns (fígado, sardinha em lata, tofu): fora do cardápio, a não ser que a pessoa peça ----
const PALAVRA_RARO = { "Fígado bovino grelhado": "figado|visceras|miudos", "Sardinha em lata (drenada)": "sardinha", "Tofu": "tofu" };
const NEGACAO = "nao|nem|sem|evit\\w*|exclu\\w*|tir\\w*|retir\\w*|alergi\\w*|intoler\\w*|odei\\w*|detest\\w*|restric\\w*";
const DOENCA = "gordura|esteatose|doenca|problema|hepatic\\w*|cirrose";
const GOSTO = "gost\\w*|ador\\w*|amo|ama|prefer\\w*|prefir\\w*|favorit\\w*|obrigat\\w*|quer|quero|inclu\\w*|coloc\\w*";

function pediuAlimento(palavra, restricoes, observacoes) {
  const r = semAcento(restricoes), o = semAcento(observacoes);
  if (new RegExp(`\\b(${NEGACAO}|${DOENCA})\\b[^.;,\\n]*\\b(${palavra})`).test(`${r}\n${o}`)) return false;
  // Na ficha, citar o nome sozinho pode ser uma restrição: precisa dizer que gosta
  if (new RegExp(`(?<!\\bnao )\\b(${GOSTO})\\b[^.;\\n]*\\b(${palavra})`).test(`${r}\n${o}`)) return true;
  // Nos pedidos, citar já é pedir (a não ser que a frase tenha uma negação)
  return o.split(/[.;\n]/).some((frase) => new RegExp(`\\b(${palavra})`).test(frase) && !new RegExp(`\\b(${NEGACAO})\\b`).test(frase));
}

export function alimentosDisponiveis(restricoes = "", observacoes = "") {
  const semCarne = /vegan|vegetarian|plant.?based/.test(semAcento(`${restricoes} ${observacoes}`));
  return NOMES_ALIMENTOS.filter((n) => !ALIMENTOS[n].raro || (n === "Tofu" && semCarne) || pediuAlimento(PALAVRA_RARO[n], restricoes, observacoes));
}

// =========================================================
// 4) SCHEMA E VALIDAÇÃO DA DIETA (Structured Outputs)
// =========================================================
// Cada refeição e cada opção é um CAMPO OBRIGATÓRIO do JSON (refeicao_1, refeicao_2...).
// Antes era uma lista livre: a IA podia devolver 3 refeições em vez de 5 e o aluno
// recebia o dia pela metade (sem jantar e ceia). Agora o formato não aceita faltar nenhuma.
const chaveRefeicao = (i) => `refeicao_${i + 1}`;
const OPCOES = ["opcao_1", "opcao_2", "opcao_3"];

export function criarSchemaDieta(agenda, nomes = NOMES_ALIMENTOS) {
  const chaves = agenda.map((_, i) => chaveRefeicao(i));
  return {
    type: "object",
    additionalProperties: false,
    required: [...chaves, "dicas"],
    properties: {
      ...Object.fromEntries(chaves.map((c) => [c, { $ref: "#/$defs/refeicao" }])),
      dicas: { type: "array", items: { type: "string" } },
    },
    $defs: {
      refeicao: {
        type: "object",
        additionalProperties: false,
        required: OPCOES,
        properties: Object.fromEntries(OPCOES.map((o) => [o, { $ref: "#/$defs/opcao" }])),
      },
      opcao: {
        type: "object",
        additionalProperties: false,
        required: ["itens", "extrasSemCaloria"],
        properties: {
          itens: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["alimento", "gramas"],
              properties: {
                alimento: { type: "string", enum: nomes },
                gramas: { type: "integer" },
              },
            },
          },
          extrasSemCaloria: {
            type: "string",
            description: "Somente itens sem caloria relevante: 'salada de folhas à vontade', 'café preto sem açúcar', 'chá'. Deixe vazio se não houver.",
          },
        },
      },
    },
  };
}

// Resposta da IA ({ refeicao_1: { opcao_1... } }) -> formato em lista usado no resto do código
export function lerDietaDaIA(json, agenda) {
  return {
    refeicoes: agenda.map((r, i) => ({
      horario: r.horario,
      nome: r.nome,
      opcoes: OPCOES.map((o) => json?.[chaveRefeicao(i)]?.[o]).filter(Boolean),
    })),
    dicas: json?.dicas || [],
  };
}

// Última conferência: tira opções vazias e devolve as refeições que ficaram sem nenhuma
export function refeicoesFaltando(dieta, agenda) {
  for (const r of dieta?.refeicoes || []) r.opcoes = (r.opcoes || []).filter((o) => o.kcal > 0);
  return agenda.filter((_, i) => !dieta?.refeicoes?.[i]?.opcoes?.length).map((r) => `${r.horario} ${r.nome}`);
}

const arredQtd = (n) => Math.round(n * 2) / 2; // 0,5 em 0,5

// Ovo, clara, pão, fatias, castanhas: sempre em unidade INTEIRA (ninguém come "4,5 claras")
function unidadeInteira(item) {
  const a = ALIMENTOS[item.alimento];
  if (!a?.un || a.un > 60) return item;
  return { ...item, gramas: Math.max(1, Math.round(item.gramas / a.un)) * a.un };
}

function descreverItem({ alimento, gramas }) {
  const a = ALIMENTOS[alimento];
  if (a?.un) {
    const qtd = gramas / a.un;
    const inteiro = Math.round(qtd);
    // só mostra em unidades quando dá número inteiro ("2 ovos", "1 maçã");
    // senão mostra em gramas ("255g de iogurte") em vez de "1,5 potes"
    if (inteiro >= 1 && Math.abs(qtd - inteiro) < 0.1) {
      const nome = inteiro > 1 ? a.unNome[1] : a.unNome[0];
      return `${inteiro} ${nome} (${gramas}g)`;
    }
  }
  if (a?.medida) {
    const [peso, um, varios] = a.medida;
    const metades = (gramas / peso) * 2;
    if (metades >= 1 && Number.isInteger(metades)) {
      const inteiras = Math.floor(metades / 2);
      const qtd = `${inteiras || ""}${metades % 2 ? "½" : ""}`;
      return `${qtd} ${metades > 2 ? varios : um} (${gramas}${a.ml ? "ml" : "g"})`;
    }
  }
  return `${gramas}${a?.ml ? "ml" : "g"} de ${alimento.charAt(0).toLowerCase()}${alimento.slice(1)}`;
}

// Calcula kcal e macros de uma opção A PARTIR DA TABELA (não confia na IA)
// lanche = café da manhã, lanche ou ceia: ali o azeite aparece junto com o ovo mexido
export function calcularOpcao(opcao, { lanche = false } = {}) {
  const itens = (opcao?.itens || []).filter((i) => ALIMENTOS[i.alimento] && i.gramas > 0);
  const tot = itens.reduce((t, i) => {
    const a = ALIMENTOS[i.alimento];
    const f = i.gramas / 100;
    return { kcal: t.kcal + a.kcal * f, p: t.p + a.p * f, c: t.c + a.c * f, g: t.g + a.g * f };
  }, { kcal: 0, p: 0, c: 0, g: 0 });
  const extras = String(opcao?.extrasSemCaloria || "").trim();
  const ovo = lanche && itens.find((i) => i.alimento === OVO);
  const azeite = ovo && itens.find((i) => i.alimento === AZEITE);
  const descrever = (i) => (azeite && i === ovo
    ? `${descreverItem(i).replace(/ovos/, "ovos mexidos").replace(/ovo /, "ovo mexido ")} com ${descreverItem(azeite).replace(" do preparo", "")}`
    : descreverItem(i));
  return {
    itens,
    descricao: [...itens.filter((i) => i !== azeite).map(descrever), extras].filter(Boolean).join(" + "),
    kcal: Math.round(tot.kcal),
    proteinas: Math.round(tot.p),
    carboidratos: Math.round(tot.c),
    gorduras: Math.round(tot.g),
  };
}

// "extrasSemCaloria" é texto livre: se a IA escrever "salada com azeite" ou "café com leite"
// ali, essas calorias ficariam fora da conta. Aqui o que tem caloria sai do texto.
const TEM_CALORIA = /azeite|oleo|\bmel\b|acucar|manteiga|margarina|granola|castanha|amendoim|leite|queijo|parmesao|requeijao|iogurte|molho|farofa|maionese|suco|refrigerante|\bpao\b|torrada|croutons|abacate|banana|creme/;
export function limparExtras(textoExtras) {
  return String(textoExtras || "").split(/\s*\+\s*/).map((parte) => {
    const t = semAcento(parte).toLowerCase().replace(/sem (acucar|leite|oleo|azeite|molho|mel)/g, "");
    if (!TEM_CALORIA.test(t)) return parte.trim();
    if (/salada|folha/.test(t)) return "salada de folhas à vontade";
    if (/cafe/.test(t)) return "café preto sem açúcar";
    return "";
  }).filter(Boolean).join(" + ");
}

// Converte a resposta da IA (alimentos + gramas) na dieta com números calculados.
// Se receber a agenda, os horários e nomes vêm dela (a IA não decide).
export function prepararDieta(dietaIA, agenda = null) {
  return {
    refeicoes: (dietaIA?.refeicoes || []).map((r, i) => {
      const nome = agenda?.[i]?.nome || r.nome;
      const horario = agenda?.[i]?.horario || r.horario;
      const principal = /Almoço|Jantar/.test(nome);
      return {
        horario, nome,
        opcoes: (r.opcoes || []).map((o) => {
          if (!o.itens) return o;
          // salada de folhas só faz sentido em almoço e jantar
          const extras = principal ? o.extrasSemCaloria
            : String(o.extrasSemCaloria || "").split(/\s*\+\s*|,\s*/).filter((x) => x && !/salada|folha/i.test(x)).join(" + ");
          return calcularOpcao({ ...o, itens: o.itens.map(unidadeInteira), extrasSemCaloria: limparExtras(extras) }, { lanche: !principal });
        }),
      };
    }),
    dicas: dietaIA?.dicas || [],
  };
}

// Acerta as GRAMAS de cada opção para bater com a meta da refeição. A IA escolhe os
// alimentos; quem fecha a conta é o código. Vale para as 3 opções: o aluno pode comer
// qualquer uma e continua dentro da meta do dia. Não altera a dieta recebida.
const toleranciaKcal = (meta) => Math.max(meta.kcal * CONFIG.toleranciaRefeicao, CONFIG.toleranciaRefeicaoKcal);

// Devolve { itens, custo, resolvido }: resolvido = calorias na faixa e proteína mínima (pós-treino) atingida
function otimizarGramas(validos, meta) {
  // No café e nos lanches o azeite é só o do ovo mexido (metas com maxAzeite)
  const limites = (nome) => (nome === AZEITE && meta.maxAzeite ? { ...limitesDaPorcao(nome), max: meta.maxAzeite } : limitesDaPorcao(nome));
  const limitar = ({ passo, min, max }, g) => Math.min(Math.max(min, Math.round(g / passo) * passo), max);
  // Primeiro escala tudo na mesma proporção; depois faz o ajuste fino de 5g ou 1 unidade
  const kcalDaIA = validos.reduce((t, it) => t + (ALIMENTOS[it.alimento].kcal * it.gramas) / 100, 0);
  const escala = meta.kcal / kcalDaIA;
  const itensBase = validos.map((it) => ({ a: ALIMENTOS[it.alimento], lim: limites(it.alimento), original: it.gramas * escala }));
  const somar = (gramas, campo) => gramas.reduce((t, g, i) => t + (itensBase[i].a[campo] * g) / 100, 0);
  // Peso maior = mais importante: calorias, depois proteína, depois manter a proporção que a IA montou
  const custo = (gramas) => {
    const desvio = Math.abs(somar(gramas, "kcal") - meta.kcal);
    const fora = desvio > toleranciaKcal(meta) ? 5 : 0;
    const kcal = desvio / meta.kcal;
    const falta = meta.proteinas ? Math.max(0, meta.proteinas - somar(gramas, "p")) / meta.proteinas : 0;
    const sobra = meta.proteinas ? Math.max(0, somar(gramas, "p") - meta.proteinas * 1.1) / meta.proteinas : 0; // carne demais tira o lugar do arroz
    const gordura = meta.gorduras ? Math.abs(somar(gramas, "g") - meta.gorduras) / meta.gorduras : 0;
    const mudanca = gramas.reduce((t, g, i) => t + Math.abs(Math.log(g / itensBase[i].original)), 0) / gramas.length;
    const abaixo = meta.proteinaMinima ? Math.max(0, meta.proteinaMinima - somar(gramas, "p")) : 0; // pós-treino
    return fora + (abaixo > 0 ? 3 + abaixo : 0) + kcal * 20 + falta * (meta.pesoProteina || 5) + sobra * 2 + gordura * (meta.pesoGordura || 2) + mudanca * 0.3;
  };

  let atual = itensBase.map(({ lim, original }) => limitar(lim, original));
  let melhor = custo(atual);
  for (let volta = 0; volta < 300; volta++) {
    let proximo = null;
    const testar = (gramas) => {
      const c = custo(gramas);
      if (c < melhor - 1e-9) { melhor = c; proximo = gramas; }
    };
    const kcalDoPasso = (i) => (itensBase[i].a.kcal * itensBase[i].lim.passo) / 100;
    const mover = (gramas, i, sentido, passos = 1) => {
      const { lim } = itensBase[i];
      const g = limitar(lim, gramas[i] + sentido * passos * lim.passo);
      return g === gramas[i] ? null : gramas.map((x, k) => (k === i ? g : x));
    };
    for (let i = 0; i < atual.length; i++) {
      for (const sentido of [1, -1]) {
        const um = mover(atual, i, sentido);
        if (!um) continue;
        testar(um);
        // troca: tira de um alimento e põe em outro com as mesmas calorias
        // (ex.: 1 colher de chá de azeite no lugar de 35g de arroz)
        for (let k = 0; k < atual.length; k++) {
          const dois = k !== i && mover(um, k, -sentido, Math.max(1, Math.round(kcalDoPasso(i) / kcalDoPasso(k))));
          if (dois) testar(dois);
        }
      }
    }
    if (!proximo) break;
    atual = proximo;
  }
  return {
    itens: validos.map((it, i) => ({ ...it, gramas: atual[i] })),
    custo: melhor,
    resolvido: Math.abs(somar(atual, "kcal") - meta.kcal) <= toleranciaKcal(meta) && !(somar(atual, "p") < (meta.proteinaMinima || 0)),
  };
}

// O mesmo alimento listado duas vezes vira um item só (senão apareceriam duas porções pequenas).
// Iogurte: um tipo só por opção (o limite é 1 pote; natural + desnatado juntos fica estranho).
const EH_IOGURTE = /^Iogurte/;
function juntarRepetidos(itens) {
  const porNome = new Map();
  for (const it of itens || []) {
    if (!ALIMENTOS[it.alimento] || !(it.gramas > 0)) continue;
    const antes = porNome.get(it.alimento);
    porNome.set(it.alimento, antes ? { ...antes, gramas: antes.gramas + it.gramas } : { ...it });
  }
  const lista = [...porNome.values()];
  const iogurte = lista.find((it) => EH_IOGURTE.test(it.alimento));
  return lista.filter((it) => it === iogurte || !EH_IOGURTE.test(it.alimento));
}

// Pode sair da refeição sem descaracterizar o prato: nunca o azeite do preparo, a última fonte
// de proteína nem a última base (arroz, pão...)
const PROTEICOS = ["Proteínas", "Laticínios"], ENERGETICOS = ["Bases", "Pães e cereais"];
function podeSair(itens, i, meta) {
  const grupo = ALIMENTOS[itens[i].alimento].grupo;
  if (itens[i].alimento === AZEITE) return Boolean(meta.maxAzeite);
  if (itens.length <= 2) return false;
  const familia = [PROTEICOS, ENERGETICOS].find((f) => f.includes(grupo));
  return !familia || itens.some((it, k) => k !== i && familia.includes(ALIMENTOS[it.alimento].grupo));
}

// Se as porções mínimas não cabem na meta, tira um item (melhor uma fruta a menos do que 15g de uva)
function encaixar(itens, meta) {
  let atual = juntarRepetidos(itens);
  if (!atual.length) return { itens: atual, custo: Infinity, resolvido: false };
  let melhor = otimizarGramas(atual, meta);
  while (!melhor.resolvido) {
    const semUm = atual.flatMap((_, i) => {
      if (!podeSair(atual, i, meta)) return [];
      const semItem = atual.filter((_x, k) => k !== i);
      const lista = meta.maxAzeite ? semAzeiteSolto(semItem) : semItem;
      return [{ lista, ...otimizarGramas(lista, meta) }];
    }).sort((a, b) => a.custo - b.custo)[0];
    if (!semUm || semUm.custo >= melhor.custo) break;
    atual = semUm.lista;
    melhor = semUm;
  }
  return melhor;
}
const acertarGramas = (itens, meta) => encaixar(itens, meta).itens;

// Pós-treino: se nem com as porções ajustadas a opção chega na proteína mínima (ex.: só fruta e
// iogurte), entra uma proteína comum que combine com a refeição e que a pessoa possa comer.
const PROTEINAS_DE_REFORCO = [
  ["Frango desfiado (peito cozido)", /frango|\bave|carne|vegetarian|vegan/],
  ["Ovo cozido ou mexido", /\bovo|vegan/],
  ["Atum em lata (em água)", /atum|peixe|frutos do mar|carne|vegetarian|vegan/],
  ["Queijo cottage", /queijo|lactose|leite|laticinio|caseina|vegan/],
  ["Iogurte natural desnatado", /iogurte|lactose|leite|laticinio|caseina|vegan/],
];
// Lanche com 1 pote de iogurte e espaço sobrando: completa com cottage ou fruta
const COMPLEMENTOS_DO_IOGURTE = [
  ["Queijo cottage", /queijo|lactose|leite|laticinio|caseina|vegan/],
  ["Banana prata", /banana/], ["Maçã", /maca\b/], ["Morango", /morango/], ["Mamão papaia", /mamao/],
];
function completarLanche(opcao, meta, naoPode) {
  const itens = juntarRepetidos(opcao.itens);
  if (!meta.maxAzeite || !itens.some((it) => EH_IOGURTE.test(it.alimento))) return opcao;
  const base = encaixar(itens, meta);
  const soma = (l, campo) => l.reduce((t, it) => t + (ALIMENTOS[it.alimento][campo] * it.gramas) / 100, 0);
  if (base.resolvido && soma(base.itens, "p") >= meta.proteinas * 0.8) return opcao;
  const melhor = COMPLEMENTOS_DO_IOGURTE
    .filter(([nome, proibido]) => !proibido.test(naoPode) && !itens.some((it) => it.alimento === nome))
    .map(([nome]) => [...itens, { alimento: nome, gramas: limitesDaPorcao(nome).min }])
    .map((lista) => ({ lista, ...encaixar(lista, meta) }))
    .sort((a, b) => a.custo - b.custo)[0];
  return melhor && melhor.custo < base.custo ? { ...opcao, itens: melhor.lista } : opcao;
}

function reforcarProteina(opcaoDaIA, meta, nomeRefeicao, naoPode, usados) {
  const opcao = completarLanche(opcaoDaIA, meta, naoPode);
  const base = encaixar(opcao.itens, meta);
  const proteina = base.itens.reduce((t, it) => t + (ALIMENTOS[it.alimento].p * it.gramas) / 100, 0);
  if (!meta.proteinaMinima || proteina >= meta.proteinaMinima) return { ...opcao, itens: base.itens };
  // Na dúvida não acrescenta: basta o alimento ser citado nas restrições para ficar de fora
  const reforcos = PROTEINAS_DE_REFORCO
    .filter(([nome, proibido]) => !proibido.test(naoPode) && !opcao.itens.some((it) => it.alimento === nome))
    .map(([nome]) => ({ alimento: nome, gramas: limitesDaPorcao(nome).min }));
  const testar = (listas) => listas
    .filter((itens) => !combinacaoEstranha(nomeRefeicao, { itens }))
    .map((itens) => encaixar(itens, meta))
    .filter((t) => t.resolvido && !combinacaoEstranha(nomeRefeicao, t));
  // Primeiro tenta manter a refeição inteira; se não couber, fica a proteína com um dos itens
  // que já estavam nela ou, em último caso, com pão ou tapioca
  const bases = [["Pão de forma integral", /gluten|celiac|\bpao\b|paes|trigo/], ["Tapioca (goma hidratada)", /tapioca|mandioca/]]
    .filter(([, proibido]) => !proibido.test(naoPode)).map(([nome]) => ({ alimento: nome, gramas: limitesDaPorcao(nome).min }));
  const principal = /almo|jantar/i.test(nomeRefeicao);
  let tentativas = testar(reforcos.map((x) => [...opcao.itens, x]));
  if (!tentativas.length && !principal) tentativas = testar(reforcos.flatMap((x) => opcao.itens.filter((it) => it.alimento !== AZEITE).map((it) => [it, x])));
  if (!tentativas.length && !principal) tentativas = testar(reforcos.flatMap((x) => bases.map((b) => [b, x])));
  const nota = (t) => t.custo + (t.itens.some((it) => usados.has(it.alimento) && ALIMENTOS[it.alimento].grupo === "Proteínas") ? 1 : 0);
  const melhor = tentativas.sort((a, b) => nota(a) - nota(b))[0];
  return { ...opcao, itens: (melhor || base).itens };
}

// O azeite do preparo entra na conta: todo almoço e jantar tem pelo menos 1 colher de chá.
// Se a IA não listou, o código inclui (menos para quem disse que não pode ou não quer azeite).
const AZEITE = "Azeite de oliva";
export function incluirAzeiteDoPreparo(dietaIA, agenda, restricoes = "") {
  if (/(alergi|intoler|\bsem\b|nao (come|como|gosta|gosto|pode|posso|quer|quero)|evit)[^.;,]*(azeite|oliva)/.test(semAcento(restricoes))) return dietaIA;
  return {
    ...dietaIA,
    refeicoes: (dietaIA?.refeicoes || []).map((r, i) => (!/Almoço|Jantar/.test(agenda[i]?.nome || r.nome) ? r : {
      ...r,
      opcoes: (r.opcoes || []).map((o) => (!o.itens?.length || o.itens.some((it) => it.alimento === AZEITE && it.gramas > 0) ? o
        : { ...o, itens: [...o.itens.filter((it) => it.alimento !== AZEITE), { alimento: AZEITE, gramas: 5 }] })),
    })),
  };
}

// Quanto faltou nas outras refeições para a meta do dia (0 = nada)
const principaisFaltam = (metas, totais, principais, campo) => Math.max(0, metas.reduce((t, m, i) =>
  (principais.includes(i) || !totais[i] ? t : t + (m[campo] || 0) - totais[i][campo]), 0));

// CAFÉ E LANCHES: azeite só com ovo mexido (1 colher de chá). Nos outros casos ele dá lugar a uma
// gordura que combina com a refeição (abacate no pão, castanha no iogurte...), se a pessoa puder comer.
const OVO = "Ovo cozido ou mexido";
const AZEITE_DO_OVO = 5; // gramas
const ehPrato = (nome) => /Almoço|Jantar/.test(nome || "");
const semAzeiteSolto = (itens) => (itens.some((it) => it.alimento === OVO) ? itens : itens.filter((it) => it.alimento !== AZEITE));
const JA_TEM_GORDURA = /Ovo|Queijo|Requeijão|Iogurte natural integral|Leite integral|Abacate|Castanha|Pasta de amendoim|Chia|Manteiga|Pão de queijo/;
const GORDURAS_DE_LANCHE = [
  ["Castanha de caju", /castanha|oleaginosa|nozes/, /Iogurte|Leite|Aveia/],
  ["Pasta de amendoim", /amendoim|oleaginosa/, /Iogurte|Leite|Aveia|Banana|Maçã/],
  ["Abacate", /abacate/, /./],
];
function trocarAzeiteDoLanche(itens, naoPode) {
  const ficam = semAzeiteSolto(itens);
  if (ficam.length === itens.length || ficam.some((it) => JA_TEM_GORDURA.test(it.alimento))) return ficam;
  const troca = GORDURAS_DE_LANCHE.find(([, proibido, combina]) => !proibido.test(naoPode) && ficam.some((it) => combina.test(it.alimento)));
  return troca ? [...ficam, { alimento: troca[0], gramas: limitesDaPorcao(troca[0]).min }] : ficam;
}

// Quanto o dia fica longe das metas (0 = dentro da folga): calorias, proteína e gordura
function desvioDoDia(opcoes, metas) {
  const soma = (campo) => opcoes.reduce((t, o) => t + (o?.itens ? calcularOpcao(o)[campo] : 0), 0);
  const alvo = (campo) => metas.reduce((t, m, i) => (opcoes[i]?.itens ? t + (m[campo] || 0) : t), 0);
  const razao = (campo) => (alvo(campo) ? soma(campo) / alvo(campo) : 1);
  const fora = (valor, min, max) => Math.max(0, min - valor, valor - max);
  return fora(razao("kcal"), 0.97, 1.03) * 3 + fora(razao("proteinas"), 0.98, 1.3) * 2 + fora(razao("gorduras"), 0.93, 1.2);
}

// restricoes: texto da ficha + observações (só é usado para não acrescentar o que a pessoa não come)
export function ajustarPorcoes(dietaIA, metasDoDia, restricoes = "") {
  // O quiz junta os favoritos no fim deste texto ("Alimentos OBRIGATÓRIOS na dieta: ..."): não são restrição
  const naoPode = semAcento(restricoes).replace(/alimentos obrigatorios na dieta:[^.\n]*/g, "");
  const metas = metasDoDia.map((m) => (ehPrato(m.nome) ? m : { ...m, maxAzeite: AZEITE_DO_OVO }));
  const originais = (dietaIA?.refeicoes || []).map((r, i) => (!metas[i]?.maxAzeite ? r : {
    ...r,
    opcoes: (r.opcoes || []).map((o) => (o.itens ? { ...o, itens: trocarAzeiteDoLanche(o.itens, naoPode) } : o)),
  }));
  const refeicoes = originais.map((r, i) => {
    const usados = new Set(); // para o reforço não repetir a mesma proteína nas 3 opções
    return {
      ...r,
      opcoes: (r.opcoes || []).map((o) => {
        if (!o.itens || !metas[i]?.kcal) return o;
        const nova = reforcarProteina(o, metas[i], metas[i].nome, naoPode, usados);
        nova.itens.forEach((it) => usados.add(it.alimento));
        return nova;
      }),
    };
  });

  // Se o café e os lanches ficaram com pouca proteína ou gordura, o almoço e o jantar
  // compensam (mais frango ou azeite, menos arroz), e as calorias de cada refeição continuam na faixa dela.
  const principais = metas.flatMap((m, i) => (/Almoço|Jantar/.test(m.nome) && refeicoes[i] ? [i] : []));
  const qtdOpcoes = Math.max(0, ...refeicoes.map((r) => r.opcoes.length));
  for (let j = 0; principais.length && j < qtdOpcoes; j++) {
    const totais = refeicoes.map((r) => (r.opcoes[j]?.itens ? calcularOpcao(r.opcoes[j]) : null));
    const falta = (campo) => principaisFaltam(metas, totais, principais, campo) / principais.length;
    const extraP = falta("proteinas"), extraG = falta("gorduras");
    // Calorias que sobraram ou faltaram nos lanches (porção mínima): compensa aqui, sem sair da faixa da refeição
    const saldoK = metas.reduce((t, m, i) => (principais.includes(i) || !totais[i] ? t : t + m.kcal - totais[i].kcal), 0) / principais.length;
    if (extraP <= 0 && extraG <= 0 && Math.abs(saldoK) < 10) continue;
    // Testa alguns equilíbrios entre proteína e gordura e fica com o que deixa o DIA mais perto das metas
    const atual = refeicoes.map((r) => r.opcoes[j]);
    const variantes = [atual, ...[[2, 5], [5, 5], [10, 5], [2, 12], [5, 12], [10, 20]].map(([pesoGordura, pesoProteina]) => atual.map((opcao, i) => {
      const original = originais[i].opcoes?.[j];
      if (!principais.includes(i) || !original?.itens) return opcao;
      const limiteK = metas[i].kcal * CONFIG.toleranciaRefeicao * 0.7;
      const kcal = metas[i].kcal + Math.min(Math.max(saldoK, -limiteK), limiteK);
      return { ...original, itens: acertarGramas(original.itens, { ...metas[i], kcal, pesoGordura, pesoProteina, proteinas: metas[i].proteinas + extraP, gorduras: metas[i].gorduras + extraG }) };
    }))];
    const melhor = variantes.map((dia) => ({ dia, nota: desvioDoDia(dia, metas) })).reduce((a, b) => (b.nota < a.nota ? b : a));
    for (const i of principais) refeicoes[i].opcoes[j] = melhor.dia[i];
  }
  return { ...dietaIA, refeicoes };
}

// Soma do dia para quem segue sempre a opção 1, sempre a 2 ou sempre a 3
export function totaisPorOpcao(dieta) {
  const refeicoes = dieta?.refeicoes || [];
  const soma = (j, campo) => refeicoes.reduce((t, r) => t + (r.opcoes?.[j]?.[campo] || 0), 0);
  return [0, 1, 2].map((j) => ({
    opcao: j + 1, kcal: soma(j, "kcal"), proteinas: soma(j, "proteinas"),
    carboidratos: soma(j, "carboidratos"), gorduras: soma(j, "gorduras"),
  }));
}

// Compatibilidade com a versão anterior (opções que já vêm com kcal/macros)
export function corrigirKcalPelasMacros(dieta) {
  for (const r of dieta?.refeicoes || []) {
    for (const o of r.opcoes || []) {
      if (o.itens) continue;
      const calc = o.proteinas * 4 + o.carboidratos * 4 + o.gorduras * 9;
      if (calc > 0 && Math.abs(calc - o.kcal) / calc > 0.08) o.kcal = Math.round(calc);
    }
  }
  return dieta;
}

function proteinaPrincipal(opcao) {
  let melhor = null, maior = 0;
  for (const it of opcao?.itens || []) {
    const a = ALIMENTOS[it.alimento];
    if (a?.grupo !== "Proteínas") continue;
    const prot = (a.p * it.gramas) / 100;
    if (prot > maior) { maior = prot; melhor = it.alimento; }
  }
  return melhor;
}

// Carnes e peixes "de prato" (ovo, clara, peito de peru e whey ficam de fora)
const CARNES = Object.keys(ALIMENTOS).filter((n) =>
  ALIMENTOS[n].grupo === "Proteínas" && !/Ovo|Clara|Peito de peru|Whey|Tofu/.test(n));
const VEICULOS = Object.keys(ALIMENTOS).filter((n) => ["Bases", "Pães e cereais"].includes(ALIMENTOS[n].grupo));

// Combinações que ninguém come (ex.: iogurte + atum + banana)
export function combinacaoEstranha(nomeRefeicao, opcao) {
  if (/almo|jantar/i.test(nomeRefeicao) || !opcao?.itens) return null;
  const nomes = opcao.itens.map((i) => i.alimento);
  const carne = nomes.find((n) => CARNES.includes(n));
  if (!carne) return null;
  if (nomes.some((n) => /Iogurte|Leite/.test(n))) {
    return `${carne} não combina com iogurte/leite na mesma refeição. Lanche doce = iogurte/leite + fruta + aveia/castanha; lanche salgado = pão/tapioca/cuscuz + proteína.`;
  }
  if (!nomes.some((n) => VEICULOS.includes(n))) {
    return `${carne} em lanche precisa ir num sanduíche, tapioca, cuscuz, batata ou arroz (não "puro" com fruta).`;
  }
  return null;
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
      for (const it of o.itens || []) {
        const { min, max } = limitesDaPorcao(it.alimento);
        if (it.gramas < min) erros.push(`${r.nome}, opção ${j + 1}: ${it.gramas}g de ${it.alimento} é uma porção pequena demais (mínimo ${min}g). Aumente a porção ou tire o alimento.`);
        if (it.gramas > max) erros.push(`${r.nome}, opção ${j + 1}: ${it.gramas}g de ${it.alimento} passa do máximo realista (${max}g). Use outro alimento para completar.`);
      }
      if (/almo|jantar/i.test(r.nome) && o.itens && !o.itens.some((it) => /Arroz|Feijão|Macarrão|Batata|Mandioca|Cuscuz|Grão|Lentilha|Inhame/.test(it.alimento))) {
        erros.push(`${r.nome}, opção ${j + 1}: inclua uma base (arroz e feijão, ou macarrão/batata/mandioca/cuscuz).`);
      }
      if (o.itens && !o.itens.length) erros.push(`${r.nome}, opção ${j + 1}: está vazia. Monte a refeição completa.`);
      if (o.itens && !ehPrato(r.nome) && semAzeiteSolto(o.itens).length < o.itens.length) {
        erros.push(`${r.nome}, opção ${j + 1}: azeite no café e nos lanches só com ovo mexido. Use abacate, castanhas, pasta de amendoim, queijo ou ovos como gordura.`);
      }
      const estranha = combinacaoEstranha(r.nome, o);
      if (estranha) erros.push(`${r.nome}, opção ${j + 1}: ${estranha}`);
      if (meta.proteinaMinima && o.proteinas < meta.proteinaMinima) {
        erros.push(`${r.nome}, opção ${j + 1}: tem ${o.proteinas}g de proteína; o pós-treino precisa de pelo menos ${meta.proteinaMinima}g. Inclua uma boa fonte de proteína (frango, carne magra, ovos, atum, iogurte, cottage), respeitando as restrições.`);
      }
      const potes = (o.itens || []).filter((it) => EH_IOGURTE.test(it.alimento)).reduce((t, it) => t + it.gramas, 0) / 170;
      if (potes > 1) erros.push(`${r.nome}, opção ${j + 1}: use no máximo 1 pote de iogurte e complete com fruta ou cottage.`);
      const tolerancia = toleranciaKcal(meta);
      if (Math.abs(o.kcal - meta.kcal) > tolerancia) {
        erros.push(`${r.nome}, opção ${j + 1}: dá ${o.kcal} kcal pela tabela, mas o alvo é ${meta.kcal} kcal (±${Math.round(tolerancia)} kcal). ${o.kcal < meta.kcal ? "AUMENTE as gramas ou acrescente alimentos" : "DIMINUA as gramas"}.`);
      }
    });
  });

  // Variedade: nenhuma refeição pode ter opções com exatamente os mesmos alimentos
  for (const r of refeicoes) {
    const assinaturas = (r.opcoes || []).filter((o) => o.itens).map((o) => o.itens.map((i) => i.alimento).sort().join("|"));
    if (assinaturas.length && new Set(assinaturas).size < assinaturas.length) {
      erros.push(`${r.nome}: há opções com os mesmos alimentos. As 3 opções precisam ser diferentes entre si.`);
    }
  }
  // Variedade: as 3 opções de almoço/jantar não podem ter a mesma proteína principal
  for (const r of refeicoes) {
    if (!/almo|jantar/i.test(r.nome)) continue;
    const principais = (r.opcoes || []).map(proteinaPrincipal).filter(Boolean);
    if (new Set(principais).size < principais.length) {
      erros.push(`${r.nome}: as opções repetem a mesma proteína principal (${principais.join(", ")}). Use proteínas diferentes em cada opção.`);
    }
  }

  // O dia tem que fechar nas 3 opções, não só na primeira
  for (const t of totaisPorOpcao(dieta)) {
    if (Math.abs(t.kcal - plano.calorias) / plano.calorias > CONFIG.toleranciaDia) {
      erros.push(`Somando as opções ${t.opcao}, o dia dá ${t.kcal} kcal; o alvo é ${plano.calorias} kcal (±${CONFIG.toleranciaDia * 100}%).`);
    }
    if (t.proteinas < plano.proteinas * CONFIG.proteinaMinimaDia) {
      erros.push(`Somando as opções ${t.opcao}, a proteína dá ${t.proteinas}g; o alvo é ${plano.proteinas}g. Aumente as fontes proteicas.`);
    }
    if (t.gorduras < plano.gorduras * CONFIG.toleranciaGordura.min) {
      erros.push(`Somando as opções ${t.opcao}, a gordura dá ${t.gorduras}g; o alvo é ${plano.gorduras}g. Troque parte do carboidrato por gordura boa (azeite, castanhas, abacate, pasta de amendoim, ovos), respeitando as restrições do aluno.`);
    } else if (t.gorduras > plano.gorduras * CONFIG.toleranciaGordura.max) {
      erros.push(`Somando as opções ${t.opcao}, a gordura dá ${t.gorduras}g; o alvo é ${plano.gorduras}g. Use carnes mais magras ou menos gordura.`);
    }
  }
  return erros;
}

// Mulher: cada dia (seguindo a opção 1, 2 ou 3) precisa ter fonte de ferro e de cálcio.
// As listas têm opções sem carne e sem leite para quem é vegano ou não pode lactose.
const FONTES_FERRO = /Feijão|Lentilha|Grão-de-bico|Patinho|Alcatra|Carne moída|Fígado|Sardinha|Couve|Tofu/;
const FONTES_CALCIO = /Leite|Iogurte|Queijo|Ricota|Requeijão|Sardinha|Couve|Tofu|Chia/;
export function validarNutrientesPorGenero(dieta, perfil) {
  if (perfil.genero !== "Feminino") return [];
  const erros = [];
  for (let j = 0; j < 3; j++) {
    const alimentos = (dieta?.refeicoes || []).flatMap((r) => (r.opcoes?.[j]?.itens || []).map((i) => i.alimento));
    if (!alimentos.length) continue;
    if (!alimentos.some((a) => FONTES_FERRO.test(a))) erros.push(`Somando as opções ${j + 1}, falta fonte de ferro (feijão, lentilha, carne vermelha magra ou couve), respeitando as restrições da aluna.`);
    if (!alimentos.some((a) => FONTES_CALCIO.test(a))) erros.push(`Somando as opções ${j + 1}, falta fonte de cálcio (leite, iogurte, queijo; ou couve, chia), respeitando as restrições da aluna.`);
  }
  return erros;
}

// O azeite tem quantidade certa no plano: quem fala dele é só a dica fixa do sistema.
// Uma dica da IA como "use azeite para finalizar" somaria calorias fora da conta.
export const dicasSemAzeite = (dicas = []) => dicas.filter((d) => !/azeite|\boleos?\b/.test(semAcento(d)));

// Dica fixa por gênero (não depende da IA). Referências diárias: DRI/IOM.
export function dicaPorGenero(perfil) {
  if (perfil.genero === "Feminino") {
    const depois50 = perfil.idade > 50;
    const ferro = depois50 ? "" : "Ferro: a mulher perde ferro na menstruação e precisa de cerca de 18 mg por dia. Coma feijão, lentilha ou carne com uma fruta cítrica, e deixe o café para 1 hora depois. ";
    return `${ferro}Cálcio: cerca de ${depois50 ? "1.200" : "1.000"} mg por dia (leite, iogurte e queijo; ou couve, tofu e sardinha, se não puder leite). Fibras: perto de ${depois50 ? 21 : 25} g por dia, com feijão, frutas, legumes e aveia.`;
  }
  if (perfil.genero === "Masculino") {
    return `Fibras: perto de ${perfil.idade > 50 ? 30 : 38} g por dia (feijão, aveia, frutas e legumes) ajudam na saciedade e no colesterol.`;
  }
  return "";
}

// Converte para o formato que o app/Mongo já usa: { refeicao, opcoes: [String] }
export function formatarDietaParaApp(dieta, agenda = []) {
  return (dieta?.refeicoes || []).map((r, i) => ({
    refeicao: `${r.horario} - ${r.nome}`,
    opcoes: (r.opcoes || []).map(
      (o, i) => `Opção ${i + 1}: ${o.descricao} → P: ${o.proteinas}g | C: ${o.carboidratos}g | G: ${o.gorduras}g | ${o.kcal} kcal`
    ),
    horarioFoco: agenda[i]?.noTrabalho ? "🍱 Leve para o trabalho" : "",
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
