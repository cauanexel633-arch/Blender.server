/**
 * Bibliotecas online gratuitas, só para busca e link (nada é baixado nem colocado no projeto).
 * - Poly Haven: modelos 3D, texturas e HDRIs, licença CC0, sem chave.
 * - Iconify: ícones 2D em SVG, API pública sem chave. A licença depende do conjunto (prefixo).
 */

const TIMEOUT_MS = 10_000;
const CABECALHOS = { "user-agent": "bender-3d-mcp/1.0 (+https://bender-3d-mcp.vercel.app)", accept: "application/json" };

export interface ItemBiblioteca {
  fonte: "polyhaven" | "iconify";
  nome: string;
  pagina: string;
  tipo?: string;
  /** Poly Haven: lista de arquivos (GLB, texturas) para escolher. */
  arquivos_url?: string;
  /** Iconify: SVG pronto para abrir ou colocar num desenho. */
  svg_url?: string;
  licenca: string;
}

async function getJson(url: string): Promise<unknown> {
  const resposta = await fetch(url, { headers: CABECALHOS, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!resposta.ok) throw new Error(`biblioteca respondeu HTTP ${resposta.status}`);
  return resposta.json();
}

/** Tipos da Poly Haven: "models", "textures", "hdris" ou undefined para todos. */
export async function buscarPolyHaven(termo: string, tipo: "models" | "textures" | "hdris" | undefined, limite: number): Promise<ItemBiblioteca[]> {
  const params = new URLSearchParams({ q: termo });
  if (tipo) params.set("t", tipo);
  const dados = await getJson(`https://api.polyhaven.com/search?${params}`);
  const itens: ItemBiblioteca[] = [];
  const adicionar = (slug: string, info: any) => {
    itens.push({
      fonte: "polyhaven",
      nome: String(info?.name ?? slug),
      tipo: typeof info?.type === "string" ? info.type : tipo,
      pagina: `https://polyhaven.com/a/${slug}`,
      arquivos_url: `https://api.polyhaven.com/files/${slug}`,
      licenca: "CC0 (sem atribuição obrigatória)",
    });
  };
  if (Array.isArray(dados)) {
    for (const item of dados) if (item && typeof item.slug === "string") adicionar(item.slug, item);
  } else if (dados && typeof dados === "object") {
    for (const [slug, info] of Object.entries(dados as Record<string, unknown>)) adicionar(slug, info);
  }
  return itens.slice(0, limite);
}

export async function buscarIcones(termo: string, limite: number, prefixo?: string): Promise<ItemBiblioteca[]> {
  const params = new URLSearchParams({ query: termo, limit: String(Math.max(32, limite)) });
  if (prefixo) params.set("prefix", prefixo);
  const dados = (await getJson(`https://api.iconify.design/search?${params}`)) as { icons?: unknown; collections?: Record<string, any> };
  const nomes = Array.isArray(dados.icons) ? (dados.icons as unknown[]).filter((n): n is string => typeof n === "string") : [];
  return nomes.slice(0, limite).map((completo) => {
    const [prefix, ...resto] = completo.split(":");
    const nome = resto.join(":");
    const licenca = dados.collections?.[prefix]?.license?.title ?? dados.collections?.[prefix]?.license?.spdx;
    return {
      fonte: "iconify" as const,
      nome: completo,
      pagina: `https://icon-sets.iconify.design/${prefix}/?icon-filter=${encodeURIComponent(nome)}`,
      svg_url: `https://api.iconify.design/${prefix}/${nome}.svg`,
      licenca: typeof licenca === "string" ? `${licenca} (conjunto ${prefix})` : `verificar a licença do conjunto ${prefix}`,
    };
  });
}
