import type { SupabaseClient } from '@supabase/supabase-js'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { marcar } from '../lib/pendencias'
import { EMAIL_CONTATO, RESPONSAVEL_DOCUMENTO, RESPONSAVEL_NOME } from '../lib/privacidade'
import { envioTus, formatarDuracao, type EnvioTus } from '../lib/videos'
import {
  apagarVideoAluno,
  atualizarStatusAluno,
  autorizarImagem,
  criarUploadAluno,
  enviarVideoAluno,
  formatarData,
  lerAutorizacaoImagem,
  lerDuracaoVideo,
  LIMITE_SEMANAL,
  linkAssistirAluno,
  listarVideosAluno,
  MOTIVO_APAGADO_ALUNO,
  restantesNaSemana,
  revogarImagem,
  situacaoAluno,
  validarDuracaoAluno,
  validarVideoAluno,
  type VideoAluno,
} from '../lib/videosAluno'
import PlayerVideo from './PlayerVideo'

const CHAVE_PENDENCIA = 'video-aluno-envio'

// "enviar" e "lerDuracao" existem para os testes trocarem o envio real (TUS)
// e a leitura do arquivo por falsos.
export default function MeusVideos({
  cliente,
  alunoId,
  enviar = envioTus,
  lerDuracao = lerDuracaoVideo,
  intervaloMs = 15000,
  maxMs = 10 * 60 * 1000,
}: {
  cliente: SupabaseClient
  alunoId: string
  enviar?: EnvioTus
  lerDuracao?: (arquivo: File) => Promise<number | null>
  // Depois do envio, consulta o status a cada 15 s por até 10 min (testes encurtam).
  intervaloMs?: number
  maxMs?: number
}) {
  const [videos, setVideos] = useState<VideoAluno[]>([])
  const [autorizado, setAutorizado] = useState(false)
  const [carregando, setCarregando] = useState(true)
  const [erroLista, setErroLista] = useState(false)
  const [erro, setErro] = useState('')
  const [aviso, setAviso] = useState('')
  const [observacao, setObservacao] = useState('')
  const [arquivo, setArquivo] = useState<File | null>(null)
  const [chaveArquivo, setChaveArquivo] = useState(0)
  // null = nada em andamento; número = % do envio.
  const [progresso, setProgresso] = useState<number | null>(null)
  const [ocupado, setOcupado] = useState<string | null>(null)
  const [player, setPlayer] = useState<string | null>(null)
  // Vídeo recém-enviado cujo status é consultado sozinho.
  const [acompanhando, setAcompanhando] = useState<string | null>(null)
  const consultando = useRef(false)

  const carregar = useCallback(
    () =>
      listarVideosAluno(cliente, alunoId).then((r) => {
        if (r.ok) setVideos(r.dados)
        else setErroLista(true)
      }),
    [cliente, alunoId],
  )

  useEffect(() => {
    let atual = true
    void Promise.all([lerAutorizacaoImagem(cliente, alunoId), carregar()]).then(([a]) => {
      if (!atual) return
      setAutorizado(a.ok && a.dados)
      setCarregando(false)
    })
    return () => {
      atual = false
      // Se a tela sair no meio do envio, não deixa a trava de recarregar ligada.
      marcar(CHAVE_PENDENCIA, false)
    }
  }, [cliente, alunoId, carregar])

  const restantes = restantesNaSemana(videos)

  // Acompanha o vídeo recém-enviado: consulta o servidor até ficar pronto, ser
  // apagado ou acabar o prazo (o webhook do Bunny também atualiza o banco).
  useEffect(() => {
    if (!acompanhando) return
    let consultas = 0
    const maximo = Math.ceil(maxMs / intervaloMs)
    const timer = setInterval(async () => {
      if (consultando.current) return
      if (++consultas > maximo) return setAcompanhando(null)
      consultando.current = true
      const r = await atualizarStatusAluno(cliente, acompanhando)
      consultando.current = false
      if (!r.ok) return
      if (r.dados.apagado) setErro(MOTIVO_APAGADO_ALUNO[r.dados.motivo])
      else if (r.dados.pronto) setAviso('Pronto! O professor já pode assistir.')
      else return
      setAcompanhando(null)
      await carregar()
    }, intervaloMs)
    return () => clearInterval(timer)
  }, [acompanhando, cliente, carregar, intervaloMs, maxMs])

  async function autorizar() {
    setErro('')
    setOcupado('autorizar')
    const r = await autorizarImagem(cliente)
    setOcupado(null)
    if (!r.ok) return setErro(r.erro)
    setAutorizado(true)
  }

  async function retirarAutorizacao() {
    if (!window.confirm('Retirar a autorização de imagem? Todos os seus vídeos serão apagados (do app e do Bunny) e não dá para desfazer.')) return
    setErro('')
    setAviso('')
    setOcupado('revogar')
    const r = await revogarImagem(cliente)
    setOcupado(null)
    if (!r.ok) return setErro(r.erro)
    setAcompanhando(null)
    setPlayer(null)
    setAutorizado(false)
    await carregar()
  }

  async function enviarVideo(e: FormEvent) {
    e.preventDefault()
    setErro('')
    setAviso('')
    if (!arquivo) return setErro('Escolha o arquivo de vídeo.')
    const problema = validarVideoAluno(arquivo) ?? validarDuracaoAluno(await lerDuracao(arquivo))
    if (problema) return setErro(problema)
    setProgresso(0)
    // Enquanto envia, o app não pode recarregar sozinho (perderia o envio).
    marcar(CHAVE_PENDENCIA, true)
    const criado = await criarUploadAluno(cliente, observacao.trim())
    if (!criado.ok) {
      marcar(CHAVE_PENDENCIA, false)
      setProgresso(null)
      return setErro(criado.erro)
    }
    const r = await enviarVideoAluno(arquivo, criado.dados, setProgresso, enviar)
    marcar(CHAVE_PENDENCIA, false)
    setProgresso(null)
    void carregar()
    if (!r.ok) {
      return setErro(`${r.erro} O vídeo ficou na lista como "Processando": apague e envie de novo.`)
    }
    setAviso('Vídeo enviado. Processando…')
    setAcompanhando(criado.dados.id)
    setObservacao('')
    setArquivo(null)
    setChaveArquivo((c) => c + 1) // limpa o campo de arquivo
  }

  async function verStatus(id: string) {
    setErro('')
    setAviso('')
    setOcupado(id)
    const r = await atualizarStatusAluno(cliente, id)
    setOcupado(null)
    if (!r.ok) return setErro(r.erro)
    if (r.dados.apagado) setErro(MOTIVO_APAGADO_ALUNO[r.dados.motivo])
    else setAviso(r.dados.pronto ? 'Pronto! O professor já pode assistir.' : 'Ainda processando. Tente de novo em instantes.')
    await carregar()
  }

  async function apagar(v: VideoAluno) {
    if (!window.confirm(`Apagar o vídeo de ${formatarData(v.criado_em)}? Ele some do app e do Bunny, e não dá para desfazer.`)) return
    setErro('')
    setAviso('')
    setOcupado(v.id)
    const r = await apagarVideoAluno(cliente, v.id)
    setOcupado(null)
    if (!r.ok) return setErro(r.erro)
    if (player) setPlayer(null)
    await carregar()
  }

  async function assistir(id: string) {
    setErro('')
    // Link novo a cada abertura: ele expira em 2 h.
    const r = await linkAssistirAluno(cliente, id)
    if (!r.ok) return setErro(r.erro)
    setPlayer(r.dados.url)
  }

  if (carregando) return <p className="texto-secundario">Carregando…</p>

  return (
    <section aria-labelledby="meus-videos">
      <h2 id="meus-videos">Meus vídeos para o professor</h2>

      {!autorizado ? (
        <section className="caixa" aria-label="Autorização de imagem">
          <h3>Autorização de imagem</h3>
          <p>Os vídeos que você enviar mostram sua imagem. Servem só para o professor avaliar seu treino. Só você e o professor veem.</p>
          <p>
            Ficam guardados no Bunny (Alemanha, com cópias em São Paulo, EUA e Singapura) enquanto você for aluno;
            quando você deixar de ser aluno, são apagados a pedido ou depois de 6 meses sem uso (a limpeza
            automática ainda está sendo implantada).
          </p>
          <p>
            Você pode apagar seus vídeos e retirar esta autorização quando quiser; ao retirar, todos os seus vídeos
            são apagados.
          </p>
          <p>Não fale nem mostre dados de saúde (dores, lesões, remédios) nos vídeos nem na observação.</p>
          <p>
            Responsável: {RESPONSAVEL_NOME} ({RESPONSAVEL_DOCUMENTO}), contato {EMAIL_CONTATO}. Veja também o aviso
            de privacidade.
          </p>
          {erro && <p className="erro" role="alert">{erro}</p>}
          <button className="botao" type="button" disabled={ocupado === 'autorizar'} onClick={autorizar}>
            Autorizo
          </button>
        </section>
      ) : (
        <form className="formulario" onSubmit={enviarVideo}>
          <p>
            {restantes > 0
              ? `Você ainda pode enviar ${restantes} ${restantes === 1 ? 'vídeo' : 'vídeos'} esta semana.`
              : `Você já enviou ${LIMITE_SEMANAL} vídeos esta semana.`}
          </p>
          <p className="texto-secundario">Até 1 minuto cada.</p>
          <label className="campo">
            Arquivo de vídeo
            <input key={chaveArquivo} type="file" accept="video/*" onChange={(e) => setArquivo(e.target.files?.[0] ?? null)} />
          </label>
          <label className="campo">
            Observação (opcional) — não escreva dados de saúde
            <textarea maxLength={500} rows={2} value={observacao} onChange={(e) => setObservacao(e.target.value)} />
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
          {erro && <p className="erro" role="alert">{erro}</p>}
          {aviso && <p role="status">{aviso}</p>}
          <button className="botao" type="submit" disabled={progresso !== null || restantes === 0}>Enviar vídeo</button>
          <button className="botao botao--leve" type="button" disabled={ocupado === 'revogar' || progresso !== null} onClick={retirarAutorizacao}>
            Retirar autorização de imagem
          </button>
        </form>
      )}

      {player && <PlayerVideo url={player} aoFechar={() => setPlayer(null)} />}

      {erroLista ? (
        <p className="erro" role="alert">Não foi possível carregar seus vídeos. Tente de novo mais tarde.</p>
      ) : videos.length === 0 ? (
        <p className="texto-secundario">Você ainda não enviou vídeos.</p>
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
                {v.pronto ? (
                  <button className="botao botao--leve" type="button" onClick={() => assistir(v.id)}>Assistir</button>
                ) : (
                  <button className="botao botao--leve" type="button" disabled={ocupado === v.id} onClick={() => verStatus(v.id)}>
                    Atualizar status
                  </button>
                )}
                <button className="botao botao--leve" type="button" disabled={ocupado === v.id} onClick={() => apagar(v)}>Apagar</button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
