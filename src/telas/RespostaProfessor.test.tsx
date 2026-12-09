// Resposta em vídeo do professor, vista pela ficha do aluno (VideosDoAluno + RespostaProfessor).
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { haPendencias } from '../lib/pendencias'
import type { RespostaProfessor } from '../lib/respostasProfessor'
import type { EnvioTus } from '../lib/videos'
import type { VideoAluno } from '../lib/videosAluno'
import { criarClienteFalso } from '../test/clienteFalso'
import VideosDoAluno from './VideosDoAluno'

const video: VideoAluno = {
  id: 'v1', aluno_id: 'u1', observacao: 'agachamento', pronto: true, duracao_segundos: 40,
  criado_em: '2026-12-03T15:00:00Z',
}
const upload = {
  id: 'r9', bunny_video_id: 'b9', library_id: '821403', expira_em: 1, assinatura: 's',
  titulo: 'resposta-r9r9r9r9-2026-12-10',
}
const existente = (extra: Partial<RespostaProfessor> = {}): RespostaProfessor => ({
  id: 'r1', aluno_id: 'u1', video_aluno_id: null, comentario: 'dica da semana', pronto: true,
  duracao_segundos: 20, criado_em: '2026-12-08T12:00:00Z', ...extra,
})

type Respostas = Record<string, unknown>

function abrir({
  videos = [video],
  respostasExistentes = [],
  respostas = {},
  enviar = vi.fn(async () => {}),
  intervaloMs,
  maxMs,
}: {
  videos?: VideoAluno[]
  respostasExistentes?: RespostaProfessor[]
  respostas?: Respostas
  enviar?: ReturnType<typeof vi.fn>
  intervaloMs?: number
  maxMs?: number
} = {}) {
  const guardadas = [...respostasExistentes]
  const { cliente, falso } = criarClienteFalso({ videosAluno: videos, respostas: guardadas })
  // Imita o servidor: a resposta criada entra na lista; a apagada sai dela.
  falso.functions.invoke.mockImplementation(async (_nome: string, { body }: { body: { acao: string; id?: string; video_aluno_id?: string | null } }) => {
    const r = body.acao in respostas ? respostas[body.acao] : { data: {}, error: null }
    const dados = (r as { data: { apagado?: boolean; ok?: boolean } | null }).data
    if (body.acao === 'professor_responder_upload' && dados) {
      guardadas.push(existente({ id: 'r9', comentario: 'novo', pronto: false, duracao_segundos: null, video_aluno_id: body.video_aluno_id ?? null, criado_em: '2026-12-10T15:00:00Z' }))
    }
    if ((dados?.apagado || (body.acao === 'professor_apagar_resposta' && dados?.ok)) && body.id) {
      guardadas.splice(guardadas.findIndex((x) => x.id === body.id), 1)
    }
    return r
  })
  render(<VideosDoAluno cliente={cliente} alunoId="u1" enviar={enviar as unknown as EnvioTus} intervaloMs={intervaloMs} maxMs={maxMs} />)
  return { falso, enviar }
}

const arquivoVideo = (tamanho = 10, tipo = 'video/mp4') => {
  const f = new File(['x'], 'casa-do-joao.mp4', { type: tipo })
  Object.defineProperty(f, 'size', { value: tamanho })
  return f
}

async function preencherEEnviar(arquivo = arquivoVideo(), comentario = '') {
  const u = userEvent.setup({ applyAccept: false })
  if (comentario) await u.type(screen.getByLabelText(/Comentário/), comentario)
  await u.upload(screen.getByLabelText('Arquivo de vídeo'), arquivo)
  await u.click(screen.getByRole('button', { name: 'Enviar resposta' }))
  return u
}

const comUpload = { professor_responder_upload: { data: upload, error: null } }

afterEach(() => vi.restoreAllMocks())

describe('Resposta do professor: envio ligado e avulso', () => {
  it('"Responder com vídeo" liga a resposta àquele vídeo do aluno', async () => {
    const { falso, enviar } = abrir({ respostas: comUpload })
    await userEvent.click(await screen.findByRole('button', { name: 'Responder com vídeo' }))
    expect(screen.getByText('Resposta ao vídeo de 03/12')).toBeInTheDocument()
    await preencherEEnviar(arquivoVideo(), 'desça mais')
    expect(falso.functions.invoke).toHaveBeenCalledWith('videos', {
      body: { acao: 'professor_responder_upload', aluno_id: 'u1', video_aluno_id: 'v1', comentario: 'desça mais' },
    })
    expect(await screen.findByText(/Processando…/)).toBeInTheDocument()
    // O título enviado ao Bunny é o neutro do servidor, não o nome do arquivo.
    expect(enviar.mock.calls[0][0]).toMatchObject({ metadata: { title: 'resposta-r9r9r9r9-2026-12-10' } })
    expect(haPendencias()).toBe(false)
  })

  it('"Enviar vídeo avulso para este aluno" não liga a nenhum vídeo', async () => {
    const { falso } = abrir({ respostas: comUpload })
    await userEvent.click(await screen.findByRole('button', { name: 'Enviar vídeo avulso para este aluno' }))
    expect(screen.getByText('Vídeo avulso para este aluno')).toBeInTheDocument()
    await preencherEEnviar()
    expect(falso.functions.invoke).toHaveBeenCalledWith('videos', {
      body: { acao: 'professor_responder_upload', aluno_id: 'u1', video_aluno_id: null, comentario: '' },
    })
  })

  it('o botão avulso existe mesmo sem vídeos do aluno', async () => {
    abrir({ videos: [] })
    expect(await screen.findByRole('button', { name: 'Enviar vídeo avulso para este aluno' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Responder com vídeo' })).not.toBeInTheDocument()
  })

  it('mostra o progresso e trava o recarregamento durante o envio', async () => {
    let liberar!: () => void
    const enviar = vi.fn(({ aoProgresso }: { aoProgresso: (a: number, t: number) => void }) => {
      aoProgresso(30, 100)
      return new Promise<void>((resolve) => (liberar = resolve))
    })
    abrir({ respostas: comUpload, enviar })
    await userEvent.click(await screen.findByRole('button', { name: 'Enviar vídeo avulso para este aluno' }))
    await preencherEEnviar()
    expect(await screen.findByRole('progressbar')).toHaveAttribute('aria-valuenow', '30')
    expect(haPendencias()).toBe(true)
    liberar()
    expect(await screen.findByText(/Processando…/)).toBeInTheDocument()
    expect(haPendencias()).toBe(false)
  })

  it('o comentário aceita até 1000 caracteres e avisa sobre dados de saúde', async () => {
    abrir()
    await userEvent.click(await screen.findByRole('button', { name: 'Enviar vídeo avulso para este aluno' }))
    expect(screen.getByLabelText('Comentário (opcional) — não escreva dados de saúde')).toHaveAttribute('maxlength', '1000')
  })

  it('exige arquivo; recusa o que não é vídeo e o que passa de 4 GB', async () => {
    const { falso } = abrir()
    await userEvent.click(await screen.findByRole('button', { name: 'Enviar vídeo avulso para este aluno' }))
    await userEvent.click(screen.getByRole('button', { name: 'Enviar resposta' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Escolha o arquivo')
    await preencherEEnviar(arquivoVideo(10, 'image/png'))
    expect(await screen.findByRole('alert')).toHaveTextContent('Escolha um arquivo de vídeo.')
    await preencherEEnviar(arquivoVideo(4 * 1024 ** 3 + 1))
    expect(await screen.findByRole('alert')).toHaveTextContent('passa de 4 GB')
    expect(falso.functions.invoke).not.toHaveBeenCalled()
  })

  it('erro ao criar o envio mostra o aviso e libera as pendências', async () => {
    const { enviar } = abrir({ respostas: { professor_responder_upload: { data: null, error: { message: 'x' } } } })
    await userEvent.click(await screen.findByRole('button', { name: 'Enviar vídeo avulso para este aluno' }))
    await preencherEEnviar()
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(enviar).not.toHaveBeenCalled()
    expect(haPendencias()).toBe(false)
  })

  it('falha no envio do arquivo mostra erro', async () => {
    abrir({ respostas: comUpload, enviar: vi.fn(async () => { throw new Error('rede') }) })
    await userEvent.click(await screen.findByRole('button', { name: 'Enviar vídeo avulso para este aluno' }))
    await preencherEEnviar()
    expect(await screen.findByRole('alert')).toHaveTextContent('O envio falhou')
    expect(haPendencias()).toBe(false)
  })
})

describe('Resposta do professor: status automático', () => {
  it('depois do envio consulta o status sozinho até ficar pronto', async () => {
    const { falso } = abrir({
      intervaloMs: 10,
      respostas: { ...comUpload, professor_resposta_status: { data: { pronto: true, duracao_segundos: 30 }, error: null } },
    })
    await userEvent.click(await screen.findByRole('button', { name: 'Enviar vídeo avulso para este aluno' }))
    await preencherEEnviar()
    expect(await screen.findByText('Pronto! O aluno já pode assistir.')).toBeInTheDocument()
    expect(falso.functions.invoke).toHaveBeenCalledWith('videos', { body: { acao: 'professor_resposta_status', id: 'r9' } })
  })

  it('mostra o motivo se o servidor apagar o vídeo', async () => {
    abrir({
      intervaloMs: 10,
      respostas: { ...comUpload, professor_resposta_status: { data: { apagado: true, motivo: 'falha' }, error: null } },
    })
    await userEvent.click(await screen.findByRole('button', { name: 'Enviar vídeo avulso para este aluno' }))
    await preencherEEnviar()
    expect(await screen.findByRole('alert')).toHaveTextContent('O processamento do vídeo falhou')
  })

  it('desiste depois do prazo (aqui, 3 consultas)', async () => {
    const { falso } = abrir({
      intervaloMs: 10,
      maxMs: 30,
      respostas: { ...comUpload, professor_resposta_status: { data: { pronto: false, duracao_segundos: null }, error: null } },
    })
    await userEvent.click(await screen.findByRole('button', { name: 'Enviar vídeo avulso para este aluno' }))
    await preencherEEnviar()
    await new Promise((r) => setTimeout(r, 200))
    const consultas = falso.functions.invoke.mock.calls.filter((c) => c[1].body.acao === 'professor_resposta_status')
    expect(consultas).toHaveLength(3)
  })

  it('"Atualizar status" na lista consulta à mão', async () => {
    const { falso } = abrir({
      respostasExistentes: [existente({ pronto: false, duracao_segundos: null })],
      respostas: { professor_resposta_status: { data: { pronto: false, duracao_segundos: null }, error: null } },
    })
    await userEvent.click(await screen.findByRole('button', { name: 'Atualizar status' }))
    expect(falso.functions.invoke).toHaveBeenCalledWith('videos', { body: { acao: 'professor_resposta_status', id: 'r1' } })
    expect(await screen.findByText('Ainda processando. Tente de novo em instantes.')).toBeInTheDocument()
  })
})

describe('Resposta do professor: lista, assistir e apagar', () => {
  const ligada = existente({ id: 'r2', video_aluno_id: 'v1', comentario: 'desça mais', criado_em: '2026-12-09T12:00:00Z' })

  it('lista as respostas (mais recentes primeiro), ligada ou avulsa', async () => {
    abrir({ respostasExistentes: [existente(), ligada] })
    expect(await screen.findByRole('heading', { name: 'Respostas em vídeo' })).toBeInTheDocument()
    const itens = await screen.findAllByTestId('resposta')
    expect(itens).toHaveLength(2)
    expect(within(itens[0]).getByText('desça mais')).toBeInTheDocument()
    expect(within(itens[0]).getByText(/Ligada ao vídeo de 03\/12/)).toBeInTheDocument()
    expect(within(itens[1]).getByText('dica da semana')).toBeInTheDocument()
    expect(within(itens[1]).getByText(/Avulsa/)).toBeInTheDocument()
  })

  it('Assistir abre o player pela resposta', async () => {
    const { falso } = abrir({
      respostasExistentes: [existente()],
      respostas: { assistir_resposta: { data: { url: 'https://iframe.mediadelivery.net/embed/821403/b?token=t&expires=9' }, error: null } },
    })
    const item = await screen.findByTestId('resposta')
    await userEvent.click(within(item).getByRole('button', { name: 'Assistir' }))
    expect(falso.functions.invoke).toHaveBeenCalledWith('videos', { body: { acao: 'assistir_resposta', id: 'r1' } })
    expect(await screen.findByTitle('Player de vídeo')).toBeInTheDocument()
  })

  it('Apagar pede confirmação e só então apaga', async () => {
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
    const { falso } = abrir({
      respostasExistentes: [existente()],
      respostas: { professor_apagar_resposta: { data: { ok: true }, error: null } },
    })
    const botao = await screen.findByRole('button', { name: 'Apagar resposta' })
    await userEvent.click(botao)
    expect(falso.functions.invoke).not.toHaveBeenCalled()
    await userEvent.click(botao)
    expect(confirmar).toHaveBeenCalledTimes(2)
    expect(falso.functions.invoke).toHaveBeenCalledWith('videos', { body: { acao: 'professor_apagar_resposta', id: 'r1' } })
    expect(await screen.findByText('Nenhuma resposta em vídeo enviada.')).toBeInTheDocument()
  })

  it('erro ao apagar mostra aviso e mantém a resposta', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    abrir({
      respostasExistentes: [existente()],
      respostas: { professor_apagar_resposta: { data: null, error: { message: 'x' } } },
    })
    await userEvent.click(await screen.findByRole('button', { name: 'Apagar resposta' }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByTestId('resposta')).toBeInTheDocument()
  })

  it('sem respostas, avisa', async () => {
    abrir()
    expect(await screen.findByText('Nenhuma resposta em vídeo enviada.')).toBeInTheDocument()
  })
})
