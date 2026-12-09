import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { haPendencias } from '../lib/pendencias'
import { criarClienteFalso } from '../test/clienteFalso'
import Abdominais from './Abdominais'

afterEach(() => vi.restoreAllMocks())

describe('Abdominais (aluno)', () => {
  function abrirAluno(opcoes: Parameters<typeof criarClienteFalso>[0]) {
    const { cliente } = criarClienteFalso(opcoes)
    render(<Abdominais cliente={cliente} alunoId="ana" />)
  }

  it('mostra a etapa do aluno e o texto, só para ler', async () => {
    abrirAluno({ abdominais: 'Etapa 1: prancha\nEtapa 2: roda', etapas: { ana: 'Etapa 2' } })
    expect(await screen.findByText('Sua etapa atual: Etapa 2')).toBeInTheDocument()
    const texto = screen.getByText(/Etapa 1: prancha/)
    expect(texto.textContent).toBe('Etapa 1: prancha\nEtapa 2: roda')
    expect(texto).toHaveStyle({ whiteSpace: 'pre-wrap' })
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Salvar' })).not.toBeInTheDocument()
  })

  it('sem etapa definida, avisa que o professor ainda não definiu', async () => {
    abrirAluno({ abdominais: 'texto', etapas: { outra: 'Etapa 9' } })
    expect(await screen.findByText('O professor ainda não definiu sua etapa.')).toBeInTheDocument()
    expect(screen.queryByText(/Etapa 9/)).not.toBeInTheDocument()
  })

  it('etapa só com espaços conta como não definida', async () => {
    abrirAluno({ abdominais: 'texto', etapas: { ana: '   ' } })
    expect(await screen.findByText('O professor ainda não definiu sua etapa.')).toBeInTheDocument()
  })

  it('página vazia mostra aviso', async () => {
    abrirAluno({ abdominais: '' })
    expect(await screen.findByText('O professor ainda não escreveu a página de abdominais.')).toBeInTheDocument()
  })

  it('erro ao carregar mostra mensagem', async () => {
    abrirAluno({ falhaConsultaAbdominais: true })
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível carregar os abdominais.')
  })
})

describe('Abdominais (professor)', () => {
  function abrirProfessor(opcoes: Parameters<typeof criarClienteFalso>[0]) {
    const { cliente } = criarClienteFalso(opcoes)
    return render(<Abdominais cliente={cliente} professor />)
  }

  it('mostra o editor com o texto atual e o lembrete de saúde', async () => {
    abrirProfessor({ abdominais: 'texto atual' })
    expect(await screen.findByLabelText('Página de abdominais')).toHaveValue('texto atual')
    expect(screen.getByText(/Não escreva dados de saúde/)).toBeInTheDocument()
    expect(screen.queryByText(/Sua etapa atual/)).not.toBeInTheDocument()
  })

  it('salva e só então mostra "Salvo"; editar de novo some com o aviso', async () => {
    const { cliente } = criarClienteFalso({ abdominais: '' })
    render(<Abdominais cliente={cliente} professor />)
    const caixa = await screen.findByLabelText('Página de abdominais')
    await userEvent.type(caixa, 'prancha 3x30s')
    expect(screen.queryByText('Salvo')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(await screen.findByText('Salvo')).toBeInTheDocument()
    await userEvent.type(caixa, '!')
    expect(screen.queryByText('Salvo')).not.toBeInTheDocument()
  })

  it('não mostra "Salvo" quando o banco não afetou a linha', async () => {
    abrirProfessor({ abdominais: 'a', semEfeitoAbdominais: true })
    await userEvent.type(await screen.findByLabelText('Página de abdominais'), 'b')
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível salvar. Tente de novo.')
    expect(screen.queryByText('Salvo')).not.toBeInTheDocument()
  })

  it('erro do banco ao salvar mostra mensagem', async () => {
    abrirProfessor({ abdominais: 'a', falhaAbdominais: true })
    await userEvent.type(await screen.findByLabelText('Página de abdominais'), 'b')
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível salvar. Tente de novo.')
  })

  it('marca pendência enquanto há texto não salvo e limpa ao salvar ou sair', async () => {
    const { cliente } = criarClienteFalso({ abdominais: 'a' })
    const { unmount } = render(<Abdominais cliente={cliente} professor />)
    const caixa = await screen.findByLabelText('Página de abdominais')
    expect(haPendencias()).toBe(false)
    await userEvent.type(caixa, 'b')
    expect(haPendencias()).toBe(true)
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    await screen.findByText('Salvo')
    expect(haPendencias()).toBe(false)
    await userEvent.type(caixa, 'c')
    expect(haPendencias()).toBe(true)
    unmount()
    expect(haPendencias()).toBe(false)
  })
})
