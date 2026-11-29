import type { VercelRequest, VercelResponse } from "@vercel/node";
import { aplicarCors, corpoJson, exigirAutenticacao } from "../src/http.js";
import {
  adicionarIntegracao,
  listarIntegracoes,
  NovaIntegracao,
  removerIntegracao,
} from "../src/integracoes/armazenamento.js";
import { conectarMcp } from "../src/integracoes/mcp.js";
import { baixarHabilidade } from "../src/integracoes/habilidades.js";

/**
 * GET    /api/integracoes            → lista servidores MCP e habilidades salvos
 * POST   /api/integracoes            → { tipo: "mcp" | "habilidade", nome, url, token? }
 *                                      MCP: testa a conexão e informa quantas ferramentas existem.
 *                                      Habilidade: testa o download e informa o tamanho do texto.
 * DELETE /api/integracoes?id=X       → remove
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!aplicarCors(req, res)) return;
  if (!exigirAutenticacao(req, res)) return;

  try {
    if (req.method === "GET") {
      res.status(200).json({ integracoes: (await listarIntegracoes()).map(ocultarToken) });
      return;
    }

    if (req.method === "POST") {
      const dados = NovaIntegracao.parse(corpoJson(req));
      const salva = await adicionarIntegracao(dados);
      let teste: Record<string, unknown>;
      try {
        if (salva.tipo === "mcp") {
          const conexao = await conectarMcp(salva);
          teste = { ferramentas_encontradas: conexao.ferramentas.map((f) => f.titulo) };
          await conexao.fechar();
        } else {
          const texto = await baixarHabilidade(salva.url);
          teste = { caracteres_lidos: texto.length };
        }
      } catch (erro) {
        teste = { aviso: `Salva, mas o teste falhou: ${erro instanceof Error ? erro.message : String(erro)}` };
      }
      res.status(201).json({ integracao: ocultarToken(salva), teste });
      return;
    }

    if (req.method === "DELETE") {
      const id = typeof req.query.id === "string" ? req.query.id : "";
      if (!id) return void res.status(400).json({ erro: "Informe ?id=<integração>" });
      const removida = await removerIntegracao(id);
      res.status(removida ? 200 : 404).json({ removida });
      return;
    }

    res.setHeader("Allow", "GET, POST, DELETE");
    res.status(405).json({ erro: "Método não permitido" });
  } catch (erro) {
    res.status(400).json({ erro: erro instanceof Error ? erro.message : String(erro) });
  }
}

/** Nunca devolve o token ao navegador. */
function ocultarToken<T extends { cabecalhos?: Record<string, string> }>(i: T) {
  const { cabecalhos: _ignorado, ...resto } = i;
  return { ...resto, autenticada: Boolean(_ignorado && Object.keys(_ignorado).length) };
}
