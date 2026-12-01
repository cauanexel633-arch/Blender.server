/**
 * Baixa a imagem de referência enviada pela IA e a prepara para o modelo de imagem para 3D.
 * Proteções: só https, sem redirecionamento (evita sair para outro endereço), sem endereço
 * de rede interna, só PNG ou JPEG e com limite de tamanho.
 */
import dns from "node:dns/promises";
import net from "node:net";

export const LIMITE_IMAGEM_BYTES = 8 * 1024 * 1024;
const TIMEOUT_MS = 15_000;
const TIPOS_ACEITOS = new Set(["image/png", "image/jpeg"]);

/** true para endereços de rede interna, loopback, link-local e multicast. */
export function ipPrivado(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224
    );
  }
  if (net.isIPv6(ip)) {
    const minusculo = ip.toLowerCase();
    return minusculo === "::1" || minusculo === "::" || minusculo.startsWith("fc") || minusculo.startsWith("fd") || minusculo.startsWith("fe80");
  }
  return true;
}

export type BuscarIps = (host: string) => Promise<string[]>;

const buscarIpsPadrao: BuscarIps = async (host) => (await dns.lookup(host, { all: true })).map((r) => r.address);

/** Recusa o host se ele for, ou resolver para, um endereço interno. */
export async function verificarHostPublico(host: string, buscar: BuscarIps = buscarIpsPadrao): Promise<void> {
  const semColchetes = host.replace(/^\[|\]$/g, "");
  if (net.isIP(semColchetes)) {
    if (ipPrivado(semColchetes)) throw new Error("a imagem precisa estar em um endereço público");
    return;
  }
  const ips = await buscar(host);
  if (ips.length === 0 || ips.some(ipPrivado)) throw new Error("a imagem precisa estar em um endereço público");
}

/** Baixa a imagem e devolve data URI (base64), no formato que o modelo de imagem aceita. */
export async function baixarImagemReferencia(urlTexto: string, buscar?: BuscarIps): Promise<string> {
  let url: URL;
  try {
    url = new URL(urlTexto);
  } catch {
    throw new Error("link de imagem inválido");
  }
  if (url.protocol !== "https:") throw new Error("o link da imagem precisa ser https");
  await verificarHostPublico(url.hostname, buscar);

  const resposta = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!resposta.ok) throw new Error(`Não foi possível baixar a imagem (${resposta.status})`);

  const tipo = (resposta.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (!TIPOS_ACEITOS.has(tipo)) throw new Error(`formato de imagem não aceito (${tipo || "desconhecido"}): use PNG ou JPEG`);

  const declarado = Number(resposta.headers.get("content-length") ?? 0);
  if (declarado > LIMITE_IMAGEM_BYTES) throw new Error("imagem grande demais (limite de 8 MB)");
  const dados = Buffer.from(await resposta.arrayBuffer());
  if (dados.length > LIMITE_IMAGEM_BYTES) throw new Error("imagem grande demais (limite de 8 MB)");

  return `data:${tipo};base64,${dados.toString("base64")}`;
}
