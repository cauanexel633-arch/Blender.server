import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Conteudo, Ferramenta } from "../ferramentas/tipos.js";
import type { Integracao } from "./armazenamento.js";

export interface ConexaoMcp {
  nome: string;
  ferramentas: Ferramenta[];
  fechar(): Promise<void>;
}

const TIMEOUT_MS = 15_000;
const MAX_FERRAMENTAS_POR_SERVIDOR = 60;

/** Nome seguro para a ferramenta: letras, números e _, até 64 caracteres (limite comum dos provedores). */
const limparNome = (s: string) => s.replace(/[^a-zA-Z0-9_]/g, "_").slice(0, 64);

/**
 * Conecta a um servidor MCP remoto (Streamable HTTP) e transforma as ferramentas dele
 * em ferramentas do agente. Cada chamada do chat abre a conexão e a fecha ao terminar.
 */
export async function conectarMcp(integracao: Integracao): Promise<ConexaoMcp> {
  const transporte = new StreamableHTTPClientTransport(new URL(integracao.url), {
    requestInit: { headers: integracao.cabecalhos },
  });
  const cliente = new Client({ name: "bender-3d-chat", version: "0.1.0" });
  await withTimeout(cliente.connect(transporte), TIMEOUT_MS, `conectar em ${integracao.nome}`);

  const lista = await withTimeout(cliente.listTools(), TIMEOUT_MS, `listar ferramentas de ${integracao.nome}`);
  const prefixo = limparNome(integracao.nome);

  const ferramentas: Ferramenta[] = lista.tools.slice(0, MAX_FERRAMENTAS_POR_SERVIDOR).map((t) => ({
    nome: limparNome(`${prefixo}__${t.name}`),
    titulo: `${integracao.nome}: ${t.name}`,
    descricao: `[Integração ${integracao.nome}] ${t.description ?? t.name}`,
    schema: {},
    esquemaJson: (t.inputSchema as Record<string, unknown>) ?? { type: "object", properties: {} },
    executar: async (argumentos) => {
      const resultado = await withTimeout(
        cliente.callTool({ name: t.name, arguments: (argumentos ?? {}) as Record<string, unknown> }),
        TIMEOUT_MS * 2,
        `executar ${t.name}`,
      );
      if (resultado.isError) throw new Error(converterTexto(resultado.content));
      return converter(resultado.content);
    },
  }));

  return {
    nome: integracao.nome,
    ferramentas,
    fechar: async () => {
      await cliente.close().catch(() => {});
    },
  };
}

type ContentMcp = { type: string; text?: string; data?: string; mimeType?: string; resource?: { uri?: string; text?: string } };

function converter(conteudo: unknown): Conteudo[] {
  const itens = (Array.isArray(conteudo) ? conteudo : []) as ContentMcp[];
  const saida: Conteudo[] = [];
  for (const c of itens) {
    if (c.type === "text") saida.push({ type: "text", text: String(c.text ?? "") });
    else if (c.type === "image" && c.data && c.mimeType) saida.push({ type: "image", data: c.data, mimeType: c.mimeType });
    else if (c.type === "resource") saida.push({ type: "text", text: c.resource?.text ?? `[recurso ${c.resource?.uri ?? ""}]` });
    else saida.push({ type: "text", text: `[conteúdo ${c.type}]` });
  }
  return saida.length ? saida : [{ type: "text", text: "(sem conteúdo)" }];
}

function converterTexto(conteudo: unknown): string {
  return converter(conteudo)
    .map((c) => (c.type === "text" ? c.text : "[imagem]"))
    .join("\n");
}

export function withTimeout<T>(p: Promise<T>, ms: number, rotulo: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const limite = new Promise<never>((_, rej) => {
    timer = setTimeout(() => rej(new Error(`Tempo esgotado ao ${rotulo}`)), ms);
  });
  return Promise.race([p, limite]).finally(() => clearTimeout(timer));
}
