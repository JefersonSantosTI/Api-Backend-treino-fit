// Compara o catálogo de exercícios com os vídeos do app.
// Uso: npm run videos                      (procura o front-end-api ao lado desta pasta)
//      npm run videos -- C:\caminho\public\videos
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { conferirVideos } from "../src/services/catalogoExercicios.js";

const raiz = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const pasta = path.resolve(process.argv[2] || path.join(raiz, "..", "front-end-api", "public", "videos"));
if (!fs.existsSync(pasta)) {
  console.error(`Não encontrei a pasta ${pasta}.\nInforme o caminho: npm run videos -- caminho/para/public/videos`);
  process.exit(1);
}

const { semArquivo, jaTemVideo, aguardandoVideo, semExercicio } = conferirVideos(fs.readdirSync(pasta));
const mostrar = (titulo, lista) => lista.length && console.log(`\n${titulo}\n${lista.map((l) => `  - ${l}`).join("\n")}`);

mostrar("❌ Exercícios que a IA usa, mas o vídeo não existe:", semArquivo.map((e) => `${e.nome} (falta ${e.video})`));
mostrar("🎬 Vídeos sem exercício (inclua uma linha em src/services/catalogoExercicios.js):", semExercicio);
mostrar("✅ Já têm vídeo: tire o \"video: false\" da linha:", jaTemVideo);
mostrar("⏳ Aguardando vídeo (a IA não usa):", aguardandoVideo.filter((n) => !jaTemVideo.includes(n)));
const problemas = semArquivo.length + semExercicio.length + jaTemVideo.length;
console.log(problemas ? `\n${problemas} item(ns) para ajustar.` : "\nTudo certo: catálogo e vídeos batem.");
process.exit(problemas ? 1 : 0);
