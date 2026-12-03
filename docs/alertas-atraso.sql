-- ALERTA DE ATRASO DE ENTREGAS (03/12/2026)
-- Rodar UMA vez no SQL Editor do Supabase. Só cria tabelas novas (não mexe em nada existente).
-- Tudo FECHADO: RLS ligada e sem policy = só a service key (Netlify functions) lê e escreve.

-- 1) Limite por status (minutos). Editável pela tela /alertas.html (diretoria/gerência).
create table if not exists public.alertas_atraso_config (
  status        text primary key,
  rotulo        text not null,
  ordem         int  not null default 0,
  minutos       int  not null default 15 check (minutos between 1 and 240),
  ativo         boolean not null default true,
  atualizado_por text,
  atualizado_em timestamptz not null default now()
);
insert into public.alertas_atraso_config (status, rotulo, ordem, minutos) values
  ('pendente',   'Pendente (sem motoboy)',        1, 15),
  ('a_caminho',  'A caminho da coleta',           2, 15),
  ('em_coleta',  'Em coleta (no local)',          3, 15),
  ('entregando', 'Entregando',                    4, 15)
on conflict (status) do nothing;

-- 2) Corridas em andamento que o monitor está acompanhando (1 linha por corrida).
--    "desde" = quando a corrida entrou no status atual. alertado_em preenchido = alerta aberto.
create table if not exists public.alertas_atraso_estado (
  cidade        text not null,
  corrida_id    text not null,
  status        text not null,          -- pendente | a_caminho | em_coleta | entregando
  status_machine text,                  -- código da Machine (P, G, D, T, A, E)
  desde         timestamptz not null,
  condutor      text,
  cliente       text,
  alertado_em   timestamptz,
  visto_por     text,
  visto_nome    text,
  visto_em      timestamptz,
  atualizado_em timestamptz not null default now(),
  primary key (cidade, corrida_id)
);
create index if not exists alertas_atraso_estado_alertado on public.alertas_atraso_estado (alertado_em) where alertado_em is not null;

-- 3) Histórico de alertas (pra relatório depois: quantos atrasos, em que status, quanto durou).
create table if not exists public.alertas_atraso_log (
  id            bigserial primary key,
  cidade        text not null,
  corrida_id    text not null,
  status        text not null,
  desde         timestamptz not null,
  limite_min    int not null,
  alertado_em   timestamptz not null default now(),
  resolvido_em  timestamptz,
  visto_nome    text,
  visto_em      timestamptz,
  unique (cidade, corrida_id, status, desde)
);
create index if not exists alertas_atraso_log_alertado on public.alertas_atraso_log (alertado_em desc);

-- 4) Saúde do monitor (cada rodada de 1 em 1 minuto). Limpa sozinho (guarda 2 dias).
create table if not exists public.alertas_atraso_execucoes (
  id          bigserial primary key,
  rodou_em    timestamptz not null default now(),
  duracao_ms  int,
  ativos      int,
  abertos     int,
  novos       int,
  cidades     jsonb,
  erros       jsonb,
  amostra     jsonb
);
create index if not exists alertas_atraso_execucoes_rodou on public.alertas_atraso_execucoes (rodou_em desc);

alter table public.alertas_atraso_config     enable row level security;
alter table public.alertas_atraso_estado     enable row level security;
alter table public.alertas_atraso_log        enable row level security;
alter table public.alertas_atraso_execucoes  enable row level security;
revoke all on public.alertas_atraso_config, public.alertas_atraso_estado, public.alertas_atraso_log, public.alertas_atraso_execucoes from anon, authenticated;
revoke all on sequence public.alertas_atraso_log_id_seq, public.alertas_atraso_execucoes_id_seq from anon, authenticated;
