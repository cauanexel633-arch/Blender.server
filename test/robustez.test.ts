import { describe, expect, it, vi, afterEach } from "vitest";
import { comOrcamento, limparOrcamento, tempoRestanteMs } from "../src/agentes/orcamento.js";
import { definirLojaEquipes, LojaMemoriaEquipes } from "../src/equipe/loja.js";
import { iniciarEquipe, passoEquipe } from "../src/equipe/fluxo.js";
import { ferramentasBase } from "../src/ferramentas/index.js";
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

describe("concorrência", () => {
  it("orçamentos de chamadas concorrentes são isolados", async () => {
    const [a, b] = await Promise.all([
      comOrcamento(10_000, async () => {
        await new Promise((r) => setTimeout(r, 5));
        return tempoRestanteMs()!;
      }),
      comOrcamento(1_000, async () => {
        await new Promise((r) => setTimeout(r, 5));
        return tempoRestanteMs()!;
      }),
    ]);
    expect(a).toBeGreaterThan(5_000);
    expect(b).toBeLessThan(1_000);
  });

  it("recusa segunda chamada ao mesmo job enquanto a primeira executa", async () => {
    definirLojaEquipes(undefined);
    const provedor: any = {
      nome: "nvidia",
      modelo: "m",
      enviar: async (sistema: string) => {
        if (sistema.includes("interpreta")) return { textos: ["{}"], chamadas: [] };
        if (sistema.includes("consultor")) {
          await new Promise((r) => setTimeout(r, 200));
          return { textos: ["[]"], chamadas: [] };
        }
        return { textos: ['{"nota": 9, "motivo": "ok", "correcoes": ""}'], chamadas: [] };
      },
    };
    const deps: any = { provedor: () => provedor, agente: async () => ({ resposta: "" }), ferramentas: () => ferramentasBase, loja: new LojaMemoriaEquipes() };
    const inicio: any = await iniciarEquipe(deps, "logo simples de cafeteria", "2d");
    const primeira = passoEquipe(deps, inicio.job_id);
    await expect(passoEquipe(deps, inicio.job_id)).rejects.toThrow(/já está executando/);
    await primeira;
  });
});

describe("dimensões pelo briefing", () => {
  it("pedido quadrado cria tela 800x800; padrão é 800x600", async () => {
    const { dimensoesDoJob } = await import("../src/equipe/fluxo.js");
    const base: any = { pedido: "logo quadrado", briefing: {} };
    expect(dimensoesDoJob(base, { largura: 800, altura: 600 })).toEqual({ largura: 800, altura: 800 });
    expect(dimensoesDoJob({ pedido: "banner", briefing: {} } as any, { largura: 800, altura: 600 })).toEqual({});
    expect(dimensoesDoJob({ pedido: "quadrado", briefing: {} } as any, {})).toEqual({});
    expect(dimensoesDoJob({ area: "2d", pedido: "pixel art 32x32 do personagem", briefing: {} } as any, { largura: 800, altura: 600 })).toEqual({ largura: 32, altura: 32, fundo: "transparente" });
    expect(dimensoesDoJob({ area: "interface", pedido: "menu transparente 1280x720", briefing: {} } as any, { largura: 800, altura: 600 })).toEqual({ largura: 1280, altura: 720 });
  });

  it("falha do principal e do reserva aparecem juntas", async () => {
    const { comReserva } = await import("../src/agentes/provedores.js");
    const principal = provedorDe(async () => {
      throw new Error("NVIDIA HTTP 500");
    });
    const reserva = provedorDe(async () => {
      throw new Error("OpenRouter HTTP 429");
    }, "openrouter");
    await expect(comReserva(principal, reserva).enviar("s", [], "i", [])).rejects.toThrow(/NVIDIA HTTP 500.*OpenRouter HTTP 429/);
  });
});

describe("cadeia de reserva", () => {
  it("passa por vários reservas até um funcionar", async () => {
    const { comReserva } = await import("../src/agentes/provedores.js");
    const falha = (nome: string) => provedorDe(async () => { throw new Error(`${nome} fora`); }, nome);
    const ok = provedorDe(async () => ({ textos: ["terceiro"], chamadas: [] }), "anthropic");
    const p = comReserva(falha("nvidia"), [falha("nvidia"), falha("openrouter"), ok]);
    expect((await p.enviar("s", [], "i", [])).textos).toEqual(["terceiro"]);
  });

  it("quando todos falham, mostra o erro de cada um", async () => {
    const { comReserva } = await import("../src/agentes/provedores.js");
    const falha = (nome: string) => provedorDe(async () => { throw new Error(`${nome} fora`); }, nome);
    const p = comReserva(falha("nvidia"), [falha("openrouter"), falha("anthropic")]);
    await expect(p.enviar("s", [], "i", [])).rejects.toThrow(/nvidia.*openrouter.*anthropic/s);
  });
});
