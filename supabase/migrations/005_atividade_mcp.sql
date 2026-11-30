-- Registro mínimo de execução de ferramentas MCP para observabilidade compartilhada.
-- Não armazena argumentos, resultados, arquivos, tokens ou mensagens de erro.

create table if not exists public.mcp_tool_events (
  id uuid primary key,
  tool_name text not null,
  tool_title text not null,
  source text not null default 'mcp' check (source = 'mcp'),
  status text not null check (status in ('running', 'succeeded', 'failed')),
  started_at timestamptz not null,
  finished_at timestamptz,
  duration_ms integer check (duration_ms is null or duration_ms >= 0),
  instance_id uuid not null
);

create index if not exists mcp_tool_events_started_at_idx
  on public.mcp_tool_events (started_at desc);

create index if not exists mcp_tool_events_status_started_at_idx
  on public.mcp_tool_events (status, started_at desc);

alter table public.mcp_tool_events enable row level security;

-- Apenas o backend, usando SUPABASE_SERVICE_ROLE_KEY, pode ler e gravar estes eventos.
revoke all on table public.mcp_tool_events from anon, authenticated;
grant select, insert, update, delete on table public.mcp_tool_events to service_role;
