import type { SupabaseClient } from '@supabase/supabase-js'
import { useEffect, useState } from 'react'
import {
  linkAssistirResposta,
  listarRespostas,
  rotuloResposta,
  type RespostaProfessor,
} from '../lib/respostasProfessor'
import { formatarDuracao } from '../lib/videos'
import { formatarData, listarVideosAluno, situacaoAluno, type VideoAluno } from '../lib/videosAluno'
import PlayerVideo from './PlayerVideo'

// Respostas em vídeo do professor, vistas pelo aluno: só assistir (não apaga).
// O RLS entrega só as respostas dele. Os vídeos dele servem para dizer a qual
// delas a resposta se refere.
export default function RespostasDoProfessor({ cliente, alunoId }: { cliente: SupabaseClient; alunoId: string }) {
  const [respostas, setRespostas] = useState<RespostaProfessor[]>([])
  const [videos, setVideos] = useState<VideoAluno[]>([])
  const [carregando, setCarregando] = useState(true)
  const [erroLista, setErroLista] = useState(false)
  const [erro, setErro] = useState('')
  const [player, setPlayer] = useState<string | null>(null)

  useEffect(() => {
    let atual = true
    void Promise.all([listarRespostas(cliente, alunoId), listarVideosAluno(cliente, alunoId)]).then(([r, v]) => {
      if (!atual) return
      if (r.ok) setRespostas(r.dados)
      else setErroLista(true)
      // Sem a lista de vídeos a resposta só perde a data do rótulo.
      if (v.ok) setVideos(v.dados)
      setCarregando(false)
    })
    return () => {
      atual = false
    }
  }, [cliente, alunoId])

  async function assistir(id: string) {
    setErro('')
    // Link novo a cada abertura: ele expira em 2 h.
    const r = await linkAssistirResposta(cliente, id)
    if (!r.ok) return setErro(r.erro)
    setPlayer(r.dados.url)
  }

  return (
    <section aria-labelledby="respostas-do-professor">
      <h2 id="respostas-do-professor">Respostas do professor</h2>
      {carregando ? (
        <p className="texto-secundario">Carregando…</p>
      ) : erroLista ? (
        <p className="erro" role="alert">Não foi possível carregar as respostas do professor. Tente de novo mais tarde.</p>
      ) : (
        <>
          {erro && <p className="erro" role="alert">{erro}</p>}
          {player && <PlayerVideo url={player} aoFechar={() => setPlayer(null)} />}
          {respostas.length === 0 ? (
            <p className="texto-secundario">O professor ainda não enviou vídeos para você.</p>
          ) : (
            <ul className="lista">
              {respostas.map((r) => (
                <li key={r.id} className="lista__item lista__item--coluna">
                  <div>
                    <strong>{formatarData(r.criado_em)}</strong>
                    <div>{rotuloResposta(r, videos)}</div>
                    {r.comentario && <div>{r.comentario}</div>}
                    <div className="texto-secundario">
                      <span>{situacaoAluno(r)}</span>
                      {r.duracao_segundos != null && ` · ${formatarDuracao(r.duracao_segundos)}`}
                    </div>
                  </div>
                  {r.pronto && (
                    <div className="linha">
                      <button className="botao botao--leve" type="button" onClick={() => assistir(r.id)}>Assistir</button>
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
