import type { SupabaseClient } from '@supabase/supabase-js'
import { chamarFuncao, type Resposta } from './alunos'
import { executar } from './treinos'
import { enviarArquivo, envioTus, type EnvioTus, type UploadAutorizado } from './videos'

// Versão do texto de autorização de imagem. Ao mudar o texto, mude aqui E numa
// nova migração que recrie public.versao_imagem_atual(): todo aluno autoriza de novo.
export const VERSAO_IMAGEM = '2026-12-08'

// Limites (D19). O servidor confere de novo, com folga (65 s, 200 MB).
export const LIMITE_SEMANAL = 6
export const LIMITE_SEGUNDOS_ALUNO = 60
export const LIMITE_BYTES_ALUNO = 200 * 1024 ** 2

// Vídeo que o aluno enviou ao professor (arquivo no Bunny).
export type VideoAluno = {
  id: string
  observacao: string
  // O Bunny terminou de processar (só então dá para assistir).
  pronto: boolean
  duracao_segundos: number | null
  criado_em: string
  aluno_id?: string
}

const COLUNAS = 'id, observacao, pronto, duracao_segundos, criado_em, aluno_id'

// Mais recentes primeiro. O RLS já limita: o aluno só recebe os próprios
// e o professor recebe os de todos (por isso filtramos pelo aluno pedido).
export async function listarVideosAluno(cliente: SupabaseClient, alunoId: string): Promise<Resposta<VideoAluno[]>> {
  const r = await executar<VideoAluno[]>(
    cliente.from('videos_aluno').select(COLUNAS).eq('aluno_id', alunoId).order('criado_em', { ascending: false }),
  )
  return r.ok ? { ok: true, dados: r.dados ?? [] } : r
}

const FUSO = 'America/Sao_Paulo'

// Segunda-feira (AAAA-MM-DD) da semana de um instante, no horário de São Paulo.
// Comparar esta chave basta para saber se dois instantes caem na mesma semana.
function segundaDaSemana(instante: Date): string {
  const dia = instante.toLocaleDateString('en-CA', { timeZone: FUSO }) // AAAA-MM-DD
  const sigla = instante.toLocaleDateString('en-US', { timeZone: FUSO, weekday: 'short' })
  const desde = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(sigla)
  const segunda = new Date(`${dia}T00:00:00Z`)
  segunda.setUTCDate(segunda.getUTCDate() - desde)
  return segunda.toISOString().slice(0, 10)
}

// Quantos vídeos o aluno ainda pode enviar nesta semana (segunda a domingo).
// O servidor confere de novo; isto só alimenta a mensagem da tela.
export function restantesNaSemana(videos: VideoAluno[], agora: Date = new Date()): number {
  const semana = segundaDaSemana(agora)
  const enviados = videos.filter((x) => segundaDaSemana(new Date(x.criado_em)) === semana).length
  return Math.max(0, LIMITE_SEMANAL - enviados)
}

// Mensagem de erro, ou null se o arquivo pode ser enviado.
export function validarVideoAluno(arquivo: File): string | null {
  if (!arquivo.type.startsWith('video/')) return 'Escolha um arquivo de vídeo.'
  if (arquivo.size > LIMITE_BYTES_ALUNO) {
    return 'O vídeo passa de 200 MB. Grave um vídeo mais curto ou em qualidade menor.'
  }
  return null
}

// Duração lida do arquivo; null = não deu para ler (aí o servidor confere depois).
export function validarDuracaoAluno(segundos: number | null): string | null {
  if (segundos === null || !Number.isFinite(segundos)) return null
  return segundos > LIMITE_SEGUNDOS_ALUNO ? 'O vídeo passa de 1 minuto. Envie um vídeo mais curto.' : null
}

// Lê a duração pelos metadados do arquivo (sem enviar nada). null se falhar.
export function lerDuracaoVideo(arquivo: File): Promise<number | null> {
  return new Promise((resolve) => {
    if (typeof URL.createObjectURL !== 'function') return resolve(null)
    const endereco = URL.createObjectURL(arquivo)
    const video = document.createElement('video')
    const terminar = (valor: number | null) => {
      clearTimeout(limite)
      URL.revokeObjectURL(endereco)
      resolve(valor)
    }
    // Navegador que não lê os metadados: não trava o envio.
    const limite = setTimeout(() => terminar(null), 5000)
    video.preload = 'metadata'
    video.onloadedmetadata = () => terminar(video.duration)
    video.onerror = () => terminar(null)
    video.src = endereco
  })
}

// Autorização de imagem: a gravação é feita só pelo banco (função).
export async function autorizarImagem(cliente: SupabaseClient): Promise<Resposta<null>> {
  try {
    const { error } = await cliente.rpc('autorizar_imagem', { versao: VERSAO_IMAGEM })
    if (error) return { ok: false, erro: 'Não foi possível registrar a autorização. Tente de novo.' }
    return { ok: true, dados: null }
  } catch {
    return { ok: false, erro: 'Não foi possível registrar a autorização. Tente de novo.' }
  }
}

// O aluno já autorizou a versão atual do texto?
export async function lerAutorizacaoImagem(cliente: SupabaseClient, alunoId: string): Promise<Resposta<boolean>> {
  const r = await executar<{ imagem_versao: string | null }>(
    cliente.from('perfis').select('imagem_versao').eq('id', alunoId).maybeSingle(),
  )
  return r.ok ? { ok: true, dados: r.dados?.imagem_versao === VERSAO_IMAGEM } : r
}

const chamarVideos = <T>(cliente: SupabaseClient, body: Record<string, unknown>) =>
  chamarFuncao<T>(cliente, 'videos', body)

// Como o upload do professor, mais o título neutro dado ao vídeo no Bunny.
export type UploadAluno = UploadAutorizado & { titulo: string }

export const criarUploadAluno = (cliente: SupabaseClient, observacao: string) =>
  chamarVideos<UploadAluno>(cliente, { acao: 'aluno_criar_upload', observacao })

export type ResultadoStatusAluno =
  | { pronto: boolean; duracao_segundos: number | null; apagado?: undefined }
  | { apagado: true; motivo: 'grande_demais' | 'longo_demais' | 'falha' }

export const atualizarStatusAluno = (cliente: SupabaseClient, id: string) =>
  chamarVideos<ResultadoStatusAluno>(cliente, { acao: 'aluno_atualizar_status', id })

export const apagarVideoAluno = (cliente: SupabaseClient, id: string) =>
  chamarVideos<{ ok: true }>(cliente, { acao: 'aluno_apagar', id })

// Link do player com prazo (2 h): dono ou professor. Busque um novo a cada vez.
export const linkAssistirAluno = (cliente: SupabaseClient, id: string) =>
  chamarVideos<{ url: string }>(cliente, { acao: 'assistir_aluno', id })

// Mesmo envio TUS do professor; o título é o neutro do servidor (nunca o nome do arquivo).
export const enviarVideoAluno = (
  arquivo: File,
  autorizacao: UploadAluno,
  aoProgresso: (porcentagem: number) => void,
  enviar: EnvioTus = envioTus,
) => enviarArquivo(arquivo, autorizacao.titulo, autorizacao, aoProgresso, enviar)

// Retira a autorização: o servidor apaga TODOS os vídeos do aluno e limpa o aceite.
export const revogarImagem = (cliente: SupabaseClient) =>
  chamarVideos<{ ok: true }>(cliente, { acao: 'aluno_revogar_imagem' })

export const MOTIVO_APAGADO_ALUNO = {
  longo_demais: 'O vídeo passou de 1 minuto e foi removido. Envie um vídeo mais curto.',
  grande_demais: 'O vídeo passou de 200 MB e foi removido. Grave em qualidade menor e envie de novo.',
  falha: 'O processamento do vídeo falhou e ele foi removido. Envie de novo.',
} as const

// Data para a tela (dia/mês/ano, horário de São Paulo).
export const formatarData = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { timeZone: FUSO })

export const situacaoAluno = (v: { pronto: boolean }) => (v.pronto ? 'Pronto' : 'Processando')
