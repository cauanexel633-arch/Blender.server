import type { VercelRequest, VercelResponse } from "@vercel/node";
import { verificarAutorizacao } from "./auth.js";
import { urlBase } from "./oauth.js";

/**
 * CORS para o front-end em outro domínio (ex.: Lovable). A autenticação é por cabeçalho Bearer,
 * não por cookie, então liberar a origem não expõe a sessão de ninguém.
 * ORIGENS_PERMITIDAS: lista separada por vírgula. Padrão: "*".
 */
export function aplicarCors(req: VercelRequest, res: VercelResponse): boolean {
  const permitidas = (process.env.ORIGENS_PERMITIDAS ?? "*").split(",").map((o) => o.trim()).filter(Boolean);
  const origem = req.headers.origin;
  const liberada = permitidas.includes("*") ? "*" : origem && permitidas.includes(origem) ? origem : "";
  if (liberada) res.setHeader("Access-Control-Allow-Origin", liberada);
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
  res.setHeader("Access-Control-Max-Age", "86400");
  if (req.method === "OPTIONS") {
    res.status(204).end();
    return false;
  }
  return true;
}

/** Exige o token (MCP_TOKEN ou OAuth). Responde 401/500 e devolve false quando falha. */
export function exigirAutenticacao(req: VercelRequest, res: VercelResponse): boolean {
  const auth = verificarAutorizacao(req.headers.authorization);
  if (auth.ok) return true;
  const metadados = `${urlBase(req.headers.host)}/.well-known/oauth-protected-resource`;
  res.setHeader("WWW-Authenticate", `Bearer resource_metadata="${metadados}"`);
  res.status(auth.status).json({ erro: auth.erro });
  return false;
}

/** Abre uma resposta de eventos (SSE) para o front-end ir mostrando o progresso e o preview. */
export function iniciarSse(res: VercelResponse): (evento: unknown) => void {
  res.status(200);
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();
  return (evento) => {
    res.write(`data: ${JSON.stringify(evento)}\n\n`);
  };
}

/** Lê o corpo JSON com limite de tamanho (o Vercel já limita a ~4,5 MB por requisição). */
export function corpoJson(req: VercelRequest): unknown {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") return JSON.parse(req.body || "{}");
  return {};
}
