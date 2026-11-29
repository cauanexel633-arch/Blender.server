import type { VercelRequest, VercelResponse } from "@vercel/node";
import { aplicarCors, exigirAutenticacao } from "../src/http.js";
import { exportarConversa, FORMATOS, type Formato } from "../src/chat/exportar.js";
import { apagarConversa, listarConversas, obterConversaCompleta } from "../src/chat/conversas.js";

/**
 * GET  /api/conversas                       → lista (mais recentes primeiro)
 * GET  /api/conversas?id=X                  → conversa com mensagens (JSON)
 * GET  /api/conversas?id=X&formato=markdown → exporta: markdown | txt | json | html (baixa o arquivo)
 * DELETE /api/conversas?id=X                → apaga a conversa e as mensagens
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!aplicarCors(req, res)) return;
  if (!exigirAutenticacao(req, res)) return;

  try {
    const id = typeof req.query.id === "string" ? req.query.id : undefined;

    if (req.method === "GET" && !id) {
      res.status(200).json({ conversas: await listarConversas(Number(req.query.limite) || 50) });
      return;
    }

    if (!id) {
      res.status(400).json({ erro: "Informe ?id=<conversa>" });
      return;
    }

    if (req.method === "GET") {
      const conversa = await obterConversaCompleta(id);
      if (!conversa) return void res.status(404).json({ erro: "Conversa não encontrada" });

      const formato = typeof req.query.formato === "string" ? req.query.formato : undefined;
      if (!formato) {
        res.status(200).json(conversa);
        return;
      }
      const escolhido = (formato === "md" ? "markdown" : formato) as Formato;
      if (!FORMATOS.includes(escolhido)) {
        res.status(400).json({ erro: `Formato inválido. Use: ${FORMATOS.join(", ")}` });
        return;
      }
      const arquivo = exportarConversa(conversa, escolhido);
      const nome = conversa.titulo.replace(/[^\p{L}\p{N}]+/gu, "-").slice(0, 60) || "conversa";
      res.setHeader("Content-Type", arquivo.mime);
      res.setHeader("Content-Disposition", `attachment; filename="${nome}.${arquivo.extensao}"`);
      res.status(200).send(arquivo.conteudo);
      return;
    }

    if (req.method === "DELETE") {
      const apagou = await apagarConversa(id);
      res.status(apagou ? 200 : 404).json({ apagada: apagou });
      return;
    }

    res.setHeader("Allow", "GET, DELETE");
    res.status(405).json({ erro: "Método não permitido" });
  } catch (erro) {
    res.status(500).json({ erro: erro instanceof Error ? erro.message : String(erro) });
  }
}
