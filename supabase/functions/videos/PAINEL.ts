// ARQUIVO GERADO por `npm run build:function`. Não edite: mude os arquivos
// em supabase/functions/ e gere de novo. Cole tudo no editor do painel.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.117.3'

// ---- _shared/bunny.ts ----
// Chamadas HTTP à API do Bunny Stream, com fetch injetável (testável sem rede).
// Erros não carregam detalhes do Bunny: quem chama devolve mensagem genérica.
const API = 'https://video.bunnycdn.com'

type FetchFn = (url: string, init?: RequestInit) => Promise<Response>

function criarBunny(fetchFn: FetchFn, biblioteca: string, chaveApi: string) {
  const chamar = async (caminho: string, metodo: string, corpo?: unknown) => {
    const resposta = await fetchFn(`${API}/library/${biblioteca}/videos${caminho}`, {
      method: metodo,
      headers: {
        AccessKey: chaveApi,
        accept: 'application/json',
        ...(corpo === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
      // Sem resposta em 10 s, desiste (a função não fica presa).
      signal: AbortSignal.timeout(10000),
    })
    return resposta
  }

  return {
    // Cria o "espaço" do vídeo; o arquivo é enviado depois, direto do celular.
    async criarVideo(titulo: string): Promise<string> {
      const r = await chamar('', 'POST', { title: titulo })
      if (!r.ok) throw new Error('bunny')
      const { guid } = (await r.json()) as { guid?: unknown }
      if (typeof guid !== 'string') throw new Error('bunny')
      return guid
    },

    async obterVideo(id: string): Promise<{ status: unknown; length: unknown; storageSize: unknown }> {
      const r = await chamar(`/${id}`, 'GET')
      if (!r.ok) throw new Error('bunny')
      const { status, length, storageSize } = (await r.json()) as {
        status?: unknown
        length?: unknown
        storageSize?: unknown
      }
      return { status, length, storageSize }
    },

    // 404 = já não existe no Bunny: serve ao objetivo de apagar.
    async apagarVideo(id: string): Promise<void> {
      const r = await chamar(`/${id}`, 'DELETE')
      if (!r.ok && r.status !== 404) throw new Error('bunny')
    },
  }
}

// ---- _shared/videos.ts ----
// Lógica pura da Edge Function videos. Sem dependências de Deno:
// também é testada com vitest.

// IDs de biblioteca não são segredo. As chaves ficam nos secrets do Supabase
// (só o NOME do secret aparece aqui). A biblioteca de feedback (821403) guarda
// os vídeos do aluno (issue 12) e, depois, as respostas do professor (issue 13).
const BIBLIOTECAS = {
  aulas: { id: '821401', segredoChave: 'BUNNY_AULAS_API_KEY', segredoToken: 'BUNNY_AULAS_TOKEN_KEY' },
  feedback: { id: '821403', segredoChave: 'BUNNY_FEEDBACK_API_KEY', segredoToken: 'BUNNY_FEEDBACK_TOKEN_KEY' },
} as const

type Biblioteca = keyof typeof BIBLIOTECAS

// Só chaves próprias (evita 'constructor', '__proto__' etc. vindos do banco).
const ehBiblioteca = (valor: unknown): valor is Biblioteca =>
  typeof valor === 'string' && Object.hasOwn(BIBLIOTECAS, valor)

// Prazos (segundos): assinatura de upload e link do player.
const PRAZO_UPLOAD = 3 * 60 * 60
const PRAZO_LINK = 2 * 60 * 60

// Maior arquivo aceito (o mesmo limite vale na tela do professor).
const LIMITE_BYTES = 4 * 1024 ** 3

// Vídeo do aluno (issue 12, D19): até 6 por semana, 200 MB e 1 minuto
// (65 s no servidor: folga para a duração que o Bunny mede).
const LIMITE_SEMANAL = 6
const LIMITE_ALUNO = { maxBytes: 200 * 1024 ** 2, maxSegundos: 65 }

type Avaliacao =
  | { apagar: false; pronto: boolean; duracao: number | null }
  | { apagar: true; motivo: 'grande_demais' | 'longo_demais' | 'falha' }

// Decide o que fazer com o vídeo a partir do que o Bunny informa.
// Status do Bunny: 5 = erro de processamento, 6 = falha no envio.
// Sem limites informados vale o do professor (4 GB, qualquer duração).
function avaliarStatus(
  info: { status: unknown; length: unknown; storageSize: unknown },
  limites: { maxBytes: number; maxSegundos?: number } = { maxBytes: LIMITE_BYTES },
): Avaliacao {
  if (typeof info.storageSize === 'number' && info.storageSize > limites.maxBytes) {
    return { apagar: true, motivo: 'grande_demais' }
  }
  if (info.status === 5 || info.status === 6) return { apagar: true, motivo: 'falha' }
  if (
    limites.maxSegundos !== undefined &&
    typeof info.length === 'number' &&
    info.length > limites.maxSegundos + 0.5 // arredonda como a duração gravada
  ) {
    return { apagar: true, motivo: 'longo_demais' }
  }
  const duracao = typeof info.length === 'number' && info.length >= 0 ? Math.round(info.length) : null
  return { apagar: false, pronto: statusPronto(info.status), duracao }
}

const PRATELEIRAS = ['treino', 'consciencia'] as const
type Prateleira = (typeof PRATELEIRAS)[number]

async function sha256Hex(texto: string): Promise<string> {
  const resumo = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto))
  return [...new Uint8Array(resumo)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

// Assinatura do upload TUS do Bunny: o navegador recebe só este resumo,
// nunca a chave da API.
const assinaturaUpload = (biblioteca: string, chaveApi: string, expira: number, videoId: string) =>
  sha256Hex(`${biblioteca}${chaveApi}${expira}${videoId}`)

// Endereço do player embutido, com token de visualização que expira.
async function urlAssistir(
  biblioteca: string,
  videoId: string,
  chaveToken: string,
  expira: number,
): Promise<string> {
  const token = await sha256Hex(`${chaveToken}${videoId}${expira}`)
  return `https://iframe.mediadelivery.net/embed/${biblioteca}/${videoId}?token=${token}&expires=${expira}`
}

// Título do vídeo do aluno no Bunny: só o começo do id e a data (de São Paulo),
// sem nome nem e-mail (o Bunny não precisa de dados pessoais).
function tituloAluno(alunoId: string, agora: Date): string {
  const data = agora.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
  return `aluno-${alunoId.slice(0, 8)}-${data}`
}

// Status do Bunny: 4 = finalizado (pronto para assistir).
const statusPronto = (status: unknown): boolean => status === 4

const FORMATO_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

type Pedido =
  | { acao: 'criar_upload'; titulo: string; descricao: string; prateleira: Prateleira }
  | { acao: 'aluno_criar_upload'; observacao: string }
  | {
      acao: 'atualizar_status' | 'apagar' | 'assistir' | 'aluno_atualizar_status' | 'aluno_apagar' | 'assistir_aluno'
      id: string
    }

type ResultadoPedido = { ok: true; pedido: Pedido } | { ok: false; erro: string }

function lerPedido(corpo: unknown): ResultadoPedido {
  if (typeof corpo !== 'object' || corpo === null || Array.isArray(corpo)) {
    return { ok: false, erro: 'Pedido inválido.' }
  }
  const c = corpo as Record<string, unknown>
  switch (c.acao) {
    case 'criar_upload': {
      const titulo = typeof c.titulo === 'string' ? c.titulo.trim() : ''
      if (titulo.length < 1 || titulo.length > 120) {
        return { ok: false, erro: 'Informe o título (até 120 caracteres).' }
      }
      const descricao = c.descricao === undefined ? '' : c.descricao
      if (typeof descricao !== 'string' || descricao.length > 2000) {
        return { ok: false, erro: 'A descrição pode ter até 2000 caracteres.' }
      }
      if (!PRATELEIRAS.includes(c.prateleira as Prateleira)) {
        return { ok: false, erro: 'Escolha a prateleira.' }
      }
      return { ok: true, pedido: { acao: 'criar_upload', titulo, descricao, prateleira: c.prateleira as Prateleira } }
    }
    case 'aluno_criar_upload': {
      const observacao = c.observacao === undefined ? '' : c.observacao
      if (typeof observacao !== 'string' || observacao.trim().length > 500) {
        return { ok: false, erro: 'A observação pode ter até 500 caracteres.' }
      }
      return { ok: true, pedido: { acao: 'aluno_criar_upload', observacao: observacao.trim() } }
    }
    case 'atualizar_status':
    case 'apagar':
    case 'assistir':
    case 'aluno_atualizar_status':
    case 'aluno_apagar':
    case 'assistir_aluno':
      if (typeof c.id !== 'string' || !FORMATO_UUID.test(c.id)) {
        return { ok: false, erro: 'Vídeo inválido.' }
      }
      return { ok: true, pedido: { acao: c.acao, id: c.id } }
    default:
      return { ok: false, erro: 'Ação desconhecida.' }
  }
}

// ---- videos/index.ts ----
// Edge Function videos (issues 09 a 12): vídeos no Bunny Stream.
// Professor ativo: criar_upload, atualizar_status, apagar. Professor ou aluno
// ativo: assistir (biblioteca de aulas) e assistir_aluno (vídeo do aluno; o RLS
// decide quem vê). Aluno ativo, com imagem autorizada: aluno_criar_upload,
// aluno_atualizar_status e aluno_apagar (só os próprios vídeos).
// As chaves do Bunny só existem aqui, nos secrets da função: o navegador
// recebe apenas assinaturas e links que expiram.

// A autorização é pelo token (não por cookie), então aceitar qualquer origem é seguro.
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

// no-store: a resposta contém assinaturas e links com prazo.
function responder(corpo: unknown, status = 200): Response {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
}

const agora = () => Math.floor(Date.now() / 1000)

type Bunny = ReturnType<typeof criarBunny>

// Chave da API da biblioteca (null = secret não configurado).
function abrirBunny(nome: Biblioteca) {
  const lib = BIBLIOTECAS[nome]
  const chaveApi = Deno.env.get(lib.segredoChave)
  return chaveApi ? { lib, chaveApi, bunny: criarBunny(fetch, lib.id, chaveApi) } : null
}

// Resposta de criar upload (professor e aluno): só a assinatura vai ao navegador.
async function respostaUpload(
  lib: (typeof BIBLIOTECAS)[Biblioteca],
  chaveApi: string,
  bunnyId: string,
  id: string,
  extra: Record<string, unknown> = {},
) {
  const expira = agora() + PRAZO_UPLOAD
  return responder({
    id,
    bunny_video_id: bunnyId,
    library_id: lib.id,
    expira_em: expira,
    assinatura: await assinaturaUpload(lib.id, chaveApi, expira, bunnyId),
    ...extra,
  })
}

type Admin = SupabaseClient
type Tabela = 'videos' | 'videos_aluno'

// 1º o Bunny (tolera "já não existe"); só depois a linha.
async function removerVideo(admin: Admin, bunny: Bunny, tabela: Tabela, id: string, bunnyId: string) {
  await bunny.apagarVideo(bunnyId)
  const { error } = await admin.from(tabela).delete().eq('id', id)
  return !error
}

// Pergunta o estado ao Bunny: apaga (se passou do limite ou falhou) ou grava pronto/duração.
async function sincronizarStatus(
  admin: Admin,
  bunny: Bunny,
  tabela: Tabela,
  id: string,
  bunnyId: string,
  limites?: { maxBytes: number; maxSegundos?: number },
) {
  const avaliacao = avaliarStatus(await bunny.obterVideo(bunnyId), limites)
  if (avaliacao.apagar) {
    if (!(await removerVideo(admin, bunny, tabela, id, bunnyId))) {
      return responder({ erro: 'Não foi possível atualizar.' }, 500)
    }
    return responder({ apagado: true, motivo: avaliacao.motivo })
  }
  const { error } = await admin
    .from(tabela)
    .update({ pronto: avaliacao.pronto, duracao_segundos: avaliacao.duracao })
    .eq('id', id)
  if (error) return responder({ erro: 'Não foi possível atualizar.' }, 500)
  return responder({ pronto: avaliacao.pronto, duracao_segundos: avaliacao.duracao })
}

// Ações em que o aluno envia e gerencia os próprios vídeos.
const ACOES_ALUNO = ['aluno_criar_upload', 'aluno_atualizar_status', 'aluno_apagar']

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  if (req.method !== 'POST') return responder({ erro: 'Método não permitido.' }, 405)

  const url = Deno.env.get('SUPABASE_URL')
  const anon = Deno.env.get('SUPABASE_ANON_KEY')
  const servico = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !anon || !servico) return responder({ erro: 'Servidor mal configurado.' }, 500)

  // 1. Quem chama? Valida o token no Auth (não confia só no conteúdo do JWT).
  const autorizacao = req.headers.get('Authorization')
  if (!autorizacao) return responder({ erro: 'Faça login.' }, 401)
  const cliente = createClient(url, anon, { global: { headers: { Authorization: autorizacao } } })
  const { data: dadosUsuario, error: erroUsuario } = await cliente.auth.getUser()
  if (erroUsuario || !dadosUsuario.user) return responder({ erro: 'Faça login.' }, 401)
  const usuarioId = dadosUsuario.user.id

  // 2. Perfil pelo cliente de serviço (ignora o RLS: usar com cuidado).
  const admin = createClient(url, servico, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: quem } = await admin
    .from('perfis')
    .select('papel, ativo, imagem_versao')
    .eq('id', usuarioId)
    .maybeSingle()
  if (!quem || !quem.ativo) return responder({ erro: 'Acesso negado.' }, 403)
  const ehProfessor = quem.papel === 'professor'

  // 3. Pedido.
  let corpo: unknown
  try {
    corpo = await req.json()
  } catch {
    return responder({ erro: 'Pedido inválido.' }, 400)
  }
  const lido = lerPedido(corpo)
  if (!lido.ok) return responder({ erro: lido.erro }, 400)
  const pedido = lido.pedido

  if (ACOES_ALUNO.includes(pedido.acao)) {
    // Aluno ativo de verdade (aceite de privacidade e sem troca de senha pendente):
    // quem decide é a mesma função do RLS, chamada com o token do usuário.
    const { data: alunoAtivo } = await cliente.rpc('e_aluno_ativo')
    if (alunoAtivo !== true) return responder({ erro: 'Acesso negado.' }, 403)
  } else if (pedido.acao !== 'assistir' && pedido.acao !== 'assistir_aluno' && !ehProfessor) {
    // Só o professor gerencia os vídeos de aula. Quem assiste é decidido pelo RLS.
    return responder({ erro: 'Acesso negado.' }, 403)
  }

  try {
    if (pedido.acao === 'assistir' || pedido.acao === 'assistir_aluno') {
      // Lê com o cliente DO USUÁRIO: o RLS decide se ele pode ver este vídeo
      // (aluno de aula só vê publicado; vídeo de aluno só o dono e o professor).
      const tabela: Tabela = pedido.acao === 'assistir' ? 'videos' : 'videos_aluno'
      const { data: video } =
        tabela === 'videos'
          ? await cliente.from('videos').select('bunny_video_id, biblioteca, pronto').eq('id', pedido.id).maybeSingle()
          : await cliente
              .from('videos_aluno')
              .select('bunny_video_id, pronto')
              .eq('id', pedido.id)
              .maybeSingle()
      const biblioteca = tabela === 'videos' ? (video as { biblioteca?: unknown } | null)?.biblioteca : 'feedback'
      if (!video || !ehBiblioteca(biblioteca)) return responder({ erro: 'Vídeo não encontrado.' }, 404)
      if (!video.pronto) return responder({ erro: 'O vídeo ainda está sendo processado.' }, 409)
      const lib = BIBLIOTECAS[biblioteca]
      const chaveToken = Deno.env.get(lib.segredoToken)
      if (!chaveToken) return responder({ erro: 'Servidor mal configurado.' }, 500)
      const link = await urlAssistir(lib.id, video.bunny_video_id, chaveToken, agora() + PRAZO_LINK)
      return responder({ url: link })
    }

    if (pedido.acao === 'aluno_criar_upload') {
      // Sem autorização de imagem na versão atual, não envia.
      const { data: versaoAtual } = await admin.rpc('versao_imagem_atual')
      if (!versaoAtual || quem.imagem_versao !== versaoAtual) {
        return responder({ erro: 'Autorize o uso da sua imagem antes de enviar.' }, 403)
      }
      const { data: naSemana, error: erroSemana } = await admin.rpc('videos_aluno_na_semana', { aluno: usuarioId })
      if (erroSemana || typeof naSemana !== 'number') return responder({ erro: 'Erro inesperado.' }, 500)
      if (naSemana >= LIMITE_SEMANAL) {
        return responder({ erro: `Você já enviou ${LIMITE_SEMANAL} vídeos esta semana.` }, 429)
      }
      const api = abrirBunny('feedback')
      if (!api) return responder({ erro: 'Servidor mal configurado.' }, 500)
      const titulo = tituloAluno(usuarioId, new Date())
      const bunnyId = await api.bunny.criarVideo(titulo)
      const { data: linha, error } = await admin
        .from('videos_aluno')
        .insert({ aluno_id: usuarioId, bunny_video_id: bunnyId, observacao: pedido.observacao })
        .select('id')
        .single()
      if (error || !linha) {
        // Não deixa vídeo órfão no Bunny.
        await api.bunny.apagarVideo(bunnyId).catch(() => {})
        return responder({ erro: 'Não foi possível criar o vídeo.' }, 500)
      }
      return respostaUpload(api.lib, api.chaveApi, bunnyId, linha.id, { titulo })
    }

    if (pedido.acao === 'criar_upload') {
      const api = abrirBunny('aulas')
      if (!api) return responder({ erro: 'Servidor mal configurado.' }, 500)
      const bunnyId = await api.bunny.criarVideo(pedido.titulo)
      const { data: linha, error } = await admin
        .from('videos')
        .insert({
          bunny_video_id: bunnyId,
          biblioteca: 'aulas',
          prateleira: pedido.prateleira,
          titulo: pedido.titulo,
          descricao: pedido.descricao,
        })
        .select('id')
        .single()
      if (error || !linha) {
        await api.bunny.apagarVideo(bunnyId).catch(() => {})
        return responder({ erro: 'Não foi possível criar o vídeo.' }, 500)
      }
      return respostaUpload(api.lib, api.chaveApi, bunnyId, linha.id)
    }

    // Demais ações partem da linha (via serviço; o papel já foi conferido).
    if (pedido.acao === 'aluno_atualizar_status' || pedido.acao === 'aluno_apagar') {
      // Só o dono mexe no vídeo do aluno.
      const { data: video } = await admin
        .from('videos_aluno')
        .select('bunny_video_id')
        .eq('id', pedido.id)
        .eq('aluno_id', usuarioId)
        .maybeSingle()
      if (!video) return responder({ erro: 'Vídeo não encontrado.' }, 404)
      const api = abrirBunny('feedback')
      if (!api) return responder({ erro: 'Servidor mal configurado.' }, 500)
      if (pedido.acao === 'aluno_apagar') {
        if (!(await removerVideo(admin, api.bunny, 'videos_aluno', pedido.id, video.bunny_video_id))) {
          return responder({ erro: 'Não foi possível apagar o vídeo.' }, 500)
        }
        return responder({ ok: true })
      }
      return sincronizarStatus(admin, api.bunny, 'videos_aluno', pedido.id, video.bunny_video_id, LIMITE_ALUNO)
    }

    const { data: video } = await admin
      .from('videos')
      .select('bunny_video_id, biblioteca')
      .eq('id', pedido.id)
      .maybeSingle()
    if (!video || !ehBiblioteca(video.biblioteca)) {
      return responder({ erro: 'Vídeo não encontrado.' }, 404)
    }
    const api = abrirBunny(video.biblioteca)
    if (!api) return responder({ erro: 'Servidor mal configurado.' }, 500)

    if (pedido.acao === 'apagar') {
      if (!(await removerVideo(admin, api.bunny, 'videos', pedido.id, video.bunny_video_id))) {
        return responder({ erro: 'Não foi possível apagar o vídeo.' }, 500)
      }
      return responder({ ok: true })
    }
    return sincronizarStatus(admin, api.bunny, 'videos', pedido.id, video.bunny_video_id)
  } catch {
    // Sem detalhes na resposta: erros do Bunny e internos não vazam.
    return responder({ erro: 'Erro inesperado.' }, 500)
  }
})
