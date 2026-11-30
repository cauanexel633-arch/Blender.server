import postgres, { type Sql } from "postgres";
let client: Sql | undefined;
let ready: Promise<void> | undefined;
export const bancoConfigurado = () => Boolean(process.env.DATABASE_URL);
export function obterBanco(): Sql {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL não configurada.");
  if (!client) client = postgres(process.env.DATABASE_URL, { max: 1, idle_timeout: 20, connect_timeout: 10, prepare: false, ssl: "require" });
  return client;
}
export async function inicializarBanco(): Promise<void> {
  if (!ready) ready = (async () => {
    await obterBanco().unsafe(`
      CREATE TABLE IF NOT EXISTS cenas (id TEXT PRIMARY KEY, dados JSONB NOT NULL, criada_em TIMESTAMPTZ, atualizada_em TIMESTAMPTZ, inserida_em TIMESTAMPTZ NOT NULL DEFAULT NOW());
      CREATE INDEX IF NOT EXISTS cenas_atualizada_idx ON cenas (atualizada_em DESC NULLS LAST);
      CREATE TABLE IF NOT EXISTS desenhos (id TEXT PRIMARY KEY, dados JSONB NOT NULL, criada_em TIMESTAMPTZ, atualizada_em TIMESTAMPTZ, inserida_em TIMESTAMPTZ NOT NULL DEFAULT NOW());
      CREATE INDEX IF NOT EXISTS desenhos_atualizada_idx ON desenhos (atualizada_em DESC NULLS LAST);
      CREATE TABLE IF NOT EXISTS interfaces (id TEXT PRIMARY KEY, dados JSONB NOT NULL, criada_em TIMESTAMPTZ, atualizada_em TIMESTAMPTZ, inserida_em TIMESTAMPTZ NOT NULL DEFAULT NOW());
      CREATE INDEX IF NOT EXISTS interfaces_atualizada_idx ON interfaces (atualizada_em DESC NULLS LAST);
      CREATE TABLE IF NOT EXISTS referencias (id TEXT PRIMARY KEY, dados JSONB NOT NULL, criada_em TIMESTAMPTZ, atualizada_em TIMESTAMPTZ, inserida_em TIMESTAMPTZ NOT NULL DEFAULT NOW());
      CREATE INDEX IF NOT EXISTS referencias_atualizada_idx ON referencias (atualizada_em DESC NULLS LAST);
      CREATE TABLE IF NOT EXISTS mcp_tool_events (id TEXT PRIMARY KEY, tool_name TEXT NOT NULL, tool_title TEXT NOT NULL, source TEXT NOT NULL DEFAULT 'mcp', status TEXT NOT NULL CHECK (status IN ('running','succeeded','failed')), started_at TIMESTAMPTZ NOT NULL, finished_at TIMESTAMPTZ, duration_ms BIGINT, instance_id TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS mcp_tool_events_started_idx ON mcp_tool_events (started_at DESC);
    `);
  })().catch(e => { ready = undefined; throw e; });
  return ready;
}
export async function verificarBanco(): Promise<boolean> {
  try { await inicializarBanco(); await obterBanco().unsafe("SELECT 1"); return true; } catch { return false; }
}
