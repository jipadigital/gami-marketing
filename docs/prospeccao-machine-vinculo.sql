-- Vínculo loja da prospecção -> cadastro da empresa na Machine + SALDO de crédito (03/12/2026).
-- Usado pra pintar de ROXO no mapa a loja que recarregou crédito mas nunca pediu.
-- Fechada (RLS sem policy): só a service key (Netlify functions / CRM no servidor) lê e escreve.
create table if not exists public.prospeccao_machine_vinculo (
  loja_id      text primary key,
  cidade_slug  text not null,
  empresa_id   text not null,
  empresa_nome text,
  por          text,                 -- cnpj | telefone | nome
  saldo        numeric,
  saldo_em     timestamptz,
  erro         text,
  criado_em    timestamptz not null default now()
);
create index if not exists prospeccao_machine_vinculo_cidade on public.prospeccao_machine_vinculo (cidade_slug);
alter table public.prospeccao_machine_vinculo enable row level security;
revoke all on public.prospeccao_machine_vinculo from anon, authenticated;

-- Saldo de TODAS as empresas cadastradas e ativas que nunca pediram (pontos pretos do mapa do painel).
-- "recarregou" é sim/não de propósito: o proxy do painel zera campos com "saldo"/"credito" no nome
-- pra quem não pode ver valores, e o roxo precisa funcionar pra todo mundo.
create table if not exists public.machine_empresas_saldo (
  cidade_slug text not null,
  empresa_id  text not null,
  nome        text,
  saldo       numeric,
  recarregou  boolean generated always as (coalesce(saldo, 0) > 0) stored,
  saldo_em    timestamptz,
  erro        text,
  primary key (cidade_slug, empresa_id)
);
alter table public.machine_empresas_saldo enable row level security;
revoke all on public.machine_empresas_saldo from anon, authenticated;

-- 03/12/2026 (pedido do dono): roxo só com saldo >= R$ 20 e crédito PARADO de verdade
-- (cadastrou há mais de 30 dias e nunca pediu, ou parou de pedir há mais de 30 dias).
alter table public.machine_empresas_saldo drop column if exists recarregou;
alter table public.machine_empresas_saldo add column if not exists ultimo_pedido timestamptz;
alter table public.machine_empresas_saldo add column if not exists cadastro_em timestamptz;
alter table public.machine_empresas_saldo add column recarregou boolean generated always as (coalesce(saldo, 0) >= 20) stored;
alter table public.prospeccao_machine_vinculo add column if not exists cadastro_em timestamptz;
