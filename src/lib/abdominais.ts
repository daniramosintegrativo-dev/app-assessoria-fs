import type { SupabaseClient } from '@supabase/supabase-js'
import type { Resposta } from './alunos'
import { executar, executarAfetando } from './treinos'

export const LIMITE_PAGINA = 20000
export const LIMITE_ETAPA = 200

// A página é uma linha só (id 1), igual para todos. O RLS decide quem lê e quem edita.
export async function lerPagina(cliente: SupabaseClient): Promise<Resposta<string>> {
  const r = await executar<{ texto: string }[]>(cliente.from('abdominais').select('texto').eq('id', 1))
  return r.ok ? { ok: true, dados: r.dados?.[0]?.texto ?? '' } : r
}

// Update que o RLS bloqueia afeta 0 linhas sem dar erro: confere a linha afetada.
export const salvarPagina = (cliente: SupabaseClient, texto: string) =>
  executarAfetando(cliente.from('abdominais').update({ texto }).eq('id', 1).select('id'))

// Sem linha = etapa ainda não definida (vazio).
export async function lerEtapa(cliente: SupabaseClient, alunoId: string): Promise<Resposta<string>> {
  const r = await executar<{ etapa: string }[]>(
    cliente.from('etapas_abdominais').select('etapa').eq('aluno_id', alunoId),
  )
  return r.ok ? { ok: true, dados: r.dados?.[0]?.etapa ?? '' } : r
}

// Upsert: cria a linha do aluno na primeira vez e troca a etapa nas seguintes.
export const salvarEtapa = (cliente: SupabaseClient, alunoId: string, etapa: string) =>
  executarAfetando(
    cliente.from('etapas_abdominais').upsert({ aluno_id: alunoId, etapa }, { onConflict: 'aluno_id' }).select('aluno_id'),
  )
