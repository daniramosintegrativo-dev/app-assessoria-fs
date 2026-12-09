import { describe, expect, it, vi } from 'vitest'
import { criarBunny } from './bunny.ts'

const ID = '10000000-0000-4000-8000-000000000001'

function falso(resposta: { status: number; corpo?: unknown } | Error) {
  return vi.fn(async (_url: string, _init?: RequestInit) => {
    if (resposta instanceof Error) throw resposta
    return new Response(resposta.corpo === undefined ? null : JSON.stringify(resposta.corpo), {
      status: resposta.status,
    })
  })
}

describe('criarBunny', () => {
  it('criarVideo faz POST com AccessKey e devolve o guid', async () => {
    const f = falso({ status: 200, corpo: { guid: ID } })
    const bunny = criarBunny(f, '821401', 'chave-api')
    expect(await bunny.criarVideo('Meu vídeo')).toBe(ID)
    const [url, init] = f.mock.calls[0]
    expect(url).toBe('https://video.bunnycdn.com/library/821401/videos')
    expect(init!.method).toBe('POST')
    expect((init!.headers as Record<string, string>).AccessKey).toBe('chave-api')
    expect(JSON.parse(init!.body as string)).toEqual({ title: 'Meu vídeo' })
  })

  it('criarVideo falha se o Bunny recusar ou não devolver guid', async () => {
    await expect(criarBunny(falso({ status: 401 }), '1', 'k').criarVideo('x')).rejects.toThrow()
    await expect(criarBunny(falso({ status: 200, corpo: {} }), '1', 'k').criarVideo('x')).rejects.toThrow()
    await expect(criarBunny(falso(new Error('rede')), '1', 'k').criarVideo('x')).rejects.toThrow()
  })

  it('obterVideo devolve status e duração', async () => {
    const f = falso({ status: 200, corpo: { status: 4, length: 900, storageSize: 5000, guid: ID } })
    const r = await criarBunny(f, '821401', 'k').obterVideo(ID)
    expect(r).toEqual({ status: 4, length: 900, storageSize: 5000 })
    expect(f.mock.calls[0][0]).toBe(`https://video.bunnycdn.com/library/821401/videos/${ID}`)
  })

  it('obterVideo devolve null quando o Bunny diz 404 (o vídeo não existe mais)', async () => {
    expect(await criarBunny(falso({ status: 404 }), '1', 'k').obterVideo(ID)).toBeNull()
  })

  it('obterVideo falha em qualquer outro erro HTTP (não confundir com "não existe")', async () => {
    for (const status of [401, 403, 429, 500, 503]) {
      await expect(criarBunny(falso({ status }), '1', 'k').obterVideo(ID)).rejects.toThrow()
    }
  })

  it('apagarVideo usa DELETE e tolera 404', async () => {
    const f = falso({ status: 200, corpo: { success: true } })
    await criarBunny(f, '821401', 'k').apagarVideo(ID)
    expect(f.mock.calls[0][1]?.method).toBe('DELETE')
    await expect(criarBunny(falso({ status: 404 }), '1', 'k').apagarVideo(ID)).resolves.toBeUndefined()
    await expect(criarBunny(falso({ status: 500 }), '1', 'k').apagarVideo(ID)).rejects.toThrow()
  })

  it('toda chamada tem prazo (timeout) para não ficar presa', async () => {
    const f = falso({ status: 200, corpo: { guid: ID, status: 4, length: 1 } })
    const bunny = criarBunny(f, '1', 'k')
    await bunny.criarVideo('x')
    await bunny.obterVideo(ID)
    await bunny.apagarVideo(ID)
    expect(f.mock.calls).toHaveLength(3)
    for (const [, init] of f.mock.calls) expect(init!.signal).toBeInstanceOf(AbortSignal)
  })
})
