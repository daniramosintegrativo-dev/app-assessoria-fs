import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import type { VideoAluno } from '../lib/videosAluno'
import { criarClienteFalso } from '../test/clienteFalso'
import VideosDoAluno from './VideosDoAluno'

const antigo: VideoAluno = {
  id: 'v1', aluno_id: 'u1', observacao: 'agachamento', pronto: true, duracao_segundos: 40,
  criado_em: '2026-12-01T12:00:00Z',
}
const novo: VideoAluno = { ...antigo, id: 'v2', observacao: 'supino', criado_em: '2026-12-08T12:00:00Z' }
const outro: VideoAluno = { ...antigo, id: 'v3', aluno_id: 'u2', observacao: 'de outro aluno' }

function abrir(videosAluno: VideoAluno[], falhaVideosAluno = false) {
  const { cliente, falso } = criarClienteFalso({ videosAluno, falhaVideosAluno })
  falso.functions.invoke.mockResolvedValue({
    data: { url: 'https://iframe.mediadelivery.net/embed/821403/b?token=t&expires=9' },
    error: null,
  })
  render(<VideosDoAluno cliente={cliente} alunoId="u1" />)
  return falso
}

describe('VideosDoAluno (professor)', () => {
  it('lista os vídeos do aluno, mais recentes primeiro, sem os de outros', async () => {
    abrir([antigo, novo, outro])
    expect(await screen.findByRole('heading', { name: 'Vídeos do aluno' })).toBeInTheDocument()
    const itens = screen.getAllByRole('listitem')
    expect(itens).toHaveLength(2)
    expect(within(itens[0]).getByText('supino')).toBeInTheDocument()
    expect(within(itens[1]).getByText('agachamento')).toBeInTheDocument()
    expect(screen.queryByText('de outro aluno')).not.toBeInTheDocument()
  })

  it('Assistir abre o player pelo vídeo do aluno', async () => {
    const falso = abrir([novo])
    await userEvent.click(await screen.findByRole('button', { name: 'Assistir' }))
    expect(falso.functions.invoke).toHaveBeenCalledWith('videos', { body: { acao: 'assistir_aluno', id: 'v2' } })
    expect(await screen.findByTitle('Player de vídeo')).toBeInTheDocument()
  })

  it('não oferece apagar nem enviar', async () => {
    abrir([novo])
    await screen.findByText('supino')
    expect(screen.queryByRole('button', { name: /Apagar/ })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Arquivo de vídeo')).not.toBeInTheDocument()
  })

  it('o que ainda processa aparece sem o botão Assistir', async () => {
    abrir([{ ...novo, pronto: false }])
    expect(await screen.findByText('Processando')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Assistir' })).not.toBeInTheDocument()
  })

  it('sem vídeos, avisa', async () => {
    abrir([])
    expect(await screen.findByText('Este aluno ainda não enviou vídeos.')).toBeInTheDocument()
  })

  it('erro ao ler mostra aviso', async () => {
    abrir([], true)
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível carregar os vídeos do aluno.')
  })
})
