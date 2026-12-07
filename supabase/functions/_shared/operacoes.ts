// Operações sobre vídeos no Bunny e no banco, usadas pelas funções `videos` e
// `bunny-webhook`. Recebem o cliente de serviço e o Bunny prontos (testáveis).
import type { criarBunny } from './bunny.ts'
import {
  avaliarStatus,
  corteVarredura,
  LIMITE_ALUNO,
  lerAvisoBunny,
  MAX_VARREDURA,
  type Biblioteca,
} from './videos.ts'

type Bunny = Pick<ReturnType<typeof criarBunny>, 'obterVideo' | 'apagarVideo'>
type Tabela = 'videos' | 'videos_aluno'
// O cliente de serviço do Supabase (só o que usamos; o módulo não importa o supabase-js).
// deno-lint-ignore no-explicit-any
type ClienteServico = { from: (tabela: string) => any }

// 1º o Bunny (tolera "já não existe"); só depois a linha.
export async function removerVideo(admin: ClienteServico, bunny: Bunny, tabela: Tabela, id: string, bunnyId: string) {
  await bunny.apagarVideo(bunnyId)
  const { error } = await admin.from(tabela).delete().eq('id', id)
  return !error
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
  const avaliacao = avaliarStatus(await bunny.obterVideo(bunnyId), limites)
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

// Varredura oportunista: vídeo de aluno que não ficou pronto em 2 h é um envio
// abandonado (ou burla do limite): apaga no Bunny e no banco, no máximo 5 por vez.
// O envio continua contando no limite semanal (envios_aluno).
export async function varrerPendentes(admin: ClienteServico, bunny: Bunny, agora: Date): Promise<number> {
  const { data } = await admin
    .from('videos_aluno')
    .select('id, bunny_video_id')
    .eq('pronto', false)
    .lt('criado_em', corteVarredura(agora))
    .limit(MAX_VARREDURA)
  let apagados = 0
  for (const v of (data ?? []) as { id: string; bunny_video_id: string }[]) {
    try {
      if (await removerVideo(admin, bunny, 'videos_aluno', v.id, v.bunny_video_id)) apagados++
    } catch {
      // Bunny fora do ar: tenta de novo na próxima chamada.
    }
  }
  return apagados
}

// Webhook do Bunny: o corpo só diz QUAL vídeo olhar. Acha a linha, pergunta o
// estado real ao Bunny e aplica as regras (limites do aluno ou do professor).
export async function processarAviso(
  corpo: unknown,
  admin: ClienteServico,
  abrir: (biblioteca: Biblioteca) => Bunny | null,
  agora: Date,
): Promise<void> {
  const aviso = lerAvisoBunny(corpo)
  if (aviso) {
    const tabela: Tabela = aviso.biblioteca === 'feedback' ? 'videos_aluno' : 'videos'
    const { data: linha } = await admin.from(tabela).select('id').eq('bunny_video_id', aviso.guid).maybeSingle()
    const bunny = abrir(aviso.biblioteca)
    if (linha && bunny) {
      await sincronizarStatus(admin, bunny, tabela, linha.id, aviso.guid, tabela === 'videos_aluno' ? LIMITE_ALUNO : undefined)
    }
  }
  const feedback = abrir('feedback')
  if (feedback) await varrerPendentes(admin, feedback, agora)
}
