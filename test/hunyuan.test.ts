import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { baixarGlbHunyuan, consultarJobHunyuan, criarJobHunyuan } from "../src/geracao3d/hunyuan.js";

const ID = "0123456789abcdef0123456789abcdef";
const PNG = "data:image/png;base64,iVBORw0KGgo=";
const json = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { "content-type": "application/json" } });

describe("cliente do worker Hunyuan", () => {
  beforeEach(() => {
    process.env.HUNYUAN_WORKER_URL = "https://worker.exemplo.com/";
    process.env.HUNYUAN_WORKER_TOKEN = "token-de-teste";
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.HUNYUAN_WORKER_URL;
    delete process.env.HUNYUAN_WORKER_TOKEN;
  });

  it("sem configuração, falha antes de chamar a rede", async () => {
    delete process.env.HUNYUAN_WORKER_URL;
    const chamada = vi.fn();
    vi.stubGlobal("fetch", chamada);
    await expect(criarJobHunyuan(PNG)).rejects.toThrow("HUNYUAN_WORKER_URL");
    expect(chamada).not.toHaveBeenCalled();
  });

  it("URL sem https é recusada", async () => {
    process.env.HUNYUAN_WORKER_URL = "http://worker.exemplo.com";
    await expect(criarJobHunyuan(PNG)).rejects.toThrow("https");
  });

  it("criar envia a imagem em base64 com o token e devolve o id", async () => {
    let chamada: { url: string; init: RequestInit } | null = null;
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      chamada = { url, init };
      return json({ id: ID }, 202);
    });
    expect(await criarJobHunyuan(PNG)).toBe(ID);
    expect(chamada!.url).toBe("https://worker.exemplo.com/jobs");
    const cabecalhos = chamada!.init.headers as Record<string, string>;
    expect(cabecalhos["X-Worker-Token"]).toBe("token-de-teste");
    const corpo = JSON.parse(String(chamada!.init.body));
    expect(corpo.image_base64).toBe("iVBORw0KGgo=");
    expect(corpo.texture).toBe(true);
  });

  it("data URI que não é PNG nem JPEG é recusada", async () => {
    await expect(criarJobHunyuan("data:text/html;base64,AAAA")).rejects.toThrow("imagem inválida");
  });

  it("consulta devolve o status e o erro", async () => {
    vi.stubGlobal("fetch", async (url: string) => {
      expect(url).toBe(`https://worker.exemplo.com/jobs/${ID}`);
      return json({ status: "failed", erro: "sem memória" });
    });
    expect(await consultarJobHunyuan(ID)).toEqual({ status: "failed", erro: "sem memória" });
  });

  it("id fora do formato não vai para a URL", async () => {
    const chamada = vi.fn();
    vi.stubGlobal("fetch", chamada);
    await expect(consultarJobHunyuan("../../admin")).rejects.toThrow("id de geração inválido");
    expect(chamada).not.toHaveBeenCalled();
  });

  it("baixa o GLB e respeita o limite de tamanho", async () => {
    vi.stubGlobal("fetch", async () => new Response(new Uint8Array([103, 108, 84, 70]), { headers: { "content-length": "4" } }));
    const dados = await baixarGlbHunyuan(ID, 1000);
    expect(dados.length).toBe(4);

    vi.stubGlobal("fetch", async () => new Response(null, { headers: { "content-length": "5000" } }));
    await expect(baixarGlbHunyuan(ID, 1000)).rejects.toThrow("grande demais");
  });
});
