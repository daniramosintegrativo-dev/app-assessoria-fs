# Supabase — como aplicar o banco

As mudanças no banco ficam em `supabase/migrations/`, uma por arquivo, em ordem
de data. Cada uma é aplicada UMA vez, na ordem.

## Projeto (criado em 2026-10-12)
- Organização "Físico Sagrado", plano Free. Projeto `fisico-sagrado`, região São Paulo.
- Enable Data API: ligado. Automatically expose new tables: DESLIGADO
  (cada migração libera o acesso explicitamente). Enable automatic RLS: ligado.
- A senha do banco fica só com o dono da conta, nunca no repositório.

## Antes de tudo: desligar o cadastro público (obrigatório)
No painel do Supabase: **Authentication** → **Sign In / Providers** (o nome
pode variar um pouco):
- Desligue **Allow new users to sign up**.
- Desligue **Allow anonymous sign-ins**.

Mesmo que alguém religue isso por engano, toda conta nova nasce **desativada**
e não vê nada até o professor ativar (convite da issue 03 ou painel).

## Migrações automáticas (desde 2026-10-22)
O workflow `.github/workflows/deploy-functions.yml` aplica sozinho, ao juntar
um PR na `main`, as migrações de `supabase/migrations/` que ainda faltam (na
ordem) e só depois publica as Edge Functions. O Supabase guarda quais já
foram aplicadas, então rodar de novo não repete nada.
Configuração única: secret `SUPABASE_DB_URL` no GitHub (Settings → Secrets
and variables → Actions) com o endereço **Session pooler** do banco (botão
**Connect** na página do projeto), trocando `[YOUR-PASSWORD]` pela senha do
banco. Esse secret dá acesso total ao banco: nunca o coloque em outro lugar.
Se a senha do banco for trocada, atualize o secret.

## Aplicar uma migração à mão (pelo painel; só se a automação falhar)
1. Abra o projeto em https://supabase.com/dashboard.
2. Menu da esquerda: **SQL Editor** → **New query**.
3. Cole o conteúdo inteiro do arquivo da migração e clique em **Run**.
4. Deve aparecer "Success. No rows returned". Se aparecer erro (por exemplo,
   falta de permissão no schema `auth`), copie a mensagem e não continue.

## Tornar o professor administrador (uma vez só)
Toda conta nova nasce como **aluno desativado**. Para promover o professor:
1. Crie a conta dele em **Authentication** → **Users** → **Add user**.
2. No **SQL Editor**, rode (troque o e-mail e o nome):

`update public.perfis set papel = 'professor', ativo = true, nome = 'Nome do Professor' where id = (select id from auth.users where email = 'email@do.professor');`

Deve aparecer "Success. 1 row affected" (ou "1 row").

## Regra para as próximas tabelas
Toda política de acesso a conteúdo usa `public.e_professor()` ou
`public.e_aluno_ativo()`. Assim, aluno desativado perde acesso na hora.

## Testar as regras de acesso localmente
`npm run test:db` cria um Postgres temporário, aplica as migrações e roda os
testes de `supabase/tests/`. Não toca no Supabase de verdade.

## Migrações aplicadas
| Arquivo | O que faz | Aplicada no Supabase? |
|---|---|---|
| `20261012000000_perfis.sql` | Perfis professor/aluno com RLS (issue 02) | sim, 2026-10-12 |
| `20261013000000_senha_provisoria.sql` | Marca de troca obrigatória de senha e `senha_trocada()` (issue 03) | sim, 2026-10-13 |
| `20261020000000_keepalive.sql` | Tabela mínima que o workflow keepalive consulta (issue 19) | sim, 2026-10-20 |
| `20261021000000_encerrar_sessoes.sql` | Função `encerrar_sessoes()` só para o serviço: derruba sessões abertas (issue 04) | sim, 2026-10-20 |
| `20261021000100_senha_provisoria_em.sql` | `senha_provisoria_em`: token antigo não zera a troca de senha (issue 04) | sim, 2026-10-20 |
| `20261021000200_ativo_so_pela_funcao.sql` | Tira do app o update direto de `ativo`: só a Edge Function ativa/desativa (issue 04) | sim, 2026-10-20 |
| `20261022000000_treinos.sql` | Tabela `treinos` (A–D, texto livre) com RLS: só o professor escreve (issue 05) | sim, 2026-10-21 |
| `20261023000000_anotacoes.sql` | Tabela `anotacoes` (diário de cargas do aluno, D15) com RLS: só o aluno escreve, professor só lê (issue 07) | sim, 2026-10-23 (painel; registrada pela automação em 2026-10-24) |
| `20261027000000_privacidade.sql` | Aceite de privacidade do aluno: colunas no perfil, histórico `aceites_privacidade`, `versao_privacidade_atual()`, `aceitar_privacidade()` e `e_aluno_ativo()` passa a exigir o aceite (issue 17, D16) | não (a automação aplica ao juntar o PR) |
| `20261130000000_videos.sql` | Tabela `videos` (cadastro dos vídeos do professor no Bunny, prateleiras treino/consciência, D18) com RLS: professor vê e edita, aluno ativo vê só os publicados, só a função `videos` cria e apaga (issues 09 a 11) | não (a automação aplica ao juntar o PR) |
| `20261130000100_privacidade_bunny.sql` | Versão do aviso de privacidade 2026-11-30 (cita o Bunny): todo aluno aceita de novo (D16) | não (a automação aplica ao juntar o PR) |
| `20261207000000_videos_aluno.sql` | Tabela `videos_aluno` (vídeos que o aluno envia, RLS: dono e professor leem, só a função `videos` escreve), autorização de imagem (`perfis.imagem_versao`/`imagem_autorizada_em`, histórico `autorizacoes_imagem` com marca de revogação, `versao_imagem_atual()` = 2026-12-08, `autorizar_imagem()`, `revogar_imagem()`), tabela `envios_aluno` (cada envio conta no limite semanal e não some ao apagar o vídeo), `registrar_envio_aluno()` e `videos_aluno_na_semana()` (D19, issue 12) | não (a automação aplica ao juntar o PR) |
| `20261207000100_privacidade_videos_aluno.sql` | Versão do aviso de privacidade 2026-12-08 (vídeos que o aluno envia): todo aluno aceita de novo (D16) | não (a automação aplica ao juntar o PR) |
| `20261209000000_abdominais.sql` | Tabela `abdominais` (página única, uma linha só com id 1; todos os alunos ativos leem, só o professor edita) e `etapas_abdominais` (etapa atual de cada aluno, até 200 caracteres: o aluno ativo lê a própria, só o professor escreve, e só para perfil de aluno) (issue 08) | não (a automação aplica ao juntar o PR) |
| `20261210000000_respostas_professor.sql` | Tabela `respostas_professor` (vídeo do professor ao aluno, ligado a um vídeo do aluno ou avulso, comentário até 1000 caracteres; RLS: o professor e o aluno destinatário ativo leem, só a função `videos` escreve; gatilho recusa ligar a vídeo de outro aluno; se o aluno apagar o vídeo dele a resposta fica com `video_aluno_id` nulo, ou seja, avulsa) (D20, issue 13) | não (a automação aplica ao juntar o PR) |
| `20261210000100_privacidade_respostas.sql` | Versão do aviso de privacidade 2026-12-10 (cita os vídeos e comentários que o professor envia ao aluno): todo aluno aceita de novo (D16, D20) | não (a automação aplica ao juntar o PR) |

Depois de aplicar a migração, publique de novo a função `gerenciar-aluno`
(ela passou a chamar `encerrar_sessoes`).

## Exigir senha de 8+ caracteres (obrigatório)
O app já exige 8 caracteres na tela, mas a regra de verdade fica no Supabase:
**Authentication** → **Sign In / Providers** → **Email** → **Minimum password
length** = `8` (o padrão é 6). Salve. Feito em 2026-10-20.

## Edge Functions: publicação automática (recomendado)
O workflow `.github/workflows/deploy-functions.yml` publica as funções sempre
que algo em `supabase/functions/` muda na `main` (ou ao rodar manualmente em
GitHub → Actions → deploy-functions → Run workflow).
Configuração única:
1. Supabase → avatar (canto superior direito) → **Account preferences** →
   **Access Tokens** → **Generate new token** (nome: `github-deploy`).
   Escopo: **Project** → projeto `fisico-sagrado`; permissões: só
   **Edge Functions = Read-write**, todo o resto **None**. Copie.
   Se pedir validade, prefira uma data e troque o token quando vencer.
2. GitHub → repositório → **Settings** → **Secrets and variables** →
   **Actions** → **New repository secret**: nome `SUPABASE_ACCESS_TOKEN`,
   valor = o token. O token não fica em nenhum outro lugar.

## Edge Function gerenciar-aluno: como publicar pelo painel (alternativa manual)
Ela cadastra aluno, gera senha provisória e lista os alunos (só o professor
ativo consegue chamar). Passo a passo:
1. No repositório, rode `npm run build:function`. Isso gera o arquivo único
   `supabase/functions/gerenciar-aluno/PAINEL.ts` (função + módulo
   `_shared/aluno.ts` juntos; o editor do painel não garante vários arquivos).
   O `PAINEL.ts` também fica no GitHub, pronto para copiar.
2. No painel: **Edge Functions** → **Deploy a new function** → **Via Editor**.
3. Nome da função: `gerenciar-aluno` (exatamente assim).
4. Apague o código de exemplo, cole o conteúdo inteiro de `PAINEL.ts` e clique
   em **Deploy**.
5. Não precisa criar segredos: `SUPABASE_URL`, `SUPABASE_ANON_KEY` e
   `SUPABASE_SERVICE_ROLE_KEY` são injetadas pelo Supabase.
6. Deixe ligada a opção de verificar o JWT (padrão). Ela é uma camada extra;
   a função também confere se quem chama é professor ativo.
Sempre que mudar `supabase/functions/`, rode `npm run build:function` e
publique de novo.

## Endereço e chave pública do app (2026-10-20)
O endereço do projeto e a chave **publishable** (`sb_publishable_…`) ficam no
código, em `src/lib/supabase.ts`. São públicos por natureza (vão no navegador
de qualquer aluno); quem protege os dados é o RLS. Assim a Cloudflare não
precisa de variáveis do Supabase (só `NODE_VERSION = 22`).
NUNCA coloque a chave `secret` / `service_role` no código nem na Cloudflare.
Se a chave publishable for trocada no painel, atualize `src/lib/supabase.ts`
e `.github/workflows/supabase-keepalive.yml`.

## Projeto pausado
O plano gratuito pausa o projeto após ~7 dias sem uso (aconteceu em
2026-10-20). Para voltar: página inicial do projeto → **Resume project** (não
"Upgrade to Pro"). O workflow `supabase-keepalive` evita isso consultando a
tabela `keepalive` a cada 3 dias.

## Como o acesso funciona (D13)
- Professor cadastra o aluno no app (nome + e-mail) e recebe uma senha
  provisória, mostrada uma única vez. Envie pelo WhatsApp.
- No primeiro acesso o aluno é obrigado a criar a própria senha.
- "Esqueci a senha": o aluno avisa o professor, que usa **Gerar nova senha**
  na lista de alunos.

## Pendências de segurança (revisões das issues 02 e 03)
Issue 04 (ativar/desativar): desativar bloqueia no Auth (`ban_duration`) e encerra
as sessões; "Gerar nova senha" também encerra. Ficou para conferir no Supabase real:
- Se `encerrar_sessoes` consegue apagar de `auth.sessions` (função dona = `postgres`).
  Teste: desative um aluno logado e veja se ele cai ao renovar a sessão.
- O token de acesso (JWT) já emitido vale até expirar (padrão 1 hora), mas o RLS
  já bloqueia o conteúdo na hora porque o perfil fica inativo.
- Se o encerramento falhar (nova senha ou desativar), a tela avisa o professor.
  Ao desativar, o acesso já está bloqueado; sessões abertas podem durar até 1 hora.
- Políticas de tabelas futuras DEVEM usar `e_aluno_ativo()` / `e_professor()`; só
  assim o bloqueio de quem foi desativado vale na hora.
Para as issues de vídeo (resolvido na função `videos`, issues 09 a 11):
- A função valida o token com `getUser()`. Em vez de repetir a conferência de
  `e_aluno_ativo()`, a ação `assistir` lê a linha do vídeo com o cliente DO
  USUÁRIO: o RLS decide (aluno só vê publicado, com aceite e sem troca pendente;
  se não achar, 404 genérico). Só então assina o link de 2 h.
- A assinatura de upload (6 h) é gerada no servidor; a chave da API do Bunny
  nunca vai ao navegador.
- Ficou para conferir no Bunny real (sem rede no desenvolvimento): formato das
  respostas da API (`guid`, `status`, `length`), assinatura TUS e token do player.
- Link de vídeo já emitido (2 h) e assinatura de upload (3 h) valem até
  expirar, mesmo que o aluno seja desativado nesse intervalo. Risco aceito
  (aluno desativado não consegue pedir link novo: o RLS bloqueia).
- Issue futura: CSP (Content-Security-Policy) no app, liberando só
  `frame-src https://iframe.mediadelivery.net` e `connect-src` do Supabase e
  de `https://video.bunnycdn.com`.
- Issue futura: limpeza de vídeos órfãos (existem no Bunny sem linha em
  `videos`, ou o contrário), por exemplo quando o envio é abandonado.
Para a issue 12 (vídeos do aluno), resolvido:
- O consentimento de uso de imagem existe: tela "Autorização de imagem" no
  primeiro envio, gravada por `autorizar_imagem()` (versão 2026-12-08, data e
  histórico em `autorizacoes_imagem`); sem ela a função `videos` recusa o envio.
  É o "aviso próprio" de vídeos: a versão do aviso geral NÃO mudou.
- O aviso geral de privacidade passou à versão 2026-12-08 e já cita os vídeos
  que o aluno envia (todo aluno aceita de novo). Revisão jurídica continua pendente.
- PENDÊNCIA (issue 18 e QUALQUER exclusão de perfil): apagar os arquivos do
  Bunny ANTES de apagar o perfil. A linha de `videos_aluno` cai em cascata com o
  perfil, mas o arquivo no Bunny não: sem este passo ficam vídeos órfãos com
  imagem de ex-aluno. A ação `aluno_revogar_imagem` já faz isso para um aluno
  (apaga tudo no Bunny e no banco); a exclusão/limpeza deve reaproveitá-la.
- Resposta em vídeo do professor ao aluno: feita na issue 13 (veja abaixo).
- Limite semanal: cada envio é registrado em `envios_aluno` por
  `registrar_envio_aluno()` (com trava por aluno), ANTES de criar o vídeo no
  Bunny. Apagar o vídeo não devolve a vaga. Se o Bunny ou o insert
  falharem depois do registro, a função devolve a vaga (`desfazer_envio_aluno()`).
- Limites que não dependem do aluno: o webhook do Bunny (`bunny-webhook`) e a
  varredura em toda chamada autenticada de `videos` apagam vídeo de aluno acima de
  65 s ou 200 MB ou com falha; a varredura também apaga o que continua em
  processamento no Bunny depois de 2 h (até 5 por chamada, sempre consultando o
  Bunny antes). A
  assinatura de upload do aluno vale 1 h (a do professor, 3 h). A tela também
  consulta o status a cada 15 s por até 10 min depois do envio.

## Webhook do Bunny (professor configura, 1 vez, nas DUAS bibliotecas)
O Bunny avisa o app quando um vídeo muda de estado; assim o vídeo que passou do
limite é apagado mesmo que o aluno feche o app. O endereço leva um segredo, para
que ninguém mais consiga acionar a função. Passo a passo:
1. Invente um segredo longo (30 letras e números, sem espaços), por exemplo
   pelo gerador de senhas do celular. Anote-o.
2. No Supabase: Edge Functions → Secrets → crie `BUNNY_WEBHOOK_SECRET` com
   esse valor. Sem este secret, a função ignora todo aviso.
3. Entre em bunny.net com a conta da assessoria, menu Stream.
4. Abra a biblioteca `fisico-sagrado-aulas` (ID 821401).
5. Procure a aba/seção de Webhooks (pode aparecer em "API" ou "Webhooks" na
   biblioteca; o nome pode variar) e preencha o campo "Webhook URL" com:
   `https://mayocglxeoyxrmetmdbl.supabase.co/functions/v1/bunny-webhook?k=<SEGREDO>`
   (troque `<SEGREDO>` pelo valor do passo 1) e salve.
6. Repita os passos 4 e 5 na biblioteca `fisico-sagrado-feedback` (ID 821403),
   com o MESMO endereço.
A função compara o `?k=` com o secret; se faltar ou não bater, responde 200 sem
fazer nada (nem banco, nem Bunny). Com o segredo certo ela não confia no corpo:
usa o aviso só para saber qual vídeo olhar e pergunta o estado real à API do
Bunny. Para testar: envie um vídeo de teste e veja se ele aparece como "Pronto"
sem apertar "Atualizar status". (Não deu para conferir daqui o formato exato do
aviso do Bunny: `VideoLibraryId`, `VideoGuid` e `Status`.)
Sem o webhook nada quebra: o vídeo ainda fica pronto pelo acompanhamento da tela
(a cada 15 s por até 10 min) e pela varredura em cada chamada autenticada da
função `videos`, que agora consulta o Bunny antes de apagar qualquer coisa
(pronto vira pronto; só o que continua em processamento depois de 2 h é apagado).
O que o webhook acrescenta é apagar na hora o vídeo que passou de 65 s/200 MB
quando o aluno fecha o app. A varredura NÃO roda no webhook.
A função é publicada pelo workflow com `--no-verify-jwt` e `supabase/config.toml`
(`verify_jwt = false`), pois o Bunny não tem login do Supabase.

## Bunny Stream (vídeos, D3/D17) — configurado em 2026-11-29
Duas bibliotecas (conta do e-mail da assessoria), região principal Frankfurt
com réplica em São Paulo, sem "Codificação Premium" (paga):
| Biblioteca | Video Library ID (público) | Para quê |
|---|---|---|
| `fisico-sagrado-aulas` | 821401 | Vídeos que o professor publica |
| `fisico-sagrado-feedback` | 821403 | Vídeos dos alunos e respostas do professor |
Segurança de cada biblioteca: Enable direct play DESLIGADO; Allowed domains =
`app-fisico-sagrado.pages.dev`; Block direct url file access, Embed view token
authentication e CDN token authentication LIGADOS.
Segredos nas Edge Functions do Supabase (Edge Functions → Secrets), nunca no
código: `BUNNY_AULAS_TOKEN_KEY`, `BUNNY_AULAS_API_KEY`,
`BUNNY_FEEDBACK_TOKEN_KEY`, `BUNNY_FEEDBACK_API_KEY`.

## Edge Function videos (issues 09 a 11, D18)
Cria o vídeo no Bunny e devolve a assinatura do upload, confere o processamento,
apaga (no Bunny e no banco) e gera o link do player com prazo. Ações:
`criar_upload`, `atualizar_status`, `apagar` (só professor ativo) e `assistir`
(professor ou aluno ativo; o RLS decide o que cada um vê).
Ações do aluno (issue 12, biblioteca `feedback`, tabela `videos_aluno`):
- `aluno_criar_upload {observacao}`: só aluno ativo (`e_aluno_ativo()`) com
  imagem autorizada na versão atual; recusa com 429 acima de 6 envios na semana
  (segunda a domingo, São Paulo; `registrar_envio_aluno()`); cria o vídeo no Bunny com título
  `aluno-<8 primeiros do id>-<data>` (sem nome nem e-mail) e devolve a
  assinatura TUS de 1 h. Se gravar a linha falhar, apaga no Bunny.
- `aluno_atualizar_status {id}` (dono): como `atualizar_status`, mas apaga
  (Bunny e banco) se passar de 65 s, de 200 MB ou se falhar (status 5/6),
  devolvendo `{apagado: true, motivo: 'longo_demais'|'grande_demais'|'falha'}`.
- `aluno_apagar {id}` (dono): apaga no Bunny (tolera 404) e a linha.
- `aluno_revogar_imagem`: apaga TODOS os vídeos do aluno (Bunny e banco) e
  chama `revogar_imagem()` (limpa o aceite de imagem e grava a revogação).
- `assistir_aluno {id}` (dono ou professor): lê a linha com o cliente do
  usuário (o RLS decide) e devolve o link do player da biblioteca feedback (2 h).
Ações do professor para responder em vídeo (issue 13, D20; biblioteca `feedback`,
tabela `respostas_professor`):
- `professor_responder_upload {aluno_id, video_aluno_id?, comentario}`: só
  professor ativo. Confere que `aluno_id` é perfil de aluno ATIVO e, se houver
  `video_aluno_id`, que o vídeo é desse aluno (o banco também recusa por
  gatilho); cria no Bunny com título `resposta-<8 primeiros do id>-<data>` (sem
  dados pessoais), grava a linha e devolve a assinatura TUS de 3 h. Se gravar a
  linha falhar, apaga no Bunny. Sem `video_aluno_id` a resposta é avulsa.
- `professor_resposta_status {id}`: como `atualizar_status`, com os limites do
  professor (4 GB, qualquer duração).
- `professor_apagar_resposta {id}`: apaga no Bunny (tolera 404) e a linha.
- `assistir_resposta {id}` (professor ou aluno destinatário): lê a linha com o
  cliente do usuário (o RLS decide), exige pronto e devolve o link do player da
  biblioteca feedback (2 h).
- `aluno_revogar_imagem` também apaga (Bunny e banco) as respostas do professor
  LIGADAS a vídeos do aluno, antes de apagar os vídeos dele; respostas avulsas
  ficam (por isso o professor não deve usar a imagem do aluno nelas).
- Se o Bunny responder 404 ao consultar um vídeo (`obterVideo` devolve null), a
  linha é apagada (o arquivo já não existe; motivo `falha`). Qualquer outro erro do
  Bunny (rede, 401, 429, 5xx) não apaga nada. A varredura vai dos mais antigos e
  reserva pelo menos 1 vaga das 5 para cada tabela.
- A trava de papel de cada ação é `podeExecutar` (`_shared/videos.ts`, testada
  para todas as ações): ações do professor só para professor, do aluno só para
  aluno ativo, assistir liberada (o RLS decide).
- O aluno não apaga resposta. Se ele apagar o vídeo dele, a resposta continua
  (`video_aluno_id` vira nulo e ela passa a aparecer como avulsa).
- Webhook (`bunny-webhook`): na biblioteca feedback procura o vídeo em
  `videos_aluno` (limites do aluno) e, se não achar, em `respostas_professor`
  (limites do professor). A varredura de cada chamada autenticada também apaga
  resposta do professor que não ficou pronta em 6 h, sempre perguntando ao Bunny
  antes (pronto vira pronto; só o que segue em processamento é apagado). O limite
  de 5 por chamada vale para vídeos de aluno e respostas somados.
- PENDÊNCIA (issue 18 e QUALQUER exclusão de perfil): apagar no Bunny também as
  respostas do professor (`respostas_professor`) ANTES de apagar o perfil. A linha
  cai em cascata, mas o arquivo no Bunny não: ficariam vídeos órfãos sobre o
  treino de ex-aluno. Junto com a limpeza dos vídeos do aluno.
- Segredos (Edge Functions → Secrets): `BUNNY_AULAS_API_KEY`,
  `BUNNY_AULAS_TOKEN_KEY` e, desde a issue 12, `BUNNY_FEEDBACK_API_KEY` e
  `BUNNY_FEEDBACK_TOKEN_KEY` (conferir se estão salvos antes de publicar).
  Library IDs ficam em `supabase/functions/_shared/videos.ts` (não são segredo).
- O envio do arquivo é direto do celular ao Bunny (TUS, retomável), com a
  assinatura gerada pela função (vale 3 h); links de vídeo expiram em 2 h.
- Limite de 4 GB por vídeo: a tela recusa acima disso e `atualizar_status`
  apaga (Bunny e banco) o que passar do limite ou falhar no processamento
  (status 5 ou 6), devolvendo `{apagado: true, motivo}`.
- Só se publica vídeo pronto (`check (not publicado or pronto)` no banco).
- Publicação: automática pelo workflow ao juntar na `main` (job `deploy`).
  À mão: `npm run build:function` gera `supabase/functions/videos/PAINEL.ts`
  (nome da função: `videos`).
