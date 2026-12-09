import type { SupabaseClient } from '@supabase/supabase-js'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { marcar } from '../lib/pendencias'
import {
  apagarResposta,
  atualizarStatusResposta,
  criarUploadResposta,
  enviarVideoResposta,
  LIMITE_COMENTARIO,
  linkAssistirResposta,
  listarRespostas,
  type RespostaProfessor as Resposta,
} from '../lib/respostasProfessor'
import { envioTus, formatarDuracao, MOTIVO_APAGADO, validarArquivo, type EnvioTus } from '../lib/videos'
import { formatarData, situacaoAluno } from '../lib/videosAluno'
import PlayerVideo from './PlayerVideo'

const CHAVE_PENDENCIA = 'resposta-professor-envio'

// null = resposta avulsa; texto = id do vídeo do aluno ao qual a resposta se liga.
export type AlvoResposta = { videoId: string | null }

// dd/mm de um instante (São Paulo): tira o ano de "dd/mm/aaaa".
const diaMes = (iso: string) => formatarData(iso).slice(0, 5)

// Respostas em vídeo do professor a um aluno: formulário de envio (aberto pela
// ficha em `alvo`) e lista das já enviadas. "enviar" existe para os testes
// trocarem o envio real (TUS) por um falso.
export default function RespostaProfessor({
  cliente,
  alunoId,
  videosDoAluno,
  alvo,
  aoFechar,
  enviar = envioTus,
  intervaloMs = 15000,
  maxMs = 10 * 60 * 1000,
}: {
  cliente: SupabaseClient
  alunoId: string
  videosDoAluno: { id: string; criado_em: string }[]
  alvo: AlvoResposta | null
  aoFechar: () => void
  enviar?: EnvioTus
  // Depois do envio, consulta o status a cada 15 s por até 10 min (testes encurtam).
  intervaloMs?: number
  maxMs?: number
}) {
  const [respostas, setRespostas] = useState<Resposta[]>([])
  const [carregando, setCarregando] = useState(true)
  const [erroLista, setErroLista] = useState(false)
  const [erro, setErro] = useState('')
  const [aviso, setAviso] = useState('')
  const [comentario, setComentario] = useState('')
  const [arquivo, setArquivo] = useState<File | null>(null)
  const [chaveArquivo, setChaveArquivo] = useState(0)
  // null = nada em andamento; número = % do envio.
  const [progresso, setProgresso] = useState<number | null>(null)
  const [ocupado, setOcupado] = useState<string | null>(null)
  const [player, setPlayer] = useState<string | null>(null)
  // Resposta recém-enviada cujo status é consultado sozinho.
  const [acompanhando, setAcompanhando] = useState<string | null>(null)
  const consultando = useRef(false)
  const campoArquivo = useRef<HTMLInputElement>(null)

  const carregar = useCallback(
    () =>
      listarRespostas(cliente, alunoId).then((r) => {
        if (r.ok) setRespostas(r.dados)
        else setErroLista(true)
        setCarregando(false)
      }),
    [cliente, alunoId],
  )

  useEffect(() => {
    void carregar()
    // Se a tela sair no meio do envio, não deixa a trava de recarregar ligada.
    return () => marcar(CHAVE_PENDENCIA, false)
  }, [carregar])

  // Ao abrir o formulário, leva o foco ao campo do arquivo (a ficha é longa).
  useEffect(() => {
    if (alvo) campoArquivo.current?.focus()
  }, [alvo])

  // Acompanha a resposta recém-enviada até ficar pronta, ser apagada ou acabar o prazo.
  useEffect(() => {
    if (!acompanhando) return
    let consultas = 0
    const maximo = Math.ceil(maxMs / intervaloMs)
    const timer = setInterval(async () => {
      if (consultando.current) return
      if (++consultas > maximo) return setAcompanhando(null)
      consultando.current = true
      const r = await atualizarStatusResposta(cliente, acompanhando)
      consultando.current = false
      if (!r.ok) return
      if (r.dados.apagado) {
        setAviso('')
        setErro(MOTIVO_APAGADO[r.dados.motivo])
      } else if (r.dados.pronto) setAviso('Pronto! O aluno já pode assistir.')
      else return
      setAcompanhando(null)
      await carregar()
    }, intervaloMs)
    return () => clearInterval(timer)
  }, [acompanhando, cliente, carregar, intervaloMs, maxMs])

  async function enviarResposta(e: FormEvent) {
    e.preventDefault()
    if (!alvo) return
    setErro('')
    setAviso('')
    if (!arquivo) return setErro('Escolha o arquivo de vídeo.')
    const problema = validarArquivo(arquivo)
    if (problema) return setErro(problema)
    setProgresso(0)
    // Enquanto envia, o app não pode recarregar sozinho (perderia o envio).
    marcar(CHAVE_PENDENCIA, true)
    const criado = await criarUploadResposta(cliente, { alunoId, videoAlunoId: alvo.videoId, comentario: comentario.trim() })
    if (!criado.ok) {
      marcar(CHAVE_PENDENCIA, false)
      setProgresso(null)
      return setErro(criado.erro)
    }
    const r = await enviarVideoResposta(arquivo, criado.dados, setProgresso, enviar)
    marcar(CHAVE_PENDENCIA, false)
    setProgresso(null)
    void carregar()
    if (!r.ok) {
      return setErro(`${r.erro} A resposta ficou na lista como "Processando": apague e envie de novo.`)
    }
    setAviso('Vídeo enviado. Processando…')
    setAcompanhando(criado.dados.id)
    setComentario('')
    setArquivo(null)
    setChaveArquivo((c) => c + 1) // limpa o campo de arquivo
    aoFechar()
  }

  async function verStatus(id: string) {
    setErro('')
    setAviso('')
    setOcupado(id)
    const r = await atualizarStatusResposta(cliente, id)
    setOcupado(null)
    if (!r.ok) return setErro(r.erro)
    if (r.dados.apagado) setErro(MOTIVO_APAGADO[r.dados.motivo])
    else setAviso(r.dados.pronto ? 'Pronto! O aluno já pode assistir.' : 'Ainda processando. Tente de novo em instantes.')
    await carregar()
  }

  async function apagar(r: Resposta) {
    if (!window.confirm(`Apagar a resposta de ${formatarData(r.criado_em)}? Ela some do app e do Bunny, e não dá para desfazer.`)) return
    setErro('')
    setAviso('')
    setOcupado(r.id)
    const feito = await apagarResposta(cliente, r.id)
    setOcupado(null)
    if (!feito.ok) return setErro(feito.erro)
    if (r.id === acompanhando) setAcompanhando(null)
    setPlayer(null)
    await carregar()
  }

  async function assistir(id: string) {
    setErro('')
    // Link novo a cada abertura: ele expira em 2 h.
    const r = await linkAssistirResposta(cliente, id)
    if (!r.ok) return setErro(r.erro)
    setPlayer(r.dados.url)
  }

  const rotuloLigada = (id: string) => {
    const v = videosDoAluno.find((x) => x.id === id)
    return v ? `Ligada ao vídeo de ${diaMes(v.criado_em)}` : 'Ligada a um vídeo do aluno'
  }
  const videoLigado = alvo?.videoId ? videosDoAluno.find((v) => v.id === alvo.videoId) : undefined

  return (
    <section aria-labelledby="respostas-em-video">
      <h3 id="respostas-em-video">Respostas em vídeo</h3>

      {alvo && (
        <form className="formulario" onSubmit={enviarResposta}>
          <p><strong>{alvo.videoId
            ? `Resposta ao vídeo ${videoLigado ? `de ${diaMes(videoLigado.criado_em)}` : 'do aluno'}`
            : 'Vídeo avulso para este aluno'}</strong></p>
          <label className="campo">
            Arquivo de vídeo
            <input ref={campoArquivo} key={chaveArquivo} type="file" accept="video/*" onChange={(e) => setArquivo(e.target.files?.[0] ?? null)} />
          </label>
          <label className="campo">
            Comentário (opcional) — não escreva dados de saúde
            <textarea maxLength={LIMITE_COMENTARIO} rows={3} value={comentario} onChange={(e) => setComentario(e.target.value)} />
          </label>
          {progresso !== null && (
            <div>
              <div className="barra" role="progressbar" aria-label="Envio do vídeo" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progresso}>
                <div className="barra__cheia" style={{ width: `${progresso}%` }} />
              </div>
              <p className="texto-secundario">{progresso}%</p>
              <p className="texto-secundario">Não feche o app até terminar.</p>
            </div>
          )}
          <div className="linha">
            <button className="botao" type="submit" disabled={progresso !== null}>Enviar resposta</button>
            <button className="botao botao--leve" type="button" disabled={progresso !== null} onClick={aoFechar}>Cancelar</button>
          </div>
        </form>
      )}

      {erro && <p className="erro" role="alert">{erro}</p>}
      {aviso && <p role="status">{aviso}</p>}
      {player && <PlayerVideo url={player} aoFechar={() => setPlayer(null)} />}

      {carregando ? (
        <p className="texto-secundario">Carregando…</p>
      ) : erroLista ? (
        <p className="erro" role="alert">Não foi possível carregar as respostas. Tente de novo mais tarde.</p>
      ) : respostas.length === 0 ? (
        <p className="texto-secundario">Nenhuma resposta em vídeo enviada.</p>
      ) : (
        <ul className="lista">
          {respostas.map((r) => (
            <li key={r.id} data-testid="resposta" className="lista__item lista__item--coluna">
              <div>
                <strong>{formatarData(r.criado_em)}</strong>
                {r.comentario && <div>{r.comentario}</div>}
                <div className="texto-secundario">
                  {r.video_aluno_id ? rotuloLigada(r.video_aluno_id) : 'Avulsa'}
                  {' · '}
                  <span>{situacaoAluno(r)}</span>
                  {r.duracao_segundos != null && ` · ${formatarDuracao(r.duracao_segundos)}`}
                </div>
              </div>
              <div className="linha">
                {r.pronto ? (
                  <button className="botao botao--leve" type="button" onClick={() => assistir(r.id)}>Assistir</button>
                ) : (
                  <button className="botao botao--leve" type="button" disabled={ocupado === r.id} onClick={() => verStatus(r.id)}>
                    Atualizar status
                  </button>
                )}
                <button className="botao botao--leve" type="button" disabled={ocupado === r.id} onClick={() => apagar(r)}>Apagar resposta</button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
