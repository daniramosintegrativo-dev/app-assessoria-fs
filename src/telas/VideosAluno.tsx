import type { SupabaseClient } from '@supabase/supabase-js'
import { useEffect, useState } from 'react'
import type { Prateleira, Video } from '../lib/tipos'
import { formatarDuracao, linkAssistir, listarVideos, PRATELEIRAS } from '../lib/videos'
import PlayerVideo from './PlayerVideo'

// Vídeos do professor para o aluno: duas prateleiras em abas. O RLS já esconde
// o que não está publicado; o filtro aqui é só uma segunda camada.
export default function VideosAluno({ cliente }: { cliente: SupabaseClient }) {
  const [videos, setVideos] = useState<Video[]>([])
  const [carregando, setCarregando] = useState(true)
  const [erroLista, setErroLista] = useState(false)
  const [erro, setErro] = useState('')
  const [aba, setAba] = useState<Prateleira>('treino')
  const [player, setPlayer] = useState<string | null>(null)

  useEffect(() => {
    let atual = true
    void listarVideos(cliente).then((r) => {
      if (!atual) return
      if (r.ok) setVideos(r.dados.filter((v) => v.publicado && v.pronto))
      else setErroLista(true)
      setCarregando(false)
    })
    return () => {
      atual = false
    }
  }, [cliente])

  async function abrir(id: string) {
    setErro('')
    // Link novo a cada abertura: ele expira em 2 h.
    const r = await linkAssistir(cliente, id)
    if (!r.ok) return setErro(r.erro)
    setPlayer(r.dados.url)
  }

  if (carregando) return <p className="texto-secundario">Carregando…</p>
  if (erroLista) return <p className="erro" role="alert">Não foi possível carregar os vídeos. Tente de novo mais tarde.</p>

  const lista = videos.filter((v) => v.prateleira === aba)
  return (
    <section aria-label="Vídeos">
      <h2>Vídeos</h2>
      <div className="abas" role="tablist" aria-label="Prateleiras">
        {PRATELEIRAS.map((p) => (
          <button
            key={p.valor}
            className="botao botao--aba"
            type="button"
            role="tab"
            aria-selected={aba === p.valor}
            onClick={() => {
              setAba(p.valor)
              setPlayer(null)
              setErro('')
            }}
          >
            {p.rotulo}
          </button>
        ))}
      </div>
      {erro && <p className="erro" role="alert">{erro}</p>}
      {player && <PlayerVideo url={player} aoFechar={() => setPlayer(null)} />}
      {lista.length === 0 ? (
        <p className="texto-secundario">Ainda não há vídeos nesta prateleira.</p>
      ) : (
        <ul className="lista">
          {lista.map((v) => (
            <li key={v.id}>
              <button className="botao botao--leve video-botao" type="button" onClick={() => abrir(v.id)}>
                <strong>{v.titulo}</strong>
                {v.descricao && <span className="texto-secundario">{v.descricao}</span>}
                {v.duracao_segundos != null && <span className="texto-secundario">{formatarDuracao(v.duracao_segundos)}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
