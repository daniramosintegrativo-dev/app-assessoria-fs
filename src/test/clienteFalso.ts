import type { SupabaseClient } from '@supabase/supabase-js'
import { vi } from 'vitest'
import type { Anotacao, Perfil, Treino, Video } from '../lib/tipos'
import type { RespostaProfessor } from '../lib/respostasProfessor'
import type { VideoAluno } from '../lib/videosAluno'

type Opcoes = {
  sessao?: boolean
  perfil?: Perfil | null
  erroPerfil?: boolean
  // Treinos já salvos (de um aluno só). falhaTreinos: gravar/apagar devolve erro.
  treinos?: Treino[]
  falhaTreinos?: boolean
  // Gravar/apagar não afeta linha nenhuma, sem erro (como o RLS faz ao bloquear).
  semEfeitoTreinos?: boolean
  // Ler os treinos devolve erro.
  falhaConsulta?: boolean
  // Anotações já salvas (de um aluno só), mesmas chaves de falha dos treinos.
  anotacoes?: Anotacao[]
  falhaAnotacoes?: boolean
  semEfeitoAnotacoes?: boolean
  falhaConsultaAnotacoes?: boolean
  // Vídeos já cadastrados. falhaVideos: ler/gravar devolve erro;
  // semEfeitoVideos: gravar não afeta linha nenhuma (como o RLS ao bloquear).
  videos?: Video[]
  falhaVideos?: boolean
  semEfeitoVideos?: boolean
  // Vídeos enviados por alunos (a tela filtra por aluno_id). falhaVideosAluno: ler devolve erro.
  videosAluno?: VideoAluno[]
  falhaVideosAluno?: boolean
  // Respostas do professor (a tela filtra por aluno_id). falhaRespostas: ler devolve erro.
  respostas?: RespostaProfessor[]
  falhaRespostas?: boolean
  // Página de abdominais (texto) e etapas por aluno (alunoId -> etapa).
  // falhaAbdominais: gravar devolve erro; semEfeitoAbdominais: gravar não afeta linha;
  // falhaConsultaAbdominais: ler devolve erro.
  abdominais?: string
  etapas?: Record<string, string>
  falhaAbdominais?: boolean
  semEfeitoAbdominais?: boolean
  falhaConsultaAbdominais?: boolean
}

// Cliente do Supabase de mentira, só com o que o app usa.
export function criarClienteFalso({
  sessao = false,
  perfil = null,
  erroPerfil = false,
  treinos = [],
  falhaTreinos = false,
  semEfeitoTreinos = false,
  falhaConsulta = false,
  anotacoes = [],
  falhaAnotacoes = false,
  semEfeitoAnotacoes = false,
  falhaConsultaAnotacoes = false,
  videos = [],
  falhaVideos = false,
  semEfeitoVideos = false,
  videosAluno = [],
  falhaVideosAluno = false,
  respostas = [],
  falhaRespostas = false,
  abdominais = '',
  etapas = {},
  falhaAbdominais = false,
  semEfeitoAbdominais = false,
  falhaConsultaAbdominais = false,
}: Opcoes = {}) {
  const pagina = { texto: abdominais }
  const sessaoAtual = sessao ? { user: { id: 'u1', email: 'a@x.com' } } : null
  const falso = {
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: sessaoAtual } }),
      onAuthStateChange: vi.fn().mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } }),
      signInWithPassword: vi.fn().mockResolvedValue({ error: null }),
      signOut: vi.fn().mockResolvedValue({ error: null }),
      updateUser: vi.fn().mockResolvedValue({ error: null }),
    },
    from: vi.fn((tabela: string) =>
      tabela === 'treinos'
        ? tabelaTreinosFalsa(treinos, falhaTreinos, semEfeitoTreinos, falhaConsulta)
        : tabela === 'anotacoes'
        ? tabelaAnotacoesFalsa(anotacoes, falhaAnotacoes, semEfeitoAnotacoes, falhaConsultaAnotacoes)
        : tabela === 'videos'
        ? tabelaVideosFalsa(videos, falhaVideos, semEfeitoVideos)
        : tabela === 'videos_aluno'
        ? tabelaVideosAlunoFalsa(videosAluno, falhaVideosAluno)
        : tabela === 'respostas_professor'
        ? tabelaRespostasFalsa(respostas, falhaRespostas)
        : tabela === 'abdominais'
        ? tabelaAbdominaisFalsa(pagina, falhaAbdominais, semEfeitoAbdominais, falhaConsultaAbdominais)
        : tabela === 'etapas_abdominais'
        ? tabelaEtapasFalsa(etapas, falhaAbdominais, semEfeitoAbdominais, falhaConsultaAbdominais)
        : {
            select: () => ({
              eq: () => ({
                maybeSingle: () =>
                  Promise.resolve(
                    erroPerfil ? { data: null, error: { message: 'falhou' } } : { data: perfil, error: null },
                  ),
              }),
            }),
          },
    ),
    rpc: vi.fn().mockResolvedValue({ error: null }),
    functions: { invoke: vi.fn().mockResolvedValue({ data: { alunos: [] }, error: null }) },
  }
  return { falso: { ...falso, videosGravados: videos }, cliente: falso as unknown as SupabaseClient }
}

// Tabela treinos de mentira, na memória: aceita select/insert/update/delete
// encadeados com .eq() e .order(), como o supabase-js.
function tabelaTreinosFalsa(guardados: Treino[], falha: boolean, semEfeito: boolean, falhaLeitura: boolean) {
  const consulta = (operacao: 'select' | 'insert' | 'update' | 'delete', dados?: Record<string, unknown>) => {
    const filtros: Record<string, unknown> = {}
    const executar = () => {
      const erro = { message: 'falhou' }
      if (operacao === 'select' && falhaLeitura) return { data: null, error: erro }
      if (operacao === 'select') return { data: [...guardados].sort((a, b) => a.letra.localeCompare(b.letra)), error: null }
      if (falha) return { data: null, error: erro }
      if (operacao === 'insert') guardados.push({ letra: dados!.letra as Treino['letra'], texto: '' })
      const alvo = semEfeito ? -1 : guardados.findIndex((t) => t.letra === filtros.letra)
      if (operacao === 'update' && alvo >= 0) guardados[alvo].texto = dados!.texto as string
      if (operacao === 'delete' && alvo >= 0) guardados.splice(alvo, 1)
      // Com .select(), update/delete devolvem as linhas afetadas (vazio se nenhuma).
      return { data: operacao === 'insert' ? null : alvo >= 0 ? [{ letra: filtros.letra }] : [], error: null }
    }
    const api = {
      eq: (coluna: string, valor: unknown) => ((filtros[coluna] = valor), api),
      select: () => api,
      order: () => api,
      then: (ok: (r: ReturnType<typeof executar>) => unknown) => Promise.resolve(executar()).then(ok),
    }
    return api
  }
  return {
    select: () => consulta('select'),
    insert: (dados: Record<string, unknown>) => consulta('insert', dados),
    update: (dados: Record<string, unknown>) => consulta('update', dados),
    delete: () => consulta('delete'),
  }
}

// Tabela anotacoes de mentira, na memória. Como o banco: insert recebe só
// letra/data/texto; select ordena por data (mais recente primeiro) e filtra por letra.
function tabelaAnotacoesFalsa(guardadas: Anotacao[], falha: boolean, semEfeito: boolean, falhaLeitura: boolean) {
  let contador = 0
  const consulta = (operacao: 'select' | 'insert' | 'update' | 'delete', dados?: Record<string, unknown>) => {
    const filtros: Record<string, unknown> = {}
    const executar = () => {
      const erro = { message: 'falhou' }
      if (operacao === 'select' && falhaLeitura) return { data: null, error: erro }
      if (operacao === 'select') {
        const lista = guardadas.filter((a) => !filtros.letra || a.letra === filtros.letra)
        return { data: lista.sort((a, b) => b.data.localeCompare(a.data)), error: null }
      }
      if (falha) return { data: null, error: erro }
      if (operacao === 'insert') {
        guardadas.push({ id: `novo${++contador}`, ...(dados as Omit<Anotacao, 'id'>) })
        return { data: null, error: null }
      }
      const alvo = semEfeito ? -1 : guardadas.findIndex((a) => a.id === filtros.id)
      if (operacao === 'update' && alvo >= 0) Object.assign(guardadas[alvo], dados)
      if (operacao === 'delete' && alvo >= 0) guardadas.splice(alvo, 1)
      return { data: alvo >= 0 ? [{ id: filtros.id }] : [], error: null }
    }
    const api = {
      eq: (coluna: string, valor: unknown) => ((filtros[coluna] = valor), api),
      select: () => api,
      order: () => api,
      limit: () => api,
      then: (ok: (r: ReturnType<typeof executar>) => unknown) => Promise.resolve(executar()).then(ok),
    }
    return api
  }
  return {
    select: () => consulta('select'),
    insert: (dados: Record<string, unknown>) => consulta('insert', dados),
    update: (dados: Record<string, unknown>) => consulta('update', dados),
    delete: () => consulta('delete'),
  }
}

// Tabela videos de mentira, na memória: select (ordenado por criado_em desc,
// como a lista real) e update filtrado por id. Insert/delete não existem no app.
function tabelaVideosFalsa(guardados: Video[], falha: boolean, semEfeito: boolean) {
  const consulta = (operacao: 'select' | 'update', dados?: Record<string, unknown>) => {
    const filtros: Record<string, unknown> = {}
    const executar = () => {
      if (falha) return { data: null, error: { message: 'falhou' } }
      if (operacao === 'select') return { data: [...guardados], error: null }
      const alvo = semEfeito ? -1 : guardados.findIndex((v) => v.id === filtros.id)
      if (alvo >= 0) Object.assign(guardados[alvo], dados)
      return { data: alvo >= 0 ? [{ id: filtros.id }] : [], error: null }
    }
    const api = {
      eq: (coluna: string, valor: unknown) => ((filtros[coluna] = valor), api),
      select: () => api,
      order: () => api,
      then: (ok: (r: ReturnType<typeof executar>) => unknown) => Promise.resolve(executar()).then(ok),
    }
    return api
  }
  return {
    select: () => consulta('select'),
    update: (dados: Record<string, unknown>) => consulta('update', dados),
  }
}

// Tabela videos_aluno de mentira: só leitura (como o app), filtrada por aluno_id
// e ordenada do mais recente para o mais antigo.
function tabelaVideosAlunoFalsa(guardados: VideoAluno[], falha: boolean) {
  const filtros: Record<string, unknown> = {}
  const executar = () => {
    if (falha) return { data: null, error: { message: 'falhou' } }
    const lista = guardados.filter((v) => !filtros.aluno_id || v.aluno_id === filtros.aluno_id)
    return { data: lista.sort((a, b) => b.criado_em.localeCompare(a.criado_em)), error: null }
  }
  const api = {
    eq: (coluna: string, valor: unknown) => ((filtros[coluna] = valor), api),
    order: () => api,
    then: (ok: (r: ReturnType<typeof executar>) => unknown) => Promise.resolve(executar()).then(ok),
  }
  return { select: () => api }
}

// Tabela respostas_professor de mentira: só leitura (como o app), filtrada por
// aluno_id e ordenada do mais recente para o mais antigo.
function tabelaRespostasFalsa(guardadas: RespostaProfessor[], falha: boolean) {
  const filtros: Record<string, unknown> = {}
  const executar = () => {
    if (falha) return { data: null, error: { message: 'falhou' } }
    const lista = guardadas.filter((r) => !filtros.aluno_id || r.aluno_id === filtros.aluno_id)
    return { data: lista.sort((a, b) => b.criado_em.localeCompare(a.criado_em)), error: null }
  }
  const api = {
    eq: (coluna: string, valor: unknown) => ((filtros[coluna] = valor), api),
    order: () => api,
    then: (ok: (r: ReturnType<typeof executar>) => unknown) => Promise.resolve(executar()).then(ok),
  }
  return { select: () => api }
}

// Tabela abdominais de mentira: uma linha só (id 1). select devolve a lista de
// uma linha; update com .select() devolve a linha afetada (vazio se nenhuma).
function tabelaAbdominaisFalsa(pagina: { texto: string }, falha: boolean, semEfeito: boolean, falhaLeitura: boolean) {
  const consulta = (operacao: 'select' | 'update', dados?: Record<string, unknown>) => {
    const executar = () => {
      if (operacao === 'select') return falhaLeitura ? { data: null, error: { message: 'falhou' } } : { data: [{ texto: pagina.texto }], error: null }
      if (falha) return { data: null, error: { message: 'falhou' } }
      if (semEfeito) return { data: [], error: null }
      pagina.texto = dados!.texto as string
      return { data: [{ id: 1 }], error: null }
    }
    const api = {
      eq: () => api,
      select: () => api,
      then: (ok: (r: ReturnType<typeof executar>) => unknown) => Promise.resolve(executar()).then(ok),
    }
    return api
  }
  return {
    select: () => consulta('select'),
    update: (dados: Record<string, unknown>) => consulta('update', dados),
  }
}

// Tabela etapas_abdominais de mentira: select filtrado por aluno_id (vazio se
// não há linha) e upsert (cria ou troca a etapa do aluno).
function tabelaEtapasFalsa(etapas: Record<string, string>, falha: boolean, semEfeito: boolean, falhaLeitura: boolean) {
  const consulta = (operacao: 'select' | 'upsert', dados?: Record<string, unknown>) => {
    const filtros: Record<string, unknown> = {}
    const executar = () => {
      if (operacao === 'select') {
        if (falhaLeitura) return { data: null, error: { message: 'falhou' } }
        const id = filtros.aluno_id as string
        return { data: id in etapas ? [{ etapa: etapas[id] }] : [], error: null }
      }
      if (falha) return { data: null, error: { message: 'falhou' } }
      if (semEfeito) return { data: [], error: null }
      etapas[dados!.aluno_id as string] = dados!.etapa as string
      return { data: [{ aluno_id: dados!.aluno_id }], error: null }
    }
    const api = {
      eq: (coluna: string, valor: unknown) => ((filtros[coluna] = valor), api),
      select: () => api,
      then: (ok: (r: ReturnType<typeof executar>) => unknown) => Promise.resolve(executar()).then(ok),
    }
    return api
  }
  return {
    select: () => consulta('select'),
    upsert: (dados: Record<string, unknown>) => consulta('upsert', dados),
  }
}
