import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Video } from '../lib/tipos'
import { criarClienteFalso } from '../test/clienteFalso'
import VideosAluno from './VideosAluno'

const agachamento: Video = {
  id: 'v1', titulo: 'Agachamento', descricao: 'Desça devagar', prateleira: 'treino',
  publicado: true, pronto: true, duracao_segundos: 125,
}
const respiracao: Video = {
  id: 'v2', titulo: 'Respiração', descricao: '', prateleira: 'consciencia',
  publicado: true, pronto: true, duracao_segundos: null,
}

function abrir(videos: Video[], extra: { assistir?: unknown } = {}, falhaVideos = false) {
  const { cliente, falso } = criarClienteFalso({ videos, falhaVideos })
  falso.functions.invoke.mockResolvedValue(
    extra.assistir ?? { data: { url: 'https://iframe.mediadelivery.net/embed/1/v?token=t&expires=9' }, error: null },
  )
  render(<VideosAluno cliente={cliente} />)
  return falso
}

afterEach(() => vi.restoreAllMocks())

describe('VideosAluno', () => {
  it('abre na aba Treino com título, descrição e duração', async () => {
    abrir([agachamento, respiracao])
    expect(await screen.findByRole('tab', { name: 'Treino' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', { name: 'Consciência' })).toBeInTheDocument()
    expect(screen.getByText('Agachamento')).toBeInTheDocument()
    expect(screen.getByText('Desça devagar')).toBeInTheDocument()
    expect(screen.getByText('2:05')).toBeInTheDocument()
    expect(screen.queryByText('Respiração')).not.toBeInTheDocument()
  })

  it('troca de prateleira nas abas', async () => {
    abrir([agachamento, respiracao])
    await userEvent.click(await screen.findByRole('tab', { name: 'Consciência' }))
    expect(screen.getByText('Respiração')).toBeInTheDocument()
    expect(screen.queryByText('Agachamento')).not.toBeInTheDocument()
  })

  it('não mostra vídeo oculto nem ainda em processamento', async () => {
    abrir([agachamento, { ...agachamento, id: 'v3', titulo: 'Oculto', publicado: false }, { ...agachamento, id: 'v4', titulo: 'Processando', pronto: false }])
    await screen.findByText('Agachamento')
    expect(screen.queryByText('Oculto')).not.toBeInTheDocument()
    expect(screen.queryByText('Processando')).not.toBeInTheDocument()
  })

  it('prateleira vazia mostra o aviso', async () => {
    abrir([agachamento])
    await userEvent.click(await screen.findByRole('tab', { name: 'Consciência' }))
    expect(screen.getByText('Ainda não há vídeos nesta prateleira.')).toBeInTheDocument()
  })

  it('tocar no vídeo abre o player com o link vindo da função; Fechar esconde', async () => {
    const falso = abrir([agachamento])
    const u = userEvent.setup()
    await u.click(await screen.findByRole('button', { name: /Agachamento/ }))
    expect(falso.functions.invoke).toHaveBeenCalledWith('videos', { body: { acao: 'assistir', id: 'v1' } })
    const player = await screen.findByTitle('Player de vídeo')
    expect(player).toHaveAttribute('src', 'https://iframe.mediadelivery.net/embed/1/v?token=t&expires=9')
    expect(player).toHaveAttribute('allow', 'accelerometer; gyroscope; autoplay; encrypted-media; picture-in-picture')
    expect(player).toHaveAttribute('allowfullscreen')
    await u.click(screen.getByRole('button', { name: 'Fechar' }))
    expect(screen.queryByTitle('Player de vídeo')).not.toBeInTheDocument()
  })

  it('erro ao abrir o vídeo mostra aviso e não cria player', async () => {
    abrir([agachamento], {
      assistir: { data: null, error: { context: { json: async () => ({ erro: 'Vídeo não encontrado.' }) } } },
    })
    await userEvent.click(await screen.findByRole('button', { name: /Agachamento/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Vídeo não encontrado.')
    expect(screen.queryByTitle('Player de vídeo')).not.toBeInTheDocument()
  })

  it('erro ao listar mostra aviso', async () => {
    abrir([], {}, true)
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível carregar os vídeos')
  })
})
