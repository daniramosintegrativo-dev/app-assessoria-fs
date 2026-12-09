import type { SupabaseClient } from '@supabase/supabase-js'
import { useEffect, useState } from 'react'
import { formatarDuracao } from '../lib/videos'
import {
  formatarData,
  linkAssistirAluno,
  listarVideosAluno,
  situacaoAluno,
  type VideoAluno,
} from '../lib/videosAluno'
import PlayerVideo from './PlayerVideo'

// Vídeos que o aluno enviou, na ficha dele (professor). Só leitura: assistir.
// A resposta em vídeo do professor é a issue 13.
export default function VideosDoAluno({ cliente, alunoId }: { cliente: SupabaseClient; alunoId: string }) {
  const [videos, setVideos] = useState<VideoAluno[]>([])
  const [carregando, setCarregando] = useState(true)
  const [erroLista, setErroLista] = useState(false)
  const [erro, setErro] = useState('')
  const [player, setPlayer] = useState<string | null>(null)

  useEffect(() => {
    let atual = true
    void listarVideosAluno(cliente, alunoId).then((r) => {
      if (!atual) return
      if (r.ok) setVideos(r.dados)
      else setErroLista(true)
      setCarregando(false)
    })
    return () => {
      atual = false
    }
  }, [cliente, alunoId])

  async function assistir(id: string) {
    setErro('')
    // Link novo a cada abertura: ele expira em 2 h.
    const r = await linkAssistirAluno(cliente, id)
    if (!r.ok) return setErro(r.erro)
    setPlayer(r.dados.url)
  }

  return (
    <section aria-labelledby="videos-do-aluno">
      <h2 id="videos-do-aluno">Vídeos do aluno</h2>
      {carregando ? (
        <p className="texto-secundario">Carregando…</p>
      ) : erroLista ? (
        <p className="erro" role="alert">Não foi possível carregar os vídeos do aluno. Tente de novo mais tarde.</p>
      ) : (
        <>
          {erro && <p className="erro" role="alert">{erro}</p>}
          {player && <PlayerVideo url={player} aoFechar={() => setPlayer(null)} />}
          {videos.length === 0 ? (
            <p className="texto-secundario">Este aluno ainda não enviou vídeos.</p>
          ) : (
            <ul className="lista">
              {videos.map((v) => (
                <li key={v.id} className="lista__item lista__item--coluna">
                  <div>
                    <strong>{formatarData(v.criado_em)}</strong>
                    {v.observacao && <div>{v.observacao}</div>}
                    <div className="texto-secundario">
                      <span>{situacaoAluno(v)}</span>
                      {v.duracao_segundos != null && ` · ${formatarDuracao(v.duracao_segundos)}`}
                    </div>
                  </div>
                  {v.pronto && (
                    <div className="linha">
                      <button className="botao botao--leve" type="button" onClick={() => assistir(v.id)}>Assistir</button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  )
}
