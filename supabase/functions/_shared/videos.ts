// Lógica pura da Edge Function videos. Sem dependências de Deno:
// também é testada com vitest.

// IDs de biblioteca não são segredo. As chaves ficam nos secrets do Supabase
// (só o NOME do secret aparece aqui). A biblioteca de feedback (821403) guarda
// os vídeos do aluno (issue 12) e as respostas do professor (issue 13).
export const BIBLIOTECAS = {
  aulas: { id: '821401', segredoChave: 'BUNNY_AULAS_API_KEY', segredoToken: 'BUNNY_AULAS_TOKEN_KEY' },
  feedback: { id: '821403', segredoChave: 'BUNNY_FEEDBACK_API_KEY', segredoToken: 'BUNNY_FEEDBACK_TOKEN_KEY' },
} as const

export type Biblioteca = keyof typeof BIBLIOTECAS

// Só chaves próprias (evita 'constructor', '__proto__' etc. vindos do banco).
export const ehBiblioteca = (valor: unknown): valor is Biblioteca =>
  typeof valor === 'string' && Object.hasOwn(BIBLIOTECAS, valor)

// Prazos (segundos): assinatura de upload e link do player.
export const PRAZO_UPLOAD = 3 * 60 * 60
// O aluno tem 1 h (vídeo de até 1 minuto); sobra tempo mesmo em rede fraca.
export const PRAZO_UPLOAD_ALUNO = 60 * 60
export const PRAZO_LINK = 2 * 60 * 60

// Maior arquivo aceito (o mesmo limite vale na tela do professor).
export const LIMITE_BYTES = 4 * 1024 ** 3

// Vídeo do aluno (issue 12, D19): até 6 por semana, 200 MB e 1 minuto
// (65 s no servidor: folga para a duração que o Bunny mede).
export const LIMITE_SEMANAL = 6
export const LIMITE_ALUNO = { maxBytes: 200 * 1024 ** 2, maxSegundos: 65 }

// Vídeo de aluno que não ficou pronto em 2 h é apagado (envio abandonado).
export const PRAZO_VARREDURA = 2 * 60 * 60
// Resposta do professor (arquivo grande, upload de até 3 h): só depois de 6 h.
export const PRAZO_VARREDURA_RESPOSTA = 6 * 60 * 60
export const MAX_VARREDURA = 5
export const corteVarredura = (agora: Date, prazo = PRAZO_VARREDURA): string =>
  new Date(agora.getTime() - prazo * 1000).toISOString()

export type Avaliacao =
  | { apagar: false; pronto: boolean; duracao: number | null }
  | { apagar: true; motivo: 'grande_demais' | 'longo_demais' | 'falha' }

// Decide o que fazer com o vídeo a partir do que o Bunny informa.
// Status do Bunny: 5 = erro de processamento, 6 = falha no envio.
// Sem limites informados vale o do professor (4 GB, qualquer duração).
export function avaliarStatus(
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

export const PRATELEIRAS = ['treino', 'consciencia'] as const
export type Prateleira = (typeof PRATELEIRAS)[number]

export async function sha256Hex(texto: string): Promise<string> {
  const resumo = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto))
  return [...new Uint8Array(resumo)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

// Assinatura do upload TUS do Bunny: o navegador recebe só este resumo,
// nunca a chave da API.
export const assinaturaUpload = (biblioteca: string, chaveApi: string, expira: number, videoId: string) =>
  sha256Hex(`${biblioteca}${chaveApi}${expira}${videoId}`)

// Endereço do player embutido, com token de visualização que expira.
export async function urlAssistir(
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
export function tituloAluno(alunoId: string, agora: Date): string {
  const data = agora.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
  return `aluno-${alunoId.slice(0, 8)}-${data}`
}

// Título da resposta do professor no Bunny: só o começo do id da resposta e a
// data (de São Paulo); nada de nome do aluno nem do professor.
export function tituloResposta(id: string, agora: Date): string {
  const data = agora.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
  return `resposta-${id.slice(0, 8)}-${data}`
}

// Status do Bunny: 4 = finalizado (pronto para assistir).
export const statusPronto = (status: unknown): boolean => status === 4

const FORMATO_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type Pedido =
  | { acao: 'criar_upload'; titulo: string; descricao: string; prateleira: Prateleira }
  | { acao: 'aluno_criar_upload'; observacao: string }
  | { acao: 'aluno_revogar_imagem' }
  | { acao: 'professor_responder_upload'; aluno_id: string; video_aluno_id: string | null; comentario: string }
  | {
      acao:
        | 'atualizar_status'
        | 'apagar'
        | 'assistir'
        | 'aluno_atualizar_status'
        | 'aluno_apagar'
        | 'assistir_aluno'
        | 'professor_resposta_status'
        | 'professor_apagar_resposta'
        | 'assistir_resposta'
      id: string
    }

// Quem pode cada ação. O handler decide o papel (perfil e e_aluno_ativo do banco) e
// pergunta aqui; o que cada um VÊ ao assistir continua sendo decidido pelo RLS.
export const ACOES_ALUNO = ['aluno_criar_upload', 'aluno_atualizar_status', 'aluno_apagar', 'aluno_revogar_imagem'] as const
export const ACOES_PROFESSOR = [
  'criar_upload',
  'atualizar_status',
  'apagar',
  'professor_responder_upload',
  'professor_resposta_status',
  'professor_apagar_resposta',
] as const
const ACOES_ASSISTIR = ['assistir', 'assistir_aluno', 'assistir_resposta'] as const
export const ACOES = [...ACOES_PROFESSOR, ...ACOES_ALUNO, ...ACOES_ASSISTIR]

export function podeExecutar(
  acao: Pedido['acao'],
  quem: { ehProfessor: boolean; alunoAtivo: boolean },
): boolean {
  if ((ACOES_ALUNO as readonly string[]).includes(acao)) return quem.alunoAtivo
  if ((ACOES_ASSISTIR as readonly string[]).includes(acao)) return true
  return quem.ehProfessor
}

export type ResultadoPedido = { ok: true; pedido: Pedido } | { ok: false; erro: string }

export function lerPedido(corpo: unknown): ResultadoPedido {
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
    case 'professor_responder_upload': {
      if (typeof c.aluno_id !== 'string' || !FORMATO_UUID.test(c.aluno_id)) {
        return { ok: false, erro: 'Aluno inválido.' }
      }
      // Sem vídeo (ausente ou nulo) = resposta avulsa.
      const video = c.video_aluno_id ?? null
      if (video !== null && (typeof video !== 'string' || !FORMATO_UUID.test(video))) {
        return { ok: false, erro: 'Vídeo inválido.' }
      }
      const comentario = c.comentario === undefined ? '' : c.comentario
      if (typeof comentario !== 'string' || comentario.trim().length > 1000) {
        return { ok: false, erro: 'O comentário pode ter até 1000 caracteres.' }
      }
      return {
        ok: true,
        pedido: { acao: 'professor_responder_upload', aluno_id: c.aluno_id, video_aluno_id: video, comentario: comentario.trim() },
      }
    }
    case 'aluno_revogar_imagem':
      return { ok: true, pedido: { acao: 'aluno_revogar_imagem' } }
    case 'atualizar_status':
    case 'apagar':
    case 'assistir':
    case 'aluno_atualizar_status':
    case 'aluno_apagar':
    case 'assistir_aluno':
    case 'professor_resposta_status':
    case 'professor_apagar_resposta':
    case 'assistir_resposta':
      if (typeof c.id !== 'string' || !FORMATO_UUID.test(c.id)) {
        return { ok: false, erro: 'Vídeo inválido.' }
      }
      return { ok: true, pedido: { acao: c.acao, id: c.id } }
    default:
      return { ok: false, erro: 'Ação desconhecida.' }
  }
}

// Aviso do webhook do Bunny: {VideoLibraryId, VideoGuid, Status}. O corpo é só um
// AVISO (qualquer um pode mandar): daqui sai apenas qual vídeo olhar; o estado
// real vem da API do Bunny. null = formato inválido ou biblioteca desconhecida.
export function lerAvisoBunny(corpo: unknown): { biblioteca: Biblioteca; guid: string } | null {
  if (typeof corpo !== 'object' || corpo === null || Array.isArray(corpo)) return null
  const c = corpo as Record<string, unknown>
  if (typeof c.VideoGuid !== 'string' || !FORMATO_UUID.test(c.VideoGuid)) return null
  if (typeof c.Status !== 'number') return null
  if (typeof c.VideoLibraryId !== 'number' && typeof c.VideoLibraryId !== 'string') return null
  const id = String(c.VideoLibraryId)
  const biblioteca = (Object.keys(BIBLIOTECAS) as Biblioteca[]).find((nome) => BIBLIOTECAS[nome].id === id)
  return biblioteca ? { biblioteca, guid: c.VideoGuid } : null
}

// Leitura para assistir: SEMPRE pelo leitor recebido, que o handler faz ser o
// cliente DO USUÁRIO (o RLS decide quem vê). Nunca passe o cliente de serviço.
// deno-lint-ignore no-explicit-any
export type LeitorVideos = { from: (tabela: string) => any }

export async function lerParaAssistir(
  leitor: LeitorVideos,
  acao: 'assistir' | 'assistir_aluno' | 'assistir_resposta',
  id: string,
): Promise<{ bunny_video_id: string; biblioteca: Biblioteca; pronto: boolean } | null> {
  // Vídeo do aluno e resposta do professor moram na biblioteca de feedback.
  const aluno = acao !== 'assistir'
  const { data } = await leitor
    .from(acao === 'assistir' ? 'videos' : acao === 'assistir_aluno' ? 'videos_aluno' : 'respostas_professor')
    .select(aluno ? 'bunny_video_id, pronto' : 'bunny_video_id, biblioteca, pronto')
    .eq('id', id)
    .maybeSingle()
  if (!data) return null
  const biblioteca = aluno ? 'feedback' : data.biblioteca
  if (!ehBiblioteca(biblioteca)) return null
  return { bunny_video_id: data.bunny_video_id, biblioteca, pronto: data.pronto }
}
