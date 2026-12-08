import { pesquisarDuckDuckGo, pesquisarWikipedia } from "./busca.js";
import { comCache, TTL_BUSCA_MS } from "./cache.js";

export interface ImagemReferencia {
  titulo: string;
  imagem: string;
  pagina: string;
  licenca: string;
  fonte: "Openverse" | "Wikimedia Commons";
}

export interface ResultadoDiagnostico {
  fonte: string;
  ok: boolean;
  ms: number;
  resultados: number;
  erro?: string;
}

const TIMEOUT_MS = 10_000;
const CABECALHOS = { "user-agent": "bender-3d-mcp/1.0 (busca de referências)", accept: "application/json" };

async function obterJson(url: string): Promise<unknown> {
  const resposta = await fetch(url, { headers: CABECALHOS, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!resposta.ok) throw new Error(`HTTP ${resposta.status}`);
  return resposta.json();
}

/** Licença legível a partir do código da Openverse (cc0, pdm, by, by-sa...). */
function licencaOpenverse(codigo: string | undefined): string {
  if (!codigo) return "licença a verificar";
  if (codigo === "cc0") return "CC0";
  if (codigo === "pdm") return "Domínio público";
  return `CC ${codigo.toUpperCase()}`;
}

interface OpenverseImagem {
  title?: string;
  url?: string;
  foreign_landing_url?: string;
  license?: string;
}

/** Openverse: imagens com licença aberta (Creative Commons), API pública sem chave. */
export async function pesquisarOpenverse(consulta: string, quantidade: number): Promise<ImagemReferencia[]> {
  const params = new URLSearchParams({
    q: consulta,
    page_size: String(quantidade),
    license_type: "commercial,modification",
  });
  const dados = (await obterJson(`https://api.openverse.org/v1/images/?${params}`)) as { results?: OpenverseImagem[] };
  return (dados.results ?? [])
    .filter((r) => r.url && r.foreign_landing_url)
    .slice(0, quantidade)
    .map((r) => ({
      titulo: r.title ?? consulta,
      imagem: r.url as string,
      pagina: r.foreign_landing_url as string,
      licenca: licencaOpenverse(r.license),
      fonte: "Openverse" as const,
    }));
}

interface CommonsPagina {
  title?: string;
  imageinfo?: { url?: string; thumburl?: string; descriptionurl?: string; extmetadata?: Record<string, { value?: string }> }[];
}

/** Wikimedia Commons: arquivos de domínio público e Creative Commons, com a licença de cada um. */
export async function pesquisarCommons(consulta: string, quantidade: number): Promise<ImagemReferencia[]> {
  const params = new URLSearchParams({
    action: "query",
    generator: "search",
    gsrsearch: consulta,
    gsrnamespace: "6",
    gsrlimit: String(quantidade),
    prop: "imageinfo",
    iiprop: "url|extmetadata",
    iiurlwidth: "1024",
    format: "json",
    origin: "*",
  });
  const dados = (await obterJson(`https://commons.wikimedia.org/w/api.php?${params}`)) as {
    query?: { pages?: Record<string, CommonsPagina> };
  };
  const paginas = Object.values(dados.query?.pages ?? {});
  return paginas
    .map((p): ImagemReferencia | null => {
      const info = p.imageinfo?.[0];
      const imagem = info?.thumburl ?? info?.url;
      if (!imagem || !info?.descriptionurl) return null;
      return {
        titulo: (p.title ?? consulta).replace(/^File:/, ""),
        imagem,
        pagina: info.descriptionurl,
        licenca: info.extmetadata?.LicenseShortName?.value ?? "licença a verificar",
        fonte: "Wikimedia Commons",
      };
    })
    .filter((x): x is ImagemReferencia => x !== null)
    .slice(0, quantidade);
}

/** Busca imagens de referência: Openverse primeiro, Wikimedia Commons se a primeira falhar ou vier vazia. */
export async function buscarImagens(consulta: string, quantidade: number): Promise<ImagemReferencia[]> {
  return comCache(`img:${quantidade}:${consulta.trim().toLowerCase()}`, TTL_BUSCA_MS, async () => {
    const fontes: [string, () => Promise<ImagemReferencia[]>][] = [
      ["Openverse", () => pesquisarOpenverse(consulta, quantidade)],
      ["Wikimedia Commons", () => pesquisarCommons(consulta, quantidade)],
    ];
    const erros: string[] = [];
    for (const [nome, buscar] of fontes) {
      try {
        const imagens = await buscar();
        if (imagens.length > 0) return imagens;
        erros.push(`${nome}: sem resultados`);
      } catch (erro) {
        erros.push(`${nome}: ${(erro as Error).message}`);
      }
    }
    throw new Error(`Busca de imagens indisponível (${erros.join("; ")})`);
  });
}

/**
 * Testa cada fonte de verdade, sem cache, e informa se respondeu, quantos resultados trouxe,
 * quanto tempo levou e o erro exato. Use para saber qual fonte está fora antes de depender dela.
 */
export async function diagnosticarFontes(consulta = "cadeira de madeira"): Promise<ResultadoDiagnostico[]> {
  const testes: [string, () => Promise<number>][] = [
    ["DuckDuckGo (texto)", async () => (await pesquisarDuckDuckGo(consulta, 3)).length],
    ["Wikipédia pt (texto)", async () => (await pesquisarWikipedia(consulta, 3, "pt")).length],
    ["Wikipedia en (texto)", async () => (await pesquisarWikipedia(consulta, 3, "en")).length],
    ["Openverse (imagens)", async () => (await pesquisarOpenverse(consulta, 3)).length],
    ["Wikimedia Commons (imagens)", async () => (await pesquisarCommons(consulta, 3)).length],
  ];
  return Promise.all(
    testes.map(async ([fonte, teste]): Promise<ResultadoDiagnostico> => {
      const inicio = Date.now();
      try {
        const resultados = await teste();
        return {
          fonte,
          ok: resultados > 0,
          ms: Date.now() - inicio,
          resultados,
          ...(resultados === 0 ? { erro: "respondeu sem resultados" } : {}),
        };
      } catch (erro) {
        return { fonte, ok: false, ms: Date.now() - inicio, resultados: 0, erro: (erro as Error).message };
      }
    }),
  );
}
