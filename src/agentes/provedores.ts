import { z } from "zod";
import type { Conteudo, Ferramenta } from "../ferramentas/tipos.js";
import { tempoRestanteMs } from "./orcamento.js";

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

export interface Provedor {
  nome: "nvidia" | "groq" | "gemini" | "openrouter" | "anthropic";
  modelo: string;
  enviar(sistema: string, ferramentas: Ferramenta[], instrucao: string, historico: Passo[]): Promise<Turno>;
}

const TIMEOUT_MS = 55_000;
const ESPERAS_429_MS = [1500, 3000];

function esquemaDe(f: Ferramenta): Record<string, unknown> {
  const { $schema, ...esquema } = z.toJSONSchema(z.object(f.schema)) as Record<string, unknown>;
  void $schema;
  return esquema;
}

export const ERRO_SEM_TEMPO = "tempo da chamada esgotado; chame equipe_passo de novo para continuar";

async function postarJson(url: string, cabecalhos: Record<string, string>, corpo: unknown, rotulo: string): Promise<any> {
  const restante = tempoRestanteMs();
  if (restante !== null && restante < 3_000) throw new Error(`${rotulo}: ${ERRO_SEM_TEMPO}`);
  const limite = restante === null ? TIMEOUT_MS : Math.min(TIMEOUT_MS, restante);
  let resposta: Response;
  try {
    resposta = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...cabecalhos },
      body: JSON.stringify(corpo),
      signal: AbortSignal.timeout(limite),
    });
  } catch (erro) {
    if ((erro as Error).name === "TimeoutError") throw new Error(`${rotulo}: ${ERRO_SEM_TEMPO}`);
    throw erro;
  }
  const texto = await resposta.text();
  if (!resposta.ok) throw new Error(`${rotulo} respondeu HTTP ${resposta.status}: ${texto.slice(0, 500)}`);
  return JSON.parse(texto);
}

/** Repete a chamada após HTTP 429 (limite de uso), até duas vezes. */
async function postarComEspera(url: string, cabecalhos: Record<string, string>, corpo: unknown, rotulo: string): Promise<any> {
  try {
    return await postarJson(url, cabecalhos, corpo, rotulo);
  } catch (erro) {
    if (!/HTTP 429/.test((erro as Error).message)) throw erro;
    let ultimo = erro as Error;
    for (const espera of ESPERAS_429_MS) {
      await new Promise((r) => setTimeout(r, espera));
      try {
        return await postarJson(url, cabecalhos, corpo, rotulo);
      } catch (novo) {
        ultimo = novo as Error;
        if (!/HTTP 429/.test(ultimo.message)) throw ultimo;
      }
    }
    throw ultimo;
  }
}

/* ------------------- Formato OpenAI (NVIDIA e OpenRouter) ------------------- */

/** Converte o histórico neutro para mensagens OpenAI. Sem suporte a imagem, as imagens viram um aviso de texto. */
function mensagensOpenAI(sistema: string, instrucao: string, historico: Passo[], aceitaImagens: boolean) {
  const mensagens: Record<string, unknown>[] = [
    { role: "system", content: sistema },
    { role: "user", content: instrucao },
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
      const imagens: Record<string, unknown>[] = [];
      for (const item of passo.itens) {
        const textos = item.conteudo
          .map((c) =>
            c.type === "text"
              ? c.text
              : c.type === "resource"
                ? `[arquivo ${c.resource.uri}]`
                : aceitaImagens
                  ? "[imagem anexada abaixo]"
                  : "[imagem omitida: este modelo não recebe imagens; use as medidas do texto]",
          )
          .join("\n");
        mensagens.push({ role: "tool", tool_call_id: item.id, content: item.erro ? `Erro: ${textos}` : textos });
        if (aceitaImagens) {
          for (const c of item.conteudo) {
            if (c.type === "image") imagens.push({ type: "image_url", image_url: { url: `data:${c.mimeType};base64,${c.data}` } });
          }
        }
      }
      if (imagens.length) {
        mensagens.push({ role: "user", content: [{ type: "text", text: "Imagem(ns) do resultado:" }, ...imagens] });
      }
    }
  }
  return mensagens;
}

function ferramentasOpenAI(ferramentas: Ferramenta[]) {
  return ferramentas.map((f) => ({ type: "function", function: { name: f.nome, description: f.descricao, parameters: esquemaDe(f) } }));
}

/** Lê a primeira escolha da resposta OpenAI: textos e chamadas de ferramenta. */
function interpretarOpenAI(dados: any, rotulo: string): Turno {
  const mensagem = dados.choices?.[0]?.message;
  if (!mensagem) throw new Error(`${rotulo} não devolveu nenhuma escolha`);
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
}

/* ----------------- Provedores OpenAI-compatíveis (reserva) ----------------- */

export interface ConfigCompativel {
  nome: "groq" | "gemini";
  url: string;
  chave: string;
  modelo: string;
  /** Só envia imagens quando o modelo tem visão; senão a imagem vira aviso de texto. */
  aceitaImagens: boolean;
}

export function criarCompativel(config: ConfigCompativel): Provedor {
  const chave = normalizarChave(config.chave);
  if (!chave) throw new Error(`${config.nome.toUpperCase()}_API_KEY está vazia no servidor.`);
  const cabecalhos = { authorization: `Bearer ${chave}`, accept: "application/json" };
  return {
    nome: config.nome,
    modelo: config.modelo,
    async enviar(sistema, ferramentas, instrucao, historico) {
      const corpo = {
        model: config.modelo,
        max_tokens: 4096,
        messages: mensagensOpenAI(sistema, instrucao, historico, config.aceitaImagens),
        tools: ferramentasOpenAI(ferramentas),
      };
      const dados = await postarComEspera(config.url, cabecalhos, corpo, config.nome);
      return interpretarOpenAI(dados, config.nome);
    },
  };
}

/** Groq (API OpenAI-compatível). Modelo configurável por GROQ_MODEL. Base verificada na documentação. */
export const MODELO_PADRAO_GROQ = "llama-3.3-70b-versatile";
export const URL_GROQ = "https://api.groq.com/openai/v1/chat/completions";
/** Gemini (API OpenAI-compatível). Modelo configurável por GEMINI_MODEL. Base verificada na documentação. */
export const MODELO_PADRAO_GEMINI = "gemini-2.5-flash";
export const URL_GEMINI = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";

/* ------------------------------ NVIDIA ------------------------------ */

/**
 * NVIDIA (API compatível com OpenAI). Modelo de visão: recebe imagens dos renders.
 * Modelos sem "vl" no nome não recebem imagens: elas viram aviso de texto.
 */
export const MODELO_PADRAO_NVIDIA = "nvidia/nemotron-3.5-super-vl-120b-a12b";
export const URL_NVIDIA = "https://integrate.api.nvidia.com/v1/chat/completions";

export function criarNvidia(chaveBruta: string, modelo = process.env.NVIDIA_MODEL ?? MODELO_PADRAO_NVIDIA): Provedor {
  const chave = normalizarChave(chaveBruta);
  if (!chave) throw new Error("NVIDIA_API_KEY está vazia no servidor. Cole a chave da NVIDIA no campo, sem espaços.");
  const cabecalhos = { authorization: `Bearer ${chave}`, accept: "application/json" };
  return {
    nome: "nvidia",
    modelo,
    async enviar(sistema, ferramentas, instrucao, historico) {
      const corpo = {
        model: modelo,
        max_tokens: 4096,
        messages: mensagensOpenAI(sistema, instrucao, historico, /vl/i.test(modelo)),
        tools: ferramentasOpenAI(ferramentas),
      };
      const dados = await postarComEspera(URL_NVIDIA, cabecalhos, corpo, "NVIDIA");
      return interpretarOpenAI(dados, "NVIDIA");
    },
  };
}

/* ------------------------------ OpenRouter ------------------------------ */

export const MODELO_PADRAO_OPENROUTER = "google/gemma-4-26b-a4b-it:free";
/** Modelos reserva, tentados pelo OpenRouter quando o principal falha (ex.: limite de uso gratuito). */
export const MODELOS_RESERVA_OPENROUTER = ["nvidia/nemotron-3.5-super-vl:free", "openrouter/free"];

/** Limpa a chave colada: espaços, quebras de linha e o prefixo "Bearer " copiado junto. */
export function normalizarChave(bruta: string): string {
  return bruta.trim().replace(/^bearer\s+/i, "").trim();
}

export function criarOpenRouter(chaveBruta: string, modelo = process.env.OPENROUTER_MODEL ?? MODELO_PADRAO_OPENROUTER): Provedor {
  const chave = normalizarChave(chaveBruta);
  if (!chave) throw new Error("OPENROUTER_API_KEY está vazia no servidor. Cole a chave do OpenRouter no campo, sem espaços.");
  const cabecalhos = {
    authorization: `Bearer ${chave}`,
    "http-referer": "https://bender-3d-mcp.vercel.app",
    "x-title": "bender-3d-mcp",
  };
  return {
    nome: "openrouter",
    modelo,
    async enviar(sistema, ferramentas, instrucao, historico) {
      const corpo = {
        model: modelo,
        models: [modelo, ...MODELOS_RESERVA_OPENROUTER.filter((m) => m !== modelo)],
        max_tokens: 4096,
        messages: mensagensOpenAI(sistema, instrucao, historico, true),
        tools: ferramentasOpenAI(ferramentas),
      };
      const dados = await postarComEspera("https://openrouter.ai/api/v1/chat/completions", cabecalhos, corpo, "OpenRouter");
      return interpretarOpenAI(dados, "OpenRouter");
    },
  };
}

/* ------------------------------ Anthropic ------------------------------- */

export function criarAnthropic(chave: string, modelo = process.env.AGENT_MODEL ?? "claude-sonnet-5-5"): Provedor {
  return {
    nome: "anthropic",
    modelo,
    async enviar(sistema, ferramentas, instrucao, historico) {
      const mensagens: { role: "user" | "assistant"; content: unknown }[] = [{ role: "user", content: instrucao }];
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
        { "x-api-key": chave, "anthropic-version": "2023-06-01" },
        {
          model: modelo,
          max_tokens: 4096,
          system: sistema,
          tools: ferramentas.map((f) => ({ name: f.nome, description: f.descricao, input_schema: esquemaDe(f) })),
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
 * Escolhe o provedor. AGENT_PROVIDER força um. Sem ele, usa NVIDIA se houver NVIDIA_API_KEY,
 * senão OpenRouter, senão Anthropic.
 */
export function escolherProvedor(): Provedor {
  const forcado = process.env.AGENT_PROVIDER;
  const chaveNv = process.env.NVIDIA_API_KEY;
  const chaveOr = process.env.OPENROUTER_API_KEY;
  const chaveAn = process.env.ANTHROPIC_API_KEY;
  if (forcado === "anthropic") {
    if (!chaveAn) throw new Error("AGENT_PROVIDER=anthropic exige ANTHROPIC_API_KEY");
    return criarAnthropic(chaveAn);
  }
  if (forcado === "openrouter") {
    if (!chaveOr) throw new Error("AGENT_PROVIDER=openrouter exige OPENROUTER_API_KEY");
    return criarOpenRouter(chaveOr);
  }
  if (forcado === "nvidia") {
    if (!chaveNv) throw new Error("AGENT_PROVIDER=nvidia exige NVIDIA_API_KEY");
    return criarNvidia(chaveNv);
  }
  const lista: Provedor[] = [];
  if (chaveNv) {
    lista.push(criarNvidia(chaveNv));
    lista.push(criarNvidia(chaveNv, process.env.NVIDIA_RESERVA_MODEL ?? MODELO_RESERVA_NVIDIA));
  }
  if (process.env.GROQ_API_KEY) {
    lista.push(criarCompativel({ nome: "groq", url: URL_GROQ, chave: process.env.GROQ_API_KEY, modelo: process.env.GROQ_MODEL ?? MODELO_PADRAO_GROQ, aceitaImagens: false }));
  }
  if (process.env.GEMINI_API_KEY) {
    lista.push(criarCompativel({ nome: "gemini", url: URL_GEMINI, chave: process.env.GEMINI_API_KEY, modelo: process.env.GEMINI_MODEL ?? MODELO_PADRAO_GEMINI, aceitaImagens: true }));
  }
  if (chaveOr) {
    lista.push(criarOpenRouter(chaveOr));
    lista.push(criarOpenRouter(chaveOr, "openrouter/free"));
  }
  if (chaveAn) lista.push(criarAnthropic(chaveAn));
  if (lista.length === 0) {
    throw new Error("Agente indisponível: defina NVIDIA_API_KEY (recomendado), GROQ_API_KEY, GEMINI_API_KEY, OPENROUTER_API_KEY ou ANTHROPIC_API_KEY");
  }
  return comReserva(lista[0], lista.slice(1));
}

/** Modelo de texto da NVIDIA usado quando o principal falha (não recebe imagens). */
export const MODELO_RESERVA_NVIDIA = "meta/llama-3.3-70b-instruct";

/**
 * Cadeia de reserva: se um provedor falhar (erro da API, modelo sem ferramentas, limite diário),
 * tenta o próximo. Falta de tempo interrompe a cadeia. Se todos falharem, mostra o erro de cada um.
 */
export function comReserva(principal: Provedor, reservas: Provedor | Provedor[] | null): Provedor {
  const cadeia = [principal, ...(Array.isArray(reservas) ? reservas : reservas ? [reservas] : [])];
  if (cadeia.length === 1) return principal;
  return {
    nome: principal.nome,
    modelo: principal.modelo,
    async enviar(sistema, ferramentas, instrucao, historico) {
      const erros: string[] = [];
      for (const provedor of cadeia) {
        try {
          return await provedor.enviar(sistema, ferramentas, instrucao, historico);
        } catch (erro) {
          const msg = (erro as Error).message ?? String(erro);
          if (msg.includes(ERRO_SEM_TEMPO)) throw erro;
          erros.push(`${provedor.nome}/${provedor.modelo}: ${msg.slice(0, 250)}`);
        }
      }
      throw new Error(erros.join(" | "));
    },
  };
}
