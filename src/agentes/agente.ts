import type { Ferramenta } from "../ferramentas/tipos.js";
import { TEXTO_GUIA } from "../prompts/guia.js";
import { escolherProvedor, type ImagemEntrada, type ItemResultado, type Passo, type Provedor } from "./provedores.js";
import { provedorDoContexto } from "./contexto.js";

/** Eventos emitidos durante a execução, para o chat mostrar o progresso e o preview ao vivo. */
export type EventoAgente =
  | { tipo: "passo"; numero: number }
  | { tipo: "texto"; texto: string }
  | { tipo: "ferramenta_inicio"; id: string; nome: string; argumentos: unknown }
  | {
      tipo: "ferramenta_fim";
      id: string;
      nome: string;
      erro: boolean;
      resumo: string;
      imagens: ImagemEntrada[];
    };

export interface OpcoesAgente {
  instrucao: string;
  ferramentas: Ferramenta[];
  maxPassos: number;
  /** Provedor e modelo escolhidos pelo usuário. Sem ele, usa a configuração do servidor. */
  provedor?: Provedor;
  /** Instruções extras de sistema (ex.: histórico da conversa, habilidades, memória). Somado ao guia padrão. */
  sistemaExtra?: string;
  /** Imagens anexadas pelo usuário à mensagem. */
  imagens?: ImagemEntrada[];
  aoEvento?: (evento: EventoAgente) => void;
}

export interface ResultadoAgente {
  resposta: string;
  passos: number;
  ferramentas_usadas: string[];
  limite_atingido: boolean;
  provedor: string;
  modelo: string;
}

const RESUMO_MAX = 1500;

/**
 * Agente com loop de ferramentas: o modelo pede ferramentas, o servidor executa e devolve o resultado,
 * até o modelo responder sem pedir mais nada ou atingir `maxPassos`.
 */
export async function executarAgente(opcoes: OpcoesAgente): Promise<ResultadoAgente> {
  // Ordem: provedor explícito > provedor do chat (contexto) > configuração do servidor.
  const provedor = opcoes.provedor ?? provedorDoContexto() ?? escolherProvedor();
  const sistema = opcoes.sistemaExtra ? `${TEXTO_GUIA}\n\n${opcoes.sistemaExtra}` : TEXTO_GUIA;
  const porNome = new Map(opcoes.ferramentas.map((f) => [f.nome, f]));
  const historico: Passo[] = [];
  const usadas: string[] = [];
  const emitir = opcoes.aoEvento ?? (() => {});

  for (let passo = 1; passo <= opcoes.maxPassos; passo++) {
    emitir({ tipo: "passo", numero: passo });
    // Imagens do usuário só entram na primeira rodada; nas seguintes já estão no histórico.
    const imagens = passo === 1 ? opcoes.imagens : undefined;
    const turno = await provedor.enviar(sistema, opcoes.ferramentas, opcoes.instrucao, historico, imagens);
    historico.push({ tipo: "assistente", textos: turno.textos, chamadas: turno.chamadas });
    for (const texto of turno.textos) emitir({ tipo: "texto", texto });

    if (turno.chamadas.length === 0) {
      return {
        resposta: turno.textos.join("\n").trim(),
        passos: passo,
        ferramentas_usadas: usadas,
        limite_atingido: false,
        provedor: provedor.nome,
        modelo: provedor.modelo,
      };
    }

    const itens: ItemResultado[] = [];
    for (const chamada of turno.chamadas) {
      usadas.push(chamada.nome);
      emitir({ tipo: "ferramenta_inicio", id: chamada.id, nome: chamada.nome, argumentos: chamada.argumentos });
      const ferramenta = porNome.get(chamada.nome);
      try {
        if (!ferramenta) throw new Error(`Ferramenta desconhecida: ${chamada.nome}`);
        const conteudo = await ferramenta.executar(chamada.argumentos);
        itens.push({ id: chamada.id, nome: chamada.nome, conteudo, erro: false });
        emitir(resumoFerramenta(chamada.id, chamada.nome, false, conteudo));
      } catch (erro) {
        const msg = erro instanceof Error ? erro.message : String(erro);
        const conteudo = [{ type: "text" as const, text: msg }];
        itens.push({ id: chamada.id, nome: chamada.nome, conteudo, erro: true });
        emitir(resumoFerramenta(chamada.id, chamada.nome, true, conteudo));
      }
    }
    historico.push({ tipo: "resultados", itens });
  }

  return {
    resposta: "Limite de passos atingido antes de concluir. Refine a instrução ou aumente o limite de passos.",
    passos: opcoes.maxPassos,
    ferramentas_usadas: usadas,
    limite_atingido: true,
    provedor: provedor.nome,
    modelo: provedor.modelo,
  };
}

function resumoFerramenta(id: string, nome: string, erro: boolean, conteudo: { type: string; [k: string]: any }[]): EventoAgente {
  const textos = conteudo.filter((c) => c.type === "text").map((c) => String(c.text));
  const resumo = textos.join("\n").slice(0, RESUMO_MAX);
  const imagens: ImagemEntrada[] = conteudo
    .filter((c) => c.type === "image")
    .map((c) => ({ mimeType: String(c.mimeType), data: String(c.data) }));
  return { tipo: "ferramenta_fim", id, nome, erro, resumo, imagens };
}
