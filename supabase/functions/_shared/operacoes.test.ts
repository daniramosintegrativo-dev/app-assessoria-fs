import { describe, expect, it, vi } from 'vitest'
import { apagarTudoDoAluno, conferirDestinoResposta, varrerPendentes, removerVideo, sincronizarStatus, processarAviso, processarWebhook, segredoConfere } from './operacoes.ts'
import { LIMITE_ALUNO } from './videos.ts'

type Linha = Record<string, unknown>

// Banco de mentira, na memória: from().select/update/delete com eq/lt/limit.
function criarAdminFalso(dados: Record<string, Linha[]>, falhaApagar = false) {
  const registro: string[] = []
  const from = (tabela: string) => {
    const filtros: ((l: Linha) => boolean)[] = []
    let limite = Infinity
    let ordem: string | null = null
    let operacao: 'select' | 'update' | 'delete' = 'select'
    let mudanca: Linha = {}
    const rodar = () => {
      const alvo = (dados[tabela] ??= []).filter((l) => filtros.every((f) => f(l)))
      if (ordem) alvo.sort((a, b) => String(a[ordem!]).localeCompare(String(b[ordem!])))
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
      order: (c: string) => ((ordem = c), api),
      limit: (n: number) => ((limite = n), api),
      maybeSingle: async () => ({ data: rodar().data?.[0] ?? null, error: null }),
      then: (ok: (r: ReturnType<typeof rodar>) => unknown) => Promise.resolve(rodar()).then(ok),
    }
    return api
  }
  return { admin: { from } as never, dados, registro }
}

function bunnyFalso(info: Linha | null = { status: 4, length: 30, storageSize: 1000 }) {
  return {
    criarVideo: vi.fn(),
    obterVideo: vi.fn(async () => info as { status: unknown; length: unknown; storageSize: unknown } | null),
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

  it('Bunny diz que o vídeo não existe (404): apaga a linha, sem tentar apagar no Bunny', async () => {
    const { admin, dados } = criarAdminFalso({ videos_aluno: linha() })
    const bunny = bunnyFalso(null)
    expect(await sincronizarStatus(admin, bunny, 'videos_aluno', 'v1', ID, LIMITE_ALUNO)).toEqual({
      apagado: true, motivo: 'falha',
    })
    expect(dados.videos_aluno).toEqual([])
  })

  it('erro do Bunny que não é 404 (rede, 500) não apaga a linha', async () => {
    const { admin, dados } = criarAdminFalso({ videos_aluno: linha() })
    const bunny = bunnyFalso()
    bunny.obterVideo.mockRejectedValue(new Error('bunny'))
    await expect(sincronizarStatus(admin, bunny, 'videos_aluno', 'v1', ID, LIMITE_ALUNO)).rejects.toThrow()
    expect(dados.videos_aluno).toHaveLength(1)
  })

  it('sem limites (professor) vídeo longo fica', async () => {
    const { admin } = criarAdminFalso({ videos: linha() })
    const r = await sincronizarStatus(admin, bunnyFalso({ status: 4, length: 5000, storageSize: 1 }), 'videos', 'v1', ID)
    expect(r).toEqual({ pronto: true, duracao_segundos: 5000 })
  })
})

describe('varrerPendentes (vídeo de aluno que nunca ficou pronto)', () => {
  const agora = new Date('2026-12-08T12:00:00Z')
  // Status 3 = ainda processando no Bunny.
  const processando = { status: 3, length: 0, storageSize: 1 }
  const velho = (id: string, extra: Linha = {}) => ({
    id, bunny_video_id: `${ID.slice(0, -1)}${id.slice(-1)}`, pronto: false, criado_em: '2026-12-08T09:00:00.000Z', ...extra,
  })

  it('consulta o Bunny e apaga só o que continua não pronto, com mais de 2 h', async () => {
    const { admin, dados } = criarAdminFalso({
      videos_aluno: [
        velho('v1'),
        velho('v2', { criado_em: '2026-12-08T10:30:00.000Z' }), // 1h30: ainda pode estar enviando
        velho('v3', { pronto: true }),                           // pronto: não mexe
      ],
    })
    const bunny = bunnyFalso(processando)
    expect(await varrerPendentes(admin, bunny, agora)).toBe(1)
    expect(bunny.obterVideo).toHaveBeenCalledTimes(1)
    expect(dados.videos_aluno.map((l) => l.id)).toEqual(['v2', 'v3'])
    expect(bunny.apagarVideo).toHaveBeenCalledTimes(1)
  })

  it('status 4 no Bunny com mais de 2 h: marca pronto e NÃO apaga', async () => {
    const { admin, dados } = criarAdminFalso({ videos_aluno: [velho('v1')] })
    const bunny = bunnyFalso({ status: 4, length: 30, storageSize: 1000 })
    expect(await varrerPendentes(admin, bunny, agora)).toBe(0)
    expect(bunny.apagarVideo).not.toHaveBeenCalled()
    expect(dados.videos_aluno[0]).toMatchObject({ pronto: true, duracao_segundos: 30 })
  })

  it('pronto mas acima do limite (65 s): apaga pela regra de limite', async () => {
    const { admin, dados } = criarAdminFalso({ videos_aluno: [velho('v1')] })
    expect(await varrerPendentes(admin, bunnyFalso({ status: 4, length: 300, storageSize: 1 }), agora)).toBe(1)
    expect(dados.videos_aluno).toEqual([])
  })

  it('se a consulta ao Bunny falhar (rede), não apaga', async () => {
    const { admin, dados } = criarAdminFalso({ videos_aluno: [velho('v1')] })
    const bunny = bunnyFalso(processando)
    bunny.obterVideo.mockRejectedValue(new Error('rede'))
    expect(await varrerPendentes(admin, bunny, agora)).toBe(0)
    expect(bunny.apagarVideo).not.toHaveBeenCalled()
    expect(dados.videos_aluno).toHaveLength(1)
  })

  it('vídeo inexistente no Bunny na varredura: a linha é apagada', async () => {
    const { admin, dados } = criarAdminFalso({ videos_aluno: [velho('v1')] })
    expect(await varrerPendentes(admin, bunnyFalso(null), agora)).toBe(1)
    expect(dados.videos_aluno).toEqual([])
  })

  it('limita a 5 por chamada', async () => {
    const { admin, dados } = criarAdminFalso({
      videos_aluno: Array.from({ length: 8 }, (_, i) => velho(`v${i}`)),
    })
    expect(await varrerPendentes(admin, bunnyFalso(processando), agora)).toBe(5)
    expect(dados.videos_aluno).toHaveLength(3)
  })

  it('erro do Bunny ao apagar um vídeo não impede os demais nem estoura', async () => {
    const { admin, dados } = criarAdminFalso({ videos_aluno: [velho('v1'), velho('v2')] })
    const bunny = bunnyFalso(processando)
    bunny.apagarVideo.mockRejectedValueOnce(new Error('bunny'))
    expect(await varrerPendentes(admin, bunny, agora)).toBe(1)
    expect(dados.videos_aluno.map((l) => l.id)).toEqual(['v1'])
  })
})

describe('varrerPendentes: respostas do professor (6 h, limites do professor)', () => {
  const agora = new Date('2026-12-10T12:00:00Z')
  const processando = { status: 3, length: 0, storageSize: 1 }
  const resposta = (id: string, extra: Linha = {}) => ({
    id, bunny_video_id: `${ID.slice(0, -1)}${id.slice(-1)}`, pronto: false, criado_em: '2026-12-10T05:00:00.000Z', ...extra,
  })

  it('apaga a que continua em processamento no Bunny depois de 6 h; a de 5 h fica', async () => {
    const { admin, dados } = criarAdminFalso({
      videos_aluno: [],
      respostas_professor: [resposta('r1'), resposta('r2', { criado_em: '2026-12-10T07:30:00.000Z' }), resposta('r3', { pronto: true })],
    })
    const bunny = bunnyFalso(processando)
    expect(await varrerPendentes(admin, bunny, agora)).toBe(1)
    expect(bunny.obterVideo).toHaveBeenCalledTimes(1)
    expect(dados.respostas_professor.map((l) => l.id)).toEqual(['r2', 'r3'])
  })

  it('Bunny diz pronto: marca pronto e NÃO apaga; vídeo longo do professor também fica', async () => {
    const { admin, dados } = criarAdminFalso({ videos_aluno: [], respostas_professor: [resposta('r1')] })
    const bunny = bunnyFalso({ status: 4, length: 900, storageSize: 1000 }) // 15 min: passaria do limite do aluno
    expect(await varrerPendentes(admin, bunny, agora)).toBe(0)
    expect(bunny.apagarVideo).not.toHaveBeenCalled()
    expect(dados.respostas_professor[0]).toMatchObject({ pronto: true, duracao_segundos: 900 })
  })

  it('se a consulta ao Bunny falhar, não apaga', async () => {
    const { admin, dados } = criarAdminFalso({ videos_aluno: [], respostas_professor: [resposta('r1')] })
    const bunny = bunnyFalso(processando)
    bunny.obterVideo.mockRejectedValue(new Error('rede'))
    expect(await varrerPendentes(admin, bunny, agora)).toBe(0)
    expect(dados.respostas_professor).toHaveLength(1)
  })

  it('mesmo com muitos vídeos de aluno velhos, reserva vaga para a resposta; vai dos mais antigos', async () => {
    const aluno = (i: number) => ({ id: `a${i}`, bunny_video_id: `x${i}`, pronto: false, criado_em: `2026-12-09T0${i}:00:00.000Z` })
    const { admin, dados } = criarAdminFalso({
      videos_aluno: [aluno(7), aluno(3), aluno(1), aluno(5), aluno(2), aluno(4), aluno(6)],
      respostas_professor: [resposta('r1', { criado_em: '2026-12-10T01:00:00.000Z' }), resposta('r2', { criado_em: '2026-12-10T02:00:00.000Z' })],
    })
    expect(await varrerPendentes(admin, bunnyFalso(processando), agora)).toBe(5)
    // 1 de cada tabela reservado (os mais antigos), o resto pelos mais antigos entre as sobras.
    expect(dados.respostas_professor.map((l) => l.id)).toEqual(['r2'])
    expect(dados.videos_aluno.map((l) => l.id).sort()).toEqual(['a5', 'a6', 'a7'])
  })

  it('o limite de 5 por chamada vale para as duas tabelas juntas', async () => {
    const { admin, dados } = criarAdminFalso({
      videos_aluno: Array.from({ length: 3 }, (_, i) => ({ id: `a${i}`, bunny_video_id: `x${i}`, pronto: false, criado_em: '2026-12-10T05:00:00.000Z' })),
      respostas_professor: Array.from({ length: 4 }, (_, i) => resposta(`r${i}`)),
    })
    expect(await varrerPendentes(admin, bunnyFalso(processando), agora)).toBe(5)
    expect(dados.videos_aluno.length + dados.respostas_professor.length).toBe(2)
  })
})

describe('processarAviso (webhook do Bunny)', () => {
  const aviso = { VideoLibraryId: 821403, VideoGuid: ID, Status: 4 }
  const abrir = (bunny: ReturnType<typeof bunnyFalso>) => vi.fn(() => bunny)

  it('consulta o Bunny (não confia no corpo) e grava pronto', async () => {
    const { admin, dados } = criarAdminFalso({
      videos_aluno: [{ id: 'v1', bunny_video_id: ID, pronto: false, criado_em: '2026-12-08T11:50:00.000Z' }],
    })
    const bunny = bunnyFalso({ status: 3, length: 20, storageSize: 1 }) // o Bunny diz 3, o corpo dizia 4
    await processarAviso(aviso, admin, abrir(bunny))
    expect(bunny.obterVideo).toHaveBeenCalledWith(ID)
    expect(dados.videos_aluno[0]).toMatchObject({ pronto: false, duracao_segundos: 20 })
  })

  it('apaga o vídeo do aluno que passou de 65 s', async () => {
    const { admin, dados } = criarAdminFalso({
      videos_aluno: [{ id: 'v1', bunny_video_id: ID, pronto: false, criado_em: '2026-12-08T11:50:00.000Z' }],
    })
    await processarAviso(aviso, admin, abrir(bunnyFalso({ status: 4, length: 300, storageSize: 1 })))
    expect(dados.videos_aluno).toEqual([])
  })

  it('biblioteca de aulas usa a tabela videos e o limite do professor', async () => {
    const { admin, dados } = criarAdminFalso({
      videos: [{ id: 'v1', bunny_video_id: ID, pronto: false }],
      videos_aluno: [],
    })
    await processarAviso({ ...aviso, VideoLibraryId: 821401 }, admin, abrir(bunnyFalso({ status: 4, length: 900, storageSize: 1 })))
    expect(dados.videos[0]).toMatchObject({ pronto: true, duracao_segundos: 900 })
  })

  it('biblioteca de feedback: se não é vídeo do aluno, procura nas respostas (limites do professor)', async () => {
    const { admin, dados } = criarAdminFalso({
      videos_aluno: [],
      respostas_professor: [{ id: 'r1', bunny_video_id: ID, pronto: false }],
    })
    const bunny = bunnyFalso({ status: 4, length: 900, storageSize: 1 }) // 15 min: o aluno não poderia
    await processarAviso(aviso, admin, abrir(bunny))
    expect(bunny.obterVideo).toHaveBeenCalledWith(ID)
    expect(dados.respostas_professor[0]).toMatchObject({ pronto: true, duracao_segundos: 900 })
  })

  it('corpo inválido ou vídeo desconhecido: não consulta o Bunny e não varre', async () => {
    const velho = { id: 'v9', bunny_video_id: 'outro', pronto: false, criado_em: '2026-12-08T08:00:00.000Z' }
    const { admin, dados } = criarAdminFalso({ videos_aluno: [velho] })
    const bunny = bunnyFalso()
    await processarAviso({ lixo: true }, admin, abrir(bunny))
    await processarAviso({ ...aviso, VideoGuid: '20000000-0000-4000-8000-000000000009' }, admin, abrir(bunny))
    expect(bunny.obterVideo).not.toHaveBeenCalled()
    expect(dados.videos_aluno).toHaveLength(1) // a varredura fica só nas chamadas autenticadas
  })
})

describe('segredoConfere (comparação do ?k= do webhook)', () => {
  it('só confere quando os dois existem e são iguais', async () => {
    expect(await segredoConfere('abc123', 'abc123')).toBe(true)
    expect(await segredoConfere('abc124', 'abc123')).toBe(false)
    expect(await segredoConfere('abc12', 'abc123')).toBe(false)
    expect(await segredoConfere('abc1234', 'abc123')).toBe(false)
  })

  it('sem segredo configurado ou sem ?k=, nunca confere (nem vazio com vazio)', async () => {
    expect(await segredoConfere(null, 'abc123')).toBe(false)
    expect(await segredoConfere('abc123', undefined)).toBe(false)
    expect(await segredoConfere('', '')).toBe(false)
    expect(await segredoConfere(null, undefined)).toBe(false)
  })
})

describe('processarWebhook (só trabalha com o segredo certo)', () => {
  const aviso = { VideoLibraryId: 821403, VideoGuid: ID, Status: 4 }

  function montar(k: string | null, esperado: string | undefined) {
    const { admin, dados } = criarAdminFalso({
      videos_aluno: [{ id: 'v1', bunny_video_id: ID, pronto: false, criado_em: '2026-12-08T11:50:00.000Z' }],
    })
    const criarAdmin = vi.fn(() => admin)
    const bunny = bunnyFalso()
    const abrir = vi.fn(() => bunny)
    const lerCorpo = vi.fn(async () => aviso)
    const rodar = () => processarWebhook({ k, esperado, lerCorpo, criarAdmin, abrir })
    return { rodar, criarAdmin, abrir, lerCorpo, bunny, dados }
  }

  it.each([
    ['sem ?k=', null, 'segredo'],
    ['?k= errado', 'outro', 'segredo'],
    ['sem secret configurado', 'segredo', undefined],
  ])('%s: não lê o corpo, não abre banco nem Bunny', async (_nome, k, esperado) => {
    const m = montar(k, esperado)
    await m.rodar()
    expect(m.lerCorpo).not.toHaveBeenCalled()
    expect(m.criarAdmin).not.toHaveBeenCalled()
    expect(m.abrir).not.toHaveBeenCalled()
    expect(m.bunny.obterVideo).not.toHaveBeenCalled()
    expect(m.dados.videos_aluno[0].pronto).toBe(false)
  })

  it('com o segredo certo, processa o aviso (consultando o Bunny)', async () => {
    const m = montar('segredo', 'segredo')
    await m.rodar()
    expect(m.bunny.obterVideo).toHaveBeenCalledWith(ID)
    expect(m.dados.videos_aluno[0].pronto).toBe(true)
  })
})

describe('apagarTudoDoAluno (retirar a autorização de imagem)', () => {
  const dadosBase = () => ({
    videos_aluno: [
      { id: 'v1', aluno_id: 'u1', bunny_video_id: 'bv1' },
      { id: 'v2', aluno_id: 'u2', bunny_video_id: 'bv2' },
    ],
    respostas_professor: [
      { id: 'r1', aluno_id: 'u1', video_aluno_id: 'v1', bunny_video_id: 'br1' }, // ligada ao vídeo dele
      { id: 'r2', aluno_id: 'u1', video_aluno_id: null, bunny_video_id: 'br2' }, // avulsa: não usa a imagem dele
      { id: 'r3', aluno_id: 'u2', video_aluno_id: 'v2', bunny_video_id: 'br3' }, // de outro aluno
    ],
  })

  it('apaga (Bunny e banco) os vídeos dele e as respostas LIGADAS; avulsas e de outros ficam', async () => {
    const { admin, dados } = criarAdminFalso(dadosBase())
    const bunny = bunnyFalso()
    expect(await apagarTudoDoAluno(admin, bunny, 'u1')).toBe(true)
    expect(dados.videos_aluno.map((l) => l.id)).toEqual(['v2'])
    expect(dados.respostas_professor.map((l) => l.id)).toEqual(['r2', 'r3'])
    expect((bunny.apagarVideo.mock.calls as unknown as string[][]).map((c) => c[0]).sort()).toEqual(['br1', 'bv1'])
  })

  it('as respostas ligadas saem ANTES dos vídeos (senão o vínculo some e elas virariam avulsas)', async () => {
    const { admin, registro } = criarAdminFalso(dadosBase())
    await apagarTudoDoAluno(admin, bunnyFalso(), 'u1')
    expect(registro).toEqual(['delete respostas_professor', 'delete videos_aluno'])
  })

  it('se algo falhar ao apagar, devolve false', async () => {
    const { admin } = criarAdminFalso(dadosBase(), true)
    expect(await apagarTudoDoAluno(admin, bunnyFalso(), 'u1')).toBe(false)
  })
})

describe('conferirDestinoResposta (para quem o professor pode responder)', () => {
  const base = () => ({
    perfis: [
      { id: 'u1', papel: 'aluno', ativo: true },
      { id: 'u2', papel: 'aluno', ativo: false },
      { id: 'p1', papel: 'professor', ativo: true },
    ],
    videos_aluno: [{ id: 'v1', aluno_id: 'u1' }, { id: 'v9', aluno_id: 'u2' }],
  })

  it('aluno ativo, avulsa ou com vídeo dele: ok', async () => {
    const { admin } = criarAdminFalso(base())
    expect(await conferirDestinoResposta(admin, 'u1', null)).toBe('ok')
    expect(await conferirDestinoResposta(admin, 'u1', 'v1')).toBe('ok')
  })

  it('aluno desativado, professor ou perfil inexistente: recusa o aluno', async () => {
    const { admin } = criarAdminFalso(base())
    for (const id of ['u2', 'p1', 'nao-existe']) expect(await conferirDestinoResposta(admin, id, null)).toBe('aluno')
  })

  it('vídeo de outro aluno ou inexistente: recusa o vídeo', async () => {
    const { admin } = criarAdminFalso(base())
    expect(await conferirDestinoResposta(admin, 'u1', 'v9')).toBe('video')
    expect(await conferirDestinoResposta(admin, 'u1', 'sumiu')).toBe('video')
  })
})
