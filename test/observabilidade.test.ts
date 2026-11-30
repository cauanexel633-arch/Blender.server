import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { finalizarAtividadeMcp, iniciarAtividadeMcp, listarAtividadesMcp } from "../src/observabilidade.js";
import handler from "../api/atividade.js";

const TOKEN = "token-observabilidade-de-teste";

function criarResposta() {
  const cabecalhos = new Map<string, string>();
  const resposta: {
    statusCode: number;
    body?: unknown;
    setHeader: (nome: string, valor: string) => typeof resposta;
    status: (codigo: number) => typeof resposta;
    json: (corpo: unknown) => typeof resposta;
  } = {
    statusCode: 200,
    setHeader(nome, valor) { cabecalhos.set(nome.toLowerCase(), valor); return resposta; },
    status(codigo) { resposta.statusCode = codigo; return resposta; },
    json(corpo) { resposta.body = corpo; return resposta; },
  };
  return { resposta, cabecalhos };
}

beforeEach(() => {
  delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  delete process.env.FIREBASE_PROJECT_ID;
  delete process.env.FIREBASE_CLIENT_EMAIL;
  delete process.env.FIREBASE_PRIVATE_KEY;
  delete process.env.FIREBASE_STORAGE_BUCKET;
  process.env.MCP_TOKEN = TOKEN;
});

afterEach(() => { delete process.env.MCP_TOKEN; });

describe("observabilidade das ferramentas MCP", () => {
  it("registra início e conclusão sem armazenar argumentos ou resultados", async () => {
    const id = await iniciarAtividadeMcp("criar_cena", "Criar cena");
    const durante = await listarAtividadesMcp(20);
    const andamento = durante.atividades.find((item) => item.id === id);
    expect(durante.compartilhada).toBe(false);
    expect(andamento).toMatchObject({
      id, tool_name: "criar_cena", tool_title: "Criar cena", source: "mcp",
      status: "running", finished_at: null, duration_ms: null,
    });
    await finalizarAtividadeMcp(id, "succeeded");
    const depois = await listarAtividadesMcp(20);
    const concluida = depois.atividades.find((item) => item.id === id);
    expect(concluida?.status).toBe("succeeded");
    expect(concluida?.finished_at).toBeTruthy();
    expect(concluida?.duration_ms).toEqual(expect.any(Number));
    expect(concluida).not.toHaveProperty("arguments");
    expect(concluida).not.toHaveProperty("result");
  });

  it("não libera o feed sem autenticação", async () => {
    const { resposta } = criarResposta();
    await handler({ method: "GET", headers: {}, query: {} } as never, resposta as never);
    expect(resposta.statusCode).toBe(401);
    expect(resposta.body).toEqual({ erro: "Token ausente" });
  });

  it("retorna o feed autenticado com cache desativado", async () => {
    const id = await iniciarAtividadeMcp("renderizar_cena", "Renderizar cena");
    const { resposta, cabecalhos } = criarResposta();
    await handler({
      method: "GET",
      headers: { authorization: `Bearer ${TOKEN}` },
      query: { limit: "10" },
    } as never, resposta as never);
    const body = resposta.body as { atividades: { id: string; status: string }[]; compartilhada: boolean; limite: number };
    expect(resposta.statusCode).toBe(200);
    expect(cabecalhos.get("cache-control")).toBe("no-store, max-age=0");
    expect(body.compartilhada).toBe(false);
    expect(body.limite).toBe(10);
    expect(body.atividades.some((item) => item.id === id && item.status === "running")).toBe(true);
  });

  it("aceita apenas GET", async () => {
    const { resposta } = criarResposta();
    await handler({ method: "POST", headers: {}, query: {} } as never, resposta as never);
    expect(resposta.statusCode).toBe(405);
    expect(resposta.body).toEqual({ erro: "Método não permitido" });
  });
});
