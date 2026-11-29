-- Aviso de privacidade 2026-11-30: inclui o Bunny (vídeos). Todo aluno terá
-- de aceitar de novo (e_aluno_ativo() compara com esta versão).
create or replace function public.versao_privacidade_atual()
returns text
language sql
stable
set search_path = ''
as $$ select '2026-11-30'::text $$;
