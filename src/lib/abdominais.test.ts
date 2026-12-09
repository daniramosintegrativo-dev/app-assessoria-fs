import { describe, expect, it } from 'vitest'
import { criarClienteFalso } from '../test/clienteFalso'
import { ERRO_PADRAO } from './treinos'
import { lerEtapa, lerPagina, salvarEtapa, salvarPagina } from './abdominais'

describe('página de abdominais', () => {
  it('lê o texto da página', async () => {
    const { cliente } = criarClienteFalso({ abdominais: 'Etapa 1: prancha' })
    expect(await lerPagina(cliente)).toEqual({ ok: true, dados: 'Etapa 1: prancha' })
  })

  it('erro de leitura devolve a mensagem padrão', async () => {
    const { cliente } = criarClienteFalso({ falhaConsultaAbdominais: true })
    expect(await lerPagina(cliente)).toEqual({ ok: false, erro: ERRO_PADRAO })
  })

  it('salva o texto e confere que a linha foi afetada', async () => {
    const { cliente, falso } = criarClienteFalso({ abdominais: 'antigo' })
    expect(await salvarPagina(cliente, 'novo')).toEqual({ ok: true, dados: null })
    expect(await lerPagina(cliente)).toEqual({ ok: true, dados: 'novo' })
    expect(falso.from).toHaveBeenCalledWith('abdominais')
  })

  it('nenhuma linha afetada (RLS bloqueou) conta como erro', async () => {
    const { cliente } = criarClienteFalso({ abdominais: 'antigo', semEfeitoAbdominais: true })
    expect(await salvarPagina(cliente, 'novo')).toEqual({ ok: false, erro: ERRO_PADRAO })
  })

  it('erro do banco ao salvar devolve a mensagem padrão', async () => {
    const { cliente } = criarClienteFalso({ falhaAbdominais: true })
    expect(await salvarPagina(cliente, 'novo')).toEqual({ ok: false, erro: ERRO_PADRAO })
  })
})

describe('etapa do aluno', () => {
  it('lê a etapa; sem linha, devolve vazio', async () => {
    const { cliente } = criarClienteFalso({ etapas: { ana: 'etapa 2' } })
    expect(await lerEtapa(cliente, 'ana')).toEqual({ ok: true, dados: 'etapa 2' })
    expect(await lerEtapa(cliente, 'bia')).toEqual({ ok: true, dados: '' })
  })

  it('erro de leitura devolve a mensagem padrão', async () => {
    const { cliente } = criarClienteFalso({ falhaConsultaAbdominais: true })
    expect(await lerEtapa(cliente, 'ana')).toEqual({ ok: false, erro: ERRO_PADRAO })
  })

  it('salva por upsert (cria ou troca) e confere a linha', async () => {
    const { cliente } = criarClienteFalso({ etapas: { ana: 'etapa 2' } })
    expect(await salvarEtapa(cliente, 'ana', 'etapa 3')).toEqual({ ok: true, dados: null })
    expect(await salvarEtapa(cliente, 'bia', 'etapa 1')).toEqual({ ok: true, dados: null })
    expect(await lerEtapa(cliente, 'ana')).toEqual({ ok: true, dados: 'etapa 3' })
    expect(await lerEtapa(cliente, 'bia')).toEqual({ ok: true, dados: 'etapa 1' })
  })

  it('nenhuma linha afetada ou erro do banco contam como erro', async () => {
    const a = criarClienteFalso({ semEfeitoAbdominais: true })
    expect(await salvarEtapa(a.cliente, 'ana', 'x')).toEqual({ ok: false, erro: ERRO_PADRAO })
    const b = criarClienteFalso({ falhaAbdominais: true })
    expect(await salvarEtapa(b.cliente, 'ana', 'x')).toEqual({ ok: false, erro: ERRO_PADRAO })
  })
})
