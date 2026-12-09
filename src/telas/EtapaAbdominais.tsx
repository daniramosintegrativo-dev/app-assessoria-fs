import type { SupabaseClient } from '@supabase/supabase-js'
import { useEffect, useState } from 'react'
import { LIMITE_ETAPA, lerEtapa, salvarEtapa } from '../lib/abdominais'
import { marcar } from '../lib/pendencias'

// Campo curto "etapa atual" do aluno nos abdominais (só o professor escreve).
export default function EtapaAbdominais({ cliente, alunoId }: { cliente: SupabaseClient; alunoId: string }) {
  const [etapa, setEtapa] = useState('')
  // Último valor gravado: base para saber o que está sem salvar.
  const [salva, setSalva] = useState('')
  const [carregando, setCarregando] = useState(true)
  const [erroLeitura, setErroLeitura] = useState(false)
  const [erro, setErro] = useState('')
  const [salvo, setSalvo] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const chave = `etapa:${alunoId}`

  useEffect(() => {
    let atual = true
    void lerEtapa(cliente, alunoId).then((r) => {
      if (!atual) return
      if (r.ok) {
        setEtapa(r.dados)
        setSalva(r.dados)
      } else setErroLeitura(true)
      setCarregando(false)
    })
    return () => {
      atual = false
    }
  }, [cliente, alunoId])

  useEffect(() => {
    marcar(chave, etapa !== salva)
  }, [chave, etapa, salva])

  // Ao sair da tela, nada fica pendente.
  useEffect(() => () => marcar(chave, false), [chave])

  async function salvar() {
    setErro('')
    setSalvo(false)
    setOcupado(true)
    const r = await salvarEtapa(cliente, alunoId, etapa)
    setOcupado(false)
    if (!r.ok) return setErro('Não foi possível salvar a etapa. Tente de novo.')
    setSalva(etapa)
    setSalvo(true)
  }

  if (carregando) return <p className="texto-secundario">Carregando…</p>
  // Sem ler a etapa não se oferece o campo: salvar por cima apagaria o valor.
  if (erroLeitura) return <p className="erro" role="alert">Não foi possível carregar a etapa.</p>

  return (
    <div className="treino">
      <label className="campo">
        Etapa atual nos abdominais
        <input
          type="text"
          maxLength={LIMITE_ETAPA}
          value={etapa}
          onChange={(e) => {
            setSalvo(false)
            setEtapa(e.target.value)
          }}
        />
      </label>
      <p className="texto-secundario">O aluno lê este texto no topo da página de abdominais. Não escreva dados de saúde.</p>
      {erro && <p className="erro" role="alert">{erro}</p>}
      <div className="linha">
        <button className="botao" type="button" disabled={ocupado} onClick={salvar}>Salvar etapa</button>
        {salvo && <span role="status">Etapa salva</span>}
      </div>
    </div>
  )
}
