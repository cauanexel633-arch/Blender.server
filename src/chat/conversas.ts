import { obterSupabase } from "../supabase.js";
import type { ConversaExport, MensagemExport } from "./exportar.js";

export interface ResumoConversa {
  id: string;
  titulo: string;
  provedor: string;
  modelo: string | null;
  criada_em: string;
  atualizada_em: string;
}

function banco() {
  const db = obterSupabase();
  if (!db) throw new Error("Histórico precisa do Supabase configurado (SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY).");
  return db;
}

/** true quando há Supabase; sem ele o chat funciona, mas não guarda histórico. */
export const historicoAtivo = (): boolean => Boolean(obterSupabase());

export async function criarConversa(titulo: string, provedor: string, modelo: string | undefined, notionPaginaId?: string): Promise<string> {
  const { data, error } = await banco()
    .from("conversas")
    .insert({ titulo: titulo.slice(0, 120) || "Nova conversa", provedor, modelo: modelo ?? null, notion_pagina_id: notionPaginaId ?? null })
    .select("id")
    .single();
  if (error) throw new Error(`Supabase: ${error.message}`);
  return String(data.id);
}

export async function existeConversa(id: string): Promise<{ notion_pagina_id: string | null } | null> {
  const { data, error } = await banco().from("conversas").select("id, notion_pagina_id").eq("id", id).maybeSingle();
  if (error) throw new Error(`Supabase: ${error.message}`);
  return data ? { notion_pagina_id: data.notion_pagina_id ?? null } : null;
}

export async function salvarMensagem(conversaId: string, papel: "usuario" | "assistente", conteudo: string, ferramentas: unknown[] = []) {
  const db = banco();
  const { error } = await db.from("mensagens").insert({ conversa_id: conversaId, papel, conteudo, ferramentas });
  if (error) throw new Error(`Supabase: ${error.message}`);
  await db.from("conversas").update({ atualizada_em: new Date().toISOString() }).eq("id", conversaId);
}

/** Últimas mensagens da conversa, em ordem cronológica. */
export async function ultimasMensagens(conversaId: string, limite = 20): Promise<MensagemExport[]> {
  const { data, error } = await banco()
    .from("mensagens")
    .select("papel, conteudo, criada_em")
    .eq("conversa_id", conversaId)
    .order("criada_em", { ascending: false })
    .limit(limite);
  if (error) throw new Error(`Supabase: ${error.message}`);
  return (data ?? []).reverse().map((m) => ({ papel: m.papel, conteudo: m.conteudo, criada_em: m.criada_em }));
}

export async function listarConversas(limite = 50): Promise<ResumoConversa[]> {
  const { data, error } = await banco()
    .from("conversas")
    .select("id, titulo, provedor, modelo, criada_em, atualizada_em")
    .order("atualizada_em", { ascending: false })
    .limit(Math.min(limite, 200));
  if (error) throw new Error(`Supabase: ${error.message}`);
  return (data ?? []) as ResumoConversa[];
}

export async function obterConversaCompleta(id: string): Promise<ConversaExport | null> {
  const db = banco();
  const { data: c, error: e1 } = await db.from("conversas").select("*").eq("id", id).maybeSingle();
  if (e1) throw new Error(`Supabase: ${e1.message}`);
  if (!c) return null;
  const { data: m, error: e2 } = await db
    .from("mensagens")
    .select("papel, conteudo, criada_em")
    .eq("conversa_id", id)
    .order("criada_em", { ascending: true });
  if (e2) throw new Error(`Supabase: ${e2.message}`);
  return {
    id: String(c.id),
    titulo: c.titulo,
    provedor: c.provedor,
    modelo: c.modelo ?? null,
    criada_em: c.criada_em,
    mensagens: (m ?? []) as MensagemExport[],
  };
}

export async function apagarConversa(id: string): Promise<boolean> {
  const { data, error } = await banco().from("conversas").delete().eq("id", id).select("id");
  if (error) throw new Error(`Supabase: ${error.message}`);
  return (data ?? []).length > 0;
}
