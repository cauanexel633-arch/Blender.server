import type { VercelRequest, VercelResponse } from "@vercel/node";
import { responderVisualizador } from "../src/visualizador/servir.js";

/** Visualizador ao vivo: página HTML, estado em JSON (polling) e GLB das cenas. Acesso só com link assinado. */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.setHeader("Allow", "GET, HEAD");
    res.status(405).end();
    return;
  }
  const url = new URL(req.url ?? "/", "https://localhost");
  const resposta = await responderVisualizador(url.searchParams.get("t"), url.searchParams.get("formato"));
  for (const [nome, valor] of Object.entries(resposta.cabecalhos ?? {})) res.setHeader(nome, valor);
  res.setHeader("Content-Type", resposta.tipoConteudo);
  res.status(resposta.status).send(resposta.corpo);
}
