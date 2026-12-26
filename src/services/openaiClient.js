import OpenAI from "openai";
import dotenv from "dotenv";
dotenv.config();

// Um único cliente para o projeto inteiro.
// Troque de modelo sem mexer no código: OPENAI_MODEL=... no .env
export const MODELO = process.env.OPENAI_MODEL || "gpt-4o-mini";

export const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
  timeout: 90_000, // 90s: evita requisição "pendurada" para sempre
  maxRetries: 2,   // tenta de novo sozinho em erro de rede / 429 / 5xx
});

// Chamada com Structured Outputs + validação + 1 rodada de correção.
// `validar(obj)` devolve um array de erros (vazio = ok).
export async function gerarJsonValidado({ messages, schema, nome, validar, temperature = 0.3, tentativas = 2 }) {
  const conversa = [...messages];
  let resultado = null;
  let erros = null; // null = nenhuma tentativa concluída ainda

  for (let i = 0; i < tentativas; i++) {
    const resposta = await openai.chat.completions.create({
      model: MODELO,
      temperature,
      messages: conversa,
      response_format: { type: "json_schema", json_schema: { name: nome, strict: true, schema } },
    });

    const msg = resposta.choices[0].message;
    if (msg.refusal) throw new Error(`A IA recusou a solicitação: ${msg.refusal}`);
    if (resposta.choices[0].finish_reason === "length") {
      throw new Error("Resposta da IA cortada por tamanho. Aumente o limite ou reduza o pedido.");
    }

    const atual = JSON.parse(msg.content);
    const errosAtuais = validar ? validar(atual) : [];
    // Guarda a MELHOR tentativa (antes ficava a última, mesmo se tivesse piorado)
    if (erros === null || errosAtuais.length < erros.length) {
      resultado = atual;
      erros = errosAtuais;
    }
    if (errosAtuais.length === 0) break;

    console.warn(`⚠️ [IA:${nome}] tentativa ${i + 1} com ${errosAtuais.length} problema(s):`, errosAtuais.slice(0, 5));
    conversa.push(
      { role: "assistant", content: msg.content },
      { role: "user", content: `Corrija TODOS estes problemas e devolva o JSON completo novamente:\n- ${errosAtuais.join("\n- ")}` }
    );
  }

  return { resultado, avisos: erros || [] };
}
