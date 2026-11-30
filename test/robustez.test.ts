import { describe, expect, it, vi, afterEach } from "vitest";
import { comOrcamento, limparOrcamento, tempoRestanteMs } from "../src/agentes/orcamento.js";
import { comReserva } from "../src/agentes/provedores.js";
import { diagnosticarAgentes } from "../src/equipe/diagnostico.js";
import type { Provedor, Turno } from "../src/agentes/provedores.js";

afterEach(() => {
  limparOrcamento();
  vi.unstubAllGlobals();
});

const provedorDe = (f: (sistema: string, ferramentas: unknown[]) => Promise<Turno>, nome = "nvidia"): Provedor => ({
  nome: nome as Provedor["nome"],
  modelo: "m",
  enviar: async (sistema, ferramentas) => f(sistema, ferramentas),
});

describe("orçamento de tempo", () => {
  it("sem orçamento o tempo restante é null; com orçamento diminui", async () => {
    expect(tempoRestanteMs()).toBeNull();
    await comOrcamento(5_000, async () => {
      const r = tempoRestanteMs();
      expect(r).not.toBeNull();
      expect(r!).toBeLessThanOrEqual(5_000);
    });
    expect(tempoRestanteMs()).toBeNull();
  });
});

describe("reserva entre provedores", () => {
  it("usa o reserva quando o principal falha", async () => {
    const principal = provedorDe(async () => {
      throw new Error("NVIDIA respondeu HTTP 404: modelo sem ferramentas");
    });
    const reserva = provedorDe(async () => ({ textos: ["do reserva"], chamadas: [] }), "openrouter");
    const p = comReserva(principal, reserva);
    expect(p.nome).toBe("nvidia");
    expect((await p.enviar("s", [], "i", [])).textos).toEqual(["do reserva"]);
  });

  it("não troca de provedor quando falta tempo", async () => {
    const principal = provedorDe(async () => {
      throw new Error("tempo da chamada esgotado; chame equipe_passo de novo para continuar");
    });
    const reserva = provedorDe(async () => ({ textos: ["não deveria"], chamadas: [] }), "openrouter");
    await expect(comReserva(principal, reserva).enviar("s", [], "i", [])).rejects.toThrow(/tempo da chamada/);
  });
});

describe("diagnóstico dos agentes", () => {
  it("marca pronto quando texto e ferramenta funcionam", async () => {
    const p = provedorDe(async (_s, ferramentas) =>
      ferramentas.length
        ? { textos: [], chamadas: [{ id: "1", nome: "ping", argumentos: { valor: "teste" } }] }
        : { textos: ['{"ok": true}'], chamadas: [] },
    );
    const r = await diagnosticarAgentes(() => p);
    expect(r.resposta_de_texto.ok).toBe(true);
    expect(r.chamada_de_ferramenta.ok).toBe(true);
    expect(r.pronto_para_equipe).toBe(true);
    expect(r.provedor).toBe("nvidia");
  });

  it("relata o erro exato quando o modelo falha", async () => {
    const p = provedorDe(async () => {
      throw new Error("NVIDIA respondeu HTTP 404: modelo não existe");
    });
    const r = await diagnosticarAgentes(() => p);
    expect(r.pronto_para_equipe).toBe(false);
    expect(r.resposta_de_texto.erro).toContain("HTTP 404");
  });
});
