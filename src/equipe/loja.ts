import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { JobEquipe } from "./fluxo.js";

export interface LojaEquipes {
  /** false quando os jobs vivem só na memória desta instância. */
  readonly persistente: boolean;
  obter(id: string): Promise<JobEquipe | null>;
  salvar(job: JobEquipe): Promise<void>;
}

export class LojaMemoriaEquipes implements LojaEquipes {
  readonly persistente = false;
  private readonly jobs = new Map<string, JobEquipe>();
  async obter(id: string): Promise<JobEquipe | null> {
    const j = this.jobs.get(id);
    return j ? structuredClone(j) : null;
  }
  async salvar(job: JobEquipe): Promise<void> {
    this.jobs.set(job.id, structuredClone(job));
  }
}

const TABELA = "equipes";

/** Jobs em Postgres (tabela `equipes`, RLS ligado sem políticas públicas). */
class LojaSupabaseEquipes implements LojaEquipes {
  readonly persistente = true;
  constructor(private readonly db: SupabaseClient) {}
  async obter(id: string): Promise<JobEquipe | null> {
    const { data, error } = await this.db.from(TABELA).select("dados").eq("id", id).maybeSingle();
    if (error) throw new Error(`Supabase: ${error.message}`);
    return data ? (data.dados as JobEquipe) : null;
  }
  async salvar(job: JobEquipe): Promise<void> {
    const { error } = await this.db.from(TABELA).upsert({ id: job.id, dados: job, atualizado_em: job.atualizado_em });
    if (error) throw new Error(`Supabase: ${error.message}`);
  }
}

let instancia: LojaEquipes | undefined;

export function obterLojaEquipes(): LojaEquipes {
  if (instancia) return instancia;
  const url = process.env.SUPABASE_URL;
  const chave = process.env.SUPABASE_SERVICE_ROLE_KEY;
  instancia =
    url && chave
      ? new LojaSupabaseEquipes(createClient(url, chave, { auth: { persistSession: false, autoRefreshToken: false } }))
      : new LojaMemoriaEquipes();
  return instancia;
}

export function definirLojaEquipes(loja: LojaEquipes | undefined): void {
  instancia = loja;
}
