import { z } from "zod";
import type { Ferramenta } from "../ferramentas/tipos.js";
import type { Provedor } from "../agentes/provedores.js";
import { comOrcamento } from "../agentes/orcamento.js";

export interface RelatorioAgentes {
  provedor: string;
  modelo: string;
  resposta_de_texto: { ok: boolean; latencia_ms: number; erro?: string; trecho?: string };
  chamada_de_ferramenta: { ok: boolean; latencia_ms: number; erro?: string; ferramenta_chamada?: string };
  pronto_para_equipe: boolean;
}

const FERRAMENTA_TESTE = {
  nome: "ping",
  titulo: "Ping",
  descricao: "Teste de chamada de ferramenta. Chame com o valor pedido.",
  schema: { valor: z.string().describe("Texto a devolver") },
  executar: async () => [],
} as Ferramenta;

/** Roda uma chamada de texto e outra de ferramenta com o provedor real, e diz o que funcionou. */
export async function diagnosticarAgentes(provedor: () => Provedor): Promise<RelatorioAgentes> {
  const p = provedor();
  const relatorio: RelatorioAgentes = {
    provedor: p.nome,
    modelo: p.modelo,
    resposta_de_texto: { ok: false, latencia_ms: 0 },
    chamada_de_ferramenta: { ok: false, latencia_ms: 0 },
    pronto_para_equipe: false,
  };

  const t0 = Date.now();
  try {
    const turno = await comOrcamento(50_000, () =>
      p.enviar("Você responde em JSON.", [], 'Responda somente com este JSON: {"ok": true}', []),
    );
    const texto = turno.textos.join(" ");
    relatorio.resposta_de_texto = { ok: /"ok"\s*:\s*true/.test(texto), latencia_ms: Date.now() - t0, trecho: texto.slice(0, 120) };
  } catch (erro) {
    relatorio.resposta_de_texto = { ok: false, latencia_ms: Date.now() - t0, erro: (erro as Error).message.slice(0, 300) };
  }

  const t1 = Date.now();
  try {
    const turno = await comOrcamento(50_000, () =>
      p.enviar("Você usa ferramentas quando pedido.", [FERRAMENTA_TESTE], 'Chame a ferramenta ping com valor "teste".', []),
    );
    const chamada = turno.chamadas[0];
    relatorio.chamada_de_ferramenta = {
      ok: Boolean(chamada) && chamada.nome === "ping",
      latencia_ms: Date.now() - t1,
      ferramenta_chamada: chamada?.nome,
    };
  } catch (erro) {
    relatorio.chamada_de_ferramenta = { ok: false, latencia_ms: Date.now() - t1, erro: (erro as Error).message.slice(0, 300) };
  }

  relatorio.pronto_para_equipe = relatorio.resposta_de_texto.ok && relatorio.chamada_de_ferramenta.ok;
  return relatorio;
}
