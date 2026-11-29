-- Chat: histórico de conversas, integrações (servidores MCP e habilidades) e vínculo com o Notion.
-- Acesso só pelo servidor (chave service_role, que ignora RLS). Sem políticas públicas.

create table if not exists public.conversas (
  id uuid primary key default gen_random_uuid(),
  titulo text not null default 'Nova conversa',
  provedor text not null,
  modelo text,
  notion_pagina_id text,
  criada_em timestamptz not null default now(),
  atualizada_em timestamptz not null default now()
);
create index if not exists conversas_atualizada_idx on public.conversas (atualizada_em desc);

create table if not exists public.mensagens (
  id uuid primary key default gen_random_uuid(),
  conversa_id uuid not null references public.conversas (id) on delete cascade,
  papel text not null check (papel in ('usuario', 'assistente')),
  conteudo text not null default '',
  ferramentas jsonb not null default '[]'::jsonb,
  criada_em timestamptz not null default now()
);
create index if not exists mensagens_conversa_idx on public.mensagens (conversa_id, criada_em);

-- "cabecalhos" pode guardar tokens de acesso de servidores MCP: por isso o RLS fica ligado e sem políticas.
create table if not exists public.integracoes (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('mcp', 'habilidade')),
  nome text not null,
  url text not null,
  cabecalhos jsonb not null default '{}'::jsonb,
  criada_em timestamptz not null default now()
);

alter table public.conversas enable row level security;
alter table public.mensagens enable row level security;
alter table public.integracoes enable row level security;
