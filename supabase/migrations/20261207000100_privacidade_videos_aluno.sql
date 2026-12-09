-- Aviso de privacidade 2026-12-08: inclui os vídeos que o aluno envia (imagem e
-- observação) e deixa claro que o Bunny guarda também esses vídeos. Todo aluno
-- terá de aceitar de novo (e_aluno_ativo() compara com esta versão).
create or replace function public.versao_privacidade_atual()
returns text
language sql
stable
set search_path = ''
as $$ select '2026-12-08'::text $$;
