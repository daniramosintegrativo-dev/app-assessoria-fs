import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import {
  assinaturaUpload,
  avaliarStatus,
  BIBLIOTECAS,
  ehBiblioteca,
  corteVarredura,
  lerAvisoBunny,
  lerParaAssistir,
  LIMITE_ALUNO,
  LIMITE_BYTES,
  LIMITE_SEMANAL,
  lerPedido,
  ACOES,
  ACOES_ALUNO,
  ACOES_PROFESSOR,
  podeExecutar,
  PRAZO_LINK,
  PRAZO_UPLOAD,
  PRAZO_UPLOAD_ALUNO,
  sha256Hex,
  statusPronto,
  tituloAluno,
  tituloResposta,
  urlAssistir,
} from './videos.ts'

const ID = '10000000-0000-4000-8000-000000000001'

describe('sha256Hex', () => {
  it('bate com o valor conhecido de "abc"', async () => {
    expect(await sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    )
  })
})

describe('assinaturaUpload', () => {
  it('é o SHA256 de biblioteca + chave + expiração + id do vídeo', async () => {
    // Valor calculado à parte: sha256("821401" + "chave" + "1700000000" + ID).
    expect(await assinaturaUpload('821401', 'chave', 1700000000, ID)).toBe(
      await sha256Hex(`821401chave1700000000${ID}`),
    )
    expect(await assinaturaUpload('821401', 'chave', 1700000000, ID)).toMatch(/^[0-9a-f]{64}$/)
  })
})

describe('urlAssistir', () => {
  it('monta o endereço do player com token e expiração', async () => {
    const url = await urlAssistir('821401', ID, 'segredo', 1700007200)
    const token = await sha256Hex(`segredo${ID}1700007200`)
    expect(url).toBe(
      `https://iframe.mediadelivery.net/embed/821401/${ID}?token=${token}&expires=1700007200`,
    )
  })
})

describe('statusPronto', () => {
  it('só o status 4 (finalizado) é pronto', () => {
    expect(statusPronto(4)).toBe(true)
    for (const s of [0, 1, 2, 3, 5, 6, 7, 8, undefined, '4']) expect(statusPronto(s)).toBe(false)
  })
})

describe('BIBLIOTECAS', () => {
  it('aulas usa a biblioteca 821401 e os segredos de AULAS', () => {
    expect(BIBLIOTECAS.aulas).toEqual({
      id: '821401',
      segredoChave: 'BUNNY_AULAS_API_KEY',
      segredoToken: 'BUNNY_AULAS_TOKEN_KEY',
    })
  })

  it('feedback usa a biblioteca 821403 e os segredos de FEEDBACK', () => {
    expect(BIBLIOTECAS.feedback).toEqual({
      id: '821403',
      segredoChave: 'BUNNY_FEEDBACK_API_KEY',
      segredoToken: 'BUNNY_FEEDBACK_TOKEN_KEY',
    })
  })
})

describe('lerPedido', () => {
  it('criar_upload normaliza título, descrição e prateleira', () => {
    expect(
      lerPedido({ acao: 'criar_upload', titulo: '  Agachamento ', descricao: 'bom', prateleira: 'treino' }),
    ).toEqual({
      ok: true,
      pedido: { acao: 'criar_upload', titulo: 'Agachamento', descricao: 'bom', prateleira: 'treino' },
    })
  })

  it('descrição é opcional', () => {
    const r = lerPedido({ acao: 'criar_upload', titulo: 'A', prateleira: 'consciencia' })
    expect(r).toEqual({
      ok: true,
      pedido: { acao: 'criar_upload', titulo: 'A', descricao: '', prateleira: 'consciencia' },
    })
  })

  it('recusa título vazio, longo demais ou que não é texto', () => {
    for (const titulo of ['', '   ', 'x'.repeat(121), 5, null]) {
      expect(lerPedido({ acao: 'criar_upload', titulo, prateleira: 'treino' }).ok).toBe(false)
    }
    expect(lerPedido({ acao: 'criar_upload', titulo: 'x'.repeat(120), prateleira: 'treino' }).ok).toBe(true)
  })

  it('recusa descrição longa demais e prateleira inválida', () => {
    const base = { acao: 'criar_upload', titulo: 'A', prateleira: 'treino' }
    expect(lerPedido({ ...base, descricao: 'x'.repeat(2001) }).ok).toBe(false)
    expect(lerPedido({ ...base, descricao: 'x'.repeat(2000) }).ok).toBe(true)
    expect(lerPedido({ ...base, descricao: 3 }).ok).toBe(false)
    expect(lerPedido({ ...base, prateleira: 'nivel1' }).ok).toBe(false)
  })

  it('atualizar_status, apagar e assistir exigem UUID', () => {
    for (const acao of ['atualizar_status', 'apagar', 'assistir']) {
      expect(lerPedido({ acao, id: ID })).toEqual({ ok: true, pedido: { acao, id: ID } })
      expect(lerPedido({ acao, id: 'abc' }).ok).toBe(false)
      expect(lerPedido({ acao }).ok).toBe(false)
    }
  })

  it('aluno_criar_upload normaliza a observação (opcional, até 500)', () => {
    expect(lerPedido({ acao: 'aluno_criar_upload', observacao: '  agachamento, 3ª série ' })).toEqual({
      ok: true,
      pedido: { acao: 'aluno_criar_upload', observacao: 'agachamento, 3ª série' },
    })
    expect(lerPedido({ acao: 'aluno_criar_upload' })).toEqual({
      ok: true,
      pedido: { acao: 'aluno_criar_upload', observacao: '' },
    })
    expect(lerPedido({ acao: 'aluno_criar_upload', observacao: 'x'.repeat(500) }).ok).toBe(true)
    for (const observacao of ['x'.repeat(501), 5, null]) {
      expect(lerPedido({ acao: 'aluno_criar_upload', observacao }).ok).toBe(false)
    }
  })

  it('ações do aluno que partem de um vídeo exigem UUID', () => {
    for (const acao of ['aluno_atualizar_status', 'aluno_apagar', 'assistir_aluno']) {
      expect(lerPedido({ acao, id: ID })).toEqual({ ok: true, pedido: { acao, id: ID } })
      expect(lerPedido({ acao, id: 'abc' }).ok).toBe(false)
    }
  })

  it('aluno_revogar_imagem não precisa de dados', () => {
    expect(lerPedido({ acao: 'aluno_revogar_imagem' })).toEqual({ ok: true, pedido: { acao: 'aluno_revogar_imagem' } })
  })

  it('professor_responder_upload: aluno, vídeo opcional e comentário até 1000', () => {
    const ALUNO = '20000000-0000-4000-8000-000000000002'
    expect(lerPedido({ acao: 'professor_responder_upload', aluno_id: ALUNO, video_aluno_id: ID, comentario: '  bom! ' })).toEqual({
      ok: true,
      pedido: { acao: 'professor_responder_upload', aluno_id: ALUNO, video_aluno_id: ID, comentario: 'bom!' },
    })
    // Avulsa: sem vídeo (ausente ou nulo) e sem comentário.
    for (const extra of [{}, { video_aluno_id: null }]) {
      expect(lerPedido({ acao: 'professor_responder_upload', aluno_id: ALUNO, ...extra })).toEqual({
        ok: true,
        pedido: { acao: 'professor_responder_upload', aluno_id: ALUNO, video_aluno_id: null, comentario: '' },
      })
    }
    expect(lerPedido({ acao: 'professor_responder_upload', aluno_id: ALUNO, comentario: 'x'.repeat(1000) }).ok).toBe(true)
    for (const ruim of [
      { aluno_id: 'abc' },
      {},
      { aluno_id: ALUNO, video_aluno_id: 'abc' },
      { aluno_id: ALUNO, comentario: 'x'.repeat(1001) },
      { aluno_id: ALUNO, comentario: 5 },
    ]) {
      expect(lerPedido({ acao: 'professor_responder_upload', ...ruim }).ok).toBe(false)
    }
  })

  it('ações de resposta que partem de uma resposta exigem UUID', () => {
    for (const acao of ['professor_resposta_status', 'professor_apagar_resposta', 'assistir_resposta']) {
      expect(lerPedido({ acao, id: ID })).toEqual({ ok: true, pedido: { acao, id: ID } })
      expect(lerPedido({ acao, id: 'abc' }).ok).toBe(false)
    }
  })

  it('recusa corpo que não é objeto e ação desconhecida', () => {
    for (const corpo of [null, 'x', 3, [], { acao: 'hackear' }, {}]) {
      expect(lerPedido(corpo).ok).toBe(false)
    }
  })
})

describe('tituloAluno', () => {
  it('usa só o começo do id e a data, sem nome nem e-mail', () => {
    expect(tituloAluno('a1b2c3d4-0000-4000-8000-000000000001', new Date('2026-12-07T15:00:00Z'))).toBe(
      'aluno-a1b2c3d4-2026-12-07',
    )
  })

  it('a data é a de São Paulo (madrugada UTC ainda é o dia anterior)', () => {
    expect(tituloAluno('a1b2c3d4-0000-4000-8000-000000000001', new Date('2026-12-08T01:00:00Z'))).toBe(
      'aluno-a1b2c3d4-2026-12-07',
    )
  })
})

describe('prazos e limites', () => {
  it('a assinatura de upload do aluno vale 1 h; a do professor, 3 h', () => {
    expect(PRAZO_UPLOAD_ALUNO).toBe(3600)
    expect(PRAZO_UPLOAD).toBe(3 * 3600)
  })

  it('aluno: 6 por semana, 65 s e 200 MB', () => {
    expect(LIMITE_SEMANAL).toBe(6)
    expect(LIMITE_ALUNO).toEqual({ maxBytes: 200 * 1024 ** 2, maxSegundos: 65 })
  })

  it('upload vale 3 h, link 2 h e o arquivo vai até 4 GB', () => {
    expect(PRAZO_UPLOAD).toBe(3 * 3600)
    expect(PRAZO_LINK).toBe(2 * 3600)
    expect(LIMITE_BYTES).toBe(4 * 1024 ** 3)
  })
})

describe('ehBiblioteca', () => {
  it('só aceita chaves próprias de BIBLIOTECAS', () => {
    expect(ehBiblioteca('aulas')).toBe(true)
    expect(ehBiblioteca('feedback')).toBe(true)
    for (const x of ['constructor', '__proto__', 'toString', 5, null]) {
      expect(ehBiblioteca(x)).toBe(false)
    }
  })
})

describe('avaliarStatus', () => {
  it('finalizado vira pronto, com a duração arredondada', () => {
    expect(avaliarStatus({ status: 4, length: 900.4, storageSize: 1000 })).toEqual({
      apagar: false, pronto: true, duracao: 900,
    })
  })

  it('em processamento não é pronto e duração inválida vira null', () => {
    expect(avaliarStatus({ status: 3, length: -1, storageSize: 10 })).toEqual({
      apagar: false, pronto: false, duracao: null,
    })
  })

  it('arquivo acima de 4 GB manda apagar', () => {
    expect(avaliarStatus({ status: 2, length: 0, storageSize: LIMITE_BYTES + 1 })).toEqual({
      apagar: true, motivo: 'grande_demais',
    })
    expect(avaliarStatus({ status: 2, length: 0, storageSize: LIMITE_BYTES }).apagar).toBe(false)
  })

  it('falha no Bunny (status 5 ou 6) manda apagar', () => {
    for (const status of [5, 6]) {
      expect(avaliarStatus({ status, length: 0, storageSize: 0 })).toEqual({ apagar: true, motivo: 'falha' })
    }
  })
})

describe('avaliarStatus com os limites do aluno', () => {
  const info = { status: 4, length: 30, storageSize: 1000 }

  it('vídeo curto e leve fica', () => {
    expect(avaliarStatus(info, LIMITE_ALUNO)).toEqual({ apagar: false, pronto: true, duracao: 30 })
  })

  it('mais de 65 s manda apagar; 65 s ainda passa', () => {
    expect(avaliarStatus({ ...info, length: 65.4 }, LIMITE_ALUNO).apagar).toBe(false)
    expect(avaliarStatus({ ...info, length: 66 }, LIMITE_ALUNO)).toEqual({ apagar: true, motivo: 'longo_demais' })
  })

  it('mais de 200 MB manda apagar', () => {
    expect(avaliarStatus({ ...info, storageSize: LIMITE_ALUNO.maxBytes }, LIMITE_ALUNO).apagar).toBe(false)
    expect(avaliarStatus({ ...info, storageSize: LIMITE_ALUNO.maxBytes + 1 }, LIMITE_ALUNO)).toEqual({
      apagar: true, motivo: 'grande_demais',
    })
  })

  it('falha manda apagar', () => {
    expect(avaliarStatus({ ...info, status: 5 }, LIMITE_ALUNO)).toEqual({ apagar: true, motivo: 'falha' })
  })

  it('sem limites (professor) a duração não apaga', () => {
    expect(avaliarStatus({ ...info, length: 5000 }).apagar).toBe(false)
  })
})

describe('lerAvisoBunny (o corpo do webhook é só um aviso)', () => {
  const aviso = { VideoLibraryId: 821403, VideoGuid: ID, Status: 3 }

  it('aceita o formato do Bunny e acha a biblioteca pelo ID', () => {
    expect(lerAvisoBunny(aviso)).toEqual({ biblioteca: 'feedback', guid: ID })
    expect(lerAvisoBunny({ ...aviso, VideoLibraryId: '821401' })).toEqual({ biblioteca: 'aulas', guid: ID })
  })

  it('recusa corpo malformado, biblioteca desconhecida e guid que não é UUID', () => {
    for (const corpo of [null, 'x', 3, [], {}, { ...aviso, VideoLibraryId: 999 }, { ...aviso, VideoGuid: 'abc' },
      { ...aviso, VideoGuid: 5 }, { ...aviso, Status: 'x' }, { VideoLibraryId: 821403, VideoGuid: ID }]) {
      expect(lerAvisoBunny(corpo)).toBeNull()
    }
  })
})

describe('tituloResposta', () => {
  it('é resposta-<8 do id>-<data de São Paulo>, sem dados pessoais', () => {
    expect(tituloResposta('a1b2c3d4-0000-4000-8000-000000000001', new Date('2026-12-10T15:00:00Z'))).toBe(
      'resposta-a1b2c3d4-2026-12-10',
    )
    expect(tituloResposta('a1b2c3d4-0000-4000-8000-000000000001', new Date('2026-12-11T01:00:00Z'))).toBe(
      'resposta-a1b2c3d4-2026-12-10',
    )
  })
})

describe('corteVarredura', () => {
  it('é 2 h antes de agora, em ISO', () => {
    expect(corteVarredura(new Date('2026-12-08T12:00:00Z'))).toBe('2026-12-08T10:00:00.000Z')
  })
})

describe('lerParaAssistir (sempre pelo leitor recebido)', () => {
  function leitorFalso(linha: unknown) {
    const consultas: unknown[][] = []
    const leitor = {
      from: vi.fn((tabela: string) => ({
        select: (colunas: string) => ({
          eq: (coluna: string, valor: string) => {
            consultas.push([tabela, colunas, coluna, valor])
            return { maybeSingle: async () => ({ data: linha }) }
          },
        }),
      })),
    }
    return { leitor, consultas }
  }

  it('assistir lê videos e usa a biblioteca da linha', async () => {
    const { leitor, consultas } = leitorFalso({ bunny_video_id: ID, biblioteca: 'aulas', pronto: true })
    expect(await lerParaAssistir(leitor, 'assistir', 'v1')).toEqual({ bunny_video_id: ID, biblioteca: 'aulas', pronto: true })
    expect(consultas).toEqual([['videos', 'bunny_video_id, biblioteca, pronto', 'id', 'v1']])
  })

  it('assistir_aluno lê videos_aluno e a biblioteca é a de feedback', async () => {
    const { leitor, consultas } = leitorFalso({ bunny_video_id: ID, pronto: false })
    expect(await lerParaAssistir(leitor, 'assistir_aluno', 'v2')).toEqual({ bunny_video_id: ID, biblioteca: 'feedback', pronto: false })
    expect(consultas).toEqual([['videos_aluno', 'bunny_video_id, pronto', 'id', 'v2']])
  })

  it('assistir_resposta lê respostas_professor e a biblioteca é a de feedback', async () => {
    const { leitor, consultas } = leitorFalso({ bunny_video_id: ID, pronto: true })
    expect(await lerParaAssistir(leitor, 'assistir_resposta', 'r1')).toEqual({ bunny_video_id: ID, biblioteca: 'feedback', pronto: true })
    expect(consultas).toEqual([['respostas_professor', 'bunny_video_id, pronto', 'id', 'r1']])
  })

  it('sem linha (o RLS escondeu) ou biblioteca inválida: null', async () => {
    expect(await lerParaAssistir(leitorFalso(null).leitor, 'assistir', 'v1')).toBeNull()
    expect(await lerParaAssistir(leitorFalso({ bunny_video_id: ID, biblioteca: 'constructor', pronto: true }).leitor, 'assistir', 'v1')).toBeNull()
  })

  it('o handler passa o cliente DO USUÁRIO (nunca o admin) para assistir, assistir_aluno e assistir_resposta', () => {
    const fonte = readFileSync('supabase/functions/videos/index.ts', 'utf8')
    expect(fonte).toMatch(/lerParaAssistir\(cliente,/)
    expect(fonte).not.toMatch(/lerParaAssistir\(admin/)
  })
})

describe('podeExecutar (trava de papel de cada ação)', () => {
  it('o handler usa podeExecutar antes de qualquer ação', () => {
    const fonte = readFileSync('supabase/functions/videos/index.ts', 'utf8')
    expect(fonte).toMatch(/podeExecutar\(pedido\.acao, \{ ehProfessor, alunoAtivo \}\)/)
  })

  const professor = { ehProfessor: true, alunoAtivo: false }
  const aluno = { ehProfessor: false, alunoAtivo: true }
  const alunoInativo = { ehProfessor: false, alunoAtivo: false } // sem aceite, troca pendente etc.

  it('as listas cobrem todas as ações que lerPedido aceita, sem repetir', () => {
    const corpos = [
      { acao: 'criar_upload', titulo: 't', prateleira: 'treino' },
      { acao: 'aluno_criar_upload' },
      { acao: 'aluno_revogar_imagem' },
      { acao: 'professor_responder_upload', aluno_id: ID },
      ...['atualizar_status', 'apagar', 'assistir', 'aluno_atualizar_status', 'aluno_apagar', 'assistir_aluno',
        'professor_resposta_status', 'professor_apagar_resposta', 'assistir_resposta'].map((acao) => ({ acao, id: ID })),
    ]
    for (const c of corpos) expect(ACOES).toContain(c.acao)
    expect(new Set(ACOES).size).toBe(ACOES.length)
    expect(corpos).toHaveLength(ACOES.length)
  })

  it('ações do professor: só professor', () => {
    expect(ACOES_PROFESSOR).toEqual(expect.arrayContaining([
      'criar_upload', 'atualizar_status', 'apagar',
      'professor_responder_upload', 'professor_resposta_status', 'professor_apagar_resposta',
    ]))
    for (const acao of ACOES_PROFESSOR) {
      expect(podeExecutar(acao, professor), acao).toBe(true)
      expect(podeExecutar(acao, aluno), acao).toBe(false)
      expect(podeExecutar(acao, alunoInativo), acao).toBe(false)
    }
  })

  it('ações do aluno: só aluno ativo (o professor não)', () => {
    expect(ACOES_ALUNO).toEqual(['aluno_criar_upload', 'aluno_atualizar_status', 'aluno_apagar', 'aluno_revogar_imagem'])
    for (const acao of ACOES_ALUNO) {
      expect(podeExecutar(acao, aluno), acao).toBe(true)
      expect(podeExecutar(acao, alunoInativo), acao).toBe(false)
      expect(podeExecutar(acao, professor), acao).toBe(false)
    }
  })

  it('assistir, assistir_aluno e assistir_resposta: liberadas (o RLS decide o que cada um vê)', () => {
    for (const acao of ['assistir', 'assistir_aluno', 'assistir_resposta'] as const) {
      for (const quem of [professor, aluno, alunoInativo]) expect(podeExecutar(acao, quem), acao).toBe(true)
    }
  })

  it('toda ação listada cai em exatamente um grupo', () => {
    const assistir = ['assistir', 'assistir_aluno', 'assistir_resposta']
    for (const acao of ACOES) {
      const grupos = ([ACOES_PROFESSOR, ACOES_ALUNO, assistir] as readonly (readonly string[])[]).filter((g) => g.includes(acao))
      expect(grupos, acao).toHaveLength(1)
    }
  })
})
