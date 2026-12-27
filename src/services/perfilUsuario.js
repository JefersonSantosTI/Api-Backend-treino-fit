import { normalizarPerfil, calcularPlanoEnergetico } from "./calculosNutricionais.js";

// Regras do usuário comum usadas tanto nas rotas quanto no agendador de água

// VIP vale só até a data de expiração
export const vipAtivo = (user) => Boolean(user?.pago) && (!user.expiraEm || new Date(user.expiraEm) > new Date());

// Junta o que veio do quiz (front) com o que já está salvo no banco
export const montarPerfil = (perfilExtraido = {}, user = {}) => ({
  nome: perfilExtraido.nome || user.nome || "Guerreiro(a)",
  peso: perfilExtraido.peso || user.peso || user.dadosBiometricos?.peso,
  altura: perfilExtraido.altura || user.altura || user.dadosBiometricos?.altura,
  idade: perfilExtraido.idade || user.idade || user.dadosBiometricos?.idade,
  meta: perfilExtraido.meta || user.meta || user.dadosBiometricos?.meta || "Emagrecimento",
  genero: perfilExtraido.genero || user.genero || "",
  nivel: perfilExtraido.nivel || user.nivel || "Intermediário",
  diasTreino: perfilExtraido.diasTreino || user.diasTreino || "5",
  horarioTreino: perfilExtraido.horarioTreino || user.horarioTreino || "",
  trabalhoInicio: perfilExtraido.trabalhoInicio || user.trabalhoInicio || "",
  trabalhoFim: perfilExtraido.trabalhoFim || user.trabalhoFim || "",
  rotinaDia: perfilExtraido.rotinaDia || user.rotinaDia || "",
  restricoes: perfilExtraido.restricoes || user.restricoes || "Nenhuma",
  lesoes: perfilExtraido.lesoes || user.lesoes || "Nenhuma",
});

// ✅ Com o cadastro feito, vale o que está no banco. Antes, um celular com o perfil antigo
// na memória fazia o peso voltar atrás ao mandar mensagem no chat.
export const perfilAtual = (doAparelho, user) => montarPerfil(user?.peso ? {} : doAparelho || {}, user || {});

// ✅ Os mesmos números que a IA usa (para o painel do app mostrar igual ao chat)
export const planoDoUsuario = (user) => {
  try {
    const pl = calcularPlanoEnergetico(normalizarPerfil(montarPerfil({}, user || {})));
    return {
      tmb: pl.tmb, get: pl.get, calorias: pl.calorias,
      proteinas: pl.proteinas, carboidratos: pl.carboidratos, gorduras: pl.gorduras,
      aguaLitros: pl.aguaLitros, estrategia: pl.estrategia, ajusteObjetivo: pl.ajusteObjetivo,
    };
  } catch { return null; }
};

// 💧 Meta diária no mesmo formato do aluno ("3,3 L"): é o valor que o chat e a reavaliação mostram
export const metaAguaDoUsuario = (user) => {
  const plano = planoDoUsuario(user);
  return plano ? `${plano.aguaLitros} L` : "";
};
