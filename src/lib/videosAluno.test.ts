import { describe, expect, it, vi } from 'vitest'
import { criarClienteFalso } from '../test/clienteFalso'
import type { EnvioTus } from './videos'
import {
  apagarVideoAluno,
  atualizarStatusAluno,
  autorizarImagem,
  criarUploadAluno,
  enviarVideoAluno,
  LIMITE_BYTES_ALUNO,
  LIMITE_SEGUNDOS_ALUNO,
  LIMITE_SEMANAL,
  linkAssistirAluno,
  revogarImagem,
  listarVideosAluno,
  lerAutorizacaoImagem,
  restantesNaSemana,
  validarDuracaoAluno,
  validarVideoAluno,
  VERSAO_IMAGEM,
  type VideoAluno,
} from './videosAluno'

const v = (id: string, criado_em: string): VideoAluno => ({
  id, observacao: '', pronto: true, duracao_segundos: 30, criado_em,
})

describe('restantesNaSemana (semana de segunda a domingo, horário de São Paulo)', () => {
  // Quarta-feira 09/12/2026, 12:00 em São Paulo.
  const agora = new Date('2026-12-09T15:00:00Z')

  it('sem vídeos, restam 6', () => {
    expect(LIMITE_SEMANAL).toBe(6)
    expect(restantesNaSemana([], agora)).toBe(6)
  })

  it('domingo 23:59:59 da semana anterior não conta; segunda 00:00 conta', () => {
    const lista = [v('a', '2026-12-07T02:59:59Z'), v('b', '2026-12-07T03:00:00Z')]
    expect(restantesNaSemana(lista, agora)).toBe(5)
  })

  it('domingo 23:59:59 conta; segunda seguinte 00:00 não conta', () => {
    const lista = [v('a', '2026-12-14T02:59:59Z'), v('b', '2026-12-14T03:00:00Z')]
    expect(restantesNaSemana(lista, agora)).toBe(5)
  })

  it('no domingo à noite ainda vale a mesma semana', () => {
    const domingo = new Date('2026-12-14T02:00:00Z') // domingo 23:00 em São Paulo
    expect(restantesNaSemana([v('a', '2026-12-07T03:00:00Z')], domingo)).toBe(5)
    // E na segunda 00:00 a conta zera.
    expect(restantesNaSemana([v('a', '2026-12-07T03:00:00Z')], new Date('2026-12-14T03:00:00Z'))).toBe(6)
  })

  it('nunca fica abaixo de zero', () => {
    const lista = Array.from({ length: 8 }, (_, i) => v(`x${i}`, '2026-12-08T12:00:00Z'))
    expect(restantesNaSemana(lista, agora)).toBe(0)
  })
})

describe('validarVideoAluno', () => {
  const arquivo = (tipo: string, tamanho: number) => {
    const f = new File(['x'], 'v', { type: tipo })
    Object.defineProperty(f, 'size', { value: tamanho })
    return f
  }

  it('aceita vídeo de até 200 MB', () => {
    expect(LIMITE_BYTES_ALUNO).toBe(200 * 1024 ** 2)
    expect(validarVideoAluno(arquivo('video/mp4', LIMITE_BYTES_ALUNO))).toBeNull()
  })

  it('recusa o que não é vídeo', () => {
    expect(validarVideoAluno(arquivo('image/png', 10))).toBe('Escolha um arquivo de vídeo.')
  })

  it('recusa mais de 200 MB', () => {
    expect(validarVideoAluno(arquivo('video/mp4', LIMITE_BYTES_ALUNO + 1))).toBe(
      'O vídeo passa de 200 MB. Grave um vídeo mais curto ou em qualidade menor.',
    )
  })
})

describe('validarDuracaoAluno', () => {
  it('até 60 s passa; acima, recusa', () => {
    expect(LIMITE_SEGUNDOS_ALUNO).toBe(60)
    expect(validarDuracaoAluno(60)).toBeNull()
    expect(validarDuracaoAluno(60.5)).toBe('O vídeo passa de 1 minuto. Envie um vídeo mais curto.')
  })

  it('sem conseguir ler a duração, deixa enviar (o servidor confere)', () => {
    expect(validarDuracaoAluno(null)).toBeNull()
    expect(validarDuracaoAluno(Number.NaN)).toBeNull()
  })
})

describe('listarVideosAluno', () => {
  it('devolve só os vídeos do aluno pedido', async () => {
    const mine = { ...v('1', '2026-12-08T12:00:00Z'), aluno_id: 'u1' }
    const outro = { ...v('2', '2026-12-08T13:00:00Z'), aluno_id: 'u2' }
    const { cliente } = criarClienteFalso({ videosAluno: [mine, outro] })
    expect(await listarVideosAluno(cliente, 'u1')).toEqual({ ok: true, dados: [mine] })
  })

  it('erro vira mensagem padrão', async () => {
    const { cliente } = criarClienteFalso({ falhaVideosAluno: true })
    expect(await listarVideosAluno(cliente, 'u1')).toEqual({ ok: false, erro: 'Algo deu errado. Tente de novo.' })
  })
})

describe('autorização de imagem', () => {
  it('chama o banco com a versão atual', async () => {
    expect(VERSAO_IMAGEM).toBe('2026-12-08')
    const { cliente, falso } = criarClienteFalso()
    expect(await autorizarImagem(cliente)).toEqual({ ok: true, dados: null })
    expect(falso.rpc).toHaveBeenCalledWith('autorizar_imagem', { versao: '2026-12-08' })
  })

  it('erro do banco vira mensagem', async () => {
    const { cliente, falso } = criarClienteFalso()
    falso.rpc.mockResolvedValue({ error: { message: 'x' } })
    expect(await autorizarImagem(cliente)).toEqual({
      ok: false,
      erro: 'Não foi possível registrar a autorização. Tente de novo.',
    })
  })

  it('lê se o aluno já autorizou a versão atual', async () => {
    const com = criarClienteFalso({ perfil: { imagem_versao: '2026-12-08' } as never })
    expect(await lerAutorizacaoImagem(com.cliente, 'u1')).toEqual({ ok: true, dados: true })
    const velha = criarClienteFalso({ perfil: { imagem_versao: '2026-01-01' } as never })
    expect(await lerAutorizacaoImagem(velha.cliente, 'u1')).toEqual({ ok: true, dados: false })
    const nunca = criarClienteFalso({ perfil: { imagem_versao: null } as never })
    expect(await lerAutorizacaoImagem(nunca.cliente, 'u1')).toEqual({ ok: true, dados: false })
  })
})

describe('chamadas à função videos', () => {
  it('usam as ações do aluno', async () => {
    const { cliente, falso } = criarClienteFalso()
    falso.functions.invoke.mockResolvedValue({ data: { url: 'https://x' }, error: null })
    await criarUploadAluno(cliente, 'agachamento')
    await atualizarStatusAluno(cliente, 'v1')
    await apagarVideoAluno(cliente, 'v1')
    await linkAssistirAluno(cliente, 'v1')
    await revogarImagem(cliente)
    expect(falso.functions.invoke.mock.calls.map((c) => c[1].body)).toEqual([
      { acao: 'aluno_criar_upload', observacao: 'agachamento' },
      { acao: 'aluno_atualizar_status', id: 'v1' },
      { acao: 'aluno_apagar', id: 'v1' },
      { acao: 'assistir_aluno', id: 'v1' },
      { acao: 'aluno_revogar_imagem' },
    ])
  })

  it('devolve a mensagem de erro da função (ex.: limite semanal)', async () => {
    const { cliente, falso } = criarClienteFalso()
    falso.functions.invoke.mockResolvedValue({
      data: null,
      error: { context: { json: async () => ({ erro: 'Você já enviou 6 vídeos esta semana.' }) } },
    })
    expect(await criarUploadAluno(cliente, '')).toEqual({
      ok: false, erro: 'Você já enviou 6 vídeos esta semana.',
    })
  })
})

describe('enviarVideoAluno', () => {
  it('envia ao Bunny com a assinatura e o título sem dados pessoais', async () => {
    const envio = vi.fn<EnvioTus>().mockImplementation(async ({ aoProgresso }) => aoProgresso(1, 2))
    const progresso = vi.fn()
    const arquivo = new File(['x'], 'meu-nome-joao.mp4', { type: 'video/mp4' })
    const r = await enviarVideoAluno(
      arquivo,
      { id: 'v1', bunny_video_id: 'b1', library_id: '821403', expira_em: 1, assinatura: 's', titulo: 'aluno-a1b2c3d4-2026-12-07' },
      progresso,
      envio,
    )
    expect(r.ok).toBe(true)
    expect(progresso).toHaveBeenCalledWith(50)
    const chamada = envio.mock.calls[0][0]
    expect(chamada.headers.LibraryId).toBe('821403')
    expect(chamada.metadata.title).toBe('aluno-a1b2c3d4-2026-12-07')
  })
})
