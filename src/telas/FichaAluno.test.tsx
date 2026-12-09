import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Treino } from '../lib/tipos'
import { criarClienteFalso } from '../test/clienteFalso'
import { haPendencias } from '../lib/pendencias'
import FichaAluno from './FichaAluno'

const ana = { id: 'id-ana', nome: 'Ana Souza', email: 'ana@x.com', ativo: true }

function abrir(treinos: Treino[] = [], falhaTreinos = false, semEfeitoTreinos = false) {
  const voltar = vi.fn()
  const { cliente, falso } = criarClienteFalso({ treinos, falhaTreinos, semEfeitoTreinos })
  const { unmount } = render(<FichaAluno cliente={cliente} aluno={ana} aoVoltar={voltar} />)
  return { falso, voltar, desmontar: unmount }
}

afterEach(() => vi.restoreAllMocks())

describe('FichaAluno: vídeos do aluno', () => {
  it('mostra a seção "Vídeos do aluno" só com os vídeos dele', async () => {
    const { cliente } = criarClienteFalso({
      videosAluno: [
        { id: 'v1', aluno_id: 'id-ana', observacao: 'agachamento', pronto: true, duracao_segundos: 30, criado_em: '2026-12-08T12:00:00Z' },
        { id: 'v2', aluno_id: 'outro', observacao: 'de outro', pronto: true, duracao_segundos: 30, criado_em: '2026-12-08T12:00:00Z' },
      ],
    })
    render(<FichaAluno cliente={cliente} aluno={ana} aoVoltar={vi.fn()} />)
    expect(await screen.findByRole('heading', { name: 'Vídeos do aluno' })).toBeInTheDocument()
    expect(await screen.findByText('agachamento')).toBeInTheDocument()
    expect(screen.queryByText('de outro')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Apagar' })).not.toBeInTheDocument()
  })
})

describe('FichaAluno: etapa nos abdominais', () => {
  function abrirEtapa(opcoes: Parameters<typeof criarClienteFalso>[0] = {}) {
    const { cliente, falso } = criarClienteFalso(opcoes)
    render(<FichaAluno cliente={cliente} aluno={ana} aoVoltar={vi.fn()} />)
    return falso
  }

  it('mostra a etapa atual do aluno, com lembrete de saúde', async () => {
    abrirEtapa({ etapas: { 'id-ana': 'Etapa 2', outro: 'Etapa 9' } })
    const campo = await screen.findByLabelText('Etapa atual nos abdominais')
    expect(campo).toHaveValue('Etapa 2')
    expect(campo).toHaveAttribute('maxlength', '200')
    expect(screen.getByText(/Não escreva dados de saúde/)).toBeInTheDocument()
  })

  it('sem etapa definida o campo vem vazio', async () => {
    abrirEtapa()
    expect(await screen.findByLabelText('Etapa atual nos abdominais')).toHaveValue('')
  })

  it('salva a etapa e só mostra "Etapa salva" com o banco confirmando', async () => {
    abrirEtapa()
    await userEvent.type(await screen.findByLabelText('Etapa atual nos abdominais'), 'Etapa 3')
    expect(screen.queryByText('Etapa salva')).not.toBeInTheDocument()
    expect(haPendencias()).toBe(true)
    await userEvent.click(screen.getByRole('button', { name: 'Salvar etapa' }))
    expect(await screen.findByText('Etapa salva')).toBeInTheDocument()
    expect(haPendencias()).toBe(false)
  })

  it('mostra erro e não mostra "Etapa salva" quando a gravação falha ou não afeta linha', async () => {
    for (const opcoes of [{ falhaAbdominais: true }, { semEfeitoAbdominais: true }]) {
      const { unmount } = render(
        <FichaAluno cliente={criarClienteFalso(opcoes).cliente} aluno={ana} aoVoltar={vi.fn()} />,
      )
      await userEvent.type(await screen.findByLabelText('Etapa atual nos abdominais'), 'x')
      await userEvent.click(screen.getByRole('button', { name: 'Salvar etapa' }))
      expect(await screen.findByText('Não foi possível salvar a etapa. Tente de novo.')).toBeInTheDocument()
      expect(screen.queryByText('Etapa salva')).not.toBeInTheDocument()
      unmount()
    }
  })

  it('erro ao carregar a etapa avisa e não deixa salvar por cima', async () => {
    abrirEtapa({ falhaConsultaAbdominais: true })
    expect(await screen.findByText('Não foi possível carregar a etapa.')).toBeInTheDocument()
    expect(screen.queryByLabelText('Etapa atual nos abdominais')).not.toBeInTheDocument()
  })
})

describe('FichaAluno', () => {
  it('mostra o título, os treinos existentes em ordem e o botão Voltar', async () => {
    const { voltar } = abrir([
      { letra: 'B', texto: 'supino' },
      { letra: 'A', texto: 'agachamento' },
    ])
    expect(await screen.findByRole('heading', { name: 'Ficha de Ana Souza' })).toBeInTheDocument()
    // O campo de etapa (input) não é um treino: só os textareas contam.
    const caixas = screen.getAllByRole('textbox').filter((c) => c.tagName === 'TEXTAREA')
    expect(caixas.map((c) => (c as HTMLTextAreaElement).value)).toEqual(['agachamento', 'supino'])
    expect(screen.getByLabelText('Treino A')).toHaveValue('agachamento')
    await userEvent.click(screen.getByRole('button', { name: 'Voltar' }))
    expect(voltar).toHaveBeenCalled()
  })

  it('sem treinos, oferece só "Adicionar treino A" e cria o treino', async () => {
    abrir()
    await userEvent.click(await screen.findByRole('button', { name: 'Adicionar treino A' }))
    expect(await screen.findByLabelText('Treino A')).toHaveValue('')
    expect(screen.getByRole('button', { name: 'Adicionar treino B' })).toBeInTheDocument()
  })

  it('salva o texto e indica "Salvo"', async () => {
    const { falso } = abrir([{ letra: 'A', texto: '' }])
    const caixa = await screen.findByLabelText('Treino A')
    await userEvent.type(caixa, 'remada 4x10')
    await userEvent.click(screen.getByRole('button', { name: 'Salvar treino A' }))
    expect(await screen.findByText('Salvo')).toBeInTheDocument()
    expect(falso.from).toHaveBeenCalledWith('treinos')
    // Recarregar mostra o que foi gravado.
    expect(caixa).toHaveValue('remada 4x10')
  })

  it('adiciona até o D e não oferece E', async () => {
    abrir([{ letra: 'A', texto: '' }])
    for (const letra of ['B', 'C', 'D']) {
      await userEvent.click(await screen.findByRole('button', { name: `Adicionar treino ${letra}` }))
    }
    expect(await screen.findByLabelText('Treino D')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Adicionar treino/ })).not.toBeInTheDocument()
  })

  it('remove só o último treino, com confirmação', async () => {
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(true)
    abrir([
      { letra: 'A', texto: '' },
      { letra: 'B', texto: '' },
    ])
    expect(await screen.findByRole('button', { name: 'Remover treino B' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Remover treino A' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Remover treino B' }))
    expect(confirmar).toHaveBeenCalledWith(expect.stringContaining('Treino B'))
    expect(screen.queryByLabelText('Treino B')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Treino A')).toBeInTheDocument()
  })

  it('não remove se o professor cancelar', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    abrir([{ letra: 'A', texto: '' }])
    await userEvent.click(await screen.findByRole('button', { name: 'Remover treino A' }))
    expect(screen.getByLabelText('Treino A')).toBeInTheDocument()
  })

  it('mostra mensagem de erro quando não consegue salvar', async () => {
    abrir([{ letra: 'A', texto: '' }], true)
    await userEvent.click(await screen.findByRole('button', { name: 'Salvar treino A' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível salvar')
    expect(screen.queryByText('Salvo')).not.toBeInTheDocument()
  })

  it('trata como erro o salvar que não afeta nenhuma linha', async () => {
    abrir([{ letra: 'A', texto: '' }], false, true)
    await userEvent.click(await screen.findByRole('button', { name: 'Salvar treino A' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível salvar')
    expect(screen.queryByText('Salvo')).not.toBeInTheDocument()
  })

  it('trata como erro o remover que não afeta nenhuma linha', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    abrir([{ letra: 'A', texto: '' }], false, true)
    await userEvent.click(await screen.findByRole('button', { name: 'Remover treino A' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível remover')
    expect(screen.getByLabelText('Treino A')).toBeInTheDocument()
  })

  it('texto alterado e não salvo conta como pendência; salvar limpa', async () => {
    abrir([{ letra: 'A', texto: 'x' }])
    const caixa = await screen.findByLabelText('Treino A')
    expect(haPendencias()).toBe(false)
    await userEvent.type(caixa, 'y')
    expect(haPendencias()).toBe(true)
    await userEvent.click(screen.getByRole('button', { name: 'Salvar treino A' }))
    expect(await screen.findByText('Salvo')).toBeInTheDocument()
    expect(haPendencias()).toBe(false)
  })

  it('voltar ao texto salvo desfaz a pendência; falha ao salvar a mantém', async () => {
    abrir([{ letra: 'A', texto: 'x' }], true)
    const caixa = await screen.findByLabelText('Treino A')
    await userEvent.type(caixa, 'y')
    await userEvent.click(screen.getByRole('button', { name: 'Salvar treino A' }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(haPendencias()).toBe(true)
    await userEvent.type(caixa, '{Backspace}')
    expect(haPendencias()).toBe(false)
  })

  it('remover o treino limpa a pendência', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    abrir([{ letra: 'A', texto: 'x' }])
    await userEvent.type(await screen.findByLabelText('Treino A'), 'y')
    await userEvent.click(screen.getByRole('button', { name: 'Remover treino A' }))
    await screen.findByText('Este aluno ainda não tem treinos.')
    expect(haPendencias()).toBe(false)
  })

  it('sair da tela limpa a pendência', async () => {
    const { desmontar } = abrir([{ letra: 'A', texto: 'x' }])
    await userEvent.type(await screen.findByLabelText('Treino A'), 'y')
    expect(haPendencias()).toBe(true)
    desmontar()
    expect(haPendencias()).toBe(false)
  })

  it('mostra as anotações do aluno só para leitura, depois dos treinos', async () => {
    const { cliente } = criarClienteFalso({
      treinos: [{ letra: 'A', texto: 'agachamento' }],
      anotacoes: [{ id: '1', letra: 'A', data: '2026-10-20', texto: 'agachamento 40 kg' }],
    })
    render(<FichaAluno cliente={cliente} aluno={ana} aoVoltar={vi.fn()} />)
    expect(await screen.findByRole('heading', { name: 'Anotações do aluno' })).toBeInTheDocument()
    expect(await screen.findByText('agachamento 40 kg')).toBeInTheDocument()
    // Só os campos dos treinos são editáveis; as anotações não ganham botões.
    expect(screen.queryByRole('button', { name: /anotação/i })).not.toBeInTheDocument()
    expect(screen.getAllByRole('textbox').filter((c) => c.tagName === 'TEXTAREA')).toHaveLength(1)
  })
})
