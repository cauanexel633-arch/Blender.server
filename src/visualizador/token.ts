import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/**
 * Links do visualizador ao vivo: payload curto assinado com HMAC (chave derivada de MCP_TOKEN).
 * Não guarda nada no banco; o link expira sozinho.
 */

export const TIPOS_VISUALIZACAO = ["cena", "desenho", "interface", "modelo"] as const;
export type TipoVisualizacao = (typeof TIPOS_VISUALIZACAO)[number];

export const VALIDADE_VISUALIZADOR_SEG = 2 * 60 * 60;
const URL_PADRAO = "https://bender-3d-mcp.vercel.app";

const agoraSeg = () => Math.floor(Date.now() / 1000);

const chaveAssinatura = (): Buffer => {
  const base = process.env.MCP_TOKEN;
  if (!base) throw new Error("MCP_TOKEN não configurado");
  return createHmac("sha256", base).update("bender-viewer-v1").digest();
};

const assinar = (corpo: string): string =>
  createHmac("sha256", chaveAssinatura()).update(corpo).digest("base64url");

export function gerarTokenVisualizador(
  tipo: TipoVisualizacao,
  id: string,
  validadeSeg: number = VALIDADE_VISUALIZADOR_SEG,
  agora: number = agoraSeg(),
): string {
  const corpo = Buffer.from(JSON.stringify({ t: tipo, i: id, exp: agora + validadeSeg })).toString("base64url");
  return `${corpo}.${assinar(corpo)}`;
}

export interface AlvoVisualizador {
  tipo: TipoVisualizacao;
  id: string;
}

/** Devolve o alvo se a assinatura bater e o prazo não tiver vencido; senão null. */
export function verificarTokenVisualizador(token: string, agora: number = agoraSeg()): AlvoVisualizador | null {
  if (typeof token !== "string") return null;
  const partes = token.split(".");
  if (partes.length !== 2) return null;
  const [corpo, assinatura] = partes;
  const esperada = Buffer.from(assinar(corpo), "base64url");
  const recebida = Buffer.from(assinatura, "base64url");
  if (recebida.length !== esperada.length || !timingSafeEqual(recebida, esperada)) return null;
  let payload: { t?: unknown; i?: unknown; exp?: unknown };
  try {
    payload = JSON.parse(Buffer.from(corpo, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (typeof payload.exp !== "number" || payload.exp < agora) return null;
  if (!TIPOS_VISUALIZACAO.includes(payload.t as TipoVisualizacao)) return null;
  if (typeof payload.i !== "string" || payload.i.length === 0 || payload.i.length > 120) return null;
  return { tipo: payload.t as TipoVisualizacao, id: payload.i };
}

export function urlBaseVisualizador(): string {
  return (process.env.PUBLIC_URL ?? URL_PADRAO).replace(/\/$/, "");
}

/** Link completo do visualizador ao vivo para um objeto salvo. */
export function urlVisualizador(tipo: TipoVisualizacao, id: string): string {
  return `${urlBaseVisualizador()}/viewer?t=${gerarTokenVisualizador(tipo, id)}`;
}

export const versaoDe = (conteudo: string): string =>
  createHash("sha256").update(conteudo).digest("hex").slice(0, 16);
