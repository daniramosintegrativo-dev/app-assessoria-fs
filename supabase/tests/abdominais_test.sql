-- Testes dos abdominais (issue 08). Roda antes dos demais _test (ordem alfabética)
-- e limpa o que semeia.
\set ON_ERROR_STOP on

-- a0 professor; a1 e a2 alunos ativos; a3 desativado; a4 com troca de senha
-- pendente; a5 sem aceite de privacidade.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000003a0', 'profa0@teste'),
  ('00000000-0000-0000-0000-0000000003a1', 'alunoa1@teste'),
  ('00000000-0000-0000-0000-0000000003a2', 'alunoa2@teste'),
  ('00000000-0000-0000-0000-0000000003a3', 'alunoa3@teste'),
  ('00000000-0000-0000-0000-0000000003a4', 'alunoa4@teste'),
  ('00000000-0000-0000-0000-0000000003a5', 'alunoa5@teste');
update public.perfis set papel = 'professor', ativo = true
  where id = '00000000-0000-0000-0000-0000000003a0';
update public.perfis set ativo = true, privacidade_versao = public.versao_privacidade_atual()
  where id in ('00000000-0000-0000-0000-0000000003a1', '00000000-0000-0000-0000-0000000003a2');
-- a3 segue desativado, mas com aceite: assim o teste de desativação vale de fato.
update public.perfis set privacidade_versao = public.versao_privacidade_atual()
  where id = '00000000-0000-0000-0000-0000000003a3';
update public.perfis set ativo = true, precisa_trocar_senha = true, privacidade_versao = public.versao_privacidade_atual()
  where id = '00000000-0000-0000-0000-0000000003a4';
update public.perfis set ativo = true
  where id = '00000000-0000-0000-0000-0000000003a5';
-- Etapas semeadas pelo serviço (ignora o RLS).
insert into public.etapas_abdominais (aluno_id, etapa, atualizado_em) values
  ('00000000-0000-0000-0000-0000000003a1', 'etapa 2: prancha', '2000-01-01'),
  ('00000000-0000-0000-0000-0000000003a2', 'etapa 5: roda', now());

-- 0. A linha única já existe e o RLS está ligado nas duas tabelas.
do $$ begin
  assert (select count(*) from public.abdominais) = 1, 'a migração deveria criar a linha única';
  assert (select texto from public.abdominais) = '', 'a página começa vazia';
  assert (select bool_and(relrowsecurity) from pg_class
    where oid in ('public.abdominais'::regclass, 'public.etapas_abdominais'::regclass)),
    'RLS deveria estar ligado';
end $$;
update public.abdominais set texto = 'Etapa 1: prancha. Etapa 2: ...', atualizado_em = '2000-01-01';

-- 1. Aluno ativo lê a página e não edita.
set role authenticated;
set request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000003a1"}';
do $$ begin
  assert (select texto from public.abdominais) = 'Etapa 1: prancha. Etapa 2: ...', 'aluno ativo deveria ler';
end $$;
update public.abdominais set texto = 'hackeado';
do $$ begin
  begin
    update public.abdominais set atualizado_em = now();
    raise exception 'aluno não deveria ter privilégio em outras colunas';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
do $$ begin
  assert (select texto from public.abdominais) = 'Etapa 1: prancha. Etapa 2: ...', 'aluno não edita a página';
end $$;

-- 2. Desativado, troca pendente e sem aceite não leem a página.
set role authenticated;
set request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000003a3"}';
do $$ begin assert (select count(*) from public.abdominais) = 0, 'desativado não lê'; end $$;
set request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000003a4"}';
do $$ begin assert (select count(*) from public.abdominais) = 0, 'troca pendente não lê'; end $$;
set request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000003a5"}';
do $$ begin assert (select count(*) from public.abdominais) = 0, 'sem aceite não lê'; end $$;
reset role;

-- 3. Visitante (anon) não tem acesso às tabelas.
set role anon;
do $$ begin
  begin
    perform count(*) from public.abdominais;
    raise exception 'anon não deveria ler a página';
  exception when insufficient_privilege then null;
  end;
  begin
    perform count(*) from public.etapas_abdominais;
    raise exception 'anon não deveria ler etapas';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- 4. Professor edita; o gatilho renova atualizado_em; não há segunda linha.
set role authenticated;
set request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000003a0"}';
update public.abdominais set texto = 'Nova progressão';
do $$ begin
  assert (select texto from public.abdominais) = 'Nova progressão', 'professor deveria editar';
  assert (select atualizado_em from public.abdominais) > now() - interval '1 minute',
    'gatilho deveria renovar atualizado_em';
  begin
    insert into public.abdominais (id, texto) values (2, 'segunda');
    raise exception 'professor não deveria inserir (sem privilégio)';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.abdominais;
    raise exception 'professor não deveria apagar a página';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
-- Mesmo o serviço não cria segunda linha (check id = 1).
do $$ begin
  begin
    insert into public.abdominais (id) values (2);
    raise exception 'id 2 deveria ser recusado';
  exception when check_violation then null;
  end;
end $$;

-- 5. Limite de tamanho da página: 20000 passa, 20001 não.
set role authenticated;
set request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000003a0"}';
update public.abdominais set texto = repeat('a', 20000);
do $$ begin
  begin
    update public.abdominais set texto = repeat('a', 20001);
    raise exception 'texto grande demais deveria ser recusado';
  exception when check_violation then null;
  end;
end $$;
update public.abdominais set texto = 'Nova progressão';
reset role;

-- 6. Etapa: aluno lê só a própria, não a de outro, e não edita.
set role authenticated;
set request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000003a1"}';
do $$ begin
  assert (select count(*) from public.etapas_abdominais) = 1, 'aluno vê só a própria etapa';
  assert (select etapa from public.etapas_abdominais) = 'etapa 2: prancha', 'etapa própria';
end $$;
update public.etapas_abdominais set etapa = 'hackeado';
do $$ begin
  begin
    insert into public.etapas_abdominais (aluno_id, etapa)
      values ('00000000-0000-0000-0000-0000000003a1', 'x');
    raise exception 'aluno não deveria inserir etapa';
  exception when insufficient_privilege then null; -- RLS recusa o insert
  end;
end $$;
reset role;
do $$ begin
  assert (select etapa from public.etapas_abdominais
    where aluno_id = '00000000-0000-0000-0000-0000000003a1') = 'etapa 2: prancha', 'aluno não edita etapa';
end $$;

-- 7. Desativado, troca pendente e sem aceite não leem etapa.
set role authenticated;
set request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000003a3"}';
do $$ begin assert (select count(*) from public.etapas_abdominais) = 0, 'desativado não lê etapa'; end $$;
reset role;
insert into public.etapas_abdominais (aluno_id, etapa) values
  ('00000000-0000-0000-0000-0000000003a3', 'x'),
  ('00000000-0000-0000-0000-0000000003a4', 'x'),
  ('00000000-0000-0000-0000-0000000003a5', 'x');
set role authenticated;
set request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000003a4"}';
do $$ begin assert (select count(*) from public.etapas_abdominais) = 0, 'troca pendente não lê etapa'; end $$;
set request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000003a5"}';
do $$ begin assert (select count(*) from public.etapas_abdominais) = 0, 'sem aceite não lê etapa'; end $$;
reset role;

-- 8. Professor cria e edita etapa de aluno; vê todas; não cria para professor.
set role authenticated;
set request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000003a0"}';
insert into public.etapas_abdominais (aluno_id, etapa)
  values ('00000000-0000-0000-0000-0000000003a1', 'duplicada')
  on conflict (aluno_id) do update set aluno_id = excluded.aluno_id, etapa = excluded.etapa;
do $$ begin
  assert (select etapa from public.etapas_abdominais
    where aluno_id = '00000000-0000-0000-0000-0000000003a1') = 'duplicada', 'upsert do professor';
  assert (select atualizado_em from public.etapas_abdominais
    where aluno_id = '00000000-0000-0000-0000-0000000003a1') > now() - interval '1 minute',
    'gatilho da etapa deveria renovar atualizado_em';
  assert (select count(*) from public.etapas_abdominais) = 5, 'professor vê todas';
end $$;
update public.etapas_abdominais set etapa = 'etapa 3' where aluno_id = '00000000-0000-0000-0000-0000000003a2';
do $$ begin
  assert (select etapa from public.etapas_abdominais
    where aluno_id = '00000000-0000-0000-0000-0000000003a2') = 'etapa 3', 'professor edita etapa';
  begin
    update public.etapas_abdominais set aluno_id = '00000000-0000-0000-0000-0000000003a0'
      where aluno_id = '00000000-0000-0000-0000-0000000003a2';
    raise exception 'apontar a etapa para professor deveria ser recusado';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.etapas_abdominais (aluno_id, etapa)
      values ('00000000-0000-0000-0000-0000000003a0', 'prof');
    raise exception 'etapa de professor deveria ser recusada';
  exception when insufficient_privilege then null;
  end;
end $$;

-- 8b. Professor não move a etapa de um aluno para outro (nem para aluno sem etapa).
reset role;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000003a9', 'abd-a9@teste');
set role authenticated;
set request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000003a0"}';
do $$ begin
  begin
    update public.etapas_abdominais set aluno_id = '00000000-0000-0000-0000-0000000003a9'
      where aluno_id = '00000000-0000-0000-0000-0000000003a2';
    raise exception 'mover etapa para outro aluno deveria ser recusado';
  exception when insufficient_privilege then null;
  end;
  assert (select count(*) from public.etapas_abdominais
    where aluno_id = '00000000-0000-0000-0000-0000000003a2') = 1, 'etapa continua com o aluno original';
end $$;

-- 9. Limite de 200 caracteres na etapa.
update public.etapas_abdominais set etapa = repeat('a', 200)
  where aluno_id = '00000000-0000-0000-0000-0000000003a2';
do $$ begin
  begin
    update public.etapas_abdominais set etapa = repeat('a', 201)
      where aluno_id = '00000000-0000-0000-0000-0000000003a2';
    raise exception 'etapa grande demais deveria ser recusada';
  exception when check_violation then null;
  end;
end $$;
reset role;

-- Limpeza: devolve a página ao estado inicial e apaga o que foi semeado.
update public.abdominais set texto = '';
delete from auth.users where id::text like '00000000-0000-0000-0000-0000000003a_';
do $$ begin
  assert (select count(*) from public.etapas_abdominais) = 0, 'cascata deveria limpar as etapas';
end $$;

select 'OK: testes de abdominais passaram' as resultado;
