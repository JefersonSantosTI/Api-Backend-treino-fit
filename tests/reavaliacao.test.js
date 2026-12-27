import test from "node:test";
import assert from "node:assert/strict";
import cron from "node-cron";

process.env.OPENAI_API_KEY ||= "teste"; // o cliente da OpenAI exige uma chave só para ser criado
const { perfilAtual } = await import("../src/services/perfilUsuario.js");
const { assinaturaDoRadar } = await import("../src/services/radarIA.service.js");
const { contextoDaConversa, temCardapio } = await import("../src/services/cardapioReavaliacao.service.js");

// O agendador da água liga ao ser importado e manteria o teste aberto para sempre
test.after(() => cron.getTasks().forEach((t) => t.stop()));

const salvo = { nome: "Ana", peso: 80, altura: 1.82, idade: 30, meta: "Emagrecimento", lesoes: "" };

test("aparelho com o perfil antigo não desfaz a reavaliação", () => {
  const p = perfilAtual({ peso: "100", altura: "1.7", lesoes: "Joelho" }, salvo);
  assert.deepEqual([p.peso, p.altura, p.lesoes], [80, 1.82, "Nenhuma"]);
  assert.equal(perfilAtual({ peso: "100" }, {}).peso, "100"); // sem cadastro, vale o quiz
});

test("radar fica velho quando a pessoa muda peso, altura ou objetivo", () => {
  const dia = "2026-12-27";
  const base = assinaturaDoRadar(salvo, dia);
  assert.equal(assinaturaDoRadar({ ...salvo, aguaHoje: { ml: 500 } }, dia), base);
  for (const novo of [{ peso: 79 }, { altura: 1.8 }, { meta: "Hipertrofia" }]) {
    assert.notEqual(assinaturaDoRadar({ ...salvo, ...novo }, dia), base);
  }
});

test("conversa é separada entre antes e depois da última reavaliação", () => {
  const c = contextoDaConversa({
    historicoPeso: [{ data: new Date(1000), peso: 100 }, { data: new Date(5000), peso: 80 }],
    historico: [
      { role: "user", content: "treino às 07:00", timestamp: new Date(2000) },
      { role: "user", content: "sem peixe", timestamp: new Date(6000) },
    ],
  }, "monte minha dieta");
  assert.equal(c.reavaliacao, "peso de 100 kg para 80 kg");
  assert.deepEqual(c.textosAntesDaReavaliacao, ["treino às 07:00"]);
  assert.deepEqual(c.textosRecentes, ["sem peixe", "monte minha dieta"]);
  assert.equal(c.mensagens.length, 3);
});

test("só refaz o cardápio de quem já recebeu um", () => {
  assert.equal(temCardapio([{ role: "assistant", content: "Boa tarde!" }]), false);
  assert.equal(temCardapio([{ role: "assistant", content: "**🔥 Resumo do dia (Opção 1):** ..." }]), true);
});
