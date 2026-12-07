-- Testes dos vídeos de feedback do aluno (issue 12, D19).
-- Roda antes de videos_test.sql (ordem alfabética) e limpa o que semeia.
\set ON_ERROR_STOP on

-- f0 professor; f1 e f2 alunos ativos; f3 desativado; f4 sem aceite; f5 troca pendente.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000002f0', 'prof2f0@teste'),
  ('00000000-0000-0000-0000-0000000002f1', 'aluno2f1@teste'),
  ('00000000-0000-0000-0000-0000000002f2', 'aluno2f2@teste'),
  ('00000000-0000-0000-0000-0000000002f3', 'aluno2f3@teste'),
  ('00000000-0000-0000-0000-0000000002f4', 'aluno2f4@teste'),
  ('00000000-0000-0000-0000-0000000002f5', 'aluno2f5@teste');
update public.perfis set papel = 'professor', ativo = true
  where id = '00000000-0000-0000-0000-0000000002f0';
update public.perfis set ativo = true, privacidade_versao = public.versao_privacidade_atual()
  where id in ('00000000-0000-0000-0000-0000000002f1', '00000000-0000-0000-0000-0000000002f2');
update public.perfis set privacidade_versao = public.versao_privacidade_atual()
  where id = '00000000-0000-0000-0000-0000000002f3';
update public.perfis set ativo = true
  where id = '00000000-0000-0000-0000-0000000002f4';
update public.perfis set ativo = true, precisa_trocar_senha = true, privacidade_versao = public.versao_privacidade_atual()
  where id = '00000000-0000-0000-0000-0000000002f5';

-- Semeado pelo serviço (ignora o RLS): um vídeo de f1 e outro de f2.
insert into public.videos_aluno (id, aluno_id, bunny_video_id, observacao, pronto) values
  ('00000000-0000-0000-0000-0000000002a1', '00000000-0000-0000-0000-0000000002f1',
   '20000000-0000-0000-0000-000000000001', 'agachamento, 3ª série', true),
  ('00000000-0000-0000-0000-0000000002a2', '00000000-0000-0000-0000-0000000002f2',
   '20000000-0000-0000-0000-000000000002', '', false);

-- 1. RLS ligado em todas as tabelas novas.
do $$ begin
  assert (select relrowsecurity from pg_class where oid = 'public.videos_aluno'::regclass),
    'videos_aluno deveria ter RLS ligado';
  assert (select relrowsecurity from pg_class where oid = 'public.autorizacoes_imagem'::regclass),
    'autorizacoes_imagem deveria ter RLS ligado';
end $$;

-- 2. Aluno vê só os próprios.
set role authenticated;
set request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000002f1"}';
do $$ begin
  assert (select count(*) from public.videos_aluno) = 1, 'aluno deveria ver só 1';
  assert (select observacao from public.videos_aluno) = 'agachamento, 3ª série', 'deveria ver o próprio';
end $$;

-- 3. O app não insere, atualiza nem apaga (só a Edge Function).
do $$ begin
  begin
    insert into public.videos_aluno (aluno_id, bunny_video_id)
      values (auth.uid(), gen_random_uuid());
    raise exception 'aluno não deveria inserir';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.videos_aluno set observacao = 'hackeado';
    raise exception 'aluno não deveria atualizar';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.videos_aluno;
    raise exception 'aluno não deveria apagar';
  exception when insufficient_privilege then null;
  end;
end $$;

-- 3b. Contagem semanal é só da Edge Function.
do $$ begin
  begin
    perform public.videos_aluno_na_semana(auth.uid());
    raise exception 'aluno não deveria chamar a contagem';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- 4. Outro aluno vê só os dele.
set role authenticated;
set request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000002f2"}';
do $$ begin
  assert (select count(*) from public.videos_aluno) = 1, 'f2 deveria ver só 1';
  assert (select aluno_id from public.videos_aluno) = '00000000-0000-0000-0000-0000000002f2',
    'f2 não deveria ver o de f1';
end $$;

-- 5. Professor vê todos (e também não escreve).
set request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000002f0"}';
do $$ begin
  assert (select count(*) from public.videos_aluno) = 2, 'professor deveria ver os 2';
  begin
    delete from public.videos_aluno;
    raise exception 'professor não deveria apagar direto';
  exception when insufficient_privilege then null;
  end;
end $$;

-- 6. Desativado, sem aceite e troca pendente não veem nada.
-- (semeia um vídeo de cada um, pelo serviço, para provar que o RLS esconde)
reset role;
insert into public.videos_aluno (aluno_id, bunny_video_id) values
  ('00000000-0000-0000-0000-0000000002f3', '20000000-0000-0000-0000-000000000003'),
  ('00000000-0000-0000-0000-0000000002f4', '20000000-0000-0000-0000-000000000004'),
  ('00000000-0000-0000-0000-0000000002f5', '20000000-0000-0000-0000-000000000005');
set role authenticated;
set request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000002f3"}';
do $$ begin assert (select count(*) from public.videos_aluno) = 0, 'desativado não deveria ver'; end $$;
set request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000002f4"}';
do $$ begin assert (select count(*) from public.videos_aluno) = 0, 'sem aceite não deveria ver'; end $$;
set request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000002f5"}';
do $$ begin assert (select count(*) from public.videos_aluno) = 0, 'troca pendente não deveria ver'; end $$;
reset role;

-- 7. Visitante (anon) não tem acesso.
set role anon;
do $$ begin
  begin
    perform count(*) from public.videos_aluno;
    raise exception 'anon não deveria ler';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.autorizar_imagem(public.versao_imagem_atual());
    raise exception 'anon não deveria autorizar imagem';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- 8. Checks de observação e duração.
do $$ begin
  begin
    insert into public.videos_aluno (aluno_id, bunny_video_id, observacao)
      values ('00000000-0000-0000-0000-0000000002f1', gen_random_uuid(), repeat('x', 501));
    raise exception 'observação de 501 deveria ser recusada';
  exception when check_violation then null;
  end;
  begin
    insert into public.videos_aluno (aluno_id, bunny_video_id)
      values ('00000000-0000-0000-0000-0000000002f1', '20000000-0000-0000-0000-000000000001');
    raise exception 'bunny_video_id repetido deveria ser recusado';
  exception when unique_violation then null;
  end;
end $$;

-- 9. Autorização de imagem: só aluno ativo, só a versão atual, só no próprio perfil.
do $$ begin
  assert public.versao_imagem_atual() = '2026-12-07', 'versão da imagem deveria ser 2026-12-07';
end $$;
set role authenticated;
set request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000002f1"}';
do $$ begin
  assert (select imagem_versao is null from public.perfis where id = auth.uid()), 'começa sem autorização';
  begin
    perform public.autorizar_imagem('1999-01-01');
    raise exception 'não deveria aceitar versão errada';
  exception when others then
    assert sqlerrm like '%versão%', 'erro deveria falar da versão: ' || sqlerrm;
  end;
  assert (select imagem_versao is null from public.perfis where id = auth.uid()), 'versão errada não grava';
  begin
    update public.perfis set imagem_versao = '2026-12-07' where id = auth.uid();
    raise exception 'aluno não deveria mudar imagem_versao direto';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.perfis set imagem_autorizada_em = now() where id = auth.uid();
    raise exception 'aluno não deveria mudar imagem_autorizada_em direto';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.autorizacoes_imagem (aluno_id, versao)
      values (auth.uid(), '2026-12-07');
    raise exception 'app não deveria gravar o histórico';
  exception when insufficient_privilege then null;
  end;
end $$;
select public.autorizar_imagem(public.versao_imagem_atual());
do $$ begin
  assert (select imagem_versao from public.perfis where id = auth.uid()) = '2026-12-07', 'deveria gravar a versão';
  assert (select imagem_autorizada_em is not null from public.perfis where id = auth.uid()), 'deveria gravar a data';
  assert (select count(*) from public.autorizacoes_imagem) = 1, 'aluno vê o próprio histórico';
end $$;
-- Autorizar de novo soma outra linha no histórico.
select public.autorizar_imagem(public.versao_imagem_atual());
do $$ begin
  assert (select count(*) from public.autorizacoes_imagem) = 2, 'histórico deveria ter 2 linhas';
end $$;
-- Outro aluno não vê o histórico alheio; só o próprio perfil foi mexido.
set request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000002f2"}';
do $$ begin
  assert (select count(*) from public.autorizacoes_imagem) = 0, 'f2 não deveria ver o histórico de f1';
  assert (select imagem_versao is null from public.perfis where id = auth.uid()), 'f2 continua sem autorização';
end $$;
-- Professor vê o histórico de todos.
set request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000002f0"}';
do $$ begin
  assert (select count(*) from public.autorizacoes_imagem) = 2, 'professor deveria ver o histórico';
  begin
    perform public.autorizar_imagem(public.versao_imagem_atual());
    raise exception 'professor não deveria autorizar imagem';
  exception when others then
    assert sqlerrm like '%aluno%', 'erro deveria falar de aluno: ' || sqlerrm;
  end;
end $$;
-- Desativado, sem aceite de privacidade e troca pendente: recusados.
set request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000002f3"}';
do $$ begin
  begin
    perform public.autorizar_imagem(public.versao_imagem_atual());
    raise exception 'desativado não deveria autorizar';
  exception when others then
    assert sqlerrm like '%aluno%', 'erro deveria falar de aluno: ' || sqlerrm;
  end;
end $$;
set request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000002f4"}';
do $$ begin
  begin
    perform public.autorizar_imagem(public.versao_imagem_atual());
    raise exception 'sem aceite não deveria autorizar';
  exception when others then
    assert sqlerrm like '%aluno%', 'erro deveria falar de aluno: ' || sqlerrm;
  end;
end $$;
reset role;
do $$ begin
  assert (select count(*) from public.autorizacoes_imagem) = 2, 'recusas não gravam histórico';
  assert (select count(*) from public.perfis
    where imagem_versao is not null and id::text like '00000000-0000-0000-0000-0000000002f%') = 1,
    'só f1 deveria ter autorização';
end $$;

-- 10. Contagem semanal (segunda 00:00 a domingo 23:59:59, America/Sao_Paulo).
-- Limpa os vídeos acima e semeia nas bordas da semana corrente de f1.
delete from public.videos_aluno;
do $$
declare
  inicio timestamptz := date_trunc('week', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
  f1 uuid := '00000000-0000-0000-0000-0000000002f1';
begin
  assert public.videos_aluno_na_semana(f1) = 0, 'sem vídeos, contagem 0';
  insert into public.videos_aluno (aluno_id, bunny_video_id, criado_em) values
    (f1, gen_random_uuid(), inicio - interval '1 second'),                 -- domingo da semana anterior: fora
    (f1, gen_random_uuid(), inicio),                                       -- segunda 00:00: dentro
    (f1, gen_random_uuid(), inicio + interval '7 days' - interval '1 second'), -- domingo 23:59:59: dentro
    (f1, gen_random_uuid(), inicio + interval '7 days'),                   -- segunda seguinte: fora
    ('00000000-0000-0000-0000-0000000002f2', gen_random_uuid(), inicio);   -- de outro aluno: fora
  assert public.videos_aluno_na_semana(f1) = 2, 'deveria contar só as 2 da semana, contou ' || public.videos_aluno_na_semana(f1);
  assert public.videos_aluno_na_semana('00000000-0000-0000-0000-0000000002f2') = 1, 'f2 tem 1';
end $$;

-- 11. Só a Edge Function (service_role) chama a contagem.
set role service_role;
do $$ begin
  assert public.videos_aluno_na_semana('00000000-0000-0000-0000-0000000002f1') = 2, 'service_role deveria contar';
end $$;
reset role;

-- Limpeza do que este teste semeou.
delete from public.videos_aluno;
delete from public.autorizacoes_imagem;
delete from auth.users where id::text like '00000000-0000-0000-0000-0000000002f%';

select 'OK: testes de videos_aluno passaram' as resultado;
