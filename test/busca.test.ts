import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pesquisarWeb } from "../src/web/busca.js";
import { limparCache } from "../src/web/cache.js";

const HTML_DDG = `
<div class="result"><h2><a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexemplo.com%2Fcadeira&amp;rut=abc">Cadeira de <b>madeira</b></a></h2>
<a class="result__snippet" href="x">Medidas &amp; dicas para <b>cadeira</b>.</a></div>
<div class="result"><h2><a class="result__a" href="https://outro.com/pagina">Outro site</a></h2>
<a class="result__snippet" href="y">Trecho dois.</a></div>`;

beforeEach(() => limparCache());
afterEach(() => vi.unstubAllGlobals());

describe("pesquisa web gratuita", () => {
  it("cai para a Wikipédia em inglês quando DuckDuckGo e pt falham", async () => {
    const wikiEn = { query: { search: [{ title: "Chair", snippet: "A <b>chair</b> is furniture." }] } };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string | URL) => {
        if (String(url).includes("duckduckgo") || String(url).includes("pt.wikipedia")) return new Response("x", { status: 503 });
        return new Response(JSON.stringify(wikiEn), { status: 200 });
      }),
    );
    const r = await pesquisarWeb("chair", 2);
    expect(r).toEqual([{ titulo: "Chair", url: "https://en.wikipedia.org/wiki/Chair", trecho: "A chair is furniture." }]);
  });

  it("guarda o resultado em cache e não repete a chamada na mesma busca", async () => {
    const espiao = vi.fn(async () => new Response(HTML_DDG, { status: 200 }));
    vi.stubGlobal("fetch", espiao);
    await pesquisarWeb("cadeira", 5);
    await pesquisarWeb("cadeira", 5);
    expect(espiao).toHaveBeenCalledTimes(1);
  });

  it("lê os resultados do DuckDuckGo, decodifica o redirecionamento e limpa o HTML", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(HTML_DDG, { status: 200 })));
    const r = await pesquisarWeb("cadeira", 5);
    expect(r).toEqual([
      { titulo: "Cadeira de madeira", url: "https://exemplo.com/cadeira", trecho: "Medidas & dicas para cadeira." },
      { titulo: "Outro site", url: "https://outro.com/pagina", trecho: "Trecho dois." },
    ]);
  });

  it("usa a Wikipédia quando o DuckDuckGo falha", async () => {
    const wiki = { query: { search: [{ title: "Cadeira", snippet: "A <span>cadeira</span> é um móvel." }] } };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string | URL) => {
        if (String(url).includes("duckduckgo")) return new Response("bloqueado", { status: 202 });
        return new Response(JSON.stringify(wiki), { status: 200 });
      }),
    );
    const r = await pesquisarWeb("cadeira", 3);
    expect(r).toEqual([{ titulo: "Cadeira", url: "https://pt.wikipedia.org/wiki/Cadeira", trecho: "A cadeira é um móvel." }]);
  });

  it("falha com mensagem clara quando as duas fontes falham", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("erro", { status: 500 })));
    await expect(pesquisarWeb("cadeira", 3)).rejects.toThrow(/indisponível/);
  });
});
