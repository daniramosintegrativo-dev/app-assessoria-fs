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

    // null = o Bunny diz 404 (o vídeo não existe mais). Qualquer outro erro lança:
    // quem chama não pode confundir "fora do ar" com "não existe".
    async obterVideo(id: string): Promise<{ status: unknown; length: unknown; storageSize: unknown } | null> {
      const r = await chamar(`/${id}`, 'GET')
      if (r.status === 404) return null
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
// os vídeos do aluno (issue 12) e as respostas do professor (issue 13).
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
// O aluno tem 1 h (vídeo de até 1 minuto); sobra tempo mesmo em rede fraca.
const PRAZO_UPLOAD_ALUNO = 60 * 60
const PRAZO_LINK = 2 * 60 * 60

// Maior arquivo aceito (o mesmo limite vale na tela do professor).
const LIMITE_BYTES = 4 * 1024 ** 3

// Vídeo do aluno (issue 12, D19): até 6 por semana, 200 MB e 1 minuto
// (65 s no servidor: folga para a duração que o Bunny mede).
const LIMITE_SEMANAL = 6
const LIMITE_ALUNO = { maxBytes: 200 * 1024 ** 2, maxSegundos: 65 }

// Vídeo de aluno que não ficou pronto em 2 h é apagado (envio abandonado).
const PRAZO_VARREDURA = 2 * 60 * 60
// Resposta do professor (arquivo grande, upload de até 3 h): só depois de 6 h.
const PRAZO_VARREDURA_RESPOSTA = 6 * 60 * 60
const MAX_VARREDURA = 5
const corteVarredura = (agora: Date, prazo = PRAZO_VARREDURA): string =>
  new Date(agora.getTime() - prazo * 1000).toISOString()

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

// Título da resposta do professor no Bunny: só o começo do id da resposta e a
// data (de São Paulo); nada de nome do aluno nem do professor.
function tituloResposta(id: string, agora: Date): string {
  const data = agora.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
  return `resposta-${id.slice(0, 8)}-${data}`
}

// Status do Bunny: 4 = finalizado (pronto para assistir).
const statusPronto = (status: unknown): boolean => status === 4

const FORMATO_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

type Pedido =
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
const ACOES_ALUNO = ['aluno_criar_upload', 'aluno_atualizar_status', 'aluno_apagar', 'aluno_revogar_imagem'] as const
const ACOES_PROFESSOR = [
  'criar_upload',
  'atualizar_status',
  'apagar',
  'professor_responder_upload',
  'professor_resposta_status',
  'professor_apagar_resposta',
] as const
const ACOES_ASSISTIR = ['assistir', 'assistir_aluno', 'assistir_resposta'] as const
const ACOES = [...ACOES_PROFESSOR, ...ACOES_ALUNO, ...ACOES_ASSISTIR]

function podeExecutar(
  acao: Pedido['acao'],
  quem: { ehProfessor: boolean; alunoAtivo: boolean },
): boolean {
  if ((ACOES_ALUNO as readonly string[]).includes(acao)) return quem.alunoAtivo
  if ((ACOES_ASSISTIR as readonly string[]).includes(acao)) return true
  return quem.ehProfessor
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
function lerAvisoBunny(corpo: unknown): { biblioteca: Biblioteca; guid: string } | null {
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
type LeitorVideos = { from: (tabela: string) => any }

async function lerParaAssistir(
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

// ---- _shared/operacoes.ts ----
// Operações sobre vídeos no Bunny e no banco, usadas pelas funções `videos` e
// `bunny-webhook`. Recebem o cliente de serviço e o Bunny prontos (testáveis).

type Bunny = Pick<ReturnType<typeof criarBunny>, 'obterVideo' | 'apagarVideo'>
type Tabela = 'videos' | 'videos_aluno' | 'respostas_professor'
// O cliente de serviço do Supabase (só o que usamos; o módulo não importa o supabase-js).
// deno-lint-ignore no-explicit-any
type ClienteServico = { from: (tabela: string) => any }

// 1º o Bunny (tolera "já não existe"); só depois a linha.
async function removerVideo(admin: ClienteServico, bunny: Bunny, tabela: Tabela, id: string, bunnyId: string) {
  await bunny.apagarVideo(bunnyId)
  const { error } = await admin.from(tabela).delete().eq('id', id)
  return !error
}

// Retirar a autorização de imagem: apaga (Bunny e banco) as respostas do professor
// LIGADAS a vídeos do aluno e depois os vídeos dele. A ordem importa: apagar o vídeo
// antes soltaria o vínculo (video_aluno_id vira nulo) e a resposta, que mostra a
// imagem dele, ficaria como avulsa. Respostas avulsas ficam (não usam a imagem do aluno).
async function apagarTudoDoAluno(admin: ClienteServico, bunny: Bunny, alunoId: string): Promise<boolean> {
  const { data: respostas } = await admin
    .from('respostas_professor')
    .select('id, bunny_video_id, video_aluno_id')
    .eq('aluno_id', alunoId)
  for (const r of (respostas ?? []) as { id: string; bunny_video_id: string; video_aluno_id: string | null }[]) {
    if (r.video_aluno_id === null) continue
    if (!(await removerVideo(admin, bunny, 'respostas_professor', r.id, r.bunny_video_id))) return false
  }
  const { data: videos } = await admin.from('videos_aluno').select('id, bunny_video_id').eq('aluno_id', alunoId)
  for (const v of (videos ?? []) as { id: string; bunny_video_id: string }[]) {
    if (!(await removerVideo(admin, bunny, 'videos_aluno', v.id, v.bunny_video_id))) return false
  }
  return true
}

// Para quem o professor pode enviar uma resposta: perfil de ALUNO ATIVO e, se a
// resposta for ligada, vídeo que seja DESSE aluno ('aluno' / 'video' = recusado).
async function conferirDestinoResposta(
  admin: ClienteServico,
  alunoId: string,
  videoAlunoId: string | null,
): Promise<'ok' | 'aluno' | 'video'> {
  const { data: destino } = await admin.from('perfis').select('papel, ativo').eq('id', alunoId).maybeSingle()
  if (destino?.papel !== 'aluno' || destino.ativo !== true) return 'aluno'
  if (videoAlunoId) {
    const { data: ligado } = await admin
      .from('videos_aluno')
      .select('id')
      .eq('id', videoAlunoId)
      .eq('aluno_id', alunoId)
      .maybeSingle()
    if (!ligado) return 'video'
  }
  return 'ok'
}

type ResultadoSincronia =
  | { apagado: true; motivo: 'grande_demais' | 'longo_demais' | 'falha' }
  | { pronto: boolean; duracao_segundos: number | null }
  | { erro: true }

// Pergunta o estado ao Bunny: apaga (se passou do limite ou falhou) ou grava pronto/duração.
async function sincronizarStatus(
  admin: ClienteServico,
  bunny: Bunny,
  tabela: Tabela,
  id: string,
  bunnyId: string,
  limites?: { maxBytes: number; maxSegundos?: number },
): Promise<ResultadoSincronia> {
  const info = await bunny.obterVideo(bunnyId)
  if (info === null) {
    // O arquivo já não existe no Bunny: a linha não serve para mais nada.
    const { error } = await admin.from(tabela).delete().eq('id', id)
    return error ? { erro: true } : { apagado: true, motivo: 'falha' }
  }
  const avaliacao = avaliarStatus(info, limites)
  if (avaliacao.apagar) {
    if (!(await removerVideo(admin, bunny, tabela, id, bunnyId))) return { erro: true }
    return { apagado: true, motivo: avaliacao.motivo }
  }
  const { error } = await admin
    .from(tabela)
    .update({ pronto: avaliacao.pronto, duracao_segundos: avaliacao.duracao })
    .eq('id', id)
  if (error) return { erro: true }
  return { pronto: avaliacao.pronto, duracao_segundos: avaliacao.duracao }
}

// Varredura oportunista (só em chamadas autenticadas da função `videos`): vídeo de
// aluno sem estar pronto há mais de 2 h, ou resposta do professor há mais de 6 h.
// NUNCA apaga sem perguntar ao Bunny: se ele diz que está pronto, só marca pronto
// (ou apaga se passou dos limites: os do aluno para o vídeo do aluno, os do
// professor para a resposta); se continua em processamento, é envio abandonado
// e apaga; se não existe mais (404), apaga a linha. Falha na consulta: não apaga.
// O envio do aluno continua contando no limite semanal (envios_aluno).
// No máximo 5 por vez, dos mais antigos, somando as duas tabelas; cada tabela
// tem pelo menos 1 vaga reservada (uma não esconde a outra).
async function varrerPendentes(admin: ClienteServico, bunny: Bunny, agora: Date): Promise<number> {
  type Alvo = { tabela: Tabela; corte: string; limites?: { maxBytes: number; maxSegundos?: number } }
  type Pendente = { id: string; bunny_video_id: string; criado_em: string; alvo: Alvo }
  const alvos: Alvo[] = [
    { tabela: 'videos_aluno', corte: corteVarredura(agora), limites: LIMITE_ALUNO },
    { tabela: 'respostas_professor', corte: corteVarredura(agora, PRAZO_VARREDURA_RESPOSTA) },
  ]
  const listas: Pendente[][] = []
  for (const alvo of alvos) {
    const { data } = await admin
      .from(alvo.tabela)
      .select('id, bunny_video_id, criado_em')
      .eq('pronto', false)
      .lt('criado_em', alvo.corte)
      .order('criado_em', { ascending: true })
      .limit(MAX_VARREDURA)
    listas.push(((data ?? []) as Omit<Pendente, 'alvo'>[]).map((v) => ({ ...v, alvo })))
  }
  // 1 de cada tabela (o mais antigo) e o resto pelos mais antigos entre as sobras.
  const reservados = listas.flatMap((l) => l.slice(0, 1))
  const sobras = listas.flatMap((l) => l.slice(1)).sort((a, b) => a.criado_em.localeCompare(b.criado_em))
  const fila = [...reservados, ...sobras.slice(0, MAX_VARREDURA - reservados.length)]
  let apagados = 0
  for (const { id, bunny_video_id, alvo } of fila) {
    try {
      const r = await sincronizarStatus(admin, bunny, alvo.tabela, id, bunny_video_id, alvo.limites)
      if ('apagado' in r) apagados++
      else if ('pronto' in r && !r.pronto && (await removerVideo(admin, bunny, alvo.tabela, id, bunny_video_id))) {
        apagados++
      }
    } catch {
      // Bunny fora do ar: não apaga nada; tenta de novo na próxima chamada.
    }
  }
  return apagados
}

// Aviso do Bunny: o corpo só diz QUAL vídeo olhar. Acha a linha, pergunta o
// estado real ao Bunny e aplica as regras (limites do aluno ou do professor).
async function processarAviso(
  corpo: unknown,
  admin: ClienteServico,
  abrir: (biblioteca: Biblioteca) => Bunny | null,
): Promise<void> {
  const aviso = lerAvisoBunny(corpo)
  if (!aviso) return
  const bunny = abrir(aviso.biblioteca)
  if (!bunny) return
  // Aulas: tabela videos. Feedback: vídeo do aluno (limites do aluno) ou, se não for,
  // resposta do professor (limites do professor).
  const tabelas: { tabela: Tabela; limites?: { maxBytes: number; maxSegundos?: number } }[] =
    aviso.biblioteca === 'feedback'
      ? [{ tabela: 'videos_aluno', limites: LIMITE_ALUNO }, { tabela: 'respostas_professor' }]
      : [{ tabela: 'videos' }]
  for (const { tabela, limites } of tabelas) {
    const { data: linha } = await admin.from(tabela).select('id').eq('bunny_video_id', aviso.guid).maybeSingle()
    if (linha) {
      await sincronizarStatus(admin, bunny, tabela, linha.id, aviso.guid, limites)
      return
    }
  }
}

// Comparação do segredo da URL (?k=) sem revelar, pelo tempo, onde diferem:
// compara os SHA-256 byte a byte, sempre até o fim. Sem segredo, nunca confere.
async function segredoConfere(recebido: string | null, esperado: string | undefined): Promise<boolean> {
  if (!recebido || !esperado) return false
  const a = await sha256Hex(recebido)
  const b = await sha256Hex(esperado)
  let diferenca = 0
  for (let i = 0; i < a.length; i++) diferenca |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diferenca === 0
}

// Entrada do webhook: sem o segredo certo na URL não faz NADA (não lê o corpo,
// não abre banco nem Bunny). Com ele, trata o corpo só como aviso.
async function processarWebhook(opcoes: {
  k: string | null
  esperado: string | undefined
  lerCorpo: () => Promise<unknown>
  criarAdmin: () => ClienteServico | null
  abrir: (biblioteca: Biblioteca) => Bunny | null
}): Promise<void> {
  if (!(await segredoConfere(opcoes.k, opcoes.esperado))) return
  const admin = opcoes.criarAdmin()
  if (!admin) return
  await processarAviso(await opcoes.lerCorpo(), admin, opcoes.abrir)
}

// ---- videos/index.ts ----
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

  // Aluno ativo de verdade (aceite de privacidade e sem troca de senha pendente):
  // quem decide é a mesma função do RLS, chamada com o token do usuário.
  let alunoAtivo = false
  if ((ACOES_ALUNO as readonly string[]).includes(pedido.acao)) {
    const { data } = await cliente.rpc('e_aluno_ativo')
    alunoAtivo = data === true
  }
  if (!podeExecutar(pedido.acao, { ehProfessor, alunoAtivo })) return responder({ erro: 'Acesso negado.' }, 403)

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
      // Apaga TODOS os vídeos do aluno e as respostas do professor ligadas a eles (Bunny e banco), tira a autorização e confere
      // de novo (um envio em andamento não pode escapar). Falhou: não retira.
      const api = abrirBunny('feedback')
      if (!api) return responder({ erro: 'Servidor mal configurado.' }, 500)
      const apagarTodos = () => apagarTudoDoAluno(admin, api.bunny, usuarioId)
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
      // O destinatário precisa ser aluno ATIVO e o vídeo ligado, dele (o banco também
      // confere o vínculo por gatilho).
      const destino = await conferirDestinoResposta(admin, pedido.aluno_id, pedido.video_aluno_id)
      if (destino === 'aluno') return responder({ erro: 'Aluno não encontrado.' }, 404)
      if (destino === 'video') return responder({ erro: 'Vídeo do aluno não encontrado.' }, 404)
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
