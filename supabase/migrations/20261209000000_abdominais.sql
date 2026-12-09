-- Issue 08: abdominais.
--
-- Regras:
-- - Página única de abdominais, igual para todos (texto livre do professor).
--   Só existe UMA linha (id = 1), criada aqui. Só o professor edita o texto.
-- - Campo curto por aluno ("etapa atual"), escrito só pelo professor.
--   O aluno ativo lê a própria. Sem avanço automático.

create table public.abdominais (
  -- Uma linha só: o check impede qualquer outro id.
  id smallint primary key check (id = 1),
  texto text not null default '' check (char_length(texto) <= 20000),
  atualizado_em timestamptz not null default now()
);

insert into public.abdominais (id) values (1);

alter table public.abdominais enable row level security;

-- Privilégios: começa do zero. Sem insert/delete para o app (a linha já existe)
-- e só o texto muda; atualizado_em é do servidor.
revoke all on table public.abdominais from anon, authenticated;
grant all on table public.abdominais to service_role;
grant select on table public.abdominais to authenticated;
grant update (texto) on table public.abdominais to authenticated;

create table public.etapas_abdominais (
  aluno_id uuid primary key references public.perfis (id) on delete cascade,
  etapa text not null default '' check (char_length(etapa) <= 200),
  atualizado_em timestamptz not null default now()
);

alter table public.etapas_abdominais enable row level security;

revoke all on table public.etapas_abdominais from anon, authenticated;
grant all on table public.etapas_abdominais to service_role;
grant select, insert on table public.etapas_abdominais to authenticated;
-- aluno_id entra no update porque o upsert do app (insert ... on conflict do
-- update) regrava a chave; a política abaixo garante que segue sendo de aluno.
grant update (aluno_id, etapa) on table public.etapas_abdominais to authenticated;

-- Renova a data a cada edição (o app não consegue gravar atualizado_em).
-- Uma função só serve às duas tabelas.
create function public.abdominais_atualizado_em()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.atualizado_em = now();
  return new;
end;
$$;

revoke execute on function public.abdominais_atualizado_em() from public, anon, authenticated;

create trigger ao_editar_abdominais
  before update on public.abdominais
  for each row execute function public.abdominais_atualizado_em();

create trigger ao_editar_etapa_abdominais
  before update on public.etapas_abdominais
  for each row execute function public.abdominais_atualizado_em();

-- A etapa pertence a um aluno para sempre: o grant de update em aluno_id só
-- existe por causa do upsert (que regrava o mesmo valor); trocar de aluno é recusado.
create function public.etapa_aluno_imutavel()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.aluno_id is distinct from old.aluno_id then
    raise exception 'aluno_id é imutável' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke execute on function public.etapa_aluno_imutavel() from public, anon, authenticated;

create trigger etapa_sem_troca_de_aluno
  before update on public.etapas_abdominais
  for each row execute function public.etapa_aluno_imutavel();

create policy "abdominais: professor e aluno ativo leem"
  on public.abdominais for select
  to authenticated
  using ((select public.e_professor()) or (select public.e_aluno_ativo()));

create policy "abdominais: só professor edita"
  on public.abdominais for update
  to authenticated
  using ((select public.e_professor()))
  with check ((select public.e_professor()));

create policy "etapas_abdominais: professor vê todas, aluno ativo vê a sua"
  on public.etapas_abdominais for select
  to authenticated
  using (
    (select public.e_professor())
    or (aluno_id = (select auth.uid()) and (select public.e_aluno_ativo()))
  );

-- e_perfil_aluno já exige professor e que o perfil seja de aluno.
create policy "etapas_abdominais: só professor cria, para aluno"
  on public.etapas_abdominais for insert
  to authenticated
  with check (public.e_perfil_aluno(aluno_id));

create policy "etapas_abdominais: só professor edita"
  on public.etapas_abdominais for update
  to authenticated
  using ((select public.e_professor()))
  with check (public.e_perfil_aluno(aluno_id));
