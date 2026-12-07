-- Issue 12 (D19): vídeos de feedback enviados pelo aluno (biblioteca Bunny de feedback).
--
-- Regras:
-- - O arquivo mora no Bunny; aqui fica só o cadastro (dono, observação, se
--   está pronto, duração).
-- - Só a Edge Function `videos` (chave de serviço) cria, atualiza e apaga.
-- - Vê o dono (aluno ativo) e o professor. Mais ninguém.
-- - Antes do 1º envio o aluno autoriza o uso da própria imagem; a versão e a
--   data ficam no perfil e cada autorização entra num histórico.
-- - Limite de 6 ENVIOS por semana (segunda a domingo, America/Sao_Paulo),
--   registrado em envios_aluno por registrar_envio_aluno(): apagar o vídeo
--   não devolve a vaga.
-- - O aluno pode retirar a autorização (revogar_imagem()); a Edge Function
--   apaga todos os vídeos dele.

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
as $$ select '2026-12-08'::text $$;

revoke execute on function public.versao_imagem_atual() from public, anon;
grant execute on function public.versao_imagem_atual() to authenticated, service_role;

-- Histórico (prova da autorização). Só autorizar_imagem() grava.
create table public.autorizacoes_imagem (
  id uuid primary key default gen_random_uuid(),
  aluno_id uuid not null references public.perfis (id) on delete cascade,
  versao text not null,
  autorizado_em timestamptz not null default now(),
  -- true = o aluno retirou a autorização (a versão é a que ele tinha).
  revogada boolean not null default false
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

-- Retira a autorização do próprio aluno ativo: limpa o perfil e grava a
-- revogação no histórico. Quem nunca autorizou: nada a fazer.
-- (A Edge Function apaga os vídeos dele antes de chamar esta função.)
create function public.revogar_imagem()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  antiga text;
begin
  if not public.e_aluno_ativo() then
    raise exception 'só aluno ativo pode retirar a autorização de imagem';
  end if;
  select imagem_versao into antiga from public.perfis where id = auth.uid();
  if antiga is null then
    return;
  end if;
  update public.perfis
    set imagem_versao = null, imagem_autorizada_em = null
    where id = auth.uid();
  insert into public.autorizacoes_imagem (aluno_id, versao, revogada)
    values (auth.uid(), antiga, true);
end;
$$;

revoke execute on function public.revogar_imagem() from public, anon;
grant execute on function public.revogar_imagem() to authenticated;

-- Cada envio aceito vira uma linha aqui. Apagar o vídeo NÃO apaga o envio:
-- é isto que impede o aluno de burlar o limite semanal apagando e enviando.
-- Sem acesso do app; só a Edge Function (service_role) usa.
create table public.envios_aluno (
  id uuid primary key default gen_random_uuid(),
  aluno_id uuid not null references public.perfis (id) on delete cascade,
  criado_em timestamptz not null default now()
);
create index envios_aluno_aluno_criado_idx on public.envios_aluno (aluno_id, criado_em desc);
alter table public.envios_aluno enable row level security;
revoke all on table public.envios_aluno from anon, authenticated;
grant all on table public.envios_aluno to service_role;
-- Sem política: o app não lê nem escreve (o service_role ignora o RLS).

-- Quantos envios o aluno fez na semana corrente (segunda 00:00 em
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
  from public.envios_aluno e, semana s
  where e.aluno_id = aluno
    and e.criado_em >= s.inicio at time zone 'America/Sao_Paulo'
    and e.criado_em < (s.inicio + interval '7 days') at time zone 'America/Sao_Paulo';
$$;

revoke execute on function public.videos_aluno_na_semana(uuid) from public, anon, authenticated;
grant execute on function public.videos_aluno_na_semana(uuid) to service_role;

-- Confere o limite e registra o envio de forma atômica (trava por aluno, para
-- dois envios simultâneos não passarem de 6). Devolve quantos ainda restam e o
-- id do envio (para desfazer se o Bunny ou o insert falharem); no 7º da semana
-- levanta 'limite_semanal'. Só a Edge Function chama.
create function public.registrar_envio_aluno(aluno uuid)
returns table (restantes int, envio_id uuid)
language plpgsql
security definer
set search_path = ''
as $$
declare
  usados int;
  novo uuid;
begin
  perform pg_advisory_xact_lock(hashtext(aluno::text));
  usados := public.videos_aluno_na_semana(aluno);
  if usados >= 6 then
    raise exception 'limite_semanal';
  end if;
  insert into public.envios_aluno (aluno_id) values (aluno) returning id into novo;
  return query select 6 - usados - 1, novo;
end;
$$;

revoke execute on function public.registrar_envio_aluno(uuid) from public, anon, authenticated;
grant execute on function public.registrar_envio_aluno(uuid) to service_role;

-- Devolve a vaga de um envio que não chegou a existir (falha do Bunny ou do
-- insert). Só a Edge Function chama; repetir é inofensivo.
create function public.desfazer_envio_aluno(envio uuid)
returns void
language sql
security definer
set search_path = ''
as $$ delete from public.envios_aluno where id = envio $$;

revoke execute on function public.desfazer_envio_aluno(uuid) from public, anon, authenticated;
grant execute on function public.desfazer_envio_aluno(uuid) to service_role;
