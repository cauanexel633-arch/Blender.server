import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { EstadoAluno } from "./motor.js";

/** O estado do aluno usa a tabela `equipes` (id texto + JSON), com um id próprio. */
export const ID_ALUNO = "aluno-modelagem3d";
const TABELA = "equipes";

export interface LojaAluno {
  readonly persistente: boolean;
  obter(): Promise<EstadoAluno | null>;
  salvar(estado: EstadoAluno): Promise<void>;
}

export class LojaMemoriaAluno implements LojaAluno {
  readonly persistente = false;
  private estado: EstadoAluno | null = null;
  async obter(): Promise<EstadoAluno | null> {
    return this.estado ? structuredClone(this.estado) : null;
  }
  async salvar(estado: EstadoAluno): Promise<void> {
    this.estado = structuredClone(estado);
  }
}

class LojaSupabaseAluno implements LojaAluno {
  readonly persistente = true;
  constructor(private readonly db: SupabaseClient) {}
  async obter(): Promise<EstadoAluno | null> {
    const { data, error } = await this.db.from(TABELA).select("dados").eq("id", ID_ALUNO).maybeSingle();
    if (error) throw new Error(`Supabase: ${error.message}`);
    return data ? (data.dados as EstadoAluno) : null;
  }
  async salvar(estado: EstadoAluno): Promise<void> {
    const { error } = await this.db.from(TABELA).upsert({ id: ID_ALUNO, dados: estado, atualizado_em: estado.atualizado_em });
    if (error) throw new Error(`Supabase: ${error.message}`);
  }
}

let instancia: LojaAluno | undefined;

export function obterLojaAluno(): LojaAluno {
  if (instancia) return instancia;
  const url = process.env.SUPABASE_URL;
  const chave = process.env.SUPABASE_SERVICE_ROLE_KEY;
  instancia =
    url && chave
      ? new LojaSupabaseAluno(createClient(url, chave, { auth: { persistSession: false, autoRefreshToken: false } }))
      : new LojaMemoriaAluno();
  return instancia;
}

export function definirLojaAluno(loja: LojaAluno | undefined): void {
  instancia = loja;
}
