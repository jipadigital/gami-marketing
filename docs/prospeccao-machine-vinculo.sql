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
