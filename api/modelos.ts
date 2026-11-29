import type { VercelRequest, VercelResponse } from "@vercel/node";
import { aplicarCors, exigirAutenticacao } from "../src/http.js";
import { listarModelosOpenRouter, MODELO_PADRAO_OPENROUTER, MODELOS_ANTHROPIC } from "../src/agentes/provedores.js";

/**
 * GET /api/modelos                       → provedores disponíveis e modelos
 * GET /api/modelos?somente_ferramentas=1 → só modelos que aceitam ferramentas (recomendado para o chat 3D)
 * "configurado_no_servidor" indica se há chave no servidor; sem ela, o usuário envia a própria chave.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!aplicarCors(req, res)) return;
  if (!exigirAutenticacao(req, res)) return;
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    res.status(405).json({ erro: "Use GET" });
    return;
  }

  const somenteFerramentas = req.query.somente_ferramentas === "1";
  let openrouter: unknown[] = [];
  let aviso: string | undefined;
  try {
    const todos = await listarModelosOpenRouter();
    openrouter = todos.filter((m) => !somenteFerramentas || m.ferramentas);
  } catch (erro) {
    aviso = `Não consegui listar os modelos do OpenRouter: ${erro instanceof Error ? erro.message : String(erro)}`;
  }

  res.status(200).json({
    provedores: [
      {
        id: "openrouter",
        nome: "OpenRouter (vários modelos)",
        configurado_no_servidor: Boolean(process.env.OPENROUTER_API_KEY),
        modelo_padrao: MODELO_PADRAO_OPENROUTER,
        modelos: openrouter,
      },
      {
        id: "anthropic",
        nome: "Anthropic (Claude)",
        configurado_no_servidor: Boolean(process.env.ANTHROPIC_API_KEY),
        modelo_padrao: process.env.AGENT_MODEL ?? "claude-sonnet-5-5",
        modelos: MODELOS_ANTHROPIC.map((id) => ({ id, nome: id, ferramentas: true, imagens: true })),
      },
    ],
    aviso,
  });
}
