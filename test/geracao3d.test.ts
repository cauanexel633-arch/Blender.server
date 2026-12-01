import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { escolherMotor, outroMotor } from "../src/geracao3d/selecao.js";
import { criarPrevisaoImagem, consultarPrevisao, linkModelo } from "../src/geracao3d/replicate.js";
import { interpretarSse } from "../src/geracao3d/gradio.js";
import { baixarImagemReferencia, ipPrivado, verificarHostPublico } from "../src/geracao3d/imagem.js";

const json = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { "content-type": "application/json" } });

const naoResolve = async () => ["8.8.8.8"];

describe("escolha automática do motor (imagem)", () => {
  it("personagem e objeto texturizado vão para TRELLIS", () => {
    expect(escolherMotor("personagem de desenho animado com cabelo colorido").motor).toBe("trellis");
    expect(escolherMotor("boneco de pelúcia pintado").motor).toBe("trellis");
  });

  it("peça mecânica e produto vão para Hunyuan", () => {
    expect(escolherMotor("engrenagem de metal para máquina").motor).toBe("hunyuan");
    expect(escolherMotor("garrafa de produto rígida").motor).toBe("hunyuan");
  });

  it("sem sinal claro, usa TRELLIS", () => {
    expect(escolherMotor("coisa qualquer").motor).toBe("trellis");
  });

  it("pedido explícito de motor tem prioridade", () => {
    expect(escolherMotor("personagem", "hunyuan").motor).toBe("hunyuan");
    expect(outroMotor("trellis")).toBe("hunyuan");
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

  it("imagem vai para o modelo escolhido com a imagem no input", async () => {
    let corpoEnviado: any = null;
    let urlChamada = "";
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      urlChamada = url;
      corpoEnviado = JSON.parse(String(init.body));
      return json({ id: "i1", status: "starting", output: null });
    });
    await criarPrevisaoImagem("trellis", "data:image/png;base64,AAAA");
    expect(urlChamada).toBe("https://api.replicate.com/v1/predictions");
    expect(corpoEnviado.version).toMatch(/^[0-9a-f]{64}$/);
    expect(corpoEnviado.input.image).toBe("data:image/png;base64,AAAA");
    expect(corpoEnviado.input.texture_size).toBe(1024);
  });

  it("consulta o estado pelo id", async () => {
    vi.stubGlobal("fetch", async (url: string) => {
      expect(url).toBe("https://api.replicate.com/v1/predictions/abc");
      return json({ id: "abc", status: "succeeded", output: "https://x.com/m.glb" });
    });
    expect((await consultarPrevisao("abc")).status).toBe("succeeded");
  });

  it("erro do Replicate aparece na mensagem", async () => {
    vi.stubGlobal("fetch", async () => json({ detail: "modelo indisponível" }, 503));
    await expect(criarPrevisaoImagem("trellis", "data:image/png;base64,AA")).rejects.toThrow("Replicate 503: modelo indisponível");
  });

  it("sem token, falha antes de chamar a rede", async () => {
    delete process.env.REPLICATE_API_TOKEN;
    const chamada = vi.fn();
    vi.stubGlobal("fetch", chamada);
    await expect(criarPrevisaoImagem("trellis", "data:image/png;base64,AA")).rejects.toThrow("REPLICATE_API_TOKEN");
    expect(chamada).not.toHaveBeenCalled();
  });
});

describe("linkModelo", () => {
  it("prefere GLB, depois PLY e OBJ", () => {
    expect(linkModelo("https://x.com/a.glb")).toEqual({ url: "https://x.com/a.glb", formato: "glb" });
    expect(linkModelo(["https://x.com/p.ply", "https://x.com/m.glb?sig=1"])).toEqual({ url: "https://x.com/m.glb?sig=1", formato: "glb" });
    expect(linkModelo(["https://x.com/frame.png", "https://x.com/s.ply"])).toEqual({ url: "https://x.com/s.ply", formato: "ply" });
    expect(linkModelo({ modelo: { url: "https://x.com/z.obj" } })).toEqual({ url: "https://x.com/z.obj", formato: "obj" });
  });

  it("sem arquivo de modelo devolve null", () => {
    expect(linkModelo(["https://x.com/preview.png"])).toBeNull();
    expect(linkModelo(null)).toBeNull();
    expect(linkModelo("http://x.com/a.glb")).toBeNull();
  });
});

describe("download da imagem de referência", () => {
  it("IP privado e loopback são reconhecidos", () => {
    expect(ipPrivado("10.0.0.1")).toBe(true);
    expect(ipPrivado("127.0.0.1")).toBe(true);
    expect(ipPrivado("192.168.1.5")).toBe(true);
    expect(ipPrivado("169.254.169.254")).toBe(true);
    expect(ipPrivado("172.20.0.1")).toBe(true);
    expect(ipPrivado("::1")).toBe(true);
    expect(ipPrivado("8.8.8.8")).toBe(false);
  });

  it("host que resolve para rede interna é recusado", async () => {
    await expect(verificarHostPublico("interno.exemplo", async () => ["10.1.2.3"])).rejects.toThrow("endereço público");
    await expect(verificarHostPublico("http-local", async () => [])).rejects.toThrow("endereço público");
  });

  it("recusa http, IP direto interno e link inválido", async () => {
    await expect(baixarImagemReferencia("http://exemplo.com/a.png", naoResolve)).rejects.toThrow("https");
    await expect(baixarImagemReferencia("https://127.0.0.1/a.png", naoResolve)).rejects.toThrow("endereço público");
    await expect(baixarImagemReferencia("não é link", naoResolve)).rejects.toThrow("link de imagem inválido");
  });

  it("baixa PNG e devolve data URI", async () => {
    vi.stubGlobal("fetch", async () =>
      new Response(new Uint8Array([137, 80, 78, 71]), { headers: { "content-type": "image/png" } }),
    );
    const uri = await baixarImagemReferencia("https://exemplo.com/a.png", naoResolve);
    expect(uri).toBe("data:image/png;base64," + Buffer.from([137, 80, 78, 71]).toString("base64"));
    vi.unstubAllGlobals();
  });

  it("recusa formato que não é PNG nem JPEG", async () => {
    vi.stubGlobal("fetch", async () => new Response("<html>", { headers: { "content-type": "text/html" } }));
    await expect(baixarImagemReferencia("https://exemplo.com/a.html", naoResolve)).rejects.toThrow("PNG ou JPEG");
    vi.unstubAllGlobals();
  });

  it("recusa imagem acima de 8 MB", async () => {
    vi.stubGlobal("fetch", async () =>
      new Response(null, { headers: { "content-type": "image/jpeg", "content-length": String(9 * 1024 * 1024) } }),
    );
    await expect(baixarImagemReferencia("https://exemplo.com/a.jpg", naoResolve)).rejects.toThrow("8 MB");
    vi.unstubAllGlobals();
  });
});

describe("interpretar resultado SSE do Space", () => {
  const base = "https://hysts-shap-e.hf.space";
  it("sem evento final, ainda processando", () => {
    expect(interpretarSse("event: heartbeat\n\n", base)).toEqual({ estado: "processando" });
  });
  it("evento complete com arquivo com url", () => {
    const sse = 'event: complete\ndata: [{"path":"/tmp/m.ply","url":"https://hysts-shap-e.hf.space/file=/tmp/m.ply"}]\n\n';
    expect(interpretarSse(sse, base)).toEqual({ estado: "pronto", arquivo: { url: "https://hysts-shap-e.hf.space/file=/tmp/m.ply" } });
  });
  it("arquivo só com path ganha a url do Space", () => {
    const sse = 'event: complete\ndata: [{"path":"/tmp/m.glb"}]\n\n';
    expect(interpretarSse(sse, base)).toEqual({ estado: "pronto", arquivo: { url: "https://hysts-shap-e.hf.space/gradio_api/file=/tmp/m.glb" } });
  });
  it("evento error vira erro", () => {
    expect(interpretarSse("event: error\ndata: null\n\n", base).estado).toBe("erro");
  });
});
