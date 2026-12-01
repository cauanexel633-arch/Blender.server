import { afterEach, describe, expect, it, vi } from "vitest";
import { baixarImagemReferencia, ipPrivado, verificarHostPublico } from "../src/geracao3d/imagem.js";

const naoResolve = async () => ["8.8.8.8"];

afterEach(() => {
  vi.unstubAllGlobals();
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
