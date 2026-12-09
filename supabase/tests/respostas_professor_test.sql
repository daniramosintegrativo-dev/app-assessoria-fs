-- Testes das respostas em vídeo do professor ao aluno (issue 13, D20).
-- Ids próprios (…04xx) e limpeza no fim: não atrapalha os outros testes.
\set ON_ERROR_STOP on

-- 40 professor; 41 e 42 alunos ativos; 43 desativado; 44 sem aceite; 45 troca pendente.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000004f0', 'prof4f0@teste'),
  ('00000000-0000-0000-0000-0000000004f1', 'aluno4f1@teste'),
  ('00000000-0000-0000-0000-0000000004f2', 'aluno4f2@teste'),
  ('00000000-0000-0000-0000-0000000004f3', 'aluno4f3@teste'),
  ('00000000-0000-0000-0000-0000000004f4', 'aluno4f4@teste'),
  ('00000000-0000-0000-0000-0000000004f5', 'aluno4f5@teste');
update public.perfis set papel = 'professor', ativo = true
  where id = '00000000-0000-0000-0000-0000000004f0';
update public.perfis set ativo = true, privacidade_versao = public.versao_privacidade_atual()
  where id in ('00000000-0000-0000-0000-0000000004f1', '00000000-0000-0000-0000-0000000004f2');
update public.perfis set privacidade_versao = public.versao_privacidade_atual()
  where id = '00000000-0000-0000-0000-0000000004f3';
update public.perfis set ativo = true
  where id = '00000000-0000-0000-0000-0000000004f4';
update public.perfis set ativo = true, precisa_trocar_senha = true, privacidade_versao = public.versao_privacidade_atual()
  where id = '00000000-0000-0000-0000-0000000004f5';

-- Semeado pelo serviço: um vídeo de f1 e um de f2.
insert into public.videos_aluno (id, aluno_id, bunny_video_id, pronto) values
  ('00000000-0000-0000-0000-0000000004a1', '00000000-0000-0000-0000-0000000004f1',
   '40000000-0000-0000-0000-000000000001', true),
  ('00000000-0000-0000-0000-0000000004a2', '00000000-0000-0000-0000-0000000004f2',
   '40000000-0000-0000-0000-000000000002', true);
-- Respostas: r1 ligada ao vídeo de f1; r2 avulsa para f1; r3 avulsa para f2.
insert into public.respostas_professor (id, aluno_id, video_aluno_id, bunny_video_id, comentario, pronto) values
  ('00000000-0000-0000-0000-0000000004b1', '00000000-0000-0000-0000-0000000004f1',
   '00000000-0000-0000-0000-0000000004a1', '40000000-0000-0000-0000-000000000011', 'boa, mas desce mais', true),
  ('00000000-0000-0000-0000-0000000004b2', '00000000-0000-0000-0000-0000000004f1',
   null, '40000000-0000-0000-0000-000000000012', 'dica da semana', true),
  ('00000000-0000-0000-0000-0000000004b3', '00000000-0000-0000-0000-0000000004f2',
   null, '40000000-0000-0000-0000-000000000013', 'só para f2', false);

-- 1. RLS ligado.
do $$ begin
  assert (select relrowsecurity from pg_class where oid = 'public.respostas_professor'::regclass),
    'respostas_professor deveria ter RLS ligado';
end $$;

-- 2. Aluno vê só as suas.
set role authenticated;
set request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000004f1"}';
do $$ begin
  assert (select count(*) from public.respostas_professor) = 2, 'f1 deveria ver só 2';
  assert not exists (select 1 from public.respostas_professor where comentario = 'só para f2'),
    'f1 não deveria ver a de f2';
end $$;

-- 3. Outro aluno não vê as de f1.
set request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000004f2"}';
do $$ begin
  assert (select count(*) from public.respostas_professor) = 1, 'f2 deveria ver só 1';
  assert (select comentario from public.respostas_professor) = 'só para f2', 'f2 deveria ver a dele';
end $$;

-- 4. Professor vê todas.
set request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000004f0"}';
do $$ begin
  assert (select count(*) from public.respostas_professor) = 3, 'professor deveria ver as 3';
end $$;

-- 5. O app não escreve (nem o professor): só a Edge Function.
do $$ begin
  begin
    insert into public.respostas_professor (aluno_id, bunny_video_id)
      values ('00000000-0000-0000-0000-0000000004f1', gen_random_uuid());
    raise exception 'professor não deveria inserir direto';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.respostas_professor set comentario = 'x';
    raise exception 'professor não deveria atualizar direto';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.respostas_professor;
    raise exception 'professor não deveria apagar direto';
  exception when insufficient_privilege then null;
  end;
end $$;
set request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000004f1"}';
do $$ begin
  begin
    insert into public.respostas_professor (aluno_id, bunny_video_id)
      values (auth.uid(), gen_random_uuid());
    raise exception 'aluno não deveria inserir';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.respostas_professor set comentario = 'x';
    raise exception 'aluno não deveria atualizar';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.respostas_professor;
    raise exception 'aluno não deveria apagar';
  exception when insufficient_privilege then null;
  end;
end $$;

-- 6. Desativado, sem aceite e troca pendente não veem nada (mesmo com resposta deles).
reset role;
insert into public.respostas_professor (aluno_id, bunny_video_id, pronto) values
  ('00000000-0000-0000-0000-0000000004f3', '40000000-0000-0000-0000-000000000014', true),
  ('00000000-0000-0000-0000-0000000004f4', '40000000-0000-0000-0000-000000000015', true),
  ('00000000-0000-0000-0000-0000000004f5', '40000000-0000-0000-0000-000000000016', true);
set role authenticated;
set request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000004f3"}';
do $$ begin assert (select count(*) from public.respostas_professor) = 0, 'desativado não deveria ver'; end $$;
set request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000004f4"}';
do $$ begin assert (select count(*) from public.respostas_professor) = 0, 'sem aceite não deveria ver'; end $$;
set request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000004f5"}';
do $$ begin assert (select count(*) from public.respostas_professor) = 0, 'troca pendente não deveria ver'; end $$;
reset role;

-- 7. Visitante (anon) não tem acesso.
set role anon;
do $$ begin
  begin
    perform count(*) from public.respostas_professor;
    raise exception 'anon não deveria ler';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- 8. Checks: comentário até 1000 caracteres; bunny_video_id único.
do $$ begin
  begin
    insert into public.respostas_professor (aluno_id, bunny_video_id, comentario)
      values ('00000000-0000-0000-0000-0000000004f1', gen_random_uuid(), repeat('x', 1001));
    raise exception 'comentário de 1001 deveria ser recusado';
  exception when check_violation then null;
  end;
  insert into public.respostas_professor (aluno_id, bunny_video_id, comentario)
    values ('00000000-0000-0000-0000-0000000004f1', gen_random_uuid(), repeat('x', 1000));
  begin
    insert into public.respostas_professor (aluno_id, bunny_video_id)
      values ('00000000-0000-0000-0000-0000000004f1', '40000000-0000-0000-0000-000000000011');
    raise exception 'bunny_video_id repetido deveria ser recusado';
  exception when unique_violation then null;
  end;
end $$;

-- 9. Ligar a resposta a vídeo de OUTRO aluno é recusado (insert e update).
do $$ begin
  begin
    insert into public.respostas_professor (aluno_id, video_aluno_id, bunny_video_id)
      values ('00000000-0000-0000-0000-0000000004f1', '00000000-0000-0000-0000-0000000004a2', gen_random_uuid());
    raise exception 'ligação a vídeo de outro aluno deveria ser recusada (insert)';
  exception when check_violation then null;
  end;
  begin
    update public.respostas_professor
      set video_aluno_id = '00000000-0000-0000-0000-0000000004a2'
      where id = '00000000-0000-0000-0000-0000000004b2';
    raise exception 'ligação a vídeo de outro aluno deveria ser recusada (update)';
  exception when check_violation then null;
  end;
  -- Mudar o dono da resposta para quem não é dono do vídeo ligado também.
  begin
    update public.respostas_professor
      set aluno_id = '00000000-0000-0000-0000-0000000004f2'
      where id = '00000000-0000-0000-0000-0000000004b1';
    raise exception 'trocar o aluno de resposta ligada deveria ser recusado';
  exception when check_violation then null;
  end;
end $$;

-- 10. Apagar o vídeo do aluno: a resposta continua, agora avulsa.
delete from public.videos_aluno where id = '00000000-0000-0000-0000-0000000004a1';
do $$ begin
  assert (select count(*) from public.respostas_professor
          where id = '00000000-0000-0000-0000-0000000004b1') = 1, 'a resposta deveria continuar';
  assert (select video_aluno_id from public.respostas_professor
          where id = '00000000-0000-0000-0000-0000000004b1') is null, 'a resposta deveria virar avulsa';
end $$;

-- 11. Apagar o perfil do aluno leva as respostas dele (cascata).
delete from auth.users where id = '00000000-0000-0000-0000-0000000004f2';
do $$ begin
  assert not exists (select 1 from public.respostas_professor
                     where aluno_id = '00000000-0000-0000-0000-0000000004f2'),
    'respostas de perfil apagado deveriam cair em cascata';
end $$;

-- Limpeza do que este teste semeou.
delete from public.respostas_professor where aluno_id::text like '00000000-0000-0000-0000-0000000004f%';
delete from public.videos_aluno where aluno_id::text like '00000000-0000-0000-0000-0000000004f%';
delete from auth.users where id::text like '00000000-0000-0000-0000-0000000004f%';

select 'OK: testes de respostas_professor passaram' as resultado;
