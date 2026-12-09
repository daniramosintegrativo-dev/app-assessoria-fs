import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import type { RespostaProfessor } from '../lib/respostasProfessor'
import type { VideoAluno } from '../lib/videosAluno'
import { criarClienteFalso } from '../test/clienteFalso'
import RespostasDoProfessor from './RespostasDoProfessor'

const meuVideo: VideoAluno = {
  id: 'v1', aluno_id: 'u1', observacao: 'agachamento', pronto: true, duracao_segundos: 40,
  criado_em: '2026-12-03T15:00:00Z',
}
const ligada: RespostaProfessor = {
  id: 'r1', aluno_id: 'u1', video_aluno_id: 'v1', comentario: 'desça mais', pronto: true,
  duracao_segundos: 20, criado_em: '2026-12-09T12:00:00Z',
}
const avulsa: RespostaProfessor = {
  ...ligada, id: 'r2', video_aluno_id: null, comentario: 'dica da semana', criado_em: '2026-12-05T12:00:00Z',
}
const deOutro: RespostaProfessor = { ...ligada, id: 'r3', aluno_id: 'u2', comentario: 'de outro aluno' }

function abrir(respostas: RespostaProfessor[], { videos = [meuVideo], falha = false } = {}) {
  const { cliente, falso } = criarClienteFalso({ respostas, videosAluno: videos, falhaRespostas: falha })
  falso.functions.invoke.mockResolvedValue({
    data: { url: 'https://iframe.mediadelivery.net/embed/821403/b?token=t&expires=9' },
    error: null,
  })
  render(<RespostasDoProfessor cliente={cliente} alunoId="u1" />)
  return falso
}

describe('RespostasDoProfessor (aluno)', () => {
  it('lista só as respostas dele, mais recentes primeiro, com data e comentário', async () => {
    abrir([avulsa, ligada, deOutro])
    expect(await screen.findByRole('heading', { name: 'Respostas do professor' })).toBeInTheDocument()
    const itens = await screen.findAllByRole('listitem')
    expect(itens).toHaveLength(2)
    expect(within(itens[0]).getByText('09/12/2026')).toBeInTheDocument()
    expect(within(itens[0]).getByText('desça mais')).toBeInTheDocument()
    expect(within(itens[1]).getByText('dica da semana')).toBeInTheDocument()
    expect(screen.queryByText('de outro aluno')).not.toBeInTheDocument()
  })

  it('diz a qual vídeo responde (ligada) ou que é avulsa', async () => {
    abrir([avulsa, ligada])
    const itens = await screen.findAllByRole('listitem')
    expect(within(itens[0]).getByText('Resposta ao seu vídeo de 03/12')).toBeInTheDocument()
    expect(within(itens[1]).getByText('Vídeo do professor para você')).toBeInTheDocument()
  })

  it('Assistir abre o player pela resposta', async () => {
    const falso = abrir([ligada])
    await userEvent.click(await screen.findByRole('button', { name: 'Assistir' }))
    expect(falso.functions.invoke).toHaveBeenCalledWith('videos', { body: { acao: 'assistir_resposta', id: 'r1' } })
    expect(await screen.findByTitle('Player de vídeo')).toBeInTheDocument()
  })

  it('o que ainda processa aparece sem o botão Assistir', async () => {
    abrir([{ ...ligada, pronto: false }])
    expect(await screen.findByText('Processando')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Assistir' })).not.toBeInTheDocument()
  })

  it('não oferece apagar nem enviar', async () => {
    abrir([ligada])
    await screen.findByText('desça mais')
    expect(screen.queryByRole('button', { name: /Apagar/ })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Arquivo de vídeo')).not.toBeInTheDocument()
  })

  it('sem respostas, avisa', async () => {
    abrir([])
    expect(await screen.findByText('O professor ainda não enviou vídeos para você.')).toBeInTheDocument()
  })

  it('erro ao ler mostra aviso', async () => {
    abrir([], { falha: true })
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível carregar as respostas do professor.')
  })

  it('erro ao abrir o player mostra o aviso', async () => {
    const falso = abrir([ligada])
    falso.functions.invoke.mockResolvedValue({ data: null, error: { message: 'x' } })
    await userEvent.click(await screen.findByRole('button', { name: 'Assistir' }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
  })
})
