import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const TABELA = "mcp_tool_events";
const LIMITE_MEMORIA = 500;
const INSTANCE_ID = randomUUID();
const TIMEOUT_SUPABASE_MS = 1800;

export type StatusAtividadeMcp = "running" | "succeeded" | "failed";

export interface AtividadeMcp {
  id: string;
  tool_name: string;
  tool_title: string;
  source: "mcp";
  status: StatusAtividadeMcp;
  started_at: string;
  finished_at: string | null;
  duration_ms: number | null;
  instance_id: string;
}

interface ResultadoAtividades {
  atividades: AtividadeMcp[];
  compartilhada: boolean;
}

let cliente: SupabaseClient | null | undefined;
let avisoSupabaseEmitido = false;
let supabaseIndisponivel = false;
const atividadesLocais = new Map<string, AtividadeMcp>();

function obterCliente(): SupabaseClient | null {
  if (supabaseIndisponivel) return null;
  if (cliente !== undefined) return cliente;

  const url = process.env.SUPABASE_URL;
  const chave = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (url && chave) {
    try {
      cliente = createClient(url, chave, { auth: { persistSession: false, autoRefreshToken: false } });
    } catch {
      // Configuração inválida também deve cair em memória, sem impedir ferramentas MCP.
      cliente = null;
      avisarFalhaSupabase();
    }
  } else {
    cliente = null;
  }

  return cliente;
}

function guardarLocal(atividade: AtividadeMcp): void {
  atividadesLocais.set(atividade.id, atividade);

  while (atividadesLocais.size > LIMITE_MEMORIA) {
    const idMaisAntigo = atividadesLocais.keys().next().value;
    if (!idMaisAntigo) break;
    atividadesLocais.delete(idMaisAntigo);
  }
}

function avisarFalhaSupabase(): void {
  if (avisoSupabaseEmitido) return;
  avisoSupabaseEmitido = true;
  supabaseIndisponivel = true;
  // Nunca registrar argumentos, resultados ou mensagens de erro das ferramentas.
  console.warn("[observabilidade-mcp] Persistência compartilhada indisponível; usando memória local.");
}

/**
 * Registra o início antes da execução da ferramenta para que outras instâncias
 * possam visualizar uma operação ainda em andamento.
 */
export async function iniciarAtividadeMcp(toolName: string, toolTitle: string): Promise<string> {
  const id = randomUUID();
  const atividade: AtividadeMcp = {
    id,
    tool_name: toolName,
    tool_title: toolTitle,
    source: "mcp",
    status: "running",
    started_at: new Date().toISOString(),
    finished_at: null,
    duration_ms: null,
    instance_id: INSTANCE_ID,
  };

  guardarLocal(atividade);

  const db = obterCliente();
  if (db) {
    try {
      const { error } = await db
        .from(TABELA)
        .insert(atividade)
        .abortSignal(AbortSignal.timeout(TIMEOUT_SUPABASE_MS));
      if (error) avisarFalhaSupabase();
    } catch {
      avisarFalhaSupabase();
    }
  }

  return id;
}

/** Finaliza o evento sem armazenar o conteúdo do erro ou o retorno da ferramenta. */
export async function finalizarAtividadeMcp(
  id: string,
  status: Exclude<StatusAtividadeMcp, "running">,
): Promise<void> {
  const anterior = atividadesLocais.get(id);
  const finalizadoEm = new Date().toISOString();
  const duracao = anterior
    ? Math.max(0, Date.parse(finalizadoEm) - Date.parse(anterior.started_at))
    : null;

  if (anterior) {
    guardarLocal({
      ...anterior,
      status,
      finished_at: finalizadoEm,
      duration_ms: duracao,
    });
  }

  const db = obterCliente();
  if (db) {
    try {
      const { error } = await db
        .from(TABELA)
        .update({ status, finished_at: finalizadoEm, duration_ms: duracao })
        .eq("id", id)
        .abortSignal(AbortSignal.timeout(TIMEOUT_SUPABASE_MS));
      if (error) avisarFalhaSupabase();
    } catch {
      avisarFalhaSupabase();
    }
  }
}

/**
 * Lista atividade recente. Supabase fornece visão compartilhada entre instâncias;
 * sem Supabase ou sem a migração, devolve apenas os eventos desta instância.
 */
export async function listarAtividadesMcp(limite = 50): Promise<ResultadoAtividades> {
  const seguro = Math.min(100, Math.max(1, Math.floor(limite)));
  const db = obterCliente();

  if (db) {
    try {
      const { data, error } = await db
        .from(TABELA)
        .select("id,tool_name,tool_title,source,status,started_at,finished_at,duration_ms,instance_id")
        .order("started_at", { ascending: false })
        .limit(seguro)
        .abortSignal(AbortSignal.timeout(TIMEOUT_SUPABASE_MS));

      if (!error && data) {
        return { atividades: data as AtividadeMcp[], compartilhada: true };
      }
      avisarFalhaSupabase();
    } catch {
      avisarFalhaSupabase();
    }
  }

  const atividades = [...atividadesLocais.values()]
    .sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at))
    .slice(0, seguro);

  return { atividades, compartilhada: false };
}
