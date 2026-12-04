-- financeiro-v17-prumo-leitura.sql  (MAIN project tdbyzsouhrhmhpctttps)
-- Read-only finance feed from the Prumo API (fin-api) for the reconciliation screen.
--
-- Design:
--  * The API key lives only in Supabase Vault (secret name 'prumo_fin_api_key'); it is stored
--    there out of band and never appears in git, in the browser or in function logs.
--  * public.prumo_fin_api_chave() is the single reader of that secret: SECURITY DEFINER,
--    empty search_path, executable by service_role only (the Netlify function's key).
--  * public.prumo_integracao_leitura is an append-only access log: who read which feed, with
--    which filters, how many rows, and the HTTP status. UPDATE/DELETE/TRUNCATE are refused by
--    trigger for every role, so the log cannot be rewritten even with the service key.
--  * Nothing here writes into the manual fin_* data: the feed is shown side by side only.

create or replace function public.prumo_fin_api_chave()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'prumo_fin_api_key' limit 1
$$;
revoke all on function public.prumo_fin_api_chave() from public, anon, authenticated;
grant execute on function public.prumo_fin_api_chave() to service_role;

create table if not exists public.prumo_integracao_leitura (
  id bigint generated always as identity primary key,
  pessoa_id text not null check (pessoa_id ~ '^[A-Za-z0-9_-]{2,80}$'),
  acao text not null check (acao ~ '^prumo_[a-z_]{2,40}$'),
  filtros jsonb not null default '{}'::jsonb check (octet_length(filtros::text) <= 2000),
  linhas integer,
  status integer not null,
  em timestamptz not null default now()
);
-- who read what, newest first (screen "who consulted"): (pessoa_id, em desc) and (em desc)
create index if not exists prumo_integracao_leitura_em_idx on public.prumo_integracao_leitura (em desc);
create index if not exists prumo_integracao_leitura_pessoa_idx on public.prumo_integracao_leitura (pessoa_id, em desc);

alter table public.prumo_integracao_leitura enable row level security;
alter table public.prumo_integracao_leitura force row level security;
revoke all on table public.prumo_integracao_leitura from public, anon, authenticated;
-- Supabase default privileges give service_role everything on new public tables: narrow it.
revoke update, delete, truncate, references, trigger on table public.prumo_integracao_leitura from service_role;
grant select, insert on table public.prumo_integracao_leitura to service_role;

create or replace function public.prumo_integracao_leitura_imutavel()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'prumo_integracao_leitura is append-only' using errcode = '42501';
end
$$;
drop trigger if exists prumo_integracao_leitura_imutavel on public.prumo_integracao_leitura;
create trigger prumo_integracao_leitura_imutavel
  before update or delete on public.prumo_integracao_leitura
  for each row execute function public.prumo_integracao_leitura_imutavel();
drop trigger if exists prumo_integracao_leitura_sem_truncate on public.prumo_integracao_leitura;
create trigger prumo_integracao_leitura_sem_truncate
  before truncate on public.prumo_integracao_leitura
  for each statement execute function public.prumo_integracao_leitura_imutavel();

notify pgrst, 'reload schema';
