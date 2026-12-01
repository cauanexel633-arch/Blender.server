import { z } from "zod";
import { obterLoja } from "../armazenamento/loja.js";
import { obterLojaDesenhos } from "../desenho2d/loja.js";
import { obterLojaInterfaces } from "../interface/loja.js";
import {
  TIPOS_VISUALIZACAO,
  VALIDADE_VISUALIZADOR_SEG,
  urlVisualizador,
  type TipoVisualizacao,
} from "../visualizador/token.js";
import { definir, texto, type Conteudo, type Ferramenta } from "./tipos.js";

/** Campo do ID dentro do resultado de cada ferramenta de criação. */
const CHAVE_ID: Record<TipoVisualizacao, string> = {
  cena: "cena_id",
  desenho: "desenho_id",
  interface: "interface_id",
  modelo: "caminho",
};

/** Ferramentas de criação que devolvem o link do visualizador ao vivo junto do resultado. */
const TIPO_DA_CRIACAO: Record<string, TipoVisualizacao> = {
  criar_cena: "cena",
  criar_desenho: "desenho",
  criar_interface: "interface",
  criar_interface_de_modelo: "interface",
  agente_criador_interface: "interface",
};

const LINK_INDISPONIVEL = (motivo: string): Conteudo => ({
  type: "text",
  text: JSON.stringify({ visualizador_aviso: motivo }, null, 2),
});

/** Envolve uma ferramenta de criação e anexa visualizador_url ao resultado. */
export function comVisualizador(ferramenta: Ferramenta): Ferramenta {
  const tipo = TIPO_DA_CRIACAO[ferramenta.nome];
  if (!tipo) return ferramenta;
  return {
    ...ferramenta,
    executar: async (argumentos: unknown): Promise<Conteudo[]> => {
      const resultado = await ferramenta.executar(argumentos);
      const bloco = resultado.find((c) => c.type === "text");
      if (!bloco || bloco.type !== "text") return resultado;
      let dados: Record<string, unknown>;
      try {
        dados = JSON.parse(bloco.text);
      } catch {
        return resultado;
      }
      const id = dados[CHAVE_ID[tipo]];
      if (typeof id !== "string") return resultado;
      try {
        const url = urlVisualizador(tipo, id);
        return [
          ...resultado,
          {
            type: "text",
            text: JSON.stringify(
              { visualizador_url: url, visualizador_validade_horas: VALIDADE_VISUALIZADOR_SEG / 3600 },
              null,
              2,
            ),
          },
        ];
      } catch (e) {
        return [...resultado, LINK_INDISPONIVEL(e instanceof Error ? e.message : "não foi possível gerar o link")];
      }
    },
  };
}

async function existe(tipo: TipoVisualizacao, id: string): Promise<{ nome: string; persistente: boolean } | null> {
  if (tipo === "cena") {
    const loja = obterLoja();
    const cena = await loja.obter(id);
    return cena ? { nome: cena.nome, persistente: loja.persistente } : null;
  }
  if (tipo === "desenho") {
    const loja = obterLojaDesenhos();
    const d = await loja.obter(id);
    return d ? { nome: d.nome, persistente: loja.persistente } : null;
  }
  const loja = obterLojaInterfaces();
  const ui = await loja.obter(id);
  return ui ? { nome: ui.nome, persistente: loja.persistente } : null;
}

export const ferramentasVisualizador = [
  definir({
    nome: "abrir_visualizador",
    titulo: "Abrir visualizador ao vivo",
    descricao:
      "Devolve um link que mostra a cena 3D, o desenho 2D ou a interface em tempo real: o link se atualiza sozinho a cada alteração feita pelas ferramentas. Use logo após criar, para o usuário acompanhar o trabalho. O link vale 2 horas; gere outro com esta ferramenta quando expirar.",
    somenteLeitura: true,
    schema: {
      tipo: z.enum(TIPOS_VISUALIZACAO).describe("cena (3D), desenho (2D) ou interface"),
      id: z.string().min(1).max(120).describe("cena_id, desenho_id ou interface_id"),
    },
    executar: async ({ tipo, id }) => {
      const achado = await existe(tipo, id);
      if (!achado) throw new Error(`${tipo} "${id}" não encontrado(a)`);
      const url = urlVisualizador(tipo, id);
      return texto({
        tipo,
        id,
        nome: achado.nome,
        visualizador_url: url,
        visualizador_validade_horas: VALIDADE_VISUALIZADOR_SEG / 3600,
        aviso: achado.persistente
          ? undefined
          : "Armazenamento temporário: o link pode deixar de funcionar se o servidor reiniciar.",
      });
    },
  }),
];
