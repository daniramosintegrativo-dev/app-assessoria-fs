import { describe, expect, it } from 'vitest'
import {
  assinaturaUpload,
  avaliarStatus,
  BIBLIOTECAS,
  ehBiblioteca,
  LIMITE_BYTES,
  lerPedido,
  PRAZO_LINK,
  PRAZO_UPLOAD,
  sha256Hex,
  statusPronto,
  urlAssistir,
} from './videos.ts'

const ID = '10000000-0000-4000-8000-000000000001'

describe('sha256Hex', () => {
  it('bate com o valor conhecido de "abc"', async () => {
    expect(await sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    )
  })
})

describe('assinaturaUpload', () => {
  it('é o SHA256 de biblioteca + chave + expiração + id do vídeo', async () => {
    // Valor calculado à parte: sha256("821401" + "chave" + "1700000000" + ID).
    expect(await assinaturaUpload('821401', 'chave', 1700000000, ID)).toBe(
      await sha256Hex(`821401chave1700000000${ID}`),
    )
    expect(await assinaturaUpload('821401', 'chave', 1700000000, ID)).toMatch(/^[0-9a-f]{64}$/)
  })
})

describe('urlAssistir', () => {
  it('monta o endereço do player com token e expiração', async () => {
    const url = await urlAssistir('821401', ID, 'segredo', 1700007200)
    const token = await sha256Hex(`segredo${ID}1700007200`)
    expect(url).toBe(
      `https://iframe.mediadelivery.net/embed/821401/${ID}?token=${token}&expires=1700007200`,
    )
  })
})

describe('statusPronto', () => {
  it('só o status 4 (finalizado) é pronto', () => {
    expect(statusPronto(4)).toBe(true)
    for (const s of [0, 1, 2, 3, 5, 6, 7, 8, undefined, '4']) expect(statusPronto(s)).toBe(false)
  })
})

describe('BIBLIOTECAS', () => {
  it('aulas usa a biblioteca 821401 e os segredos de AULAS', () => {
    expect(BIBLIOTECAS.aulas).toEqual({
      id: '821401',
      segredoChave: 'BUNNY_AULAS_API_KEY',
      segredoToken: 'BUNNY_AULAS_TOKEN_KEY',
    })
  })
})

describe('lerPedido', () => {
  it('criar_upload normaliza título, descrição e prateleira', () => {
    expect(
      lerPedido({ acao: 'criar_upload', titulo: '  Agachamento ', descricao: 'bom', prateleira: 'treino' }),
    ).toEqual({
      ok: true,
      pedido: { acao: 'criar_upload', titulo: 'Agachamento', descricao: 'bom', prateleira: 'treino' },
    })
  })

  it('descrição é opcional', () => {
    const r = lerPedido({ acao: 'criar_upload', titulo: 'A', prateleira: 'consciencia' })
    expect(r).toEqual({
      ok: true,
      pedido: { acao: 'criar_upload', titulo: 'A', descricao: '', prateleira: 'consciencia' },
    })
  })

  it('recusa título vazio, longo demais ou que não é texto', () => {
    for (const titulo of ['', '   ', 'x'.repeat(121), 5, null]) {
      expect(lerPedido({ acao: 'criar_upload', titulo, prateleira: 'treino' }).ok).toBe(false)
    }
    expect(lerPedido({ acao: 'criar_upload', titulo: 'x'.repeat(120), prateleira: 'treino' }).ok).toBe(true)
  })

  it('recusa descrição longa demais e prateleira inválida', () => {
    const base = { acao: 'criar_upload', titulo: 'A', prateleira: 'treino' }
    expect(lerPedido({ ...base, descricao: 'x'.repeat(2001) }).ok).toBe(false)
    expect(lerPedido({ ...base, descricao: 'x'.repeat(2000) }).ok).toBe(true)
    expect(lerPedido({ ...base, descricao: 3 }).ok).toBe(false)
    expect(lerPedido({ ...base, prateleira: 'nivel1' }).ok).toBe(false)
  })

  it('atualizar_status, apagar e assistir exigem UUID', () => {
    for (const acao of ['atualizar_status', 'apagar', 'assistir']) {
      expect(lerPedido({ acao, id: ID })).toEqual({ ok: true, pedido: { acao, id: ID } })
      expect(lerPedido({ acao, id: 'abc' }).ok).toBe(false)
      expect(lerPedido({ acao }).ok).toBe(false)
    }
  })

  it('recusa corpo que não é objeto e ação desconhecida', () => {
    for (const corpo of [null, 'x', 3, [], { acao: 'hackear' }, {}]) {
      expect(lerPedido(corpo).ok).toBe(false)
    }
  })
})

describe('prazos e limites', () => {
  it('upload vale 3 h, link 2 h e o arquivo vai até 4 GB', () => {
    expect(PRAZO_UPLOAD).toBe(3 * 3600)
    expect(PRAZO_LINK).toBe(2 * 3600)
    expect(LIMITE_BYTES).toBe(4 * 1024 ** 3)
  })
})

describe('ehBiblioteca', () => {
  it('só aceita chaves próprias de BIBLIOTECAS', () => {
    expect(ehBiblioteca('aulas')).toBe(true)
    for (const x of ['feedback', 'constructor', '__proto__', 'toString', 5, null]) {
      expect(ehBiblioteca(x)).toBe(false)
    }
  })
})

describe('avaliarStatus', () => {
  it('finalizado vira pronto, com a duração arredondada', () => {
    expect(avaliarStatus({ status: 4, length: 900.4, storageSize: 1000 })).toEqual({
      apagar: false, pronto: true, duracao: 900,
    })
  })

  it('em processamento não é pronto e duração inválida vira null', () => {
    expect(avaliarStatus({ status: 3, length: -1, storageSize: 10 })).toEqual({
      apagar: false, pronto: false, duracao: null,
    })
  })

  it('arquivo acima de 4 GB manda apagar', () => {
    expect(avaliarStatus({ status: 2, length: 0, storageSize: LIMITE_BYTES + 1 })).toEqual({
      apagar: true, motivo: 'grande_demais',
    })
    expect(avaliarStatus({ status: 2, length: 0, storageSize: LIMITE_BYTES }).apagar).toBe(false)
  })

  it('falha no Bunny (status 5 ou 6) manda apagar', () => {
    for (const status of [5, 6]) {
      expect(avaliarStatus({ status, length: 0, storageSize: 0 })).toEqual({ apagar: true, motivo: 'falha' })
    }
  })
})
