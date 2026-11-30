create table if not exists public.equipes (
  id text primary key,
  dados jsonb not null,
  atualizado_em timestamptz not null default now()
);

alter table public.equipes enable row level security;
