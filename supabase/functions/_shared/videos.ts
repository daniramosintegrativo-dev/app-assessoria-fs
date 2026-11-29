// Lógica pura da Edge Function videos. Sem dependências de Deno:
// também é testada com vitest.

// IDs de biblioteca não são segredo. As chaves ficam nos secrets do Supabase
// (só o NOME do secret aparece aqui). A biblioteca de feedback (821403,
// issues 12/13) entra aqui quando for implementada.
export const BIBLIOTECAS = {
  aulas: { id: '821401', segredoChave: 'BUNNY_AULAS_API_KEY', segredoToken: 'BUNNY_AULAS_TOKEN_KEY' },
} as const

export type Biblioteca = keyof typeof BIBLIOTECAS

// Só chaves próprias (evita 'constructor', '__proto__' etc. vindos do banco).
export const ehBiblioteca = (valor: unknown): valor is Biblioteca =>
  typeof valor === 'string' && Object.hasOwn(BIBLIOTECAS, valor)

// Prazos (segundos): assinatura de upload e link do player.
export const PRAZO_UPLOAD = 3 * 60 * 60
export const PRAZO_LINK = 2 * 60 * 60

// Maior arquivo aceito (o mesmo limite vale na tela do professor).
export const LIMITE_BYTES = 4 * 1024 ** 3

export type Avaliacao =
  | { apagar: false; pronto: boolean; duracao: number | null }
  | { apagar: true; motivo: 'grande_demais' | 'falha' }

// Decide o que fazer com o vídeo a partir do que o Bunny informa.
// Status do Bunny: 5 = erro de processamento, 6 = falha no envio.
export function avaliarStatus(info: { status: unknown; length: unknown; storageSize: unknown }): Avaliacao {
  if (typeof info.storageSize === 'number' && info.storageSize > LIMITE_BYTES) {
    return { apagar: true, motivo: 'grande_demais' }
  }
  if (info.status === 5 || info.status === 6) return { apagar: true, motivo: 'falha' }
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

// Status do Bunny: 4 = finalizado (pronto para assistir).
export const statusPronto = (status: unknown): boolean => status === 4

const FORMATO_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type Pedido =
  | { acao: 'criar_upload'; titulo: string; descricao: string; prateleira: Prateleira }
  | { acao: 'atualizar_status' | 'apagar' | 'assistir'; id: string }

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
