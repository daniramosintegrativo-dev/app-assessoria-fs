import type { SupabaseClient } from '@supabase/supabase-js'
import { useEffect, useState } from 'react'
import { envioTus, formatarDuracao, type EnvioTus } from '../lib/videos'
import {
  formatarData,
  linkAssistirAluno,
  listarVideosAluno,
  situacaoAluno,
  type VideoAluno,
} from '../lib/videosAluno'
import PlayerVideo from './PlayerVideo'
import RespostaProfessor, { type AlvoResposta } from './RespostaProfessor'

// Vídeos que o aluno enviou, na ficha dele (professor): assistir e responder em
// vídeo (ligada ao vídeo do aluno ou avulsa). Não apaga o vídeo do aluno.
// "enviar", "intervaloMs" e "maxMs" existem para os testes (ver RespostaProfessor).
export default function VideosDoAluno({
  cliente,
  alunoId,
  enviar = envioTus,
  intervaloMs,
  maxMs,
}: {
  cliente: SupabaseClient
  alunoId: string
  enviar?: EnvioTus
  intervaloMs?: number
  maxMs?: number
}) {
  const [videos, setVideos] = useState<VideoAluno[]>([])
  const [carregando, setCarregando] = useState(true)
  const [erroLista, setErroLista] = useState(false)
  const [erro, setErro] = useState('')
  const [player, setPlayer] = useState<string | null>(null)
  // Formulário de resposta aberto (null = fechado).
  const [alvo, setAlvo] = useState<AlvoResposta | null>(null)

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
                  <div className="linha">
                    {v.pronto && (
                      <button className="botao botao--leve" type="button" onClick={() => assistir(v.id)}>Assistir</button>
                    )}
                    <button className="botao botao--leve" type="button" onClick={() => setAlvo({ videoId: v.id })}>
                      Responder com vídeo
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <button className="botao botao--leve" type="button" onClick={() => setAlvo({ videoId: null })}>
            Enviar vídeo avulso para este aluno
          </button>
          <RespostaProfessor
            cliente={cliente}
            alunoId={alunoId}
            videosDoAluno={videos}
            alvo={alvo}
            aoFechar={() => setAlvo(null)}
            enviar={enviar}
            intervaloMs={intervaloMs}
            maxMs={maxMs}
          />
        </>
      )}
    </section>
  )
}
