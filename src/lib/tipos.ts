// Linha de public.perfis que o app lê (RLS: cada um só vê o que pode).
export type Perfil = {
  nome: string
  papel: 'professor' | 'aluno'
  ativo: boolean
  precisa_trocar_senha: boolean
  // Versão do aviso de privacidade aceita (null = ainda não aceitou).
  privacidade_versao: string | null
}

export type Aluno = { id: string; nome: string; email: string; ativo: boolean }

// Treino de um aluno: texto livre, identificado pela letra (A a D).
export type Treino = { letra: 'A' | 'B' | 'C' | 'D'; texto: string }

// Anotação de carga do aluno: um dia de treino (data AAAA-MM-DD), ligada a um treino.
export type Anotacao = { id: string; letra: Treino['letra']; data: string; texto: string }

// Vídeo do professor (arquivo no Bunny). Prateleiras: treino e consciência do movimento.
export type Prateleira = 'treino' | 'consciencia'
export type Video = {
  id: string
  titulo: string
  descricao: string
  prateleira: Prateleira
  publicado: boolean
  // O Bunny terminou de processar (só então dá para assistir).
  pronto: boolean
  duracao_segundos: number | null
}
