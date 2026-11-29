import type { VercelRequest, VercelResponse } from "@vercel/node";
import { aplicarCors, corpoJson, exigirAutenticacao, iniciarSse } from "../src/http.js";
import { executarTurnoChat, RequisicaoChat } from "../src/chat/turno.js";

/**
 * POST /api/chat — um turno de conversa com IA, com resposta em streaming (SSE).
 * Cada linha `data: {...}` é um evento: conversa, passo, texto, ferramenta_inicio, ferramenta_fim
 * (com imagens para o preview ao vivo), fim ou erro. O front-end deve ler até o evento "fim".
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!aplicarCors(req, res)) return;
  if (!exigirAutenticacao(req, res)) return;
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    res.status(405).json({ erro: "Use POST em /api/chat" });
    return;
  }

  let entrada;
  try {
    entrada = RequisicaoChat.parse(corpoJson(req));
  } catch (erro) {
    res.status(400).json({ erro: "Requisição inválida", detalhes: erro instanceof Error ? erro.message : String(erro) });
    return;
  }

  const emitir = iniciarSse(res);
  await executarTurnoChat(entrada, emitir);
  res.end();
}
