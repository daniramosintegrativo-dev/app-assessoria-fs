import { describe, expect, it, vi } from 'vitest'
import { criarClienteFalso } from '../test/clienteFalso'
import {
  apagarVideo,
  atualizarStatus,
  criarUpload,
  enviarArquivo,
  linkAssistir,
  listarVideos,
  salvarVideo,
  LIMITE_BYTES,
  validarArquivo,
  type EnvioTus,
  type UploadAutorizado,
} from './videos'

const video = {
  id: 'v1', titulo: 'Agachamento', descricao: '', prateleira: 'treino' as const,
  publicado: false, pronto: true, duracao_segundos: 90,
}
const upload: UploadAutorizado = {
  id: 'v1', bunny_video_id: 'b1', library_id: '821401', expira_em: 1700000000, assinatura: 'abc',
}

describe('listarVideos', () => {
  it('devolve os vídeos do banco', async () => {
    const { cliente } = criarClienteFalso({ videos: [video] })
    expect(await listarVideos(cliente)).toEqual({ ok: true, dados: [video] })
  })

  it('erro de leitura vira mensagem padrão', async () => {
    const { cliente } = criarClienteFalso({ falhaVideos: true })
    expect(await listarVideos(cliente)).toEqual({ ok: false, erro: 'Algo deu errado. Tente de novo.' })
  })
})

describe('chamadas à função videos', () => {
  it('criarUpload manda os dados e devolve a autorização', async () => {
    const { cliente, falso } = criarClienteFalso()
    falso.functions.invoke.mockResolvedValue({ data: upload, error: null })
    const r = await criarUpload(cliente, { titulo: 'A', descricao: 'd', prateleira: 'treino' })
    expect(r).toEqual({ ok: true, dados: upload })
    expect(falso.functions.invoke).toHaveBeenCalledWith('videos', {
      body: { acao: 'criar_upload', titulo: 'A', descricao: 'd', prateleira: 'treino' },
    })
  })

  it('atualizarStatus, apagarVideo e linkAssistir usam o id', async () => {
    const { cliente, falso } = criarClienteFalso()
    falso.functions.invoke.mockResolvedValue({ data: { url: 'https://x' }, error: null })
    await atualizarStatus(cliente, 'v1')
    await apagarVideo(cliente, 'v1')
    const r = await linkAssistir(cliente, 'v1')
    expect(r).toEqual({ ok: true, dados: { url: 'https://x' } })
    const corpos = falso.functions.invoke.mock.calls.map((c) => c[1].body)
    expect(corpos).toEqual([
      { acao: 'atualizar_status', id: 'v1' },
      { acao: 'apagar', id: 'v1' },
      { acao: 'assistir', id: 'v1' },
    ])
  })
})

describe('salvarVideo', () => {
  it('grava só título, descrição, prateleira e publicado', async () => {
    const { cliente, falso } = criarClienteFalso({ videos: [{ ...video }] })
    const r = await salvarVideo(cliente, 'v1', { titulo: 'Novo', publicado: true })
    expect(r.ok).toBe(true)
    expect(falso.videosGravados[0]).toMatchObject({ titulo: 'Novo', publicado: true })
  })

  it('linha não afetada (RLS bloqueou) conta como erro', async () => {
    const { cliente } = criarClienteFalso({ videos: [{ ...video }], semEfeitoVideos: true })
    expect((await salvarVideo(cliente, 'v1', { publicado: true })).ok).toBe(false)
  })
})

describe('enviarArquivo', () => {
  const arquivo = new File(['x'], 'aula.mp4', { type: 'video/mp4' })

  it('envia ao Bunny com a assinatura e repassa o progresso', async () => {
    const tus: EnvioTus = vi.fn(async (o) => o.aoProgresso(50, 100))
    const progresso = vi.fn()
    const r = await enviarArquivo(arquivo, 'Agachamento', upload, progresso, tus)
    expect(r.ok).toBe(true)
    expect(progresso).toHaveBeenCalledWith(50)
    expect(tus).toHaveBeenCalledWith(
      expect.objectContaining({
        arquivo,
        endpoint: 'https://video.bunnycdn.com/tusupload',
        headers: {
          AuthorizationSignature: 'abc',
          AuthorizationExpire: '1700000000',
          VideoId: 'b1',
          LibraryId: '821401',
        },
        metadata: { filetype: 'video/mp4', title: 'Agachamento' },
      }),
    )
  })

  it('falha no envio vira mensagem amigável', async () => {
    const tus: EnvioTus = async () => {
      throw new Error('detalhe interno')
    }
    const r = await enviarArquivo(arquivo, 'A', upload, () => {}, tus)
    expect(r).toEqual({ ok: false, erro: 'O envio falhou. Confira a internet e tente de novo.' })
  })
})

describe('validarArquivo', () => {
  const arquivo = (tipo: string, tamanho: number) => {
    const f = new File(['x'], 'a', { type: tipo })
    Object.defineProperty(f, 'size', { value: tamanho })
    return f
  }

  it('aceita vídeo até 4 GB', () => {
    expect(LIMITE_BYTES).toBe(4 * 1024 ** 3)
    expect(validarArquivo(arquivo('video/mp4', LIMITE_BYTES))).toBeNull()
  })

  it('recusa o que não é vídeo', () => {
    expect(validarArquivo(arquivo('image/png', 10))).toBe('Escolha um arquivo de vídeo.')
    expect(validarArquivo(arquivo('', 10))).toBe('Escolha um arquivo de vídeo.')
  })

  it('recusa vídeo acima de 4 GB', () => {
    expect(validarArquivo(arquivo('video/mp4', LIMITE_BYTES + 1))).toBe(
      'O vídeo passa de 4 GB. Reduza o tamanho e tente de novo.',
    )
  })
})
