import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import PlayerVideo from './PlayerVideo'

const OK = 'https://iframe.mediadelivery.net/embed/821401/abc?token=t&expires=9'

describe('PlayerVideo', () => {
  it('embute o player do Bunny com política de referência e carga preguiçosa', () => {
    render(<PlayerVideo url={OK} aoFechar={vi.fn()} />)
    const quadro = screen.getByTitle('Player de vídeo')
    expect(quadro).toHaveAttribute('src', OK)
    expect(quadro).toHaveAttribute('referrerpolicy', 'strict-origin-when-cross-origin')
    expect(quadro).toHaveAttribute('loading', 'lazy')
  })

  it('recusa endereço de fora do Bunny e mostra erro', () => {
    for (const url of [
      'https://evil.example/embed/1/x',
      'http://iframe.mediadelivery.net/embed/1/x',
      'javascript:alert(1)',
      'https://iframe.mediadelivery.net.evil.com/embed/1/x',
      'https://iframe.mediadelivery.net/outro/1/x',
    ]) {
      const { unmount } = render(<PlayerVideo url={url} aoFechar={vi.fn()} />)
      expect(screen.queryByTitle('Player de vídeo')).not.toBeInTheDocument()
      expect(screen.getByRole('alert')).toHaveTextContent('Não foi possível abrir o vídeo')
      unmount()
    }
  })
})
