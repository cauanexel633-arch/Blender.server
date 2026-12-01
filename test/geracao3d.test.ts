import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { escolherMotor, outroMotor } from "../src/geracao3d/selecao.js";
import { criarPrevisao, consultarPrevisao, linkGlb } from "../src/geracao3d/replicate.js";

const json = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { "content-type": "application/json" } });

describe("escolha automática do motor", () => {
  it("personagem e objeto texturizado vão para TRELLIS", () => {
    expect(escolherMotor("personagem de desenho animado com cabelo colorido").motor).toBe("trellis");
    expect(escolherMotor("boneco de pelúcia pintado").motor).toBe("trellis");
  });

  it("peça mecânica e produto vão para Hunyuan", () => {
    expect(escolherMotor("engrenagem de metal para máquina").motor).toBe("hunyuan");
    expect(escolherMotor("garrafa de produto rígida").motor).toBe("hunyuan");
  });

  it("sem sinal claro, usa TRELLIS", () => {
    const e = escolherMotor("coisa qualquer");
    expect(e.motor).toBe("trellis");
    expect(e.motivo).toContain("padrão");
  });

  it("pedido explícito de motor tem prioridade sobre a regra", () => {
    expect(escolherMotor("personagem", "hunyuan").motor).toBe("hunyuan");
    expect(escolherMotor("engrenagem", "trellis").motor).toBe("trellis");
  });

  it("outroMotor alterna entre os dois", () => {
    expect(outroMotor("trellis")).toBe("hunyuan");
    expect(outroMotor("hunyuan")).toBe("trellis");
  });
});

describe("cliente Replicate", () => {
  beforeEach(() => {
    process.env.REPLICATE_API_TOKEN = "token-de-teste";
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.REPLICATE_API_TOKEN;
  });

  it("cria a geração no modelo certo com o token no cabeçalho", async () => {
    let pedido: { url: string; init: RequestInit } | null = null;
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      pedido = { url, init };
      return json({ id: "abc", status: "starting", output: null });
    });
    const previsao = await criarPrevisao("trellis", "https://exemplo.com/a.png");
    expect(previsao.id).toBe("abc");
    expect(pedido!.url).toBe("https://api.replicate.com/v1/models/firtoz/trellis/predictions");
    expect((pedido!.init.headers as Record<string, string>).Authorization).toBe("Bearer token-de-teste");
    const corpo = JSON.parse(String(pedido!.init.body));
    expect(corpo.input.image).toBe("https://exemplo.com/a.png");
    expect(corpo.input.texture_size).toBe(1024);
  });

  it("consulta o estado pelo id", async () => {
    vi.stubGlobal("fetch", async (url: string) => {
      expect(url).toBe("https://api.replicate.com/v1/predictions/abc");
      return json({ id: "abc", status: "succeeded", output: "https://x.com/m.glb" });
    });
    const previsao = await consultarPrevisao("abc");
    expect(previsao.status).toBe("succeeded");
  });

  it("erro do Replicate aparece na mensagem", async () => {
    vi.stubGlobal("fetch", async () => json({ detail: "modelo indisponível" }, 503));
    await expect(criarPrevisao("hunyuan", "https://exemplo.com/a.png")).rejects.toThrow("Replicate 503: modelo indisponível");
  });

  it("sem token, falha antes de chamar a rede", async () => {
    delete process.env.REPLICATE_API_TOKEN;
    const chamada = vi.fn();
    vi.stubGlobal("fetch", chamada);
    await expect(criarPrevisao("trellis", "https://exemplo.com/a.png")).rejects.toThrow("REPLICATE_API_TOKEN");
    expect(chamada).not.toHaveBeenCalled();
  });
});

describe("linkGlb", () => {
  it("acha o .glb em texto, lista ou objeto", () => {
    expect(linkGlb("https://x.com/a.glb")).toBe("https://x.com/a.glb");
    expect(linkGlb(["https://x.com/preview.png", "https://x.com/m.glb?sig=1"])).toBe("https://x.com/m.glb?sig=1");
    expect(linkGlb({ model: { url: "https://x.com/z.glb" } })).toBe("https://x.com/z.glb");
  });

  it("sem GLB devolve null", () => {
    expect(linkGlb(["https://x.com/preview.png"])).toBeNull();
    expect(linkGlb(null)).toBeNull();
    expect(linkGlb("http://x.com/a.glb")).toBeNull();
  });
});
