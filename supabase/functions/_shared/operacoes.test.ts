import { describe, expect, it, vi } from 'vitest'
import { varrerPendentes, removerVideo, sincronizarStatus, processarAviso } from './operacoes.ts'
import { LIMITE_ALUNO } from './videos.ts'

type Linha = Record<string, unknown>

// Banco de mentira, na memória: from().select/update/delete com eq/lt/limit.
function criarAdminFalso(dados: Record<string, Linha[]>, falhaApagar = false) {
  const registro: string[] = []
  const from = (tabela: string) => {
    const filtros: ((l: Linha) => boolean)[] = []
    let limite = Infinity
    let operacao: 'select' | 'update' | 'delete' = 'select'
    let mudanca: Linha = {}
    const rodar = () => {
      const alvo = dados[tabela].filter((l) => filtros.every((f) => f(l)))
      if (operacao === 'delete') {
        if (falhaApagar) return { data: null, error: { message: 'x' } }
        for (const l of alvo) dados[tabela].splice(dados[tabela].indexOf(l), 1)
        registro.push(`delete ${tabela}`)
      }
      if (operacao === 'update') {
        for (const l of alvo) Object.assign(l, mudanca)
        registro.push(`update ${tabela}`)
      }
      return { data: alvo.slice(0, limite), error: null }
    }
    const api = {
      select: () => api,
      update: (m: Linha) => ((operacao = 'update'), (mudanca = m), api),
      delete: () => ((operacao = 'delete'), api),
      eq: (c: string, v: unknown) => (filtros.push((l) => l[c] === v), api),
      lt: (c: string, v: string) => (filtros.push((l) => String(l[c]) < v), api),
      limit: (n: number) => ((limite = n), api),
      maybeSingle: async () => ({ data: rodar().data?.[0] ?? null, error: null }),
      then: (ok: (r: ReturnType<typeof rodar>) => unknown) => Promise.resolve(rodar()).then(ok),
    }
    return api
  }
  return { admin: { from } as never, dados, registro }
}

function bunnyFalso(info: Linha = { status: 4, length: 30, storageSize: 1000 }) {
  return {
    criarVideo: vi.fn(),
    obterVideo: vi.fn(async () => info as { status: unknown; length: unknown; storageSize: unknown }),
    apagarVideo: vi.fn(async () => {}),
  }
}

const ID = '10000000-0000-4000-8000-000000000001'

describe('removerVideo', () => {
  it('apaga no Bunny e depois a linha', async () => {
    const { admin, dados } = criarAdminFalso({ videos_aluno: [{ id: 'v1', bunny_video_id: ID }] })
    const bunny = bunnyFalso()
    expect(await removerVideo(admin, bunny, 'videos_aluno', 'v1', ID)).toBe(true)
    expect(bunny.apagarVideo).toHaveBeenCalledWith(ID)
    expect(dados.videos_aluno).toEqual([])
  })

  it('se o banco falhar, devolve false', async () => {
    const { admin } = criarAdminFalso({ videos_aluno: [{ id: 'v1' }] }, true)
    expect(await removerVideo(admin, bunnyFalso(), 'videos_aluno', 'v1', ID)).toBe(false)
  })
})

describe('sincronizarStatus', () => {
  const linha = () => [{ id: 'v1', bunny_video_id: ID, pronto: false, duracao_segundos: null }]

  it('grava pronto e duração', async () => {
    const { admin, dados } = criarAdminFalso({ videos_aluno: linha() })
    expect(await sincronizarStatus(admin, bunnyFalso(), 'videos_aluno', 'v1', ID, LIMITE_ALUNO)).toEqual({
      pronto: true, duracao_segundos: 30,
    })
    expect(dados.videos_aluno[0]).toMatchObject({ pronto: true, duracao_segundos: 30 })
  })

  it('apaga (Bunny e banco) se passou de 65 s e devolve o motivo', async () => {
    const { admin, dados } = criarAdminFalso({ videos_aluno: linha() })
    const bunny = bunnyFalso({ status: 4, length: 120, storageSize: 1000 })
    expect(await sincronizarStatus(admin, bunny, 'videos_aluno', 'v1', ID, LIMITE_ALUNO)).toEqual({
      apagado: true, motivo: 'longo_demais',
    })
    expect(bunny.apagarVideo).toHaveBeenCalled()
    expect(dados.videos_aluno).toEqual([])
  })

  it('sem limites (professor) vídeo longo fica', async () => {
    const { admin } = criarAdminFalso({ videos: linha() })
    const r = await sincronizarStatus(admin, bunnyFalso({ status: 4, length: 5000, storageSize: 1 }), 'videos', 'v1', ID)
    expect(r).toEqual({ pronto: true, duracao_segundos: 5000 })
  })
})

describe('varrerPendentes (vídeo de aluno que nunca ficou pronto)', () => {
  const agora = new Date('2026-12-08T12:00:00Z')
  const velho = (id: string, extra: Linha = {}) => ({
    id, bunny_video_id: `${ID.slice(0, -1)}${id.slice(-1)}`, pronto: false, criado_em: '2026-12-08T09:00:00.000Z', ...extra,
  })

  it('apaga os de mais de 2 h com pronto=false (Bunny e banco) e preserva o resto', async () => {
    const { admin, dados } = criarAdminFalso({
      videos_aluno: [
        velho('v1'),
        velho('v2', { criado_em: '2026-12-08T10:30:00.000Z' }), // 1h30: ainda pode estar enviando
        velho('v3', { pronto: true }),                           // pronto: não mexe
      ],
    })
    const bunny = bunnyFalso()
    expect(await varrerPendentes(admin, bunny, agora)).toBe(1)
    expect(dados.videos_aluno.map((l) => l.id)).toEqual(['v2', 'v3'])
    expect(bunny.apagarVideo).toHaveBeenCalledTimes(1)
  })

  it('limita a 5 por chamada', async () => {
    const { admin, dados } = criarAdminFalso({
      videos_aluno: Array.from({ length: 8 }, (_, i) => velho(`v${i}`)),
    })
    expect(await varrerPendentes(admin, bunnyFalso(), agora)).toBe(5)
    expect(dados.videos_aluno).toHaveLength(3)
  })

  it('erro do Bunny num vídeo não impede os demais nem estoura', async () => {
    const { admin, dados } = criarAdminFalso({ videos_aluno: [velho('v1'), velho('v2')] })
    const bunny = bunnyFalso()
    bunny.apagarVideo.mockRejectedValueOnce(new Error('bunny'))
    expect(await varrerPendentes(admin, bunny, agora)).toBe(1)
    expect(dados.videos_aluno.map((l) => l.id)).toEqual(['v1'])
  })
})

describe('processarAviso (webhook do Bunny)', () => {
  const agora = new Date('2026-12-08T12:00:00Z')
  const aviso = { VideoLibraryId: 821403, VideoGuid: ID, Status: 4 }
  const abrir = (bunny: ReturnType<typeof bunnyFalso>) => vi.fn(() => bunny)

  it('consulta o Bunny (não confia no corpo) e grava pronto', async () => {
    const { admin, dados } = criarAdminFalso({
      videos_aluno: [{ id: 'v1', bunny_video_id: ID, pronto: false, criado_em: '2026-12-08T11:50:00.000Z' }],
    })
    const bunny = bunnyFalso({ status: 3, length: 20, storageSize: 1 }) // o Bunny diz 3, o corpo dizia 4
    await processarAviso(aviso, admin, abrir(bunny), agora)
    expect(bunny.obterVideo).toHaveBeenCalledWith(ID)
    expect(dados.videos_aluno[0]).toMatchObject({ pronto: false, duracao_segundos: 20 })
  })

  it('apaga o vídeo do aluno que passou de 65 s', async () => {
    const { admin, dados } = criarAdminFalso({
      videos_aluno: [{ id: 'v1', bunny_video_id: ID, pronto: false, criado_em: '2026-12-08T11:50:00.000Z' }],
    })
    await processarAviso(aviso, admin, abrir(bunnyFalso({ status: 4, length: 300, storageSize: 1 })), agora)
    expect(dados.videos_aluno).toEqual([])
  })

  it('biblioteca de aulas usa a tabela videos e o limite do professor', async () => {
    const { admin, dados } = criarAdminFalso({
      videos: [{ id: 'v1', bunny_video_id: ID, pronto: false }],
      videos_aluno: [],
    })
    await processarAviso({ ...aviso, VideoLibraryId: 821401 }, admin, abrir(bunnyFalso({ status: 4, length: 900, storageSize: 1 })), agora)
    expect(dados.videos[0]).toMatchObject({ pronto: true, duracao_segundos: 900 })
  })

  it('corpo inválido ou vídeo desconhecido: não consulta o Bunny, mas varre', async () => {
    const { admin, dados } = criarAdminFalso({
      videos_aluno: [{ id: 'v9', bunny_video_id: 'outro', pronto: false, criado_em: '2026-12-08T08:00:00.000Z' }],
    })
    const bunny = bunnyFalso()
    await processarAviso({ lixo: true }, admin, abrir(bunny), agora)
    await processarAviso({ ...aviso, VideoGuid: '20000000-0000-4000-8000-000000000009' }, admin, abrir(bunny), agora)
    expect(bunny.obterVideo).not.toHaveBeenCalled()
    expect(dados.videos_aluno).toEqual([]) // a varredura apagou o de mais de 2 h
  })
})
