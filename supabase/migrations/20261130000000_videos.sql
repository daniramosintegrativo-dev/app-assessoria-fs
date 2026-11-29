-- Issues 09 a 11 (D18): vídeos do professor, hospedados no Bunny Stream.
--
-- Regras:
-- - O arquivo do vídeo mora no Bunny; aqui fica só o cadastro (título,
--   prateleira, se está publicado e se o Bunny já terminou de processar).
-- - Duas prateleiras: treino e consciência do movimento.
-- - Só a Edge Function `videos` (chave de serviço) cria e apaga, junto com o
--   Bunny. O professor edita título, descrição, prateleira e publicado.
-- - Aluno ativo vê só os publicados; o professor vê todos.

create table public.videos (
  id uuid primary key default gen_random_uuid(),
  bunny_video_id uuid not null unique,
  -- Só 'aulas' por enquanto; a biblioteca de feedback (issues 12/13) amplia o check.
  biblioteca text not null check (biblioteca in ('aulas')),
  prateleira text not null check (prateleira in ('treino', 'consciencia')),
  titulo text not null check (char_length(titulo) between 1 and 120),
  descricao text not null default '' check (char_length(descricao) <= 2000),
  publicado boolean not null default false,
  -- O Bunny terminou de processar (só a Edge Function grava).
  pronto boolean not null default false,
  duracao_segundos int check (duracao_segundos >= 0),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  -- Só dá para publicar o que o Bunny já terminou de processar.
  check (not publicado or pronto)
);

alter table public.videos enable row level security;

-- Privilégios: começa do zero. Sem insert/delete para o app.
revoke all on table public.videos from anon, authenticated;
grant all on table public.videos to service_role;
grant select on table public.videos to authenticated;
grant update (titulo, descricao, prateleira, publicado) on table public.videos to authenticated;

-- Renova a data a cada edição (o app não consegue gravar atualizado_em).
create function public.videos_atualizado_em()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.atualizado_em = now();
  return new;
end;
$$;

revoke execute on function public.videos_atualizado_em() from public, anon, authenticated;

create trigger ao_editar_video
  before update on public.videos
  for each row execute function public.videos_atualizado_em();

create policy "videos: professor vê todos, aluno ativo vê os publicados"
  on public.videos for select
  to authenticated
  using (
    (select public.e_professor())
    or (publicado and (select public.e_aluno_ativo()))
  );

create policy "videos: só professor edita"
  on public.videos for update
  to authenticated
  using ((select public.e_professor()))
  with check ((select public.e_professor()));
