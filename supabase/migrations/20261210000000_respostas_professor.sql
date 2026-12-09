-- Issue 13 (D20): respostas em vídeo do professor ao aluno (biblioteca Bunny de feedback).
--
-- Regras:
-- - O arquivo mora no Bunny; aqui fica só o cadastro (aluno destinatário,
--   comentário, se está pronto, duração).
-- - A resposta pode ser LIGADA a um vídeo do aluno (video_aluno_id) ou AVULSA
--   (nulo). Se o aluno apagar o vídeo dele, a resposta continua e vira avulsa.
-- - Só a Edge Function `videos` (chave de serviço) cria, atualiza e apaga.
-- - Vê o professor e o aluno destinatário (ativo). Mais ninguém.

create table public.respostas_professor (
  id uuid primary key default gen_random_uuid(),
  aluno_id uuid not null references public.perfis (id) on delete cascade,
  video_aluno_id uuid references public.videos_aluno (id) on delete set null,
  bunny_video_id uuid not null unique,
  comentario text not null default '' check (char_length(comentario) <= 1000),
  -- O Bunny terminou de processar (só a Edge Function grava).
  pronto boolean not null default false,
  duracao_segundos int check (duracao_segundos >= 0),
  criado_em timestamptz not null default now()
);

create index respostas_professor_aluno_criado_idx
  on public.respostas_professor (aluno_id, criado_em desc);

alter table public.respostas_professor enable row level security;

-- Começa do zero: o app só lê. Escrita é só da Edge Function (service_role).
revoke all on table public.respostas_professor from anon, authenticated;
grant all on table public.respostas_professor to service_role;
grant select on table public.respostas_professor to authenticated;

create policy "respostas_professor: professor vê todas, aluno ativo vê as suas"
  on public.respostas_professor for select
  to authenticated
  using (
    (select public.e_professor())
    or (aluno_id = (select auth.uid()) and (select public.e_aluno_ativo()))
  );

-- O vídeo ligado precisa ser do mesmo aluno da resposta (nunca ligar à
-- gravação de outro aluno). Vale em qualquer caminho de escrita, inclusive o
-- da Edge Function. Ao apagar o vídeo, o set null passa (valor nulo).
create function public.respostas_professor_confere_video()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.video_aluno_id is not null and not exists (
    select 1 from public.videos_aluno v
    where v.id = new.video_aluno_id and v.aluno_id = new.aluno_id
  ) then
    raise exception 'o vídeo ligado precisa ser do mesmo aluno da resposta'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

revoke execute on function public.respostas_professor_confere_video() from public, anon, authenticated;

create trigger respostas_professor_confere_video
  before insert or update of aluno_id, video_aluno_id on public.respostas_professor
  for each row execute function public.respostas_professor_confere_video();
