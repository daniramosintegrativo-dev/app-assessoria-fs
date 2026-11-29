// Edge Function videos (issues 09 a 11): vídeos do professor no Bunny Stream.
// Ações: criar_upload, atualizar_status, apagar (professor ativo) e assistir
// (professor ou aluno ativo). As chaves do Bunny só existem aqui, nos secrets
// da função: o navegador recebe apenas assinaturas e links que expiram.
import { createClient } from 'npm:@supabase/supabase-js@2.117.3'
import { criarBunny } from '../_shared/bunny.ts'
import {
  assinaturaUpload,
  avaliarStatus,
  BIBLIOTECAS,
  ehBiblioteca,
  lerPedido,
  PRAZO_LINK,
  PRAZO_UPLOAD,
  urlAssistir,
} from '../_shared/videos.ts'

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
