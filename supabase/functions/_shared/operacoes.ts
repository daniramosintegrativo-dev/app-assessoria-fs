// Operações sobre vídeos no Bunny e no banco, usadas pelas funções `videos` e
// `bunny-webhook`. Recebem o cliente de serviço e o Bunny prontos (testáveis).
import type { criarBunny } from './bunny.ts'
import {
  avaliarStatus,
  corteVarredura,
  LIMITE_ALUNO,
  lerAvisoBunny,
  MAX_VARREDURA,
  PRAZO_VARREDURA_RESPOSTA,
  sha256Hex,
  type Biblioteca,
} from './videos.ts'

type Bunny = Pick<ReturnType<typeof criarBunny>, 'obterVideo' | 'apagarVideo'>
type Tabela = 'videos' | 'videos_aluno' | 'respostas_professor'
// O cliente de serviço do Supabase (só o que usamos; o módulo não importa o supabase-js).
// deno-lint-ignore no-explicit-any
type ClienteServico = { from: (tabela: string) => any }

// 1º o Bunny (tolera "já não existe"); só depois a linha.
export async function removerVideo(admin: ClienteServico, bunny: Bunny, tabela: Tabela, id: string, bunnyId: string) {
  await bunny.apagarVideo(bunnyId)
  const { error } = await admin.from(tabela).delete().eq('id', id)
  return !error
}

// Retirar a autorização de imagem: apaga (Bunny e banco) as respostas do professor
// LIGADAS a vídeos do aluno e depois os vídeos dele. A ordem importa: apagar o vídeo
// antes soltaria o vínculo (video_aluno_id vira nulo) e a resposta, que mostra a
// imagem dele, ficaria como avulsa. Respostas avulsas ficam (não usam a imagem do aluno).
export async function apagarTudoDoAluno(admin: ClienteServico, bunny: Bunny, alunoId: string): Promise<boolean> {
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
export async function conferirDestinoResposta(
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

export type ResultadoSincronia =
  | { apagado: true; motivo: 'grande_demais' | 'longo_demais' | 'falha' }
  | { pronto: boolean; duracao_segundos: number | null }
  | { erro: true }

// Pergunta o estado ao Bunny: apaga (se passou do limite ou falhou) ou grava pronto/duração.
export async function sincronizarStatus(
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
export async function varrerPendentes(admin: ClienteServico, bunny: Bunny, agora: Date): Promise<number> {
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
export async function processarAviso(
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
export async function segredoConfere(recebido: string | null, esperado: string | undefined): Promise<boolean> {
  if (!recebido || !esperado) return false
  const a = await sha256Hex(recebido)
  const b = await sha256Hex(esperado)
  let diferenca = 0
  for (let i = 0; i < a.length; i++) diferenca |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diferenca === 0
}

// Entrada do webhook: sem o segredo certo na URL não faz NADA (não lê o corpo,
// não abre banco nem Bunny). Com ele, trata o corpo só como aviso.
export async function processarWebhook(opcoes: {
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
