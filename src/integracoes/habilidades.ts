import { validarUrlPublica } from "../web/busca.js";
import { withTimeout } from "./mcp.js";

const MAX_BYTES = 40_000;
const cache = new Map<string, { em: number; texto: string }>();
const CACHE_MS = 10 * 60_000;

/**
 * Converte um link de repositório do GitHub no endereço "raw" do arquivo de habilidade.
 * Procura SKILL.md e depois README.md na raiz (ou dentro da pasta indicada no link).
 */
export function candidatosHabilidade(entrada: string): string[] {
  const url = new URL(entrada);
  if (url.hostname !== "github.com") return [entrada];
  const partes = url.pathname.split("/").filter(Boolean);
  if (partes.length < 2) throw new Error("Link do GitHub incompleto: use https://github.com/dono/repositorio");
  const [dono, repo, ...resto] = partes;
  let branch = "main";
  let caminho: string[] = [];
  if (resto[0] === "tree" || resto[0] === "blob") {
    branch = resto[1] ?? "main";
    caminho = resto.slice(2);
  }
  const base = `https://raw.githubusercontent.com/${dono}/${repo}/${branch}`;
  const dentro = caminho.join("/");
  const pastas = dentro ? [dentro] : [];
  const arquivos = resto[0] === "blob" ? [""] : ["SKILL.md", "README.md"];
  const saida: string[] = [];
  for (const arq of arquivos) {
    saida.push([base, ...pastas, arq].filter(Boolean).join("/"));
  }
  return saida;
}

/** Baixa o texto de uma habilidade (link direto para .md/.txt ou repositório do GitHub). */
export async function baixarHabilidade(url: string): Promise<string> {
  const cacheado = cache.get(url);
  if (cacheado && Date.now() - cacheado.em < CACHE_MS) return cacheado.texto;

  let ultimoErro = "";
  for (const candidato of candidatosHabilidade(url)) {
    await validarUrlPublica(candidato);
    const resposta = await withTimeout(fetch(candidato, { signal: AbortSignal.timeout(15_000) }), 16_000, "baixar habilidade");
    if (!resposta.ok) {
      ultimoErro = `HTTP ${resposta.status} em ${candidato}`;
      continue;
    }
    const texto = (await resposta.text()).slice(0, MAX_BYTES);
    cache.set(url, { em: Date.now(), texto });
    return texto;
  }
  throw new Error(`Não encontrei a habilidade em ${url} (${ultimoErro || "sem SKILL.md nem README.md"})`);
}
