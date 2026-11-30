import { randomUUID } from "node:crypto";
import { obterBucket } from "./firebase.js";

export const VALIDADE_LINK_SEG = 60 * 60;
export const LIMITE_ARQUIVO_BYTES = 40_000_000;

export interface LinkExportacao {
  url: string;
  expira_em: string;
}

/** Publica em bucket privado do Firebase Storage e devolve URL assinada por uma hora. */
export async function publicarExportacao(nome: string, dados: Buffer, mime: string): Promise<LinkExportacao | null> {
  const bucket = obterBucket();
  if (!bucket) return null;
  const caminho = `exportacoes/${randomUUID()}/${nome}`;
  const arquivo = bucket.file(caminho);
  await arquivo.save(dados, {
    resumable: false,
    metadata: {
      contentType: mime,
      cacheControl: "private, max-age=0, no-transform",
    },
  });
  const expira = Date.now() + VALIDADE_LINK_SEG * 1000;
  const [url] = await arquivo.getSignedUrl({ action: "read", expires: expira, version: "v4" });
  return { url, expira_em: new Date(expira).toISOString() };
}
