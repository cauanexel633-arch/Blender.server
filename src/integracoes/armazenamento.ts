import { randomUUID } from "node:crypto";
import { z } from "zod";
import { obterSupabase } from "../supabase.js";
import { validarUrlPublica } from "../web/busca.js";

export const Integracao = z.object({
  id: z.string(),
  tipo: z.enum(["mcp", "habilidade"]),
  nome: z.string(),
  url: z.string(),
  cabecalhos: z.record(z.string(), z.string()).default({}),
});
export type Integracao = z.infer<typeof Integracao>;

export const NovaIntegracao = z.object({
  tipo: z.enum(["mcp", "habilidade"]),
  nome: z.string().min(1).max(80),
  url: z.string().url().max(500),
  /** Token opcional de acesso ao servidor MCP (vai no cabeçalho Authorization). */
  token: z.string().max(500).optional(),
});

function bancoObrigatorio() {
  const db = obterSupabase();
  if (!db) throw new Error("Integrações precisam do Supabase configurado (SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY).");
  return db;
}

export async function listarIntegracoes(): Promise<Integracao[]> {
  const { data, error } = await bancoObrigatorio().from("integracoes").select("*").order("criada_em", { ascending: false });
  if (error) throw new Error(`Supabase: ${error.message}`);
  return (data ?? []).map((l) => Integracao.parse({ id: l.id, tipo: l.tipo, nome: l.nome, url: l.url, cabecalhos: l.cabecalhos }));
}

export async function obterIntegracoes(ids: string[]): Promise<Integracao[]> {
  if (!ids.length) return [];
  const { data, error } = await bancoObrigatorio().from("integracoes").select("*").in("id", ids);
  if (error) throw new Error(`Supabase: ${error.message}`);
  return (data ?? []).map((l) => Integracao.parse({ id: l.id, tipo: l.tipo, nome: l.nome, url: l.url, cabecalhos: l.cabecalhos }));
}

/** Salva uma integração depois de validar a URL (sem endereços internos). */
export async function adicionarIntegracao(entrada: z.infer<typeof NovaIntegracao>): Promise<Integracao> {
  const dados = NovaIntegracao.parse(entrada);
  await validarUrlPublica(dados.url);
  const id = randomUUID();
  const cabecalhos: Record<string, string> = dados.token ? { Authorization: `Bearer ${dados.token}` } : {};
  const { error } = await bancoObrigatorio()
    .from("integracoes")
    .insert({ id, tipo: dados.tipo, nome: dados.nome, url: dados.url, cabecalhos });
  if (error) throw new Error(`Supabase: ${error.message}`);
  return { id, tipo: dados.tipo, nome: dados.nome, url: dados.url, cabecalhos };
}

export async function removerIntegracao(id: string): Promise<boolean> {
  const { data, error } = await bancoObrigatorio().from("integracoes").delete().eq("id", id).select("id");
  if (error) throw new Error(`Supabase: ${error.message}`);
  return (data ?? []).length > 0;
}
