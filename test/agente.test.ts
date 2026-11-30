import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { executarAgente } from "../src/agentes/agente.js";
import { escolherProvedor } from "../src/agentes/provedores.js";
import { ferramentasBase } from "../src/ferramentas/index.js";
import { definirLoja, obterLoja } from "../src/armazenamento/loja.js";

const json = (corpo: unknown) =>
  new Response(JSON.stringify(corpo), { status: 200, headers: { "content-type": "application/json" } });

const limparEnv = () => {
  for (const k of ["NVIDIA_API_KEY", "NVIDIA_MODEL", "OPENROUTER_API_KEY", "ANTHROPIC_API_KEY", "AGENT_PROVIDER", "OPENROUTER_MODEL", "AGENT_MODEL"]) {
    delete process.env[k];
  }
};

describe("seleção de provedor", () => {
  beforeEach(limparEnv);
  afterEach(limparEnv);

  it("prefere OpenRouter quando há chave, com modelo gratuito padrão", () => {
    process.env.OPENROUTER_API_KEY = "or";
    process.env.ANTHROPIC_API_KEY = "an";
    const p = escolherProvedor();
    expect(p.nome).toBe("openrouter");
    expect(p.modelo).toBe("google/gemma-4-26b-a4b-it:free");
  });

  it("usa Anthropic quando só ela está configurada", () => {
    process.env.ANTHROPIC_API_KEY = "an";
    expect(escolherProvedor().nome).toBe("anthropic");
  });

  it("AGENT_PROVIDER força o provedor e exige a chave correspondente", () => {
    process.env.OPENROUTER_API_KEY = "or";
    process.env.ANTHROPIC_API_KEY = "an";
    process.env.AGENT_PROVIDER = "anthropic";
    expect(escolherProvedor().nome).toBe("anthropic");
    process.env.AGENT_PROVIDER = "openrouter";
    delete process.env.OPENROUTER_API_KEY;
    expect(() => escolherProvedor()).toThrow(/OPENROUTER_API_KEY/);
  });

  it("sem nenhuma chave, falha com mensagem clara", () => {
    expect(() => escolherProvedor()).toThrow(/OPENROUTER_API_KEY/);
  });
});

describe("agente com OpenRouter (API no formato OpenAI simulada)", () => {
  beforeEach(() => {
    limparEnv();
    definirLoja(undefined);
    process.env.OPENROUTER_API_KEY = "chave-falsa";
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    limparEnv();
  });

  it("executa tool_calls, envia role=tool com o resultado e termina com a resposta final", async () => {
    const corpos: any[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        expect(url).toBe("https://openrouter.ai/api/v1/chat/completions");
        expect((init.headers as Record<string, string>).authorization).toBe("Bearer chave-falsa");
        corpos.push(JSON.parse(String(init.body)));
        if (corpos.length === 1) {
          return json({
            model: "meta/modelo-gratuito",
            choices: [
              {
                message: {
                  role: "assistant",
                  content: null,
                  tool_calls: [{ id: "call_1", type: "function", function: { name: "criar_cena", arguments: '{"nome":"Mock"}' } }],
                },
              },
            ],
          });
        }
        return json({ choices: [{ message: { role: "assistant", content: "Cena criada." } }] });
      }),
    );

    const r = await executarAgente({ instrucao: "crie uma cena", ferramentas: ferramentasBase, maxPassos: 5 });

    expect(r.resposta).toBe("Cena criada.");
    expect(r.provedor).toBe("openrouter");
    expect(r.ferramentas_usadas).toEqual(["criar_cena"]);
    expect(r.limite_atingido).toBe(false);

    const segunda = corpos[1];
    expect(segunda.tools.map((t: any) => t.function.name)).not.toContain("agente");
    const tool = segunda.messages.find((m: any) => m.role === "tool");
    expect(tool.tool_call_id).toBe("call_1");
    expect(tool.content).not.toMatch(/^Erro/);
    expect((await obterLoja().listar()).map((c) => c.nome)).toEqual(["Mock"]);
  });

  it("devolve erro ao modelo para ferramenta inexistente e argumentos inválidos", async () => {
    const corpos: any[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_u: string, init: RequestInit) => {
        corpos.push(JSON.parse(String(init.body)));
        if (corpos.length === 1) {
          return json({
            choices: [
              {
                message: {
                  content: null,
                  tool_calls: [
                    { id: "a", type: "function", function: { name: "nao_existe", arguments: "{}" } },
                    { id: "b", type: "function", function: { name: "criar_cena", arguments: "{}" } },
                  ],
                },
              },
            ],
          });
        }
        return json({ choices: [{ message: { content: "ok" } }] });
      }),
    );

    await executarAgente({ instrucao: "teste", ferramentas: ferramentasBase, maxPassos: 3 });
    const tools = corpos[1].messages.filter((m: any) => m.role === "tool");
    expect(tools[0].content).toMatch(/^Erro: Ferramenta desconhecida/);
    expect(tools[1].content).toMatch(/^Erro: /);
  });

  it("mostra o erro da API quando o modelo gratuito não suporta ferramentas", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response('{"error":"No endpoints found that support tool use"}', { status: 404 })),
    );
    await expect(executarAgente({ instrucao: "x", ferramentas: ferramentasBase, maxPassos: 1 })).rejects.toThrow(
      /HTTP 404.*tool use/,
    );
  });

  it("respeita o limite de passos", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        json({
          choices: [{ message: { content: null, tool_calls: [{ id: "x", type: "function", function: { name: "listar_cenas", arguments: "{}" } }] } }],
        }),
      ),
    );
    const r = await executarAgente({ instrucao: "loop", ferramentas: ferramentasBase, maxPassos: 2 });
    expect(r.limite_atingido).toBe(true);
    expect(r.passos).toBe(2);
  });
});

describe("agente com Anthropic (API simulada)", () => {
  beforeEach(() => {
    limparEnv();
    definirLoja(undefined);
    process.env.ANTHROPIC_API_KEY = "chave-falsa";
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    limparEnv();
  });

  it("executa tool_use e devolve tool_result", async () => {
    const corpos: any[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_u: string, init: RequestInit) => {
        corpos.push(JSON.parse(String(init.body)));
        if (corpos.length === 1) {
          return json({
            stop_reason: "tool_use",
            content: [{ type: "tool_use", id: "t1", name: "criar_cena", input: { nome: "Anth" } }],
          });
        }
        return json({ stop_reason: "end_turn", content: [{ type: "text", text: "Pronto" }] });
      }),
    );

    const r = await executarAgente({ instrucao: "crie", ferramentas: ferramentasBase, maxPassos: 5 });
    expect(r.resposta).toBe("Pronto");
    expect(r.provedor).toBe("anthropic");
    const resultado = corpos[1].messages.at(-1).content[0];
    expect(resultado).toMatchObject({ type: "tool_result", tool_use_id: "t1" });
    expect(resultado.is_error).toBeUndefined();
    expect((await obterLoja().listar()).map((c) => c.nome)).toEqual(["Anth"]);
  });
});

describe("chave do OpenRouter colada", () => {
  it("remove prefixo Bearer, espaços e quebras de linha", async () => {
    const { normalizarChave } = await import("../src/agentes/provedores.js");
    expect(normalizarChave("  Bearer sk-or-abc \n")).toBe("sk-or-abc");
    expect(normalizarChave("bearer   sk-or-xyz")).toBe("sk-or-xyz");
    expect(normalizarChave("sk-or-plain")).toBe("sk-or-plain");
  });

  it("chave vazia falha com mensagem clara", async () => {
    const { criarOpenRouter } = await import("../src/agentes/provedores.js");
    expect(() => criarOpenRouter("   ")).toThrow(/OPENROUTER_API_KEY está vazia/);
  });
});

describe("limite de uso do OpenRouter (429)", () => {
  it("tenta de novo depois de 429 e envia modelos reserva", async () => {
    const { criarOpenRouter } = await import("../src/agentes/provedores.js");
    const corpos: any[] = [];
    let chamadas = 0;
    vi.stubGlobal("fetch", async (_url: string, init: any) => {
      corpos.push(JSON.parse(init.body));
      chamadas++;
      if (chamadas === 1) return new Response("rate limited", { status: 429 });
      return new Response(JSON.stringify({ choices: [{ message: { content: "pronto" } }] }), { status: 200 });
    });
    const p = criarOpenRouter("sk-or-teste", "google/gemma-4-26b-a4b-it:free");
    const turno = await p.enviar("sistema", [], "instrucao", []);
    expect(turno.textos).toEqual(["pronto"]);
    expect(chamadas).toBe(2);
    expect(corpos[0].models[0]).toBe("google/gemma-4-26b-a4b-it:free");
    expect(corpos[0].models.length).toBeGreaterThan(1);
    vi.unstubAllGlobals();
  });
});

describe("provedor NVIDIA", () => {
  beforeEach(limparEnv);
  afterEach(() => {
    limparEnv();
    vi.unstubAllGlobals();
  });

  it("é o provedor padrão quando há NVIDIA_API_KEY, mesmo com OpenRouter configurado", () => {
    process.env.NVIDIA_API_KEY = "nv";
    process.env.OPENROUTER_API_KEY = "or";
    const p = escolherProvedor();
    expect(p.nome).toBe("nvidia");
    expect(p.modelo).toBe("nvidia/nemotron-3.5-super-vl-120b-a12b");
  });

  it("NVIDIA_MODEL troca o modelo", () => {
    process.env.NVIDIA_API_KEY = "nv";
    process.env.NVIDIA_MODEL = "meta/llama-3.1-70b-instruct";
    expect(escolherProvedor().modelo).toBe("meta/llama-3.1-70b-instruct");
  });

  it("AGENT_PROVIDER=nvidia exige a chave", () => {
    process.env.AGENT_PROVIDER = "nvidia";
    expect(() => escolherProvedor()).toThrow(/NVIDIA_API_KEY/);
  });

  it("envia para a API da NVIDIA sem o campo models do OpenRouter", async () => {
    process.env.NVIDIA_API_KEY = "  Bearer nv-chave  ";
    const chamadas: { url: string; corpo: any; cabecalhos: any }[] = [];
    vi.stubGlobal("fetch", async (url: string, init: any) => {
      chamadas.push({ url, corpo: JSON.parse(init.body), cabecalhos: init.headers });
      return json({ choices: [{ message: { content: "pronto" } }] });
    });
    const resultado = await executarAgente({ instrucao: "faça algo simples", ferramentas: [], maxPassos: 2 });
    expect(resultado.resposta).toBe("pronto");
    expect(chamadas[0].url).toBe("https://integrate.api.nvidia.com/v1/chat/completions");
    expect(chamadas[0].corpo.model).toBe("nvidia/nemotron-3.5-super-vl-120b-a12b");
    expect(chamadas[0].corpo.models).toBeUndefined();
    expect(chamadas[0].cabecalhos.authorization).toBe("Bearer nv-chave");
  });
});
