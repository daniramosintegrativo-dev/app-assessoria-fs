import type { SupabaseClient } from '@supabase/supabase-js'
import { useEffect, useState } from 'react'
import { LIMITE_PAGINA, lerEtapa, lerPagina, salvarPagina } from '../lib/abdominais'
import { marcar } from '../lib/pendencias'

const CHAVE_PENDENCIA = 'abdominais:pagina'

// Página única de abdominais, igual para todos. Aluno: lê (com a própria etapa
// no topo). Professor (`professor`): edita o texto. O RLS garante os dois papéis.
export default function Abdominais({
  cliente,
  alunoId,
  professor = false,
}: {
  cliente: SupabaseClient
  alunoId?: string
  professor?: boolean
}) {
  const [texto, setTexto] = useState('')
  // Último texto gravado: base para saber o que está sem salvar.
  const [salvoTexto, setSalvoTexto] = useState('')
  const [etapa, setEtapa] = useState('')
  const [carregando, setCarregando] = useState(true)
  const [erroLeitura, setErroLeitura] = useState(false)
  const [erro, setErro] = useState('')
  const [salvo, setSalvo] = useState(false)
  const [ocupado, setOcupado] = useState(false)

  useEffect(() => {
    let atual = true
    // O professor não precisa da etapa aqui (ela fica na ficha de cada aluno).
    const etapaLida = alunoId && !professor ? lerEtapa(cliente, alunoId) : Promise.resolve({ ok: true as const, dados: '' })
    void Promise.all([lerPagina(cliente), etapaLida]).then(([p, e]) => {
      if (!atual) return
      if (p.ok && e.ok) {
        setTexto(p.dados)
        setSalvoTexto(p.dados)
        setEtapa(e.dados)
      } else setErroLeitura(true)
      setCarregando(false)
    })
    return () => {
      atual = false
    }
  }, [cliente, alunoId, professor])

  // Texto diferente do gravado = pendência (bloqueia recarga automática do app).
  useEffect(() => {
    marcar(CHAVE_PENDENCIA, professor && texto !== salvoTexto)
  }, [professor, texto, salvoTexto])

  // Ao sair da tela, nada fica pendente.
  useEffect(() => () => marcar(CHAVE_PENDENCIA, false), [])

  async function salvar() {
    setErro('')
    setSalvo(false)
    setOcupado(true)
    const r = await salvarPagina(cliente, texto)
    setOcupado(false)
    if (!r.ok) return setErro('Não foi possível salvar. Tente de novo.')
    setSalvoTexto(texto)
    setSalvo(true)
  }

  if (carregando) return <p className="texto-secundario">Carregando…</p>
  if (erroLeitura) return <p className="erro" role="alert">Não foi possível carregar os abdominais. Tente de novo mais tarde.</p>

  if (professor) {
    return (
      <section>
        <h2>Abdominais</h2>
        <p className="texto-secundario">
          Esta página é igual para todos os alunos. Escreva a sequência de progressão e como progredir. Não escreva
          dados de saúde (dores, lesões, remédios).
        </p>
        <label className="campo">
          Página de abdominais
          <textarea
            className="treino__texto"
            maxLength={LIMITE_PAGINA}
            value={texto}
            onChange={(e) => {
              setSalvo(false)
              setTexto(e.target.value)
            }}
          />
        </label>
        {erro && <p className="erro" role="alert">{erro}</p>}
        <div className="linha">
          <button className="botao" type="button" disabled={ocupado} onClick={salvar}>Salvar</button>
          {salvo && <span role="status">Salvo</span>}
        </div>
      </section>
    )
  }

  return (
    <section>
      <h2>Abdominais</h2>
      <p>
        {etapa.trim() ? `Sua etapa atual: ${etapa}` : 'O professor ainda não definiu sua etapa.'}
      </p>
      {texto ? (
        <div className="ficha-texto" style={{ whiteSpace: 'pre-wrap' }}>{texto}</div>
      ) : (
        <p className="texto-secundario">O professor ainda não escreveu a página de abdominais.</p>
      )}
    </section>
  )
}
