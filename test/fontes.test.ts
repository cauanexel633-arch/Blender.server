import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { limparCache } from "../src/web/cache.js";
import { buscarImagens, diagnosticarFontes, pesquisarCommons, pesquisarOpenverse } from "../src/web/fontes.js";

const OPENVERSE = {
  results: [
    { title: "Cadeira antiga", url: "https://img.exemplo/a.jpg", foreign_landing_url: "https://exemplo/a", license: "cc0" },
    { title: "Sem página", url: "https://img.exemplo/b.jpg", license: "by" },
    { title: "Com licença BY-SA", url: "https://img.exemplo/c.png", foreign_landing_url: "https://exemplo/c", license: "by-sa" },
  ],
};

const COMMONS = {
  query: {
    pages: {
      "1": {
        title: "File:Cadeira de madeira.jpg",
        imageinfo: [
          {
            url: "https://upload.wikimedia.org/original.jpg",
            thumburl: "https://upload.wikimedia.org/thumb.jpg",
            descriptionurl: "https://commons.wikimedia.org/wiki/File:Cadeira_de_madeira.jpg",
            extmetadata: { LicenseShortName: { value: "CC BY-SA 4.0" } },
          },
        ],
      },
    },
  },
};

beforeEach(() => limparCache());
afterEach(() => vi.unstubAllGlobals());

describe("imagens de referência com licença", () => {
  it("Openverse: filtra itens sem página e traduz a licença", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(OPENVERSE), { status: 200 })));
    const r = await pesquisarOpenverse("cadeira", 5);
    expect(r).toEqual([
      { titulo: "Cadeira antiga", imagem: "https://img.exemplo/a.jpg", pagina: "https://exemplo/a", licenca: "CC0", fonte: "Openverse" },
      { titulo: "Com licença BY-SA", imagem: "https://img.exemplo/c.png", pagina: "https://exemplo/c", licenca: "CC BY-SA", fonte: "Openverse" },
    ]);
  });

  it("Commons: usa a miniatura e a licença do próprio arquivo", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(COMMONS), { status: 200 })));
    const r = await pesquisarCommons("cadeira", 3);
    expect(r).toEqual([
      {
        titulo: "Cadeira de madeira.jpg",
        imagem: "https://upload.wikimedia.org/thumb.jpg",
        pagina: "https://commons.wikimedia.org/wiki/File:Cadeira_de_madeira.jpg",
        licenca: "CC BY-SA 4.0",
        fonte: "Wikimedia Commons",
      },
    ]);
  });

  it("usa o Commons quando a Openverse falha", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string | URL) =>
        String(url).includes("openverse")
          ? new Response("x", { status: 500 })
          : new Response(JSON.stringify(COMMONS), { status: 200 }),
      ),
    );
    const r = await buscarImagens("cadeira", 3);
    expect(r[0].fonte).toBe("Wikimedia Commons");
  });

  it("falha com mensagem clara quando as duas fontes de imagem falham", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("x", { status: 500 })));
    await expect(buscarImagens("cadeira", 3)).rejects.toThrow(/indisponível/);
  });
});

describe("diagnóstico das fontes", () => {
  it("informa ok e erro de cada fonte, sem usar o cache", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string | URL) => {
        const u = String(url);
        if (u.includes("duckduckgo")) return new Response("bloqueado", { status: 202 });
        if (u.includes("openverse")) return new Response(JSON.stringify(OPENVERSE), { status: 200 });
        if (u.includes("commons")) return new Response(JSON.stringify(COMMONS), { status: 200 });
        return new Response(JSON.stringify({ query: { search: [{ title: "X", snippet: "y" }] } }), { status: 200 });
      }),
    );
    const r = await diagnosticarFontes("cadeira");
    const porFonte = Object.fromEntries(r.map((x) => [x.fonte, x]));
    expect(porFonte["DuckDuckGo (texto)"].ok).toBe(false);
    expect(porFonte["DuckDuckGo (texto)"].erro).toBe("respondeu sem resultados");
    expect(porFonte["Openverse (imagens)"].ok).toBe(true);
    expect(porFonte["Wikimedia Commons (imagens)"].resultados).toBe(1);
    expect(r.every((x) => typeof x.ms === "number")).toBe(true);
  });
});
