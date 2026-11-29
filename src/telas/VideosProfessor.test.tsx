import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { haPendencias } from '../lib/pendencias'
import type { Video } from '../lib/tipos'
import type { EnvioTus, UploadAutorizado } from '../lib/videos'
import { criarClienteFalso } from '../test/clienteFalso'
import VideosProfessor from './VideosProfessor'

const base: Video = {
  id: 'v1', titulo: 'Agachamento', descricao: 'Técnica', prateleira: 'treino',
  publicado: true, pronto: true, duracao_segundos: 905,
}
const oculto: Video = { ...base, id: 'v2', titulo: 'Respiração', prateleira: 'consciencia', publicado: false }
const processando: Video = { ...base, id: 'v3', titulo: 'Novo', publicado: false, pronto: false, duracao_segundos: null }
const autorizacao: UploadAutorizado = {
  id: 'v9', bunny_video_id: 'b9', library_id: '821401', expira_em: 1, assinatura: 'sig',
}

function abrir(videos: Video[] = [], enviar: EnvioTus = vi.fn(async () => {}), extra: Record<string, unknown> = {}) {
  const { cliente, falso } = criarClienteFalso({ videos })
  falso.functions.invoke.mockImplementation(async (_n: string, { body }: { body: { acao: string } }) => {
    if (body.acao in extra) return extra[body.acao]
    if (body.acao === 'criar_upload') return { data: autorizacao, error: null }
    return { data: {}, error: null }
  })
  render(<VideosProfessor cliente={cliente} enviar={enviar} />)
  return falso
}

async function preencherEEnviar(titulo = 'Aula nova') {
  const u = userEvent.setup()
  await u.type(screen.getByLabelText('Título'), titulo)
  await u.selectOptions(screen.getByLabelText('Prateleira'), 'consciencia')
  await u.upload(screen.getByLabelText('Arquivo de vídeo'), new File(['x'], 'a.mp4', { type: 'video/mp4' }))
  await u.click(screen.getByRole('button', { name: 'Enviar vídeo' }))
  return u
}

afterEach(() => vi.restoreAllMocks())

describe('VideosProfessor: lista', () => {
  it('separa por prateleira e mostra a situação e a duração', async () => {
    abrir([base, oculto, processando])
    const treino = await screen.findByRole('region', { name: 'Treino' })
    expect(within(treino).getByText('Agachamento')).toBeInTheDocument()
    expect(within(treino).getByText('Publicado')).toBeInTheDocument()
    expect(within(treino).getByText('Processando')).toBeInTheDocument()
    expect(within(treino).getByText(/15:05/)).toBeInTheDocument()
    const consc = screen.getByRole('region', { name: 'Consciência' })
    expect(within(consc).getByText('Respiração')).toBeInTheDocument()
    expect(within(consc).getByText('Oculto')).toBeInTheDocument()
  })

  it('avisa quando uma prateleira está vazia e quando a leitura falha', async () => {
    abrir([])
    expect((await screen.findAllByText('Nenhum vídeo nesta prateleira.')).length).toBe(2)
  })

  it('mostra erro se não conseguir listar', async () => {
    const { cliente } = criarClienteFalso({ falhaVideos: true })
    render(<VideosProfessor cliente={cliente} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Algo deu errado')
  })
})

describe('VideosProfessor: enviar', () => {
  it('cria, envia com progresso e mostra Processando com Atualizar status', async () => {
    let liberar: () => void = () => {}
    const enviar: EnvioTus = vi.fn(
      (o) =>
        new Promise<void>((resolve) => {
          o.aoProgresso(30, 100)
          liberar = resolve
        }),
    )
    const falso = abrir([], enviar)
    await screen.findAllByText('Nenhum vídeo nesta prateleira.')
    await preencherEEnviar()
    expect(falso.functions.invoke).toHaveBeenCalledWith('videos', {
      body: { acao: 'criar_upload', titulo: 'Aula nova', descricao: '', prateleira: 'consciencia' },
    })
    const barra = await screen.findByRole('progressbar')
    expect(barra).toHaveAttribute('aria-valuenow', '30')
    expect(screen.getByText('30%')).toBeInTheDocument()
    // Enquanto envia, o app não pode recarregar sozinho.
    expect(haPendencias()).toBe(true)
    liberar()
    expect(await screen.findByText('Processando no Bunny…')).toBeInTheDocument()
    expect(haPendencias()).toBe(false)
    expect(screen.getByRole('button', { name: 'Atualizar status' })).toBeInTheDocument()
  })

  it('Atualizar status avisa quando o vídeo ficou pronto', async () => {
    const falso = abrir([], vi.fn(async () => {}), {
      atualizar_status: { data: { pronto: true, duracao_segundos: 60, status: 4 }, error: null },
    })
    await screen.findAllByText('Nenhum vídeo nesta prateleira.')
    const u = await preencherEEnviar()
    await u.click(await screen.findByRole('button', { name: 'Atualizar status' }))
    expect(falso.functions.invoke).toHaveBeenCalledWith('videos', { body: { acao: 'atualizar_status', id: 'v9' } })
    expect(await screen.findByText('Pronto! Agora é só publicar.')).toBeInTheDocument()
  })

  it('Atualizar status diz que ainda está processando', async () => {
    abrir([], vi.fn(async () => {}), {
      atualizar_status: { data: { pronto: false, duracao_segundos: null, status: 3 }, error: null },
    })
    await screen.findAllByText('Nenhum vídeo nesta prateleira.')
    const u = await preencherEEnviar()
    await u.click(await screen.findByRole('button', { name: 'Atualizar status' }))
    expect(await screen.findByText('Ainda processando. Tente de novo em instantes.')).toBeInTheDocument()
  })

  it('falha no envio mostra erro e libera as pendências', async () => {
    abrir([], vi.fn(async () => { throw new Error('rede') }))
    await screen.findAllByText('Nenhum vídeo nesta prateleira.')
    await preencherEEnviar()
    expect(await screen.findByRole('alert')).toHaveTextContent('O envio falhou')
    expect(haPendencias()).toBe(false)
  })

  it('erro ao criar o vídeo mostra a mensagem e não envia nada', async () => {
    const enviar = vi.fn(async () => {})
    abrir([], enviar, {
      criar_upload: { data: null, error: { context: { json: async () => ({ erro: 'Informe o título (até 120 caracteres).' }) } } },
    })
    await screen.findAllByText('Nenhum vídeo nesta prateleira.')
    await preencherEEnviar()
    expect(await screen.findByRole('alert')).toHaveTextContent('Informe o título')
    expect(enviar).not.toHaveBeenCalled()
  })

  it('só aceita arquivo de vídeo e exige escolher um', async () => {
    const enviar = vi.fn(async () => {})
    const falso = abrir([], enviar)
    await screen.findAllByText('Nenhum vídeo nesta prateleira.')
    expect(screen.getByLabelText('Arquivo de vídeo')).toHaveAttribute('accept', 'video/*')
    const u = userEvent.setup()
    await u.type(screen.getByLabelText('Título'), 'Sem arquivo')
    await u.click(screen.getByRole('button', { name: 'Enviar vídeo' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Escolha o arquivo')
    expect(falso.functions.invoke).not.toHaveBeenCalled()
    expect(enviar).not.toHaveBeenCalled()
  })
})

describe('VideosProfessor: limites', () => {
  async function enviarComArquivo(arquivo: File) {
    const u = userEvent.setup({ applyAccept: false })
    await u.type(screen.getByLabelText('Título'), 'Aula')
    await u.upload(screen.getByLabelText('Arquivo de vídeo'), arquivo)
    await u.click(screen.getByRole('button', { name: 'Enviar vídeo' }))
  }

  it('recusa arquivo que não é vídeo, sem chamar a função', async () => {
    const enviar = vi.fn(async () => {})
    const falso = abrir([], enviar)
    await screen.findAllByText('Nenhum vídeo nesta prateleira.')
    await enviarComArquivo(new File(['x'], 'a.pdf', { type: 'application/pdf' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Escolha um arquivo de vídeo.')
    expect(falso.functions.invoke).not.toHaveBeenCalled()
    expect(enviar).not.toHaveBeenCalled()
  })

  it('recusa vídeo acima de 4 GB, sem chamar a função', async () => {
    const falso = abrir([])
    await screen.findAllByText('Nenhum vídeo nesta prateleira.')
    const grande = new File(['x'], 'g.mp4', { type: 'video/mp4' })
    Object.defineProperty(grande, 'size', { value: 4 * 1024 ** 3 + 1 })
    await enviarComArquivo(grande)
    expect(await screen.findByRole('alert')).toHaveTextContent('passa de 4 GB')
    expect(falso.functions.invoke).not.toHaveBeenCalled()
  })

  it('mostra o motivo quando o servidor apaga o vídeo (grande demais ou falha)', async () => {
    abrir([{ ...processando }], vi.fn(async () => {}), {
      atualizar_status: { data: { apagado: true, motivo: 'grande_demais' }, error: null },
    })
    await userEvent.click(await screen.findByRole('button', { name: 'Atualizar status' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('passa de 4 GB')
  })

  it('avisa quando o Bunny falhou ao processar', async () => {
    abrir([{ ...processando }], vi.fn(async () => {}), {
      atualizar_status: { data: { apagado: true, motivo: 'falha' }, error: null },
    })
    await userEvent.click(await screen.findByRole('button', { name: 'Atualizar status' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('falhou')
  })
})

describe('VideosProfessor: gerenciar', () => {
  it('publica e oculta', async () => {
    const falso = abrir([{ ...oculto }])
    const u = userEvent.setup()
    await u.click(await screen.findByRole('button', { name: 'Publicar' }))
    await waitFor(() => expect(falso.videosGravados[0].publicado).toBe(true))
    expect(await screen.findByText('Publicado')).toBeInTheDocument()
    await u.click(screen.getByRole('button', { name: 'Ocultar' }))
    await waitFor(() => expect(falso.videosGravados[0].publicado).toBe(false))
  })

  it('não deixa publicar enquanto processa', async () => {
    abrir([{ ...processando }])
    expect(await screen.findByRole('button', { name: 'Publicar' })).toBeDisabled()
  })

  it('mostra erro se a gravação não afetar nada', async () => {
    const { cliente } = criarClienteFalso({ videos: [{ ...oculto }], semEfeitoVideos: true })
    render(<VideosProfessor cliente={cliente} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Publicar' }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
  })

  it('edita título, descrição e prateleira', async () => {
    const falso = abrir([{ ...base }])
    const u = userEvent.setup()
    await u.click(await screen.findByRole('button', { name: 'Editar' }))
    const titulo = screen.getByLabelText('Título do vídeo')
    await u.clear(titulo)
    await u.type(titulo, 'Agachamento livre')
    await u.selectOptions(screen.getByLabelText('Prateleira do vídeo'), 'consciencia')
    await u.click(screen.getByRole('button', { name: 'Salvar' }))
    await waitFor(() =>
      expect(falso.videosGravados[0]).toMatchObject({
        titulo: 'Agachamento livre', prateleira: 'consciencia', descricao: 'Técnica',
      }),
    )
    expect(await screen.findByRole('region', { name: 'Consciência' })).toHaveTextContent('Agachamento livre')
  })

  it('apaga só depois de confirmar', async () => {
    const lista = [{ ...base }]
    const falso = abrir(lista)
    falso.functions.invoke.mockImplementation(async (_n: string, { body }: { body: { acao: string } }) => {
      if (body.acao === 'apagar') lista.splice(0, 1)
      return { data: { ok: true }, error: null }
    })
    const u = userEvent.setup()
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
    await u.click(await screen.findByRole('button', { name: 'Apagar' }))
    expect(falso.functions.invoke).not.toHaveBeenCalledWith('videos', { body: { acao: 'apagar', id: 'v1' } })
    await u.click(screen.getByRole('button', { name: 'Apagar' }))
    expect(confirmar).toHaveBeenCalledTimes(2)
    expect(falso.functions.invoke).toHaveBeenCalledWith('videos', { body: { acao: 'apagar', id: 'v1' } })
    await waitFor(() => expect(screen.queryByText('Agachamento')).not.toBeInTheDocument())
  })

  it('assiste com o link vindo da função e fecha', async () => {
    abrir([{ ...base }], vi.fn(async () => {}), {
      assistir: { data: { url: 'https://iframe.mediadelivery.net/embed/1/x?token=t&expires=9' }, error: null },
    })
    const u = userEvent.setup()
    await u.click(await screen.findByRole('button', { name: 'Assistir' }))
    const player = await screen.findByTitle('Player de vídeo')
    expect(player).toHaveAttribute('src', 'https://iframe.mediadelivery.net/embed/1/x?token=t&expires=9')
    await u.click(screen.getByRole('button', { name: 'Fechar' }))
    expect(screen.queryByTitle('Player de vídeo')).not.toBeInTheDocument()
  })

  it('só mostra Assistir quando está pronto', async () => {
    abrir([{ ...processando }])
    await screen.findByText('Novo')
    expect(screen.queryByRole('button', { name: 'Assistir' })).not.toBeInTheDocument()
  })
})
