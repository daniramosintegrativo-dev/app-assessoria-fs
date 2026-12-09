import type { SupabaseClient } from '@supabase/supabase-js'
import { chamarFuncao, type Resposta } from './alunos'
import { executar } from './treinos'
import { enviarArquivo, envioTus, type EnvioTus, type ResultadoStatus, type UploadAutorizado } from './videos'
import { formatarData } from './videosAluno'

// Resposta em vídeo do professor ao aluno (arquivo no Bunny, biblioteca feedback).
// Ligada a um vídeo do aluno (video_aluno_id) ou avulsa (null).
export type RespostaProfessor = {
  id: string
  aluno_id: string
  video_aluno_id: string | null
  comentario: string
  // O Bunny terminou de processar (só então dá para assistir).
  pronto: boolean
  duracao_segundos: number | null
  criado_em: string
}

export const LIMITE_COMENTARIO = 1000

const COLUNAS = 'id, aluno_id, video_aluno_id, comentario, pronto, duracao_segundos, criado_em'

// Mais recentes primeiro. O RLS já limita: o aluno só recebe as dele e o
// professor recebe as de todos (por isso filtramos pelo aluno pedido).
export async function listarRespostas(cliente: SupabaseClient, alunoId: string): Promise<Resposta<RespostaProfessor[]>> {
  const r = await executar<RespostaProfessor[]>(
    cliente.from('respostas_professor').select(COLUNAS).eq('aluno_id', alunoId).order('criado_em', { ascending: false }),
  )
  return r.ok ? { ok: true, dados: r.dados ?? [] } : r
}

// Texto que diz a que a resposta se refere (visto pelo aluno).
export function rotuloResposta(resposta: RespostaProfessor, videosDoAluno: { id: string; criado_em: string }[]): string {
  if (!resposta.video_aluno_id) return 'Vídeo do professor para você'
  const video = videosDoAluno.find((v) => v.id === resposta.video_aluno_id)
  if (!video) return 'Resposta ao seu vídeo'
  // dd/mm: tira o ano de "dd/mm/aaaa".
  return `Resposta ao seu vídeo de ${formatarData(video.criado_em).slice(0, 5)}`
}

const chamarVideos = <T>(cliente: SupabaseClient, body: Record<string, unknown>) =>
  chamarFuncao<T>(cliente, 'videos', body)

// Como o upload do professor, mais o título neutro dado ao vídeo no Bunny.
export type UploadResposta = UploadAutorizado & { titulo: string }

export const criarUploadResposta = (
  cliente: SupabaseClient,
  dados: { alunoId: string; videoAlunoId: string | null; comentario: string },
) =>
  chamarVideos<UploadResposta>(cliente, {
    acao: 'professor_responder_upload',
    aluno_id: dados.alunoId,
    video_aluno_id: dados.videoAlunoId,
    comentario: dados.comentario,
  })

export const atualizarStatusResposta = (cliente: SupabaseClient, id: string) =>
  chamarVideos<ResultadoStatus>(cliente, { acao: 'professor_resposta_status', id })

export const apagarResposta = (cliente: SupabaseClient, id: string) =>
  chamarVideos<{ ok: true }>(cliente, { acao: 'professor_apagar_resposta', id })

// Link do player com prazo (2 h): professor ou aluno destinatário. Busque um novo a cada vez.
export const linkAssistirResposta = (cliente: SupabaseClient, id: string) =>
  chamarVideos<{ url: string }>(cliente, { acao: 'assistir_resposta', id })

// Mesmo envio TUS do professor; o título é o neutro do servidor (nunca o nome do arquivo).
export const enviarVideoResposta = (
  arquivo: File,
  autorizacao: UploadResposta,
  aoProgresso: (porcentagem: number) => void,
  enviar: EnvioTus = envioTus,
) => enviarArquivo(arquivo, autorizacao.titulo, autorizacao, aoProgresso, enviar)
