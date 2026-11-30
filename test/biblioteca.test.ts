import { afterEach, describe, expect, it, vi } from "vitest";
import { buscarIcones, buscarPolyHaven } from "../src/biblioteca/buscar.js";
import { todasFerramentas } from "../src/ferramentas/index.js";

const json = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { "content-type": "application/json" } });

afterEach(() => vi.unstubAllGlobals());

describe("Poly Haven", () => {
  it("monta a busca com o tipo e mapeia objeto keyed por slug", async () => {
    let url = "";
    vi.stubGlobal("fetch", async (u: string) => {
      url = u;
      return json({ wooden_chair: { name: "Wooden Chair", type: "models" } });
    });
    const itens = await buscarPolyHaven("chair", "models", 5);
    expect(url).toBe("https://api.polyhaven.com/search?q=chair&t=models");
    expect(itens[0]).toMatchObject({
      fonte: "polyhaven",
      nome: "Wooden Chair",
      pagina: "https://polyhaven.com/a/wooden_chair",
      arquivos_url: "https://api.polyhaven.com/files/wooden_chair",
    });
    expect(itens[0].licenca).toContain("CC0");
  });

  it("aceita lista de resultados e respeita o limite", async () => {
    vi.stubGlobal("fetch", async () => json([{ slug: "a" }, { slug: "b" }, { slug: "c" }]));
    const itens = await buscarPolyHaven("x", undefined, 2);
    expect(itens.map((i) => i.nome)).toEqual(["a", "b"]);
  });

  it("erro HTTP vira exceção clara", async () => {
    vi.stubGlobal("fetch", async () => new Response("", { status: 503 }));
    await expect(buscarPolyHaven("x", undefined, 3)).rejects.toThrow(/HTTP 503/);
  });
});

describe("Iconify", () => {
  it("separa prefixo e nome e monta o SVG e a licença do conjunto", async () => {
    vi.stubGlobal("fetch", async () =>
      json({ icons: ["mdi:home", "lucide:house"], collections: { mdi: { license: { title: "Apache 2.0" } } } }),
    );
    const itens = await buscarIcones("home", 10);
    expect(itens[0]).toMatchObject({ fonte: "iconify", nome: "mdi:home", svg_url: "https://api.iconify.design/mdi/home.svg" });
    expect(itens[0].licenca).toBe("Apache 2.0 (conjunto mdi)");
    expect(itens[1].licenca).toContain("verificar a licença");
  });
});

describe("ferramenta buscar_biblioteca", () => {
  it("está registrada, é somente leitura e devolve resultados", async () => {
    const f = todasFerramentas.find((t) => t.nome === "buscar_biblioteca");
    expect(f?.somenteLeitura).toBe(true);
    vi.stubGlobal("fetch", async () => json([{ slug: "rock" }]));
    const [c] = await f!.executar({ tipo: "textura", termo: "rock", limite: 10 });
    const dados = JSON.parse((c as { text: string }).text);
    expect(dados.total).toBe(1);
    expect(dados.resultados[0].pagina).toBe("https://polyhaven.com/a/rock");
  });
});
