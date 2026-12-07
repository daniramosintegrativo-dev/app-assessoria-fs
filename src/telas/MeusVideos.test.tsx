import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { haPendencias } from '../lib/pendencias'
import type { EnvioTus } from '../lib/videos'
import type { VideoAluno } from '../lib/videosAluno'
import { criarClienteFalso } from '../test/clienteFalso'
import MeusVideos from './MeusVideos'

// Quarta-feira 09/12/2026, 12:00 em São Paulo.
const AGORA = new Date('2026-12-09T15:00:00Z')

const upload = {
  id: 'v9', bunny_video_id: 'b9', library_id: '821403', expira_em: 1, assinatura: 's',
  titulo: 'aluno-u1u1u1u1-2026-12-09',
}
const pronto: VideoAluno = {
  id: 'v1', aluno_id: 'u1', observacao: 'agachamento, 3ª série', pronto: true,
  duracao_segundos: 40, criado_em: '2026-12-08T12:00:00Z',
}
const processando: VideoAluno = { ...pronto, id: 'v2', observacao: '', pronto: false, duracao_segundos: null }

type Respostas = Record<string, unknown>

function abrir(
  {
    autorizado = true,
    videos: iniciais = [],
    respostas = {},
    duracao = 30,
    enviar = vi.fn(async () => {}),
    falhaVideosAluno = false,
  }: {
    autorizado?: boolean
    videos?: VideoAluno[]
    respostas?: Respostas
    duracao?: number | null
    enviar?: ReturnType<typeof vi.fn>
    falhaVideosAluno?: boolean
  } = {},
) {
  const videos = [...iniciais]
  const { cliente, falso } = criarClienteFalso({
    perfil: { imagem_versao: autorizado ? '2026-12-07' : null } as never,
    videosAluno: videos,
    falhaVideosAluno,
  })
  // Imita o servidor: o vídeo criado entra na lista; o apagado sai dela.
  falso.functions.invoke.mockImplementation(async (_nome: string, { body }: { body: { acao: string; id?: string } }) => {
    const r = body.acao in respostas ? respostas[body.acao] : { data: {}, error: null }
    const dados = (r as { data: { apagado?: boolean; ok?: boolean } | null }).data
    if (body.acao === 'aluno_criar_upload' && dados) {
      videos.push({ ...processando, id: 'v9', observacao: '', criado_em: AGORA.toISOString() })
    }
    if ((dados?.apagado || (body.acao === 'aluno_apagar' && dados?.ok)) && body.id) {
      videos.splice(videos.findIndex((v) => v.id === body.id), 1)
    }
    return r
  })
  render(<MeusVideos cliente={cliente} alunoId="u1" enviar={enviar as unknown as EnvioTus} lerDuracao={async () => duracao} />)
  return { falso, enviar }
}

const arquivoVideo = (tamanho = 10) => {
  const f = new File(['x'], 'treino.mp4', { type: 'video/mp4' })
  Object.defineProperty(f, 'size', { value: tamanho })
  return f
}

async function enviarVideo(arquivo = arquivoVideo(), observacao = '') {
  const u = userEvent.setup({ applyAccept: false })
  if (observacao) await u.type(screen.getByLabelText(/Observação/), observacao)
  await u.upload(screen.getByLabelText('Arquivo de vídeo'), arquivo)
  await u.click(screen.getByRole('button', { name: 'Enviar vídeo' }))
  return u
}

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: AGORA }))
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('MeusVideos: autorização de imagem', () => {
  it('no primeiro uso pede a autorização e não mostra o formulário', async () => {
    abrir({ autorizado: false })
    const caixa = await screen.findByRole('region', { name: 'Autorização de imagem' })
    expect(within(caixa).getByText(/mostram a sua imagem/)).toBeInTheDocument()
    expect(within(caixa).getByText(/Alemanha/)).toBeInTheDocument()
    expect(within(caixa).getByText(/fisicosagradoassessoria@gmail\.com/)).toBeInTheDocument()
    expect(screen.queryByLabelText('Arquivo de vídeo')).not.toBeInTheDocument()
  })

  it('Autorizo grava pelo banco e libera o formulário', async () => {
    const { falso } = abrir({ autorizado: false })
    await userEvent.click(await screen.findByRole('button', { name: 'Autorizo' }))
    expect(falso.rpc).toHaveBeenCalledWith('autorizar_imagem', { versao: '2026-12-07' })
    expect(await screen.findByLabelText('Arquivo de vídeo')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Autorização de imagem' })).not.toBeInTheDocument()
  })

  it('erro ao autorizar mostra aviso e mantém a caixa', async () => {
    const { falso } = abrir({ autorizado: false })
    falso.rpc.mockResolvedValue({ error: { message: 'x' } })
    await userEvent.click(await screen.findByRole('button', { name: 'Autorizo' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível registrar a autorização')
    expect(screen.queryByLabelText('Arquivo de vídeo')).not.toBeInTheDocument()
  })
})

describe('MeusVideos: limite semanal', () => {
  it('mostra quantos vídeos ainda pode enviar', async () => {
    abrir({ videos: [pronto] })
    expect(await screen.findByText('Você ainda pode enviar 5 vídeos esta semana.')).toBeInTheDocument()
  })

  it('usa o singular quando resta um', async () => {
    const cinco = Array.from({ length: 5 }, (_, i) => ({ ...pronto, id: `x${i}` }))
    abrir({ videos: cinco })
    expect(await screen.findByText('Você ainda pode enviar 1 vídeo esta semana.')).toBeInTheDocument()
  })

  it('vídeo da semana passada não conta', async () => {
    abrir({ videos: [{ ...pronto, criado_em: '2026-12-07T02:59:59Z' }] })
    expect(await screen.findByText('Você ainda pode enviar 6 vídeos esta semana.')).toBeInTheDocument()
  })

  it('sem vagas, avisa e não deixa enviar', async () => {
    const seis = Array.from({ length: 6 }, (_, i) => ({ ...pronto, id: `x${i}` }))
    const { falso } = abrir({ videos: seis })
    expect(await screen.findByText('Você já enviou 6 vídeos esta semana.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Enviar vídeo' })).toBeDisabled()
    expect(falso.functions.invoke).not.toHaveBeenCalled()
  })

  it('mostra a recusa do servidor (429)', async () => {
    const { enviar } = abrir({
      respostas: {
        aluno_criar_upload: { data: null, error: { context: { json: async () => ({ erro: 'Você já enviou 6 vídeos esta semana.' }) } } },
      },
    })
    await screen.findByLabelText('Arquivo de vídeo')
    await enviarVideo()
    expect(await screen.findByRole('alert')).toHaveTextContent('Você já enviou 6 vídeos esta semana.')
    expect(enviar).not.toHaveBeenCalled()
    expect(haPendencias()).toBe(false)
  })
})

describe('MeusVideos: envio', () => {
  it('envia a observação, mostra progresso e depois "Processando"', async () => {
    let liberar!: () => void
    const enviar = vi.fn(({ aoProgresso }: { aoProgresso: (a: number, t: number) => void }) => {
      aoProgresso(30, 100)
      return new Promise<void>((resolve) => (liberar = resolve))
    })
    const { falso } = abrir({ respostas: { aluno_criar_upload: { data: upload, error: null } }, enviar })
    await screen.findByLabelText('Arquivo de vídeo')
    await enviarVideo(arquivoVideo(), 'agachamento, 3ª série')
    expect(falso.functions.invoke).toHaveBeenCalledWith('videos', {
      body: { acao: 'aluno_criar_upload', observacao: 'agachamento, 3ª série' },
    })
    expect(await screen.findByRole('progressbar')).toHaveAttribute('aria-valuenow', '30')
    // O título enviado ao Bunny é o neutro do servidor, não o nome do arquivo.
    expect(enviar.mock.calls[0][0]).toMatchObject({ metadata: { title: 'aluno-u1u1u1u1-2026-12-09' } })
    expect(haPendencias()).toBe(true)
    liberar()
    expect(await screen.findByText(/Processando…/)).toBeInTheDocument()
    expect(haPendencias()).toBe(false)
  })

  it('Atualizar status avisa quando ficou pronto', async () => {
    const { falso } = abrir({
      respostas: {
        aluno_criar_upload: { data: upload, error: null },
        aluno_atualizar_status: { data: { pronto: true, duracao_segundos: 30 }, error: null },
      },
    })
    await screen.findByLabelText('Arquivo de vídeo')
    const u = await enviarVideo()
    await u.click(await screen.findByRole('button', { name: 'Atualizar status' }))
    expect(falso.functions.invoke).toHaveBeenCalledWith('videos', { body: { acao: 'aluno_atualizar_status', id: 'v9' } })
    expect(await screen.findByText('Pronto! O professor já pode assistir.')).toBeInTheDocument()
  })

  it('falha no envio mostra erro e libera as pendências', async () => {
    abrir({
      respostas: { aluno_criar_upload: { data: upload, error: null } },
      enviar: vi.fn(async () => { throw new Error('rede') }),
    })
    await screen.findByLabelText('Arquivo de vídeo')
    await enviarVideo()
    expect(await screen.findByRole('alert')).toHaveTextContent('O envio falhou')
    expect(haPendencias()).toBe(false)
  })

  it('exige escolher um arquivo', async () => {
    const { falso } = abrir()
    await userEvent.click(await screen.findByRole('button', { name: 'Enviar vídeo' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Escolha o arquivo')
    expect(falso.functions.invoke).not.toHaveBeenCalled()
  })

  it('o campo de observação aceita até 500 caracteres', async () => {
    abrir()
    expect(await screen.findByLabelText(/Observação/)).toHaveAttribute('maxlength', '500')
  })
})

describe('MeusVideos: validação antes de enviar', () => {
  it('recusa o que não é vídeo', async () => {
    const { falso } = abrir()
    await screen.findByLabelText('Arquivo de vídeo')
    await enviarVideo(new File(['x'], 'a.pdf', { type: 'application/pdf' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Escolha um arquivo de vídeo.')
    expect(falso.functions.invoke).not.toHaveBeenCalled()
  })

  it('recusa mais de 200 MB', async () => {
    const { falso } = abrir()
    await screen.findByLabelText('Arquivo de vídeo')
    await enviarVideo(arquivoVideo(200 * 1024 ** 2 + 1))
    expect(await screen.findByRole('alert')).toHaveTextContent('passa de 200 MB')
    expect(falso.functions.invoke).not.toHaveBeenCalled()
  })

  it('recusa vídeo com mais de 1 minuto', async () => {
    const { falso } = abrir({ duracao: 61 })
    await screen.findByLabelText('Arquivo de vídeo')
    await enviarVideo()
    expect(await screen.findByRole('alert')).toHaveTextContent('passa de 1 minuto')
    expect(falso.functions.invoke).not.toHaveBeenCalled()
  })

  it('aceita exatamente 60 s', async () => {
    const { enviar } = abrir({ duracao: 60, respostas: { aluno_criar_upload: { data: upload, error: null } } })
    await screen.findByLabelText('Arquivo de vídeo')
    await enviarVideo()
    await waitFor(() => expect(enviar).toHaveBeenCalled())
  })

  it('se não der para ler a duração, deixa enviar (o servidor confere)', async () => {
    const { enviar } = abrir({ duracao: null, respostas: { aluno_criar_upload: { data: upload, error: null } } })
    await screen.findByLabelText('Arquivo de vídeo')
    await enviarVideo()
    await waitFor(() => expect(enviar).toHaveBeenCalled())
  })
})

describe('MeusVideos: lista', () => {
  it('mostra data, observação e situação; mais recente primeiro', async () => {
    abrir({ videos: [pronto, { ...processando, criado_em: '2026-12-09T10:00:00Z', observacao: 'supino' }] })
    const itens = await screen.findAllByRole('listitem')
    expect(itens).toHaveLength(2)
    expect(within(itens[0]).getByText('supino')).toBeInTheDocument()
    expect(within(itens[0]).getByText('Processando')).toBeInTheDocument()
    expect(within(itens[0]).getByText('09/12/2026')).toBeInTheDocument()
    expect(within(itens[1]).getByText('agachamento, 3ª série')).toBeInTheDocument()
    expect(within(itens[1]).getByText('Pronto')).toBeInTheDocument()
  })

  it('Assistir abre o player com o link do vídeo do aluno', async () => {
    const { falso } = abrir({
      videos: [pronto],
      respostas: { assistir_aluno: { data: { url: 'https://iframe.mediadelivery.net/embed/821403/b?token=t&expires=9' }, error: null } },
    })
    await userEvent.click(await screen.findByRole('button', { name: 'Assistir' }))
    expect(falso.functions.invoke).toHaveBeenCalledWith('videos', { body: { acao: 'assistir_aluno', id: 'v1' } })
    expect(await screen.findByTitle('Player de vídeo')).toBeInTheDocument()
  })

  it('o que ainda processa tem Atualizar status e não tem Assistir', async () => {
    abrir({ videos: [processando] })
    expect(await screen.findByRole('button', { name: 'Atualizar status' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Assistir' })).not.toBeInTheDocument()
  })

  it('mostra o motivo quando o servidor apagou o vídeo (passou de 1 minuto)', async () => {
    abrir({
      videos: [processando],
      respostas: { aluno_atualizar_status: { data: { apagado: true, motivo: 'longo_demais' }, error: null } },
    })
    await userEvent.click(await screen.findByRole('button', { name: 'Atualizar status' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('passou de 1 minuto')
  })

  it('erro ao ler a lista mostra aviso', async () => {
    abrir({ falhaVideosAluno: true })
    expect(await screen.findByText('Não foi possível carregar seus vídeos. Tente de novo mais tarde.')).toBeInTheDocument()
  })
})

describe('MeusVideos: apagar', () => {
  it('pede confirmação e apaga pela função', async () => {
    const { falso } = abrir({ videos: [pronto], respostas: { aluno_apagar: { data: { ok: true }, error: null } } })
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    await userEvent.click(await screen.findByRole('button', { name: 'Apagar' }))
    expect(window.confirm).toHaveBeenCalled()
    expect(falso.functions.invoke).toHaveBeenCalledWith('videos', { body: { acao: 'aluno_apagar', id: 'v1' } })
  })

  it('se o aluno cancelar, nada é apagado', async () => {
    const { falso } = abrir({ videos: [pronto] })
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    await userEvent.click(await screen.findByRole('button', { name: 'Apagar' }))
    expect(falso.functions.invoke).not.toHaveBeenCalled()
  })

  it('erro ao apagar mostra a mensagem e mantém o vídeo', async () => {
    abrir({
      videos: [pronto],
      respostas: { aluno_apagar: { data: null, error: { context: { json: async () => ({ erro: 'Não foi possível apagar o vídeo.' }) } } } },
    })
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    await userEvent.click(await screen.findByRole('button', { name: 'Apagar' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível apagar o vídeo.')
    expect(screen.getByText('agachamento, 3ª série')).toBeInTheDocument()
  })
})
