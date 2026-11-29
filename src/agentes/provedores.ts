import { z } from "zod";
import type { Conteudo, Ferramenta } from "../ferramentas/tipos.js";

/** Histórico neutro do agente: independente do formato de cada provedor. */
export type Chamada = { id: string; nome: string; argumentos: unknown };
export type ItemResultado = { id: string; nome: string; conteudo: Conteudo[]; erro: boolean };
export type Passo =
  | { tipo: "assistente"; textos: string[]; chamadas: Chamada[] }
  | { tipo: "resultados"; itens: ItemResultado[] };

export interface Turno {
  textos: string[];
  chamadas: Chamada[];
}

/** Imagem enviada pelo usuário junto da mensagem (PNG, JPEG, WEBP ou GIF, em base64). */
export interface ImagemEntrada {
  mimeType: string;
  data: string;
}

export interface Provedor {
  nome: "openrouter" | "anthropic";
  modelo: string;
  enviar(
    sistema: string,
    ferramentas: Ferramenta[],
    instrucao: string,
    historico: Passo[],
    imagens?: ImagemEntrada[],
  ): Promise<Turno>;
}

const TIMEOUT_MS = 55_000;

function esquemaDe(f: Ferramenta): Record<string, unknown> {
  if (f.esquemaJson) return f.esquemaJson;
  const { $schema, ...esquema } = z.toJSONSchema(z.object(f.schema)) as Record<string, unknown>;
  void $schema;
  return esquema;
}

async function postarJson(url: string, cabecalhos: Record<string, string>, corpo: unknown, rotulo: string): Promise<any> {
  const resposta = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...cabecalhos },
    body: JSON.stringify(corpo),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const texto = await resposta.text();
  if (!resposta.ok) throw new Error(`${rotulo} respondeu HTTP ${resposta.status}: ${texto.slice(0, 500)}`);
  return JSON.parse(texto);
}

/* ------------------------------ OpenRouter ------------------------------ */

/**
 * OpenRouter usa a API no formato OpenAI. O modelo padrão é o Gemma 4 gratuito, com ferramentas e imagens.
 * `openrouter/free` escolhe um modelo gratuito disponível por requisição; o nome real aparece em `model` na resposta.
 */
export const MODELO_PADRAO_OPENROUTER = "google/gemma-4-26b-a4b-it:free";
/** Modelos reserva, tentados pelo OpenRouter quando o principal falha (ex.: limite de uso gratuito). */
export const MODELOS_RESERVA_OPENROUTER = ["nvidia/nemotron-3.5-super-vl:free", "openrouter/free"];
const ESPERAS_429_MS = [1500, 3000];

/** Limpa a chave colada: espaços, quebras de linha e o prefixo "Bearer " copiado junto. */
export function normalizarChave(bruta: string): string {
  return bruta.trim().replace(/^bearer\s+/i, "").trim();
}

export function criarOpenRouter(chaveBruta: string, modelo = process.env.OPENROUTER_MODEL ?? MODELO_PADRAO_OPENROUTER): Provedor {
  const chave = normalizarChave(chaveBruta);
  if (!chave) throw new Error("OPENROUTER_API_KEY está vazia no servidor. Cole a chave do OpenRouter no campo, sem espaços.");
  const cabecalhos = {
    authorization: `Bearer ${chave}`,
    "http-referer": process.env.PUBLIC_URL ?? "https://bender-3d-mcp.vercel.app",
    "x-title": "bender-3d-mcp",
  };

  return {
    nome: "openrouter",
    modelo,
    async enviar(sistema, ferramentas, instrucao, historico, imagens = []) {
      const mensagens: Record<string, unknown>[] = [
        { role: "system", content: sistema },
        {
          role: "user",
          content: imagens.length
            ? [
                { type: "text", text: instrucao },
                ...imagens.map((i) => ({ type: "image_url", image_url: { url: `data:${i.mimeType};base64,${i.data}` } })),
              ]
            : instrucao,
        },
      ];
      for (const passo of historico) {
        if (passo.tipo === "assistente") {
          mensagens.push({
            role: "assistant",
            content: passo.textos.join("\n") || null,
            ...(passo.chamadas.length
              ? {
                  tool_calls: passo.chamadas.map((c) => ({
                    id: c.id,
                    type: "function",
                    function: { name: c.nome, arguments: JSON.stringify(c.argumentos ?? {}) },
                  })),
                }
              : {}),
          });
        } else {
          const imagensResultado: Record<string, unknown>[] = [];
          for (const item of passo.itens) {
            const textos = item.conteudo
              .map((c) => (c.type === "text" ? c.text : c.type === "resource" ? `[arquivo ${c.resource.uri}]` : "[imagem anexada abaixo]"))
              .join("\n");
            mensagens.push({ role: "tool", tool_call_id: item.id, content: item.erro ? `Erro: ${textos}` : textos });
            for (const c of item.conteudo) {
              if (c.type === "image") {
                imagensResultado.push({ type: "image_url", image_url: { url: `data:${c.mimeType};base64,${c.data}` } });
              }
            }
          }
          if (imagensResultado.length) {
            mensagens.push({ role: "user", content: [{ type: "text", text: "Imagem(ns) do resultado:" }, ...imagensResultado] });
          }
        }
      }

      const corpo = {
        model: modelo,
        models: [modelo, ...MODELOS_RESERVA_OPENROUTER.filter((m) => m !== modelo)],
        max_tokens: 4096,
        messages: mensagens,
        ...(ferramentas.length
          ? {
              tools: ferramentas.map((f) => ({
                type: "function",
                function: { name: f.nome, description: f.descricao, parameters: esquemaDe(f) },
              })),
            }
          : {}),
      };
      const dados = await postarJson("https://openrouter.ai/api/v1/chat/completions", cabecalhos, corpo, "OpenRouter").catch(async (erro: Error) => {
        // Limite de uso (429): espera um pouco e tenta de novo, até duas vezes.
        if (!/HTTP 429/.test(erro.message)) throw erro;
        let ultimo = erro;
        for (const espera of ESPERAS_429_MS) {
          await new Promise((r) => setTimeout(r, espera));
          try {
            return await postarJson("https://openrouter.ai/api/v1/chat/completions", cabecalhos, corpo, "OpenRouter");
          } catch (novo) {
            ultimo = novo as Error;
            if (!/HTTP 429/.test(ultimo.message)) throw ultimo;
          }
        }
        throw ultimo;
      });

      const mensagem = dados.choices?.[0]?.message;
      if (!mensagem) throw new Error("OpenRouter não devolveu nenhuma escolha");
      const textos = typeof mensagem.content === "string" && mensagem.content.trim() ? [mensagem.content.trim()] : [];
      const chamadas: Chamada[] = (mensagem.tool_calls ?? []).map((tc: any) => {
        let argumentos: unknown = {};
        try {
          argumentos = JSON.parse(tc.function?.arguments || "{}");
        } catch {
          argumentos = { __json_invalido: String(tc.function?.arguments) };
        }
        return { id: tc.id, nome: tc.function?.name, argumentos };
      });
      return { textos, chamadas };
    },
  };
}

/** Lista os modelos do OpenRouter (endpoint público). Cache de 10 minutos. */
let cacheOpenRouter: { em: number; modelos: ModeloInfo[] } | undefined;
export interface ModeloInfo {
  id: string;
  nome: string;
  contexto: number | null;
  ferramentas: boolean;
  imagens: boolean;
  gratis: boolean;
}
export async function listarModelosOpenRouter(): Promise<ModeloInfo[]> {
  if (cacheOpenRouter && Date.now() - cacheOpenRouter.em < 10 * 60_000) return cacheOpenRouter.modelos;
  const resposta = await fetch("https://openrouter.ai/api/v1/models", { signal: AbortSignal.timeout(15_000) });
  if (!resposta.ok) throw new Error(`OpenRouter respondeu HTTP ${resposta.status} ao listar modelos`);
  const dados = (await resposta.json()) as { data?: any[] };
  const modelos: ModeloInfo[] = (dados.data ?? []).map((m) => ({
    id: String(m.id),
    nome: String(m.name ?? m.id),
    contexto: typeof m.context_length === "number" ? m.context_length : null,
    ferramentas: Array.isArray(m.supported_parameters) && m.supported_parameters.includes("tools"),
    imagens: Array.isArray(m.architecture?.input_modalities) && m.architecture.input_modalities.includes("image"),
    gratis: String(m.pricing?.prompt ?? "") === "0" && String(m.pricing?.completion ?? "") === "0",
  }));
  cacheOpenRouter = { em: Date.now(), modelos };
  return modelos;
}

/* ------------------------------ Anthropic ------------------------------- */

export const MODELOS_ANTHROPIC = ["claude-fable-5-2", "claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"] as const;

export function criarAnthropic(chave: string, modelo = process.env.AGENT_MODEL ?? "claude-sonnet-5-5"): Provedor {
  const chaveLimpa = normalizarChave(chave);
  if (!chaveLimpa) throw new Error("Chave da Anthropic vazia.");
  return {
    nome: "anthropic",
    modelo,
    async enviar(sistema, ferramentas, instrucao, historico, imagens = []) {
      const mensagens: { role: "user" | "assistant"; content: unknown }[] = [
        {
          role: "user",
          content: imagens.length
            ? [
                ...imagens.map((i) => ({ type: "image", source: { type: "base64", media_type: i.mimeType, data: i.data } })),
                { type: "text", text: instrucao },
              ]
            : instrucao,
        },
      ];
      for (const passo of historico) {
        if (passo.tipo === "assistente") {
          mensagens.push({
            role: "assistant",
            content: [
              ...passo.textos.map((t) => ({ type: "text", text: t })),
              ...passo.chamadas.map((c) => ({ type: "tool_use", id: c.id, name: c.nome, input: c.argumentos ?? {} })),
            ],
          });
        } else {
          mensagens.push({
            role: "user",
            content: passo.itens.map((item) => ({
              type: "tool_result",
              tool_use_id: item.id,
              is_error: item.erro || undefined,
              content: item.conteudo.map((c) =>
                c.type === "image"
                  ? { type: "image", source: { type: "base64", media_type: c.mimeType, data: c.data } }
                  : { type: "text", text: c.type === "text" ? c.text : `[arquivo ${c.resource.uri}]` },
              ),
            })),
          });
        }
      }

      const dados = await postarJson(
        "https://api.anthropic.com/v1/messages",
        { "x-api-key": chaveLimpa, "anthropic-version": "2023-06-01" },
        {
          model: modelo,
          max_tokens: 4096,
          system: sistema,
          ...(ferramentas.length
            ? { tools: ferramentas.map((f) => ({ name: f.nome, description: f.descricao, input_schema: esquemaDe(f) })) }
            : {}),
          messages: mensagens,
        },
        "API da Anthropic",
      );

      const blocos = (dados.content ?? []) as { type: string; [k: string]: any }[];
      return {
        textos: blocos.filter((b) => b.type === "text").map((b) => String(b.text).trim()).filter(Boolean),
        chamadas: blocos
          .filter((b) => b.type === "tool_use")
          .map((b) => ({ id: String(b.id), nome: String(b.name), argumentos: b.input ?? {} })),
      };
    },
  };
}

/**
 * Escolhe o provedor com a configuração do servidor: AGENT_PROVIDER força um; senão usa OpenRouter se houver chave,
 * caindo para Anthropic.
 */
export function escolherProvedor(): Provedor {
  const forcado = process.env.AGENT_PROVIDER;
  const chaveOr = process.env.OPENROUTER_API_KEY;
  const chaveAn = process.env.ANTHROPIC_API_KEY;
  if (forcado === "anthropic") {
    if (!chaveAn) throw new Error("AGENT_PROVIDER=anthropic exige ANTHROPIC_API_KEY");
    return criarAnthropic(chaveAn);
  }
  if (forcado === "openrouter" || chaveOr) {
    if (!chaveOr) throw new Error("AGENT_PROVIDER=openrouter exige OPENROUTER_API_KEY");
    return criarOpenRouter(chaveOr);
  }
  if (chaveAn) return criarAnthropic(chaveAn);
  throw new Error("Agente indisponível: defina OPENROUTER_API_KEY (recomendado) ou ANTHROPIC_API_KEY");
}

/**
 * Provedor escolhido pelo usuário no chat. A chave pode vir na requisição (só vale para ela, não é guardada);
 * sem ela, usa a do servidor. O modelo é opcional: sem ele, usa o padrão do provedor.
 */
export function criarProvedorEscolhido(opcao: { provedor: "openrouter" | "anthropic"; modelo?: string; chave?: string }): Provedor {
  if (opcao.provedor === "anthropic") {
    const chave = opcao.chave ?? process.env.ANTHROPIC_API_KEY;
    if (!chave) throw new Error("Informe a chave da Anthropic no campo da API, ou defina ANTHROPIC_API_KEY no servidor.");
    return criarAnthropic(chave, opcao.modelo ?? process.env.AGENT_MODEL ?? "claude-sonnet-5-5");
  }
  const chave = opcao.chave ?? process.env.OPENROUTER_API_KEY;
  if (!chave) throw new Error("Informe a chave do OpenRouter no campo da API, ou defina OPENROUTER_API_KEY no servidor.");
  return criarOpenRouter(chave, opcao.modelo ?? process.env.OPENROUTER_MODEL ?? MODELO_PADRAO_OPENROUTER);
}
