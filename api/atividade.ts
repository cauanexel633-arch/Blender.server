import type { VercelRequest, VercelResponse } from "@vercel/node";
import { verificarAutorizacao } from "../src/auth.js";
import { listarAtividadesMcp } from "../src/observabilidade.js";

/** Feed autenticado para o workspace acompanhar execuções MCP, inclusive de outros clientes. */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader("Cache-Control", "no-store, max-age=0");

  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ erro: "Método não permitido" });
  }

  const auth = verificarAutorizacao(req.headers.authorization);
  if (!auth.ok) {
    return res.status(auth.status).json({ erro: auth.erro });
  }

  const valorLimite = Array.isArray(req.query.limit) ? req.query.limit[0] : req.query.limit;
  const limiteSolicitado = typeof valorLimite === "string" ? Number(valorLimite) : 50;
  const limite = Number.isFinite(limiteSolicitado) ? limiteSolicitado : 50;

  try {
    const resultado = await listarAtividadesMcp(limite);
    return res.status(200).json({
      atividades: resultado.atividades,
      compartilhada: resultado.compartilhada,
      limite: Math.min(100, Math.max(1, Math.floor(limite))),
    });
  } catch {
    return res.status(500).json({ erro: "Não foi possível consultar a atividade MCP" });
  }
}
