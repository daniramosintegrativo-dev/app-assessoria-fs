// Edge Function videos (issues 09 a 12): vídeos no Bunny Stream.
// Professor ativo: criar_upload, atualizar_status, apagar. Professor ou aluno
// ativo: assistir (biblioteca de aulas) e assistir_aluno (vídeo do aluno; o RLS
// decide quem vê). Aluno ativo, com imagem autorizada: aluno_criar_upload,
// aluno_atualizar_status, aluno_apagar e aluno_revogar_imagem (só os próprios vídeos).
// Professor ativo: professor_responder_upload, professor_resposta_status e
// professor_apagar_resposta (resposta em vídeo ao aluno, ligada a um vídeo dele ou avulsa).
// Professor ou aluno destinatário: assistir_resposta (o RLS decide).
// Toda chamada apaga envios de aluno abandonados (mais de 2 h sem ficar prontos).
// As chaves do Bunny só existem aqui, nos secrets da função: o navegador
// recebe apenas assinaturas e links que expiram.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.117.3'
import { criarBunny } from '../_shared/bunny.ts'
import { removerVideo, sincronizarStatus, varrerPendentes, type ResultadoSincronia } from '../_shared/operacoes.ts'
import {
  assinaturaUpload,
  BIBLIOTECAS,
  type Biblioteca,
  ehBiblioteca,
  LIMITE_ALUNO,
  lerParaAssistir,
  lerPedido,
  PRAZO_LINK,
  PRAZO_UPLOAD,
  PRAZO_UPLOAD_ALUNO,
  tituloAluno,
  tituloResposta,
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
  prazo: number,
  extra: Record<string, unknown> = {},
) {
  const expira = agora() + prazo
  return responder({
    id,
    bunny_video_id: bunnyId,
    library_id: lib.id,
    expira_em: expira,
    assinatura: await assinaturaUpload(lib.id, chaveApi, expira, bunnyId),
    ...extra,
  })
}

// Resposta HTTP do resultado de sincronizarStatus.
const respostaStatus = (r: ResultadoSincronia) =>
  'erro' in r ? responder({ erro: 'Não foi possível atualizar.' }, 500) : responder(r)

// Ações em que o aluno envia e gerencia os próprios vídeos.
const ACOES_ALUNO = ['aluno_criar_upload', 'aluno_atualizar_status', 'aluno_apagar', 'aluno_revogar_imagem']

// Ações abertas a quem assiste; o RLS decide o que cada um vê.
const ACOES_QUEM_ASSISTE = ['assistir', 'assistir_aluno', 'assistir_resposta']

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
  const admin: SupabaseClient = createClient(url, servico, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: quem } = await admin
    .from('perfis')
    .select('papel, ativo, imagem_versao')
    .eq('id', usuarioId)
    .maybeSingle()
  if (!quem || !quem.ativo) return responder({ erro: 'Acesso negado.' }, 403)
  const ehProfessor = quem.papel === 'professor'

  // Varredura oportunista: apaga envios de aluno abandonados (mais de 2 h sem ficar prontos).
  try {
    const feedback = abrirBunny('feedback')
    if (feedback) await varrerPendentes(admin, feedback.bunny, new Date())
  } catch {
    // A varredura nunca atrapalha o pedido.
  }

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
  } else if (!ACOES_QUEM_ASSISTE.includes(pedido.acao) && !ehProfessor) {
    // Só o professor gerencia os vídeos de aula. Quem assiste é decidido pelo RLS.
    return responder({ erro: 'Acesso negado.' }, 403)
  }

  try {
    if (pedido.acao === 'assistir' || pedido.acao === 'assistir_aluno' || pedido.acao === 'assistir_resposta') {
      // Lê com o cliente DO USUÁRIO (nunca o admin): o RLS decide se ele pode ver este
      // vídeo (aluno de aula só vê publicado; vídeo de aluno só o dono e o professor;
      // resposta só o professor e o aluno destinatário).
      const video = await lerParaAssistir(cliente, pedido.acao, pedido.id)
      if (!video) return responder({ erro: 'Vídeo não encontrado.' }, 404)
      if (!video.pronto) return responder({ erro: 'O vídeo ainda está sendo processado.' }, 409)
      const biblioteca = video.biblioteca
      const lib = BIBLIOTECAS[biblioteca]
      const chaveToken = Deno.env.get(lib.segredoToken)
      if (!chaveToken) return responder({ erro: 'Servidor mal configurado.' }, 500)
      const link = await urlAssistir(lib.id, video.bunny_video_id, chaveToken, agora() + PRAZO_LINK)
      return responder({ url: link })
    }

    if (pedido.acao === 'aluno_revogar_imagem') {
      // Apaga TODOS os vídeos do aluno (Bunny e banco), tira a autorização e confere
      // de novo (um envio em andamento não pode escapar). Falhou: não retira.
      const api = abrirBunny('feedback')
      if (!api) return responder({ erro: 'Servidor mal configurado.' }, 500)
      const apagarTodos = async () => {
        const { data } = await admin.from('videos_aluno').select('id, bunny_video_id').eq('aluno_id', usuarioId)
        for (const v of data ?? []) {
          if (!(await removerVideo(admin, api.bunny, 'videos_aluno', v.id, v.bunny_video_id))) return false
        }
        return true
      }
      if (!(await apagarTodos())) return responder({ erro: 'Não foi possível apagar os vídeos.' }, 500)
      const { error } = await cliente.rpc('revogar_imagem')
      if (error) return responder({ erro: 'Não foi possível retirar a autorização.' }, 500)
      if (!(await apagarTodos())) return responder({ erro: 'Não foi possível apagar os vídeos.' }, 500)
      return responder({ ok: true })
    }

    if (pedido.acao === 'aluno_criar_upload') {
      // Sem autorização de imagem na versão atual, não envia.
      const { data: versaoAtual } = await admin.rpc('versao_imagem_atual')
      if (!versaoAtual || quem.imagem_versao !== versaoAtual) {
        return responder({ erro: 'Autorize o uso da sua imagem antes de enviar.' }, 403)
      }
      // Confere e registra o envio de uma vez (trava por aluno). O registro não é
      // desfeito ao apagar o vídeo: apagar não devolve a vaga.
      const { data: envio, error: erroEnvio } = await admin.rpc('registrar_envio_aluno', { aluno: usuarioId })
      if (erroEnvio) {
        if (erroEnvio.message?.includes('limite_semanal')) {
          return responder({ erro: 'Você já enviou 6 vídeos esta semana.' }, 429)
        }
        return responder({ erro: 'Erro inesperado.' }, 500)
      }
      // Se o Bunny ou o insert falharem daqui em diante, o envio não existiu: devolve a vaga.
      const envioId = (envio as { envio_id?: string }[] | null)?.[0]?.envio_id
      const devolverVaga = async () => {
        if (!envioId) return
        try {
          await admin.rpc('desfazer_envio_aluno', { envio: envioId })
        } catch {
          // Sem a devolução o aluno perde uma vaga da semana; melhor que falhar duas vezes.
        }
      }
      const api = abrirBunny('feedback')
      if (!api) {
        await devolverVaga()
        return responder({ erro: 'Servidor mal configurado.' }, 500)
      }
      const titulo = tituloAluno(usuarioId, new Date())
      let bunnyId: string
      let linha: { id: string } | null
      try {
        bunnyId = await api.bunny.criarVideo(titulo)
        const r = await admin
          .from('videos_aluno')
          .insert({ aluno_id: usuarioId, bunny_video_id: bunnyId, observacao: pedido.observacao })
          .select('id')
          .single()
        linha = r.error ? null : r.data
        if (!linha) {
          // Não deixa vídeo órfão no Bunny.
          await api.bunny.apagarVideo(bunnyId).catch(() => {})
        }
      } catch (e) {
        await devolverVaga()
        throw e
      }
      if (!linha) {
        await devolverVaga()
        return responder({ erro: 'Não foi possível criar o vídeo.' }, 500)
      }
      return respostaUpload(api.lib, api.chaveApi, bunnyId, linha.id, PRAZO_UPLOAD_ALUNO, { titulo })
    }

    if (pedido.acao === 'professor_responder_upload') {
      // O destinatário precisa ser perfil de aluno e o vídeo ligado, dele (o banco
      // também confere por gatilho).
      const { data: destino } = await admin.from('perfis').select('papel').eq('id', pedido.aluno_id).maybeSingle()
      if (destino?.papel !== 'aluno') return responder({ erro: 'Aluno não encontrado.' }, 404)
      if (pedido.video_aluno_id) {
        const { data: ligado } = await admin
          .from('videos_aluno')
          .select('id')
          .eq('id', pedido.video_aluno_id)
          .eq('aluno_id', pedido.aluno_id)
          .maybeSingle()
        if (!ligado) return responder({ erro: 'Vídeo do aluno não encontrado.' }, 404)
      }
      const api = abrirBunny('feedback')
      if (!api) return responder({ erro: 'Servidor mal configurado.' }, 500)
      // O id nasce aqui para o título do Bunny (sem dados pessoais) usar o começo dele.
      const respostaId = crypto.randomUUID()
      const titulo = tituloResposta(respostaId, new Date())
      const bunnyId = await api.bunny.criarVideo(titulo)
      const { error } = await admin.from('respostas_professor').insert({
        id: respostaId,
        aluno_id: pedido.aluno_id,
        video_aluno_id: pedido.video_aluno_id,
        bunny_video_id: bunnyId,
        comentario: pedido.comentario,
      })
      if (error) {
        // Não deixa vídeo órfão no Bunny.
        await api.bunny.apagarVideo(bunnyId).catch(() => {})
        return responder({ erro: 'Não foi possível criar o vídeo.' }, 500)
      }
      return respostaUpload(api.lib, api.chaveApi, bunnyId, respostaId, PRAZO_UPLOAD, { titulo })
    }

    if (pedido.acao === 'professor_resposta_status' || pedido.acao === 'professor_apagar_resposta') {
      const { data: resposta } = await admin
        .from('respostas_professor')
        .select('bunny_video_id')
        .eq('id', pedido.id)
        .maybeSingle()
      if (!resposta) return responder({ erro: 'Vídeo não encontrado.' }, 404)
      const api = abrirBunny('feedback')
      if (!api) return responder({ erro: 'Servidor mal configurado.' }, 500)
      if (pedido.acao === 'professor_apagar_resposta') {
        if (!(await removerVideo(admin, api.bunny, 'respostas_professor', pedido.id, resposta.bunny_video_id))) {
          return responder({ erro: 'Não foi possível apagar o vídeo.' }, 500)
        }
        return responder({ ok: true })
      }
      // Limites do professor (4 GB, qualquer duração).
      return respostaStatus(await sincronizarStatus(admin, api.bunny, 'respostas_professor', pedido.id, resposta.bunny_video_id))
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
      return respostaUpload(api.lib, api.chaveApi, bunnyId, linha.id, PRAZO_UPLOAD)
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
      return respostaStatus(await sincronizarStatus(admin, api.bunny, 'videos_aluno', pedido.id, video.bunny_video_id, LIMITE_ALUNO))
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
    return respostaStatus(await sincronizarStatus(admin, api.bunny, 'videos', pedido.id, video.bunny_video_id))
  } catch {
    // Sem detalhes na resposta: erros do Bunny e internos não vazam.
    return responder({ erro: 'Erro inesperado.' }, 500)
  }
})
