import { describe, expect, it, vi } from 'vitest'
import { criarClienteFalso } from '../test/clienteFalso'
import type { EnvioTus } from './videos'
import {
  apagarResposta,
  atualizarStatusResposta,
  criarUploadResposta,
  enviarVideoResposta,
  LIMITE_COMENTARIO,
  linkAssistirResposta,
  listarRespostas,
  rotuloResposta,
  type RespostaProfessor,
} from './respostasProfessor'

const r = (id: string, criado_em: string, extra: Partial<RespostaProfessor> = {}): RespostaProfessor => ({
  id, aluno_id: 'u1', video_aluno_id: null, comentario: '', pronto: true, duracao_segundos: 20, criado_em, ...extra,
})

describe('listarRespostas', () => {
  it('devolve só as do aluno pedido, mais recentes primeiro', async () => {
    const velha = r('1', '2026-12-01T12:00:00Z')
    const nova = r('2', '2026-12-08T12:00:00Z')
    const outra = r('3', '2026-12-09T12:00:00Z', { aluno_id: 'u2' })
    const { cliente } = criarClienteFalso({ respostas: [velha, nova, outra] })
    expect(await listarRespostas(cliente, 'u1')).toEqual({ ok: true, dados: [nova, velha] })
  })

  it('erro vira mensagem padrão', async () => {
    const { cliente } = criarClienteFalso({ falhaRespostas: true })
    expect(await listarRespostas(cliente, 'u1')).toEqual({ ok: false, erro: 'Algo deu errado. Tente de novo.' })
  })
})

describe('rotuloResposta', () => {
  const videos = [{ id: 'v1', criado_em: '2026-12-03T15:00:00Z' }]

  it('ligada: cita o dia/mês do vídeo do aluno', () => {
    expect(rotuloResposta(r('1', '2026-12-08T12:00:00Z', { video_aluno_id: 'v1' }), videos)).toBe(
      'Resposta ao seu vídeo de 03/12',
    )
  })

  it('avulsa: vídeo do professor para o aluno', () => {
    expect(rotuloResposta(r('1', '2026-12-08T12:00:00Z'), videos)).toBe('Vídeo do professor para você')
  })

  it('ligada a um vídeo que não está na lista: ainda é resposta, sem a data', () => {
    expect(rotuloResposta(r('1', '2026-12-08T12:00:00Z', { video_aluno_id: 'sumiu' }), videos)).toBe(
      'Resposta ao seu vídeo',
    )
  })

  it('a data é a de São Paulo (madrugada UTC é o dia anterior)', () => {
    expect(rotuloResposta(r('1', '2026-12-08T12:00:00Z', { video_aluno_id: 'v1' }), [{ id: 'v1', criado_em: '2026-12-04T01:00:00Z' }])).toBe(
      'Resposta ao seu vídeo de 03/12',
    )
  })
})

describe('chamadas à função videos', () => {
  it('usam as ações de resposta do professor', async () => {
    const { cliente, falso } = criarClienteFalso()
    falso.functions.invoke.mockResolvedValue({ data: { ok: true }, error: null })
    await criarUploadResposta(cliente, { alunoId: 'u1', videoAlunoId: 'v1', comentario: 'boa' })
    await criarUploadResposta(cliente, { alunoId: 'u1', videoAlunoId: null, comentario: '' })
    await atualizarStatusResposta(cliente, 'r1')
    await apagarResposta(cliente, 'r1')
    await linkAssistirResposta(cliente, 'r1')
    const corpos = falso.functions.invoke.mock.calls.map((c) => c[1].body)
    expect(corpos).toEqual([
      { acao: 'professor_responder_upload', aluno_id: 'u1', video_aluno_id: 'v1', comentario: 'boa' },
      { acao: 'professor_responder_upload', aluno_id: 'u1', video_aluno_id: null, comentario: '' },
      { acao: 'professor_resposta_status', id: 'r1' },
      { acao: 'professor_apagar_resposta', id: 'r1' },
      { acao: 'assistir_resposta', id: 'r1' },
    ])
    expect(falso.functions.invoke.mock.calls.every((c) => c[0] === 'videos')).toBe(true)
  })

  it('erro da função vira mensagem', async () => {
    const { cliente, falso } = criarClienteFalso()
    falso.functions.invoke.mockRejectedValue(new Error('rede'))
    expect((await linkAssistirResposta(cliente, 'r1')).ok).toBe(false)
  })
})

describe('enviarVideoResposta', () => {
  it('envia por TUS com o título neutro do servidor (nunca o nome do arquivo)', async () => {
    const enviar = vi.fn(async ({ aoProgresso }: Parameters<EnvioTus>[0]) => aoProgresso(50, 100))
    const arquivo = new File(['x'], 'minha-casa-joao.mp4', { type: 'video/mp4' })
    const progresso = vi.fn()
    const aut = { id: 'r1', bunny_video_id: 'b1', library_id: '821403', expira_em: 9, assinatura: 's', titulo: 'resposta-r1r1r1r1-2026-12-10' }
    expect(await enviarVideoResposta(arquivo, aut, progresso, enviar as unknown as EnvioTus)).toEqual({ ok: true, dados: null })
    expect(enviar.mock.calls[0][0]).toMatchObject({
      headers: { AuthorizationSignature: 's', VideoId: 'b1', LibraryId: '821403' },
      metadata: { title: 'resposta-r1r1r1r1-2026-12-10' },
    })
    expect(progresso).toHaveBeenCalledWith(50)
  })

  it('o comentário vai até 1000 caracteres', () => {
    expect(LIMITE_COMENTARIO).toBe(1000)
  })
})
