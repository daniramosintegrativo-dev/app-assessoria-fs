# Decisões registradas

Revisar com o usuário no início de cada sessão. Ao mudar uma decisão,
não apague: marque como substituída e registre a nova com data.

## D1 — Escala
Até 40 alunos. Acima disso, a arquitetura e os custos devem ser repensados
antes de crescer.

## D2 — Orçamento
Meta: R$ 0/mês. Teto: R$ 50/mês. Qualquer serviço pago precisa de
aprovação explícita e estimativa de custo.

## D3 — Vídeos do professor: Bunny Stream
Conteúdo pago, portanto não pode ser YouTube (links vazam).
Bunny Stream com: autenticação por token (URL assinada com expiração),
restrição de domínio e rede de volume (mais barata para o Brasil).
Custo estimado: US$ 2 a 6/mês. Mínimo de US$ 1/mês.

## D4 — Vídeos dos alunos: upload direto para o Bunny  [SUBSTITUÍDA PARCIALMENTE em 2026-10-10 por D4b: a regra de apagar após 60 dias foi cancelada]
Aluno envia pelo app (upload retomável TUS). Uma Edge Function gera a
assinatura de upload; a chave nunca vai ao navegador.
Vídeos de feedback são apagados automaticamente após 60 dias
(pg_cron no Supabase chamando uma Edge Function).
Alternativa descartada: link do Drive (professor sai do app e o controle
de acesso depende do aluno).

## D5 — Login
Supabase Auth, apenas por convite do professor. Sem cadastro público.
Perfis: `professor` e `aluno`. Método: e-mail + senha (decidido em 2026-10-12; recomendação inicial era link mágico).

## D6 — Segurança dos dados
RLS no Supabase: aluno vê só os próprios dados; professor vê todos.

## D7 — Hospedagem: Cloudflare Pages
A Vercel gratuita não permite uso comercial. Cloudflare Pages é gratuita,
permite uso comercial e integra com GitHub.

## D8 — Manter o Supabase acordado
Projetos gratuitos pausam após ~7 dias sem uso. Workflow
`.github/workflows/supabase-keepalive.yml` faz uma consulta leve a cada
3 dias. Atenção: o GitHub desativa agendamentos em repositórios sem
atividade por 60 dias; se isso acontecer, reativar na aba Actions ou
migrar o ping para um Cron Trigger da Cloudflare.

## D9 — Stack de front
Vite + React + TypeScript + vite-plugin-pwa. SPA estática (combina com
Cloudflare Pages); o que precisa de servidor vai para Edge Functions.

## D10 — Trabalho no GitHub
Uma issue = uma branch = um PR. Issues geradas por `/to-issues`.

## D11 — Modelos  [REVISADA em 2026-10-13: ver D11b]
Orquestrador Sonnet (esforço máximo). Fable não é usado neste projeto
(ver `docs/AGENTES.md`).

## D4b — Vídeos de feedback ficam arquivados para sempre (2026-10-10)
Substitui a parte "apagar após 60 dias" da D4. O upload direto para o Bunny continua.
Exceção (P12): se o aluno ficar 6 meses inativo, tudo dele é apagado, vídeos incluídos.
Consequência: o armazenamento só cresce, então o custo mensal sobe com o tempo.
A estimar quando soubermos duração/tamanho dos vídeos (P8) e nº de alunos.

## D2 — nota (2026-10-10)
Professor ainda não sabe se aceitará algum custo. Manter meta R$ 0 e teto R$ 50 até ele decidir.

## Escopo v1 (2026-10-12)
Só o básico funcionando: (1) planilha exclusiva por aluno, com campo de anotação de cargas; (2) vídeos com subclasses: treino, consciência, feedback do aluno e feedback do professor. Sem níveis/faixas nem divisão de evolução.

## Investimento total estimado (2026-10-12)
Estimativa; preços conferidos nos sites em 12/10/2026. Câmbio suposto R$ 5,50/US$.
| Item | Custo |
|---|---|
| Cloudflare Pages, GitHub, Supabase (plano gratuito: 500 MB banco, 50 mil usuários ativos) | R$ 0 |
| Bunny Stream: armazenamento a partir de US$ 0,01/GB, entrega a partir de US$ 0,005/GB, codificação grátis, mínimo US$ 1/mês | ~US$ 2 a 6/mês (~R$ 11 a 33) |
| Domínio próprio (opcional) | ~R$ 40/ano (~R$ 3,50/mês) |
| **Total** | **~R$ 15 a 37/mês, dentro do teto de R$ 50 (D2)** |
Atenção: com vídeos para sempre (D4b), o armazenamento cresce. Com o limite de 6 vídeos de 1 min por aluno por semana (2026-10-12), no pior caso (40 alunos usando tudo, ~25 MB por vídeo, suposição) são ~300 GB/ano, ou cerca de US$ 3/mês a mais a cada ano. Uso real tende a ser bem menor. Supabase Pro (US$ 25/mês) só se o gratuito deixar de bastar.

## D12 — Contas nascem desativadas (2026-10-12)
Toda conta nova no Supabase vira perfil `aluno` com `ativo = false`. Só o convite
do professor (issue 03) ou o painel ativa. O cadastro público do Supabase fica
desligado, e essa regra é a segunda proteção caso alguém religue por engano.
O professor não pode desativar a si mesmo pelo app. Toda tabela de conteúdo usa
`e_professor()` ou `e_aluno_ativo()` nas regras de acesso.
Origem: revisão de segurança da issue 02.

## D13 — Acesso sem e-mail automático (2026-10-12)
O Supabase gratuito praticamente não envia e-mails para quem não é da equipe.
Decisão (opção A): o professor cadastra o aluno no app (nome + e-mail); o app gera
uma senha provisória que o professor envia pelo WhatsApp; no primeiro acesso o
aluno é obrigado a criar a própria senha. "Esqueci a senha": o aluno pede ao
professor, que gera nova senha provisória no app. Custo R$ 0.
Pode evoluir depois para convite/recuperação por e-mail (serviço de e-mail +
domínio próprio, ~R$ 40/ano) sem perder nada.

## D11b — Orquestrador Opus (2026-10-13)
Substitui o orquestrador Sonnet da D11. Por orientação do mentor (Tiago), a
sessão principal usa Opus 5.5 para planejar e coordenar, e delega a
subagentes com o modelo mais adequado a cada tarefa (tabela em
`docs/AGENTES.md`). Fable continua fora.

## D14 — Ficha de treinos em texto livre (2026-10-21)
Cada aluno tem de 1 a 4 treinos (A a D), cada um num bloco de texto livre, como
um bloco de notas. Sem campos estruturados (exercício, séries, carga): é o que
o professor já faz hoje e o app suporta de 1 a 4 sem mudar código. Só o
professor escreve; o aluno ativo lê só os próprios.
LGPD: o texto é livre, então o professor deve ser orientado a NÃO escrever
diagnósticos nem dados de saúde na ficha (dado sensível). A política de
privacidade (issue 17/18) deve citar a ficha de treinos entre os dados tratados.
Origem: issue 05 e revisão de segurança.

## D15 — Anotação de cargas em formato diário (2026-10-22)
A cada dia de treino o aluno cria uma anotação nova, com data, ligada a um
treino (A a D). As anotações formam o histórico. O aluno cria, edita e apaga só
as próprias; o professor só lê. A data padrão é hoje (fuso America/Sao_Paulo) e
o aluno pode mudar (registrar depois). Texto livre (séries, repetições, peso),
até 5000 caracteres. O banco recusa datas antes de 2020 ou depois de amanhã.
LGPD: texto livre; orientar o aluno a não escrever dados de saúde. A política de
privacidade (issue 17/18) deve citar as anotações; elas entram na limpeza de 6
meses de inatividade (P12).
Origem: issue 07 (resposta do professor à P1).

## D16 — Aceite de privacidade obrigatório e versionado (2026-10-27)
O aluno só acessa o conteúdo depois de aceitar a versão atual do aviso de
privacidade (`docs/PRIVACIDADE.md`). O aceite (versão + data) fica no perfil e
o bloqueio é no banco: `e_aluno_ativo()` exige a versão atual, então sem aceite
nenhuma política de conteúdo libera nada. Só a função `aceitar_privacidade()`
grava o aceite, e só para o próprio usuário. Texto novo = mudar a versão na
migração e em `src/lib/privacidade.ts`; todo aluno aceita de novo. O professor
não precisa aceitar. O consentimento de uso de imagem fica para quando existir
vídeo. Texto revisável por profissional de direito. Responsável: Daniel Augusto Maciel Ramos (CNPJ 54.216.793/0001-00); contato: fisicosagradoassessoria@gmail.com (2026-11-07).
Origem: issue 17.

Atualização (2026-10-28): versão do texto passou a 2026-10-28 (retenção e
"quem vê" corrigidos; responsável identificado). A versão no banco tem uma
fonte só, `versao_privacidade_atual()`. Cada aceite entra em
`aceites_privacidade` (histórico: aluno, versão, data), gravado só por
`aceitar_privacidade()`; aluno vê os próprios, professor vê todos.
Base legal: execução do serviço de assessoria contratado (não consentimento
livre); por isso o texto diz que sem os dados não é possível usar o app.
Atualização (2026-11-30): versão 2026-11-30 inclui o Bunny (vídeos guardados na
Alemanha, com cópias em São Paulo, EUA e Singapura; o Bunny recebe dados técnicos
de acesso, como IP, ao assistir). Todo aluno aceita de novo.
Pendências: revisão por profissional de direito; a limpeza automática de 6
meses ainda não existe (issue 18).

## D17 — Custo do Bunny Stream aprovado (2026-11-23)
O professor aprovou o Bunny Stream (mínimo US$ 1/mês; estimativa US$ 2 a 6/mês,
total do app ~R$ 15 a 37/mês, dentro do teto de R$ 50 da D2). Prioridade mudou:
os vídeos (issues 09 a 13) vêm antes da issue 08 (abdominais).

## D18 — Vídeos do professor em duas prateleiras (2026-11-29)
O professor publica vídeos em duas prateleiras: `treino` (treino/exercícios) e
`consciencia` (consciência do movimento), sem níveis. O aluno ativo vê os
publicados e assiste no player do Bunny dentro do app. O arquivo vai direto do
celular ao Bunny por TUS (retomável, com porcentagem), com assinatura gerada no
servidor: a chave do Bunny fica só na Edge Function `videos`. O link de vídeo
assinado expira em 2 h e é pedido a cada abertura; quem pode ver é decidido
pelo RLS da tabela `videos`. Só a função cria e apaga (junto com o Bunny).
As issues 09, 10 e 11 foram feitas juntas (mesma estrutura) num só PR.
Revisão (2026-11-30): arquivo de vídeo até 4 GB (a tela recusa; o servidor apaga
o que passar ou falhar); assinatura de upload vale 3 h; só se publica vídeo
pronto (regra no banco); o player só embute endereço do Bunny. O aviso de
privacidade passou a citar o Bunny (D16, versão 2026-11-30), porque o aluno
envia dados de acesso ao assistir. Riscos aceitos e pendências (link já emitido
vale até 2 h, CSP, vídeos órfãos) em `docs/SUPABASE.md`.

## D19 — Vídeos do aluno (issue 12) (2026-12-07)
Aluno envia vídeos de feedback de até 1 minuto, no máximo 6 por semana; a
semana vai de segunda a domingo (fuso de São Paulo). No primeiro envio o aluno
autoriza o uso da própria imagem (registro com data); pode apagar os próprios
vídeos. Só o aluno e o professor veem. Ficam guardados (D4b), salvo a limpeza
de 6 meses de inatividade (issue 18). Biblioteca Bunny `fisico-sagrado-feedback`.

Detalhes técnicos (issue 12): o servidor confere de novo o que a tela confere,
com folga: até 65 s (a tela recusa acima de 60 s) e 200 MB. Passou disso, ou
falhou no Bunny, o vídeo é apagado (Bunny e banco) e o aluno vê o motivo.
O limite semanal (6) conta ENVIOS (`envios_aluno`, registrados por
`registrar_envio_aluno()`): apagar o vídeo não devolve a vaga. Semana de segunda
00:00 a domingo, America/Sao_Paulo; a tela só mostra quantos restam.
O webhook do Bunny e uma varredura (vídeo de aluno que não ficou pronto em 2 h)
fazem valer os limites sem depender do aluno; a assinatura de upload dele vale 1 h.
A autorização de imagem (versão 2026-12-08; texto em `docs/PRIVACIDADE.md`; o
aluno pode retirá-la e então todos os vídeos são apagados) é gravada só por `autorizar_imagem()`
(perfil + histórico `autorizacoes_imagem`) e o servidor recusa o envio sem ela.
O título do vídeo no Bunny é `aluno-<8 primeiros caracteres do id>-<data>`:
nenhum nome nem e-mail vai ao Bunny. O professor só assiste (não apaga); a
resposta em vídeo dele é a issue 13. O aviso geral de privacidade passou à versão 2026-12-08 (cita os vídeos do
aluno). Pendência: apagar os arquivos do Bunny antes de apagar qualquer perfil
(limpeza de 6 meses/exclusão de conta, issue 18).

## D20 — Respostas em vídeo do professor ao aluno (issue 13) (2026-12-10)
O professor pode responder em vídeo, na ficha do aluno: LIGADA a um vídeo que o
aluno enviou ou AVULSA (vídeo do professor para o aluno, sem vídeo de origem),
com comentário opcional de até 1000 caracteres (com o aviso de não escrever
dados de saúde). Os arquivos ficam na biblioteca Bunny `fisico-sagrado-feedback`,
com título neutro `resposta-<8 do id>-<data>`. Só o aluno destinatário (ativo,
com aceite) e o professor veem; o aluno só assiste, não apaga. Se o aluno apagar
o vídeo dele, a resposta continua e passa a aparecer como avulsa. Limites do
professor (4 GB); a varredura apaga resposta que não ficou pronta em 6 h, sempre
consultando o Bunny antes. O aviso geral de privacidade passou à
versão 2026-12-10 e cita os vídeos e comentários que o professor envia ao aluno
(todo aluno aceita de novo, D16). Se o aluno retirar a autorização de imagem, as
respostas ligadas a vídeos dele também são apagadas; respostas avulsas não devem
usar a imagem do aluno (ficam). O professor só responde a aluno ativo. Pendência em `docs/SUPABASE.md`: apagar também
as respostas no Bunny ao excluir perfil (issue 18).
