// ARQUIVO GERADO por `npm run build:function`. Não edite: mude os arquivos
// em supabase/functions/ e gere de novo. Cole tudo no editor do painel.
import { createClient } from 'npm:@supabase/supabase-js@2.117.3'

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
// (só o NOME do secret aparece aqui). A biblioteca de feedback (821403,
// issues 12/13) entra aqui quando for implementada.
const BIBLIOTECAS = {
  aulas: { id: '821401', segredoChave: 'BUNNY_AULAS_API_KEY', segredoToken: 'BUNNY_AULAS_TOKEN_KEY' },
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

type Avaliacao =
  | { apagar: false; pronto: boolean; duracao: number | null }
  | { apagar: true; motivo: 'grande_demais' | 'falha' }

// Decide o que fazer com o vídeo a partir do que o Bunny informa.
// Status do Bunny: 5 = erro de processamento, 6 = falha no envio.
function avaliarStatus(info: { status: unknown; length: unknown; storageSize: unknown }): Avaliacao {
  if (typeof info.storageSize === 'number' && info.storageSize > LIMITE_BYTES) {
    return { apagar: true, motivo: 'grande_demais' }
  }
  if (info.status === 5 || info.status === 6) return { apagar: true, motivo: 'falha' }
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

// Status do Bunny: 4 = finalizado (pronto para assistir).
const statusPronto = (status: unknown): boolean => status === 4

const FORMATO_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

type Pedido =
  | { acao: 'criar_upload'; titulo: string; descricao: string; prateleira: Prateleira }
  | { acao: 'atualizar_status' | 'apagar' | 'assistir'; id: string }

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
    case 'atualizar_status':
    case 'apagar':
    case 'assistir':
      if (typeof c.id !== 'string' || !FORMATO_UUID.test(c.id)) {
        return { ok: false, erro: 'Vídeo inválido.' }
      }
      return { ok: true, pedido: { acao: c.acao, id: c.id } }
    default:
      return { ok: false, erro: 'Ação desconhecida.' }
  }
}

// ---- videos/index.ts ----
// Edge Function videos (issues 09 a 11): vídeos do professor no Bunny Stream.
// Ações: criar_upload, atualizar_status, apagar (professor ativo) e assistir
// (professor ou aluno ativo). As chaves do Bunny só existem aqui, nos secrets
// da função: o navegador recebe apenas assinaturas e links que expiram.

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

  // 2. Perfil pelo cliente de serviço (ignora o RLS: usar com cuidado).
  const admin = createClient(url, servico, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: quem } = await admin
    .from('perfis')
    .select('papel, ativo')
    .eq('id', dadosUsuario.user.id)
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

  // Só o professor gerencia. Aluno só assiste (e o RLS decide o que ele vê).
  if (pedido.acao !== 'assistir' && !ehProfessor) return responder({ erro: 'Acesso negado.' }, 403)

  try {
    if (pedido.acao === 'assistir') {
      // Lê com o cliente DO USUÁRIO: o RLS decide se ele pode ver este vídeo
      // (aluno só vê publicado, com aceite de privacidade e sem troca pendente).
      const { data: video } = await cliente
        .from('videos')
        .select('bunny_video_id, biblioteca, pronto')
        .eq('id', pedido.id)
        .maybeSingle()
      if (!video || !ehBiblioteca(video.biblioteca)) {
        return responder({ erro: 'Vídeo não encontrado.' }, 404)
      }
      if (!video.pronto) return responder({ erro: 'O vídeo ainda está sendo processado.' }, 409)
      const lib = BIBLIOTECAS[video.biblioteca]
      const chaveToken = Deno.env.get(lib.segredoToken)
      if (!chaveToken) return responder({ erro: 'Servidor mal configurado.' }, 500)
      const link = await urlAssistir(lib.id, video.bunny_video_id, chaveToken, agora() + PRAZO_LINK)
      return responder({ url: link })
    }

    if (pedido.acao === 'criar_upload') {
      const lib = BIBLIOTECAS.aulas
      const chaveApi = Deno.env.get(lib.segredoChave)
      if (!chaveApi) return responder({ erro: 'Servidor mal configurado.' }, 500)
      const bunny = criarBunny(fetch, lib.id, chaveApi)
      const bunnyId = await bunny.criarVideo(pedido.titulo)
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
        // Não deixa vídeo órfão no Bunny.
        await bunny.apagarVideo(bunnyId).catch(() => {})
        return responder({ erro: 'Não foi possível criar o vídeo.' }, 500)
      }
      const expira = agora() + PRAZO_UPLOAD
      return responder({
        id: linha.id,
        bunny_video_id: bunnyId,
        library_id: lib.id,
        expira_em: expira,
        // Só o resumo vai ao navegador; a chave da API nunca sai daqui.
        assinatura: await assinaturaUpload(lib.id, chaveApi, expira, bunnyId),
      })
    }

    // atualizar_status e apagar: partem da linha (via serviço; o professor já foi conferido).
    const { data: video } = await admin
      .from('videos')
      .select('bunny_video_id, biblioteca')
      .eq('id', pedido.id)
      .maybeSingle()
    if (!video || !ehBiblioteca(video.biblioteca)) {
      return responder({ erro: 'Vídeo não encontrado.' }, 404)
    }
    const lib = BIBLIOTECAS[video.biblioteca]
    const chaveApi = Deno.env.get(lib.segredoChave)
    if (!chaveApi) return responder({ erro: 'Servidor mal configurado.' }, 500)
    const bunny = criarBunny(fetch, lib.id, chaveApi)

    if (pedido.acao === 'apagar') {
      // 1º o Bunny (tolera "já não existe"); só depois a linha.
      await bunny.apagarVideo(video.bunny_video_id)
      const { error } = await admin.from('videos').delete().eq('id', pedido.id)
      if (error) return responder({ erro: 'Não foi possível apagar o vídeo.' }, 500)
      return responder({ ok: true })
    }

    // atualizar_status
    const avaliacao = avaliarStatus(await bunny.obterVideo(video.bunny_video_id))
    if (avaliacao.apagar) {
      // Grande demais ou falhou: não fica ocupando espaço no Bunny nem na lista.
      await bunny.apagarVideo(video.bunny_video_id)
      const { error } = await admin.from('videos').delete().eq('id', pedido.id)
      if (error) return responder({ erro: 'Não foi possível atualizar.' }, 500)
      return responder({ apagado: true, motivo: avaliacao.motivo })
    }
    const { error } = await admin
      .from('videos')
      .update({ pronto: avaliacao.pronto, duracao_segundos: avaliacao.duracao })
      .eq('id', pedido.id)
    if (error) return responder({ erro: 'Não foi possível atualizar.' }, 500)
    return responder({ pronto: avaliacao.pronto, duracao_segundos: avaliacao.duracao })
  } catch {
    // Sem detalhes na resposta: erros do Bunny e internos não vazam.
    return responder({ erro: 'Erro inesperado.' }, 500)
  }
})
