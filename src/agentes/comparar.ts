import { z } from "zod";
import type { Ferramenta } from "../ferramentas/tipos.js";
import { criarNvidia, type Passo } from "./provedores.js";

export interface EtapaComparacao {
  nome: "texto" | "ferramenta" | "ciclo";
  ok: boolean;
  latencia_ms: number;
  observacao?: string;
  erro?: string;
}

export interface ResultadoModelo {
  modelo: string;
  ok: boolean;
  etapas: EtapaComparacao[];
}

const PING = {
  nome: "ping",
  titulo: "Ping",
  descricao: "Teste de chamada de ferramenta. Chame com o valor pedido.",
  schema: { valor: z.string().describe("Texto a devolver") },
  executar: async () => [],
} as Ferramenta;

/** Roda uma etapa. Não cria orçamento próprio: quem chama já define o tempo total. */
async function etapa(
  nome: EtapaComparacao["nome"],
  fn: () => Promise<{ ok: boolean; observacao?: string }>,
): Promise<EtapaComparacao> {
  const inicio = Date.now();
  try {
    const r = await fn();
    return { nome, ok: r.ok, latencia_ms: Date.now() - inicio, ...(r.observacao ? { observacao: r.observacao } : {}) };
  } catch (erro) {
    return { nome, ok: false, latencia_ms: Date.now() - inicio, erro: (erro as Error).message.slice(0, 250) };
  }
}

/**
 * Testa cada modelo da NVIDIA com três provas que os agentes precisam:
 * texto no formato pedido, chamada de ferramenta e um ciclo em que a resposta depende do resultado da ferramenta.
 * Falhas de resposta vazia são marcadas à parte, porque é o problema que já vimos no modelo atual.
 */
export async function compararModelosNvidia(chave: string, modelos: string[]): Promise<ResultadoModelo[]> {
  const resultados: ResultadoModelo[] = [];
  for (const modelo of modelos) {
    const provedor = criarNvidia(chave, modelo);
    const etapas: EtapaComparacao[] = [];

    etapas.push(
      await etapa("texto", async () => {
        const turno = await provedor.enviar("Você responde em JSON.", [], 'Responda somente com este JSON: {"ok": true}', []);
        const texto = turno.textos.join(" ");
        return {
          ok: /"ok"\s*:\s*true/.test(texto),
          observacao: texto ? undefined : "resposta vazia",
        };
      }),
    );

    etapas.push(
      await etapa("ferramenta", async () => {
        const turno = await provedor.enviar("Você usa ferramentas quando pedido.", [PING], 'Chame a ferramenta ping com valor "teste".', []);
        const chamada = turno.chamadas[0];
        return {
          ok: chamada?.nome === "ping",
          observacao: chamada
            ? undefined
            : turno.textos.length
              ? "respondeu texto em vez de chamar a ferramenta"
              : "resposta vazia",
        };
      }),
    );

    etapas.push(
      await etapa("ciclo", async () => {
        const historico: Passo[] = [
          { tipo: "assistente", textos: [], chamadas: [{ id: "p1", nome: "ping", argumentos: { valor: "teste" } }] },
          { tipo: "resultados", itens: [{ id: "p1", nome: "ping", conteudo: [{ type: "text", text: "pong" }], erro: false }] },
        ];
        const turno = await provedor.enviar("Você responde em português.", [PING], "Qual foi o retorno da ferramenta ping? Responda em uma frase.", historico);
        const texto = turno.textos.join(" ").trim();
        return {
          ok: /pong/i.test(texto),
          observacao: texto ? undefined : "resposta vazia depois da ferramenta",
        };
      }),
    );

    resultados.push({ modelo, ok: etapas.every((e) => e.ok), etapas });
  }
  return resultados;
}
