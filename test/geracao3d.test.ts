import { afterEach, describe, expect, it, vi } from "vitest";
import { interpretarSse, enviarArquivo, chamarEspaco } from "../src/geracao3d/gradio.js";
import { baixarImagemReferencia, ipPrivado, verificarHostPublico } from "../src/geracao3d/imagem.js";

const naoResolve = async () => ["8.8.8.8"];

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("interpretar resultado SSE do Space", () => {
  const base = "https://tencent-hunyuan3d-2.hf.space";

  it("sem evento final, ainda processando", () => {
    expect(interpretarSse("event: heartbeat\n\n", base)).toEqual({ estado: "processando" });
  });

  it("prefere a última GLB entre as saídas (versão com textura)", () => {
    const sse =
      'event: complete\ndata: [{"path":"/tmp/a.glb","url":"https://x.hf.space/file=/tmp/a.glb"},"<html>",{"path":"/tmp/b.glb","url":"https://x.hf.space/file=/tmp/b.glb"},{}]\n\n';
    expect(interpretarSse(sse, base)).toEqual({ estado: "pronto", arquivo: { url: "https://x.hf.space/file=/tmp/b.glb" } });
  });

  it("arquivo só com path ganha a url do Space", () => {
    const sse = 'event: complete\ndata: [{"path":"/tmp/m.ply"}]\n\n';
    expect(interpretarSse(sse, base)).toEqual({ estado: "pronto", arquivo: { url: `${base}/gradio_api/file=/tmp/m.ply` } });
  });

  it("evento error vira erro", () => {
    expect(interpretarSse("event: error\ndata: null\n\n", base).estado).toBe("erro");
  });
});

describe("envio de arquivo e chamada ao Space", () => {
  it("sobe a imagem e devolve a referência de arquivo do Gradio", async () => {
    vi.stubGlobal("fetch", async (url: string) => {
      expect(url).toBe("https://x.hf.space/gradio_api/upload");
      return new Response(JSON.stringify(["/tmp/gradio/ref.png"]), { headers: { "content-type": "application/json" } });
    });
    const ref = await enviarArquivo("https://x.hf.space", Buffer.from([1, 2]), "image/png", "ref.png");
    expect(ref).toEqual({ path: "/tmp/gradio/ref.png", orig_name: "ref.png", mime_type: "image/png", meta: { _type: "gradio.FileData" } });
  });

  it("chamada devolve o event_id", async () => {
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      expect(url).toBe("https://x.hf.space/gradio_api/call/gen_pipe");
      expect(JSON.parse(String(init.body)).data[0]).toBe("um sapo");
      return new Response(JSON.stringify({ event_id: "e1" }), { headers: { "content-type": "application/json" } });
    });
    expect(await chamarEspaco({ base: "https://x.hf.space", funcao: "gen_pipe" }, ["um sapo"])).toBe("e1");
  });

  it("espaço que recusa a chamada vira erro com o status", async () => {
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 503, headers: { "content-type": "application/json" } }));
    await expect(chamarEspaco({ base: "https://x.hf.space", funcao: "gen_pipe" }, [])).rejects.toThrow("503");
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
    await expect(verificarHostPublico("sem-ip", async () => [])).rejects.toThrow("endereço público");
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
  });

  it("segue redirecionamento para outro https público", async () => {
    let chamadas = 0;
    vi.stubGlobal("fetch", async (u: string | URL) => {
      chamadas++;
      if (chamadas === 1) return new Response(null, { status: 302, headers: { location: "https://cdn.exemplo.com/a.png" } });
      expect(String(u)).toBe("https://cdn.exemplo.com/a.png");
      return new Response(new Uint8Array([1]), { headers: { "content-type": "image/png" } });
    });
    const uri = await baixarImagemReferencia("https://exemplo.com/a.png", naoResolve);
    expect(uri.startsWith("data:image/png;base64,")).toBe(true);
  });

  it("recusa redirecionamento para endereço interno", async () => {
    vi.stubGlobal("fetch", async () => new Response(null, { status: 302, headers: { location: "http://10.0.0.5/x.png" } }));
    await expect(baixarImagemReferencia("https://exemplo.com/a.png", naoResolve)).rejects.toThrow("https");
  });

  it("recusa formato que não é PNG nem JPEG", async () => {
    vi.stubGlobal("fetch", async () => new Response("<html>", { headers: { "content-type": "text/html" } }));
    await expect(baixarImagemReferencia("https://exemplo.com/a.html", naoResolve)).rejects.toThrow("PNG ou JPEG");
  });

  it("recusa imagem acima de 8 MB", async () => {
    vi.stubGlobal("fetch", async () =>
      new Response(null, { headers: { "content-type": "image/jpeg", "content-length": String(9 * 1024 * 1024) } }),
    );
    await expect(baixarImagemReferencia("https://exemplo.com/a.jpg", naoResolve)).rejects.toThrow("8 MB");
  });
});
