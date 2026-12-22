# DESIGN — App Assessoria FS

Status: princípios definidos; identidade visual a decidir com o professor.
Após responder as perguntas, usar a skill `frontend-design` para propor
2 ou 3 direções visuais (uma ousada, uma segura) e registrar aqui a
escolhida.

## Princípios fixos
- **Limpo, minimalista, com personalidade.** Pouco elemento, mas escolhas
  marcantes (uma cor de destaque forte, tipografia com caráter).
- **Mobile-first e uso em movimento.** Área de toque mínima de 48px,
  informação essencial visível sem rolar, leitura a um braço de distância.
- **Contraste acessível.** Mínimo WCAG AA (4,5:1 para texto).
- **Claro e escuro.** Tema escuro é importante (academia, noite, economia
  de bateria). Cores definidas como tokens (variáveis CSS).
- **Calma para a meditação.** A área de meditação pode ter um tom mais
  suave que a de treino, sem virar outro app.
- **Nada genérico.** Evitar o visual padrão de template (roxo gradiente,
  cards iguais, ícones de banco de imagem).

## Tokens a definir
Cores (fundo, superfície, texto, texto secundário, destaque, sucesso,
alerta, erro), tipografia (títulos e texto), raio de borda, espaçamento,
sombras. Registrar aqui em tabela quando decidido.

## Respostas do professor (2026-10-12)
- **DP2:** existem duas logos: uma criada por ele (mais identidade) e uma do Instagram feita por designer, que ele quer refinar. Aguardando arquivos.
- **DP5:** o app deve transmitir mais consciência e equilíbrio do que força e intensidade (cor de destaque terrosa e serena, sem perder energia no treino).
- **Logo atual recebida (2026-10-12, provavelmente a do Instagram, pela foto de perfil circular):** fundo azul-marinho quase preto (~#030B16), faixa e flor de lótus em laranja (~#E7612E a #EC7233) com contorno creme, texto "FÍSICO SAGRADO" em caixa alta serifada espaçada, cor creme (~#F7FDEF). Falta receber a segunda logo.
- **Cores (2026-10-12):** o professor gosta das cores da logo atual (azul-marinho escuro, laranja, creme). Serão a base da paleta do app.
- **Formato da logo (2026-10-12):** mantém o formato da logo atual SEM alterações (composição, faixa, tipografia); só aumentar o destaque da flor de lótus.
- **Segunda logo (2026-10-12):** criada pelo professor, fundo verde com mandala central (círculos entrelaçados com ícone de batimento), dois lótus laterais e o texto "um canal de saúde integrativa". Decisão: usar SÓ a mandala central, menor que a logo principal, em azul índigo, como símbolo de teste. Contraste: índigo escuro some no fundo azul-marinho; usar índigo claro no tema escuro.
- **Composição de teste (2026-10-12, confirmada por voz):** logo principal intacta (fundo azul-marinho, faixa laranja, lótus laranja com contorno creme, texto creme), com a flor de lótus maior; ABAIXO e menor, a mandala da segunda logo com o desenho em índigo e o preenchimento na cor de fundo (azul-marinho). Testar índigo claro (~#8C82EB) e índigo escuro (~#4B0082) lado a lado. Escolhido: índigo claro (ver atualização abaixo; reconfirmado em 2026-10-12).
  **Atualização (2026-10-12, decisões do professor por voz):**
  1. Índigo escolhido: o CLARO (~#8C82EB) para o contorno da mandala; o escuro foi descartado.
  2. Abaixo da mandala entra, de forma discreta (letras pequenas, mesmo estilo da segunda logo original), a frase "um canal de saúde integrativa" (com T: "integrativa", não "integral").
  3. A composição completa (logo com lótus maior + mandala índigo claro + frase) vale para a logo principal do app.
  5. Faixa laranja da logo ~1/3 mais fina (de ~95 para ~63 px num quadro de 1000 px), mesmo centro. Arquivo: logo-final-teste-v2.png.
  4. Em aberto, a decidir com o designer: se a frase aparece em todas as aplicações da logo ou só na logo principal, deixando outras telas sem a frase.
- **Visual básico (2026-10-12):** tema CLARO, fundo branco (DP6 respondida). Linhas e bordas finas usando as cores da logo (azul-marinho, laranja, índigo) para dar identidade. Ajustável depois. Professor cuida sozinho da identidade/marca e do texto da metodologia; não quer responder DP1, DP3, DP4, DP7 agora. Prioridade: a plataforma funcionar.
- Nome: FS = Físico Sagrado.

## Perguntas em aberto (para o professor)
- **DP1 — Personalidade:** três palavras que descrevem a assessoria.
  (Ex.: "disciplina, presença, leveza".)
- **DP2 — Marca existente:** já existe logo, cores ou fonte usadas no
  Instagram/material? Se sim, enviar.
- **DP3 — Referências:** dois ou três apps ou perfis cujo visual ele
  admira (de qualquer área).
- **DP4 — O que evitar:** cores ou estilos que ele não quer de jeito
  nenhum.
- **DP5 — Energia:** o app deve transmitir mais força/intensidade ou
  mais consciência/equilíbrio? (Isso define se a cor de destaque é
  quente e vibrante ou terrosa e serena.)
- **DP6 — Tema padrão:** abrir no claro ou no escuro?
- **DP7 — Fotos:** usará fotos próprias dele treinando/dos alunos, ou o
  app será só tipografia e ícones?

## Visual atual (Proposta B, 2026-12-17)

Linhas finas, muito respiro e tipografia leve. Fonte Poppins (300, 400, 500,
600), hospedada no próprio app via `@fontsource/poppins` (funciona offline).

| Token | Valor | Uso |
|---|---|---|
| `--tinta` | `#171c1c` | texto |
| `--suave` | `#5f6368` | texto secundário |
| `--linha` | `#ececec` | bordas de 1px |
| `--fundo` | `#fafaf8` | fundo da página |
| `--marinho` | `#0b1a2e` | botão principal, capa |
| `--laranja` | `#e7612e` | detalhes (não vai em texto) |
| `--indigo` | `#8c82eb` | foco e destaques |
| `--indigo-forte` | `#5b50c9` | texto/foco sobre claro (contraste AA) |

- Cabeçalho: pílula flutuante fixa no topo, com desfoque.
- Capa: o título (h1) de cada tela, cantos de 24px e degradê índigo/marinho.
- Abas: controle segmentado (aba ativa branca, com sombra leve).
- Cartões brancos com borda de 1px e cantos de 20px; botões em pílula.
- Campos com cantos de 16px e anel índigo no foco; toque mínimo de 44/48px.
