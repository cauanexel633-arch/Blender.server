import { afterEach, describe, expect, it, vi } from "vitest";
import { compararModelosNvidia } from "../src/agentes/comparar.js";

const resposta = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });
const texto = (content: string) => resposta({ choices: [{ message: { content } }] });
const ferramenta = (nome: string, args: object) =>
  resposta({
    choices: [{ message: { content: null, tool_calls: [{ id: "c1", type: "function", function: { name: nome, arguments: JSON.stringify(args) } }] } }],
  });

afterEach(() => vi.unstubAllGlobals());

describe("comparação de modelos da NVIDIA", () => {
  it("modelo que passa nas três provas fica aprovado", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn()
        .mockResolvedValueOnce(texto('{"ok": true}'))
        .mockResolvedValueOnce(ferramenta("ping", { valor: "teste" }))
        .mockResolvedValueOnce(texto("O retorno da ferramenta foi pong.")),
    );
    const [r] = await compararModelosNvidia("chave-teste", ["vendor/bom"]);
    expect(r.ok).toBe(true);
    expect(r.etapas.map((e) => e.nome)).toEqual(["texto", "ferramenta", "ciclo"]);
  });

  it("marca resposta vazia depois da ferramenta, sem derrubar as outras provas", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn()
        .mockResolvedValueOnce(texto('{"ok": true}'))
        .mockResolvedValueOnce(ferramenta("ping", { valor: "teste" }))
        .mockResolvedValueOnce(texto("")),
    );
    const [r] = await compararModelosNvidia("chave-teste", ["vendor/vazio"]);
    expect(r.ok).toBe(false);
    expect(r.etapas[2].ok).toBe(false);
    expect(r.etapas[2].observacao).toBe("resposta vazia depois da ferramenta");
    expect(r.etapas[0].ok).toBe(true);
  });

  it("ID de modelo inexistente aparece como erro HTTP, e os outros modelos continuam", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn()
        .mockResolvedValueOnce(resposta({ error: "not found" }, 404))
        .mockResolvedValueOnce(resposta({ error: "not found" }, 404))
        .mockResolvedValueOnce(resposta({ error: "not found" }, 404))
        .mockResolvedValueOnce(texto('{"ok": true}'))
        .mockResolvedValueOnce(ferramenta("ping", { valor: "teste" }))
        .mockResolvedValueOnce(texto("pong")),
    );
    const r = await compararModelosNvidia("chave-teste", ["vendor/inexistente", "vendor/existe"]);
    expect(r[0].ok).toBe(false);
    expect(r[0].etapas[0].erro).toMatch(/HTTP 404/);
    expect(r[1].ok).toBe(true);
  });
});
