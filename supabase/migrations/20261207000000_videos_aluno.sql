-- Issue 12 (D19): vídeos de feedback enviados pelo aluno (biblioteca Bunny de feedback).
--
-- Regras:
-- - O arquivo mora no Bunny; aqui fica só o cadastro (dono, observação, se
--   está pronto, duração).
-- - Só a Edge Function `videos` (chave de serviço) cria, atualiza e apaga.
-- - Vê o dono (aluno ativo) e o professor. Mais ninguém.
-- - Antes do 1º envio o aluno autoriza o uso da própria imagem; a versão e a
--   data ficam no perfil e cada autorização entra num histórico.
-- - Limite de 6 vídeos por semana (segunda a domingo, America/Sao_Paulo),
--   conferido pela Edge Function com videos_aluno_na_semana().

create table public.videos_aluno (
  id uuid primary key default gen_random_uuid(),
  aluno_id uuid not null references public.perfis (id) on delete cascade,
  bunny_video_id uuid not null unique,
  observacao text not null default '' check (char_length(observacao) <= 500),
  -- O Bunny terminou de processar (só a Edge Function grava).
  pronto boolean not null default false,
  duracao_segundos int check (duracao_segundos >= 0),
  criado_em timestamptz not null default now()
);

create index videos_aluno_aluno_criado_idx on public.videos_aluno (aluno_id, criado_em desc);

alter table public.videos_aluno enable row level security;

-- Começa do zero: o app só lê. Escrita é só da Edge Function (service_role).
revoke all on table public.videos_aluno from anon, authenticated;
grant all on table public.videos_aluno to service_role;
grant select on table public.videos_aluno to authenticated;

create policy "videos_aluno: professor vê todos, aluno ativo vê os próprios"
  on public.videos_aluno for select
  to authenticated
  using (
    (select public.e_professor())
    or (aluno_id = (select auth.uid()) and (select public.e_aluno_ativo()))
  );

-- Autorização de uso de imagem (versão do texto mostrado ao aluno).
alter table public.perfis
  add column imagem_versao text,
  add column imagem_autorizada_em timestamptz;
-- Sem grant de update: só autorizar_imagem() grava (o grant de perfis é por coluna).

-- Única fonte da versão atual do texto de autorização de imagem
-- (espelhada em src/lib/videosAluno.ts).
create function public.versao_imagem_atual()
returns text
language sql
stable
set search_path = ''
as $$ select '2026-12-07'::text $$;

revoke execute on function public.versao_imagem_atual() from public, anon;
grant execute on function public.versao_imagem_atual() to authenticated, service_role;

-- Histórico (prova da autorização). Só autorizar_imagem() grava.
create table public.autorizacoes_imagem (
  id uuid primary key default gen_random_uuid(),
  aluno_id uuid not null references public.perfis (id) on delete cascade,
  versao text not null,
  autorizado_em timestamptz not null default now()
);
alter table public.autorizacoes_imagem enable row level security;
revoke all on table public.autorizacoes_imagem from anon, authenticated;
grant all on table public.autorizacoes_imagem to service_role;
grant select on table public.autorizacoes_imagem to authenticated;
create policy autorizacoes_imagem_select on public.autorizacoes_imagem
  for select to authenticated
  using ((select public.e_professor()) or aluno_id = (select auth.uid()));

-- Grava a autorização do próprio aluno ativo, só para a versão atual.
-- security definer: o app não tem update nem insert nessas colunas/tabela.
create function public.autorizar_imagem(versao text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.e_aluno_ativo() then
    raise exception 'só aluno ativo pode autorizar o uso de imagem';
  end if;
  if versao is distinct from public.versao_imagem_atual() then
    raise exception 'versão da autorização de imagem inválida';
  end if;
  update public.perfis
    set imagem_versao = versao, imagem_autorizada_em = now()
    where id = auth.uid();
  insert into public.autorizacoes_imagem (aluno_id, versao) values (auth.uid(), versao);
end;
$$;

revoke execute on function public.autorizar_imagem(text) from public, anon;
grant execute on function public.autorizar_imagem(text) to authenticated;

-- Quantos vídeos o aluno enviou na semana corrente (segunda 00:00 em
-- America/Sao_Paulo até o domingo seguinte). Só a Edge Function usa.
create function public.videos_aluno_na_semana(aluno uuid)
returns int
language sql
stable
security definer
set search_path = ''
as $$
  with semana as (
    -- date_trunc('week') começa na segunda-feira.
    select date_trunc('week', now() at time zone 'America/Sao_Paulo') as inicio
  )
  select count(*)::int
  from public.videos_aluno v, semana s
  where v.aluno_id = aluno
    and v.criado_em >= s.inicio at time zone 'America/Sao_Paulo'
    and v.criado_em < (s.inicio + interval '7 days') at time zone 'America/Sao_Paulo';
$$;

revoke execute on function public.videos_aluno_na_semana(uuid) from public, anon, authenticated;
grant execute on function public.videos_aluno_na_semana(uuid) to service_role;
