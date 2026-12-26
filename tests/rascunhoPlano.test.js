import test from "node:test";
import assert from "node:assert/strict";
import { guardarRascunho, publicarRascunho, descartarRascunho, alunoParaPainelAntigo, registrarAvaliacao, fotoDaAvaliacao, lerDobras } from "../src/services/rascunhoPlano.service.js";

const plano = (calorias) => ({ treinoSemanal: [{ dia: "Segunda" }], dieta: [{ refeicao: "Almoço" }], agua: "3000ml", resumoTecnico: { calorias, macros: { proteinas: 120 } } });
const novo = () => ({ peso: 70, medidas: {}, treinoSemanal: [], dietaPrescrita: [], metaAgua: "Não calculada", resumoIA: null, avaliacoes: [] });

test("rascunho não muda o plano do aluno até ser aprovado", () => {
  const a = novo();
  guardarRascunho(a, plano(1600));
  assert.equal(a.dietaPrescrita.length, 0);
  assert.equal(a.metaAgua, "Não calculada");
  assert.equal(alunoParaPainelAntigo(a).dietaPrescrita.length, 1);
  publicarRascunho(a);
  assert.equal(a.dietaPrescrita.length, 1);
  assert.equal(a.metaAgua, "3000ml");
  assert.equal(a.planoRascunho, null);
  assert.equal(a.statusTreino, "Enviado");
});

test("rejeitar mantém o plano atual, ou volta a Pendente se não havia plano", () => {
  const a = novo();
  guardarRascunho(a, plano(1600));
  descartarRascunho(a);
  assert.equal(a.statusTreino, "Pendente");
  guardarRascunho(a, plano(1600)); publicarRascunho(a);
  guardarRascunho(a, plano(1500));
  assert.equal(a.planoRascunho.antes.calorias, 1600);
  descartarRascunho(a);
  assert.equal(a.resumoIA.calorias, 1600);
  assert.equal(a.statusTreino, "Enviado");
});

test("histórico de avaliações: guarda o ponto de partida e não repete", () => {
  const a = novo();
  const antes = fotoDaAvaliacao(a, new Date(0));
  a.peso = 68;
  registrarAvaliacao(a, antes);
  registrarAvaliacao(a, antes);
  assert.deepEqual(a.avaliacoes.map((x) => x.peso), [70, 68]);
});

test("dobras só valem com as 7 preenchidas", () => {
  assert.equal(lerDobras({ triceps: 20 }), null);
  assert.ok(lerDobras({ triceps: 20, torax: 20, subescapular: 20, axilar: 20, iliaca: "20,5", abdominal: 20, coxa: 20 }));
});
