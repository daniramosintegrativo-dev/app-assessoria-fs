import type { SupabaseClient } from '@supabase/supabase-js'
import * as tus from 'tus-js-client'
import { chamarFuncao, type Resposta } from './alunos'
import type { Prateleira, Video } from './tipos'
import { executar, executarAfetando } from './treinos'

export const PRATELEIRAS: { valor: Prateleira; rotulo: string }[] = [
  { valor: 'treino', rotulo: 'Treino' },
  { valor: 'consciencia', rotulo: 'Consciência' },
]

const COLUNAS = 'id, titulo, descricao, prateleira, publicado, pronto, duracao_segundos'

// Lê do banco: o RLS mostra tudo ao professor e só os publicados ao aluno ativo.
export async function listarVideos(cliente: SupabaseClient): Promise<Resposta<Video[]>> {
  const r = await executar<Video[]>(
    cliente.from('videos').select(COLUNAS).order('criado_em', { ascending: false }),
  )
  return r.ok ? { ok: true, dados: r.dados ?? [] } : r
}

// Só estas colunas o app pode mudar (o banco também restringe).
export type EdicaoVideo = Partial<Pick<Video, 'titulo' | 'descricao' | 'prateleira' | 'publicado'>>

export const salvarVideo = (cliente: SupabaseClient, id: string, edicao: EdicaoVideo) =>
  executarAfetando(cliente.from('videos').update(edicao).eq('id', id).select('id'))

const chamarVideos = <T>(cliente: SupabaseClient, body: Record<string, unknown>) =>
  chamarFuncao<T>(cliente, 'videos', body)

// Autorização de upload: a assinatura vem do servidor (a chave do Bunny nunca chega aqui).
export type UploadAutorizado = {
  id: string
  bunny_video_id: string
  library_id: string
  expira_em: number
  assinatura: string
}

export const criarUpload = (
  cliente: SupabaseClient,
  dados: { titulo: string; descricao: string; prateleira: Prateleira },
) => chamarVideos<UploadAutorizado>(cliente, { acao: 'criar_upload', ...dados })

// Ou o estado do vídeo, ou aviso de que o servidor o apagou (grande demais / falha).
export type ResultadoStatus =
  | { pronto: boolean; duracao_segundos: number | null; apagado?: undefined }
  | { apagado: true; motivo: 'grande_demais' | 'falha' }

export const atualizarStatus = (cliente: SupabaseClient, id: string) =>
  chamarVideos<ResultadoStatus>(cliente, {
    acao: 'atualizar_status',
    id,
  })

export const apagarVideo = (cliente: SupabaseClient, id: string) =>
  chamarVideos<{ ok: true }>(cliente, { acao: 'apagar', id })

// Link do player com prazo (2 h). Busque um novo a cada vez que abrir o vídeo.
export const linkAssistir = (cliente: SupabaseClient, id: string) =>
  chamarVideos<{ url: string }>(cliente, { acao: 'assistir', id })

// Adaptador do envio TUS: os testes trocam por um falso.
export type EnvioTus = (opcoes: {
  arquivo: File
  endpoint: string
  headers: Record<string, string>
  metadata: Record<string, string>
  aoProgresso: (enviados: number, total: number) => void
}) => Promise<void>

export const ENDPOINT_TUS = 'https://video.bunnycdn.com/tusupload'

// Envio real. Retomável: se a internet cair, a biblioteca tenta de novo e
// continua de onde parou (não recomeça do zero).
export const envioTus: EnvioTus = ({ arquivo, endpoint, headers, metadata, aoProgresso }) =>
  new Promise((resolve, reject) => {
    new tus.Upload(arquivo, {
      endpoint,
      headers,
      metadata,
      retryDelays: [0, 3000, 5000, 10000, 20000, 60000],
      onProgress: aoProgresso,
      onError: reject,
      onSuccess: () => resolve(),
    }).start()
  })

// Envia o arquivo direto ao Bunny. aoProgresso recebe a porcentagem (0 a 100).
export async function enviarArquivo(
  arquivo: File,
  titulo: string,
  autorizacao: UploadAutorizado,
  aoProgresso: (porcentagem: number) => void,
  enviar: EnvioTus = envioTus,
): Promise<Resposta<null>> {
  try {
    await enviar({
      arquivo,
      endpoint: ENDPOINT_TUS,
      headers: {
        AuthorizationSignature: autorizacao.assinatura,
        AuthorizationExpire: String(autorizacao.expira_em),
        VideoId: autorizacao.bunny_video_id,
        LibraryId: autorizacao.library_id,
      },
      metadata: { filetype: arquivo.type, title: titulo },
      aoProgresso: (enviados, total) => aoProgresso(total > 0 ? Math.floor((enviados / total) * 100) : 0),
    })
    return { ok: true, dados: null }
  } catch {
    return { ok: false, erro: 'O envio falhou. Confira a internet e tente de novo.' }
  }
}


// Duração para a tela: 905 -> "15:05"; 3725 -> "1:02:05".
export function formatarDuracao(segundos: number): string {
  const h = Math.floor(segundos / 3600)
  const m = Math.floor((segundos % 3600) / 60)
  const s = Math.floor(segundos % 60)
  const dois = (n: number) => String(n).padStart(2, '0')
  return h > 0 ? `${h}:${dois(m)}:${dois(s)}` : `${m}:${dois(s)}`
}

// Mesmo limite do servidor: acima disso o vídeo é apagado.
export const LIMITE_BYTES = 4 * 1024 ** 3

// Mensagem de erro, ou null se o arquivo pode ser enviado.
export function validarArquivo(arquivo: File): string | null {
  if (!arquivo.type.startsWith('video/')) return 'Escolha um arquivo de vídeo.'
  if (arquivo.size > LIMITE_BYTES) return 'O vídeo passa de 4 GB. Reduza o tamanho e tente de novo.'
  return null
}

export const MOTIVO_APAGADO = {
  grande_demais: 'O vídeo passa de 4 GB e foi removido. Reduza o tamanho e envie de novo.',
  falha: 'O processamento do vídeo falhou e ele foi removido. Envie de novo.',
} as const
