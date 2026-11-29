-- Testes dos vídeos do professor (issues 09 a 11). Roda por último (ordem alfabética).
\set ON_ERROR_STOP on

-- f0 professor; f1 aluno ativo; f2 desativado; f3 troca de senha pendente; f4 sem aceite.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000001f0', 'proff0@teste'),
  ('00000000-0000-0000-0000-0000000001f1', 'alunof1@teste'),
  ('00000000-0000-0000-0000-0000000001f2', 'alunof2@teste'),
  ('00000000-0000-0000-0000-0000000001f3', 'alunof3@teste'),
  ('00000000-0000-0000-0000-0000000001f4', 'alunof4@teste');
update public.perfis set papel = 'professor', ativo = true
  where id = '00000000-0000-0000-0000-0000000001f0';
update public.perfis set ativo = true, privacidade_versao = public.versao_privacidade_atual()
  where id = '00000000-0000-0000-0000-0000000001f1';
update public.perfis set privacidade_versao = public.versao_privacidade_atual()
  where id = '00000000-0000-0000-0000-0000000001f2';
update public.perfis set ativo = true, precisa_trocar_senha = true, privacidade_versao = public.versao_privacidade_atual()
  where id = '00000000-0000-0000-0000-0000000001f3';
update public.perfis set ativo = true
  where id = '00000000-0000-0000-0000-0000000001f4';

-- Semeado pelo serviço (ignora o RLS): um publicado e um oculto.
insert into public.videos (id, bunny_video_id, biblioteca, prateleira, titulo, publicado, pronto) values
  ('00000000-0000-0000-0000-0000000001a1', '10000000-0000-0000-0000-000000000001',
   'aulas', 'treino', 'Agachamento', true, true),
  ('00000000-0000-0000-0000-0000000001a2', '10000000-0000-0000-0000-000000000002',
   'aulas', 'consciencia', 'Respiração', false, true);

-- Ainda processando (pronto = false): não pode ser publicado.
insert into public.videos (id, bunny_video_id, biblioteca, prateleira, titulo)
  values ('00000000-0000-0000-0000-0000000001a4', gen_random_uuid(), 'aulas', 'treino', 'Processando');

-- 1. RLS ligado.
do $$ begin
  assert (select relrowsecurity from pg_class where oid = 'public.videos'::regclass),
    'videos deveria ter RLS ligado';
end $$;

-- 2. Professor vê tudo e edita só as colunas permitidas.
set role authenticated;
set request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000001f0"}';
do $$ begin
  assert (select count(*) from public.videos) = 3, 'professor deveria ver os 3';
end $$;
update public.videos
  set titulo = 'Agachamento 2', descricao = 'nova', prateleira = 'consciencia', publicado = false
  where id = '00000000-0000-0000-0000-0000000001a1';
do $$ begin
  assert (select titulo from public.videos where id = '00000000-0000-0000-0000-0000000001a1')
    = 'Agachamento 2', 'professor deveria editar o título';
  assert (select count(*) from public.videos where prateleira = 'consciencia') = 2,
    'professor deveria mudar a prateleira';
end $$;
update public.videos set publicado = true, prateleira = 'treino', titulo = 'Agachamento'
  where id = '00000000-0000-0000-0000-0000000001a1';

-- 3. Professor não muda o que é do servidor.
do $$ begin
  begin
    update public.videos set bunny_video_id = gen_random_uuid();
    raise exception 'não deveria mudar bunny_video_id';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.videos set biblioteca = 'aulas';
    raise exception 'não deveria mudar biblioteca';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.videos set pronto = false;
    raise exception 'não deveria mudar pronto';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.videos set duracao_segundos = 5;
    raise exception 'não deveria mudar duracao_segundos';
  exception when insufficient_privilege then null;
  end;
end $$;

-- 3b. Vídeo que ainda não está pronto não pode ser publicado.
do $$ begin
  begin
    update public.videos set publicado = true
      where id = '00000000-0000-0000-0000-0000000001a4';
    raise exception 'não deveria publicar vídeo não pronto';
  exception when check_violation then null;
  end;
end $$;

-- 4. Ninguém logado insere nem apaga (só a Edge Function, com a chave de serviço).
do $$ begin
  begin
    insert into public.videos (bunny_video_id, biblioteca, prateleira, titulo)
      values (gen_random_uuid(), 'aulas', 'treino', 'x');
    raise exception 'professor não deveria inserir direto';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.videos;
    raise exception 'professor não deveria apagar direto';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- 5. Checks de título, descrição e prateleira (usa o serviço, que ignora o RLS).
do $$ begin
  begin
    insert into public.videos (bunny_video_id, biblioteca, prateleira, titulo)
      values (gen_random_uuid(), 'aulas', 'treino', '');
    raise exception 'título vazio deveria ser recusado';
  exception when check_violation then null;
  end;
  begin
    insert into public.videos (bunny_video_id, biblioteca, prateleira, titulo)
      values (gen_random_uuid(), 'aulas', 'treino', repeat('x', 121));
    raise exception 'título de 121 deveria ser recusado';
  exception when check_violation then null;
  end;
  begin
    insert into public.videos (bunny_video_id, biblioteca, prateleira, titulo, descricao)
      values (gen_random_uuid(), 'aulas', 'treino', 'ok', repeat('x', 2001));
    raise exception 'descrição de 2001 deveria ser recusada';
  exception when check_violation then null;
  end;
  begin
    insert into public.videos (bunny_video_id, biblioteca, prateleira, titulo)
      values (gen_random_uuid(), 'aulas', 'nivel1', 'ok');
    raise exception 'prateleira inválida deveria ser recusada';
  exception when check_violation then null;
  end;
  begin
    insert into public.videos (bunny_video_id, biblioteca, prateleira, titulo)
      values (gen_random_uuid(), 'feedback', 'treino', 'ok');
    raise exception 'biblioteca inválida deveria ser recusada';
  exception when check_violation then null;
  end;
  begin
    insert into public.videos (bunny_video_id, biblioteca, prateleira, titulo)
      values ('10000000-0000-0000-0000-000000000001', 'aulas', 'treino', 'repetido');
    raise exception 'bunny_video_id repetido deveria ser recusado';
  exception when unique_violation then null;
  end;
  insert into public.videos (id, bunny_video_id, biblioteca, prateleira, titulo, descricao)
    values ('00000000-0000-0000-0000-0000000001a3', gen_random_uuid(), 'aulas', 'treino',
            repeat('x', 120), repeat('y', 2000));
end $$;
delete from public.videos where id = '00000000-0000-0000-0000-0000000001a3';

-- 6. Aluno ativo vê só os publicados.
set role authenticated;
set request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000001f1"}';
do $$ begin
  assert (select count(*) from public.videos) = 1, 'aluno deveria ver só 1';
  assert (select titulo from public.videos) = 'Agachamento', 'aluno deveria ver o publicado';
end $$;

-- 7. Aluno não edita, não insere, não apaga.
update public.videos set titulo = 'hackeado';
update public.videos set publicado = true;
do $$ begin
  begin
    insert into public.videos (bunny_video_id, biblioteca, prateleira, titulo)
      values (gen_random_uuid(), 'aulas', 'treino', 'x');
    raise exception 'aluno não deveria inserir';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.videos;
    raise exception 'aluno não deveria apagar';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
do $$ begin
  assert (select titulo from public.videos
    where id = '00000000-0000-0000-0000-0000000001a1') = 'Agachamento', 'aluno não edita';
  assert not (select publicado from public.videos
    where id = '00000000-0000-0000-0000-0000000001a2'), 'aluno não publica';
end $$;

-- 8. Desativado, troca pendente e sem aceite não veem nada.
set role authenticated;
set request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000001f2"}';
do $$ begin assert (select count(*) from public.videos) = 0, 'desativado não deveria ver'; end $$;
set request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000001f3"}';
do $$ begin assert (select count(*) from public.videos) = 0, 'troca pendente não deveria ver'; end $$;
set request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000001f4"}';
do $$ begin assert (select count(*) from public.videos) = 0, 'sem aceite não deveria ver'; end $$;
reset role;

-- 9. Visitante (anon) não tem acesso.
set role anon;
do $$ begin
  begin
    perform count(*) from public.videos;
    raise exception 'anon não deveria ler';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- 10. atualizado_em é renovado pelo gatilho.
update public.videos set atualizado_em = '2000-01-01' where id = '00000000-0000-0000-0000-0000000001a2';
update public.videos set titulo = 'Respiração 2' where id = '00000000-0000-0000-0000-0000000001a2';
do $$ begin
  assert (select atualizado_em from public.videos
    where id = '00000000-0000-0000-0000-0000000001a2') > '2000-01-02',
    'atualizado_em deveria ser renovado';
end $$;

-- Limpeza do que este teste semeou.
delete from public.videos where id in
  ('00000000-0000-0000-0000-0000000001a1', '00000000-0000-0000-0000-0000000001a2',
   '00000000-0000-0000-0000-0000000001a4');
delete from auth.users where id::text like '00000000-0000-0000-0000-0000000001f%';

select 'OK: testes de videos passaram' as resultado;
