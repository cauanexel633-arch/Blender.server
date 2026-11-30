import { beforeEach, describe, expect, it } from "vitest";
import { definirLojaEquipes, LojaMemoriaEquipes } from "../src/equipe/loja.js";
import { aprovado, extrairJson, iniciarEquipe, media, MAX_TENTATIVAS, passoEquipe, type DepsEquipe } from "../src/equipe/fluxo.js";
import { ferramentasBase } from "../src/ferramentas/index.js";
import type { Provedor } from "../src/agentes/provedores.js";

/** Provedor falso: responde por papel e entrega as notas dos avaliadores na ordem recebida. */
function provedorFalso(notas: number[][]): Provedor {
  const fila = notas.flat();
  const chamadas: string[] = [];
  return {
    nome: "nvidia",
    modelo: "falso",
    async enviar(sistema) {
      chamadas.push(sistema.slice(0, 20));
      if (sistema.includes("interpreta")) {
        return { textos: [JSON.stringify({ objetivo: "cadeira", elementos: ["assento"], cores: ["#8b5a2b"] })], chamadas: [] };
      }
      if (sistema.includes("consultor")) {
        const itens = Array.from({ length: 5 }, (_, i) => ({ titulo: `Ref ${i}`, tipo: "modelo3d", termo_busca: "chair", como_criar: ["passo"] }));
        return { textos: [JSON.stringify(itens)], chamadas: [] };
      }
      const nota = fila.shift() ?? 0;
      return { textos: [JSON.stringify({ nota, motivo: `motivo ${nota}`, correcoes: "ajustar proporções" })], chamadas: [] };
    },
  };
}

/** Agente falso: em cenas, adiciona um cubo como um agente real faria. */
const agenteFalso = async ({ instrucao, ferramentas }: { instrucao: string; ferramentas: { nome: string; executar: (a: unknown) => Promise<unknown> }[] }) => {
  const m = instrucao.match(/objeto "([^"]+)"/);
  if (m && m[1].startsWith("cena_")) {
    const f = ferramentas.find((t) => t.nome === "criar_primitiva");
    if (f) await f.executar({ cena_id: m[1], forma: "cubo", tamanho: 1 });
  }
  return { resposta: "feito" };
};

function depsCom(notas: number[][]): DepsEquipe {
  const provedor = provedorFalso(notas);
  return {
    provedor: () => provedor,
    agente: agenteFalso,
    ferramentas: () => ferramentasBase,
    loja: new LojaMemoriaEquipes(),
  };
}

async function rodarAteFim(deps: DepsEquipe, jobId: string, limite = 60) {
  let ultimo: any = null;
  for (let i = 0; i < limite; i++) {
    ultimo = await passoEquipe(deps, jobId);
    if (ultimo.status !== "em_andamento") break;
  }
  return ultimo;
}

beforeEach(() => {
  process.env.MCP_TOKEN = "segredo-equipe-teste-0001";
  process.env.PUBLIC_URL = "https://exemplo.test";
  definirLojaEquipes(undefined);
});

describe("regras de decisão", () => {
  it("média acima de 7 aprova; igual a 7 não", () => {
    expect(media([8, 8, 9])).toBe(8.3);
    expect(aprovado(media([8, 8, 9]))).toBe(true);
    expect(aprovado(media([7, 7, 7]))).toBe(false);
    expect(aprovado(media([7, 7, 8]))).toBe(true);
    expect(aprovado(null)).toBe(false);
  });

  it("extrai JSON mesmo com texto em volta", () => {
    expect(extrairJson('claro! {"nota": 9} fim')).toEqual({ nota: 9 });
    expect(extrairJson("sem json")).toBeNull();
  });
});

describe("fluxo da equipe", () => {
  it("aprova na primeira tentativa e devolve o objeto e o visualizador", async () => {
    const deps = depsCom([[8, 8, 9]]);
    const inicio = await iniciarEquipe(deps, "cadeira de madeira com assento", "3d");
    expect(inicio.proxima_etapa).toBe("sugerir");
    const fim = await rodarAteFim(deps, inicio.job_id);
    expect(fim.status).toBe("aprovado");
    expect(fim.tentativa).toBe(1);
    expect(fim.cena_id).toBeTruthy();
    expect(fim.visualizador_url).toContain("/viewer?t=");
    expect(fim.media_notas).toBe(8.3);
  }, 120_000);

  it("reprovada, refaz do zero com novo objeto e depois aprova", async () => {
    const deps = depsCom([[5, 6, 6], [9, 9, 9]]);
    const inicio = await iniciarEquipe(deps, "mesa de escritório", "3d");
    let primeiroObjeto: string | undefined;
    let segundoObjeto: string | undefined;
    for (let i = 0; i < 80; i++) {
      const r = await passoEquipe(deps, inicio.job_id);
      if (r.etapa_executada === "modelar" && r.tentativa === 1) primeiroObjeto = (r as any).cena_id;
      if (r.etapa_executada === "modelar" && r.tentativa === 2) {
        segundoObjeto = (r as any).cena_id;
        break;
      }
    }
    expect(primeiroObjeto).toBeTruthy();
    expect(segundoObjeto).toBeTruthy();
    expect(segundoObjeto).not.toBe(primeiroObjeto);
    const fim = await rodarAteFim(deps, inicio.job_id);
    expect(fim.status).toBe("aprovado");
    expect(fim.tentativa).toBe(2);
  }, 120_000);

  it("encerra sem aprovação após o limite de tentativas", async () => {
    const deps = depsCom([[3, 3, 3], [4, 4, 4], [2, 2, 2]]);
    const inicio = await iniciarEquipe(deps, "lâmpada estranha", "3d");
    const fim = await rodarAteFim(deps, inicio.job_id, 200);
    expect(fim.status).toBe("encerrado_sem_aprovacao");
    expect(fim.tentativa).toBe(MAX_TENTATIVAS);
  }, 180_000);

  it("job inexistente falha com mensagem clara", async () => {
    await expect(passoEquipe(depsCom([]), "eq_nao_existe")).rejects.toThrow(/não encontrado/);
  });

  it("interface e desenho também criam o objeto base da área", async () => {
    const d = depsCom([[9, 9, 9]]);
    const i = await iniciarEquipe(d, "menu de jogo com três botões", "interface");
    const fim = await rodarAteFim(d, i.job_id);
    expect(fim.interface_id).toBeTruthy();
    const d2 = depsCom([[9, 9, 9]]);
    const i2 = await iniciarEquipe(d2, "logo de cafeteria simples", "2d");
    const fim2 = await rodarAteFim(d2, i2.job_id);
    expect(fim2.desenho_id).toBeTruthy();
  });
});

describe("resposta sem JSON válido", () => {
  it("repete a interpretação com instrução mais firme", async () => {
    let chamadas = 0;
    const provedor: Provedor = {
      nome: "nvidia",
      modelo: "m",
      async enviar(sistema) {
        if (sistema.includes("interpreta")) {
          chamadas++;
          return { textos: [chamadas === 1 ? "claro, aqui vai o briefing" : '{"objetivo": "cadeira"}'], chamadas: [] };
        }
        return { textos: ["[]"], chamadas: [] };
      },
    };
    const deps: DepsEquipe = { provedor: () => provedor, agente: agenteFalso, ferramentas: () => ferramentasBase, loja: new LojaMemoriaEquipes() };
    const inicio = await iniciarEquipe(deps, "uma cadeira simples de madeira", "3d");
    expect(chamadas).toBe(2);
    const job: any = await deps.loja.obter((inicio as any).job_id);
    expect(job.briefing).toEqual({ objetivo: "cadeira" });
  });
});
