-- Aviso de privacidade 2026-12-10: inclui os vídeos e comentários que o professor
-- envia ao aluno (respostas, issue 13). Todo aluno terá de aceitar de novo
-- (e_aluno_ativo() compara com esta versão).
create or replace function public.versao_privacidade_atual()
returns text
language sql
stable
set search_path = ''
as $$ select '2026-12-10'::text $$;
