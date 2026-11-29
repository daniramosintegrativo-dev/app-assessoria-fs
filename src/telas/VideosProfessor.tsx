import type { SupabaseClient } from '@supabase/supabase-js'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { marcar } from '../lib/pendencias'
import type { Prateleira, Video } from '../lib/tipos'
import {
  apagarVideo,
  atualizarStatus,
  criarUpload,
  enviarArquivo,
  envioTus,
  formatarDuracao,
  linkAssistir,
  listarVideos,
  MOTIVO_APAGADO,
  PRATELEIRAS,
  salvarVideo,
  validarArquivo,
  type EnvioTus,
} from '../lib/videos'
import PlayerVideo from './PlayerVideo'

const CHAVE_PENDENCIA = 'video-envio'

// Sem arquivo: ainda processando no Bunny. Com arquivo: publicado ou oculto.
const situacao = (v: Video) => (!v.pronto ? 'Processando' : v.publicado ? 'Publicado' : 'Oculto')

type Edicao = { id: string; titulo: string; descricao: string; prateleira: Prateleira }

// "enviar" existe para os testes trocarem o envio real (TUS) por um falso.
export default function VideosProfessor({ cliente, enviar = envioTus }: { cliente: SupabaseClient; enviar?: EnvioTus }) {
  const [videos, setVideos] = useState<Video[]>([])
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [aviso, setAviso] = useState('')
  // Formulário de novo vídeo.
  const [titulo, setTitulo] = useState('')
  const [descricao, setDescricao] = useState('')
  const [prateleira, setPrateleira] = useState<Prateleira>('treino')
  const [arquivo, setArquivo] = useState<File | null>(null)
  const [chaveArquivo, setChaveArquivo] = useState(0)
  // null = nada em andamento; número = % do envio.
  const [progresso, setProgresso] = useState<number | null>(null)
  // Vídeo recém-enviado que o Bunny ainda processa.
  const [processandoId, setProcessandoId] = useState<string | null>(null)
  const [edicao, setEdicao] = useState<Edicao | null>(null)
  const [ocupado, setOcupado] = useState<string | null>(null)
  const [player, setPlayer] = useState<string | null>(null)

  const carregar = useCallback(
    () =>
      listarVideos(cliente).then((r) => {
        if (r.ok) setVideos(r.dados)
        else setErro(r.erro)
        setCarregando(false)
      }),
    [cliente],
  )

  useEffect(() => {
    void carregar()
    // Se a tela sair no meio do envio, não deixa a trava de recarregar ligada.
    return () => marcar(CHAVE_PENDENCIA, false)
  }, [carregar])

  async function enviarVideo(e: FormEvent) {
    e.preventDefault()
    setErro('')
    setAviso('')
    if (!arquivo) return setErro('Escolha o arquivo de vídeo.')
    const problema = validarArquivo(arquivo)
    if (problema) return setErro(problema)
    setProgresso(0)
    // Enquanto envia, o app não pode recarregar sozinho (perderia o envio).
    marcar(CHAVE_PENDENCIA, true)
    const nomeVideo = titulo.trim()
    const criado = await criarUpload(cliente, { titulo: nomeVideo, descricao, prateleira })
    if (!criado.ok) {
      marcar(CHAVE_PENDENCIA, false)
      setProgresso(null)
      return setErro(criado.erro)
    }
    const r = await enviarArquivo(arquivo, nomeVideo, criado.dados, setProgresso, enviar)
    marcar(CHAVE_PENDENCIA, false)
    setProgresso(null)
    void carregar()
    if (!r.ok) {
      return setErro(`${r.erro} O vídeo ficou na lista como "Processando": apague e envie de novo.`)
    }
    setProcessandoId(criado.dados.id)
    setTitulo('')
    setDescricao('')
    setArquivo(null)
    setChaveArquivo((c) => c + 1) // limpa o campo de arquivo
  }

  async function verStatus(id: string) {
    setErro('')
    setAviso('')
    setOcupado(id)
    const r = await atualizarStatus(cliente, id)
    setOcupado(null)
    if (!r.ok) return setErro(r.erro)
    if (r.dados.apagado) {
      // O servidor removeu o vídeo (grande demais ou falha no Bunny).
      if (id === processandoId) setProcessandoId(null)
      setErro(MOTIVO_APAGADO[r.dados.motivo])
    } else if (r.dados.pronto) {
      if (id === processandoId) setProcessandoId(null)
      setAviso('Pronto! Agora é só publicar.')
    } else {
      setAviso('Ainda processando. Tente de novo em instantes.')
    }
    await carregar()
  }

  // Grava uma mudança simples e recarrega a lista.
  async function mudar(id: string, mudanca: Parameters<typeof salvarVideo>[2]) {
    setErro('')
    setAviso('')
    setOcupado(id)
    const r = await salvarVideo(cliente, id, mudanca)
    setOcupado(null)
    if (!r.ok) return setErro(r.erro)
    setEdicao(null)
    await carregar()
  }

  async function apagar(v: Video) {
    if (!window.confirm(`Apagar "${v.titulo}"? O vídeo some do app e do Bunny, e não dá para desfazer.`)) return
    setErro('')
    setAviso('')
    setOcupado(v.id)
    const r = await apagarVideo(cliente, v.id)
    setOcupado(null)
    if (!r.ok) return setErro(r.erro)
    if (v.id === processandoId) setProcessandoId(null)
    await carregar()
  }

  async function assistir(id: string) {
    setErro('')
    const r = await linkAssistir(cliente, id)
    if (!r.ok) return setErro(r.erro)
    setPlayer(r.dados.url)
  }

  return (
    <section>
      <h2>Novo vídeo</h2>
      <form className="formulario" onSubmit={enviarVideo}>
        <label className="campo">
          Título
          <input type="text" maxLength={120} required value={titulo} onChange={(e) => setTitulo(e.target.value)} />
        </label>
        <label className="campo">
          Descrição
          <textarea maxLength={2000} rows={3} value={descricao} onChange={(e) => setDescricao(e.target.value)} />
        </label>
        <label className="campo">
          Prateleira
          <select value={prateleira} onChange={(e) => setPrateleira(e.target.value as Prateleira)}>
            {PRATELEIRAS.map((p) => (
              <option key={p.valor} value={p.valor}>{p.rotulo}</option>
            ))}
          </select>
        </label>
        <label className="campo">
          Arquivo de vídeo
          <input key={chaveArquivo} type="file" accept="video/*" onChange={(e) => setArquivo(e.target.files?.[0] ?? null)} />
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
        {processandoId && progresso === null && (
          <div role="status">
            <p>Processando no Bunny…</p>
            <button className="botao botao--leve" type="button" disabled={ocupado === processandoId} onClick={() => verStatus(processandoId)}>
              Atualizar status
            </button>
          </div>
        )}
        {erro && <p className="erro" role="alert">{erro}</p>}
        {aviso && <p role="status">{aviso}</p>}
        <button className="botao" type="submit" disabled={progresso !== null}>Enviar vídeo</button>
      </form>

      {player && <PlayerVideo url={player} aoFechar={() => setPlayer(null)} />}

      {PRATELEIRAS.map((p) => {
        const daPrateleira = videos.filter((v) => v.prateleira === p.valor)
        return (
          <section key={p.valor} aria-labelledby={`prateleira-${p.valor}`}>
            <h2 id={`prateleira-${p.valor}`}>{p.rotulo}</h2>
            {carregando ? (
              <p className="texto-secundario">Carregando…</p>
            ) : daPrateleira.length === 0 ? (
              <p className="texto-secundario">Nenhum vídeo nesta prateleira.</p>
            ) : (
              <ul className="lista">
                {daPrateleira.map((v) => (
                  <li key={v.id} className="lista__item lista__item--coluna">
                    {edicao?.id === v.id ? (
                      <div className="formulario">
                        <label className="campo">
                          Título do vídeo
                          <input type="text" maxLength={120} value={edicao.titulo} onChange={(e) => setEdicao({ ...edicao, titulo: e.target.value })} />
                        </label>
                        <label className="campo">
                          Descrição do vídeo
                          <textarea maxLength={2000} rows={3} value={edicao.descricao} onChange={(e) => setEdicao({ ...edicao, descricao: e.target.value })} />
                        </label>
                        <label className="campo">
                          Prateleira do vídeo
                          <select value={edicao.prateleira} onChange={(e) => setEdicao({ ...edicao, prateleira: e.target.value as Prateleira })}>
                            {PRATELEIRAS.map((o) => (
                              <option key={o.valor} value={o.valor}>{o.rotulo}</option>
                            ))}
                          </select>
                        </label>
                        <div className="linha">
                          <button
                            className="botao"
                            type="button"
                            disabled={ocupado === v.id || !edicao.titulo.trim()}
                            onClick={() => mudar(v.id, { titulo: edicao.titulo.trim(), descricao: edicao.descricao, prateleira: edicao.prateleira })}
                          >
                            Salvar
                          </button>
                          <button className="botao botao--leve" type="button" onClick={() => setEdicao(null)}>Cancelar</button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div>
                          <strong>{v.titulo}</strong>
                          <div className="texto-secundario">
                            <span>{situacao(v)}</span>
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
                          <button
                            className="botao botao--leve"
                            type="button"
                            disabled={ocupado === v.id || !v.pronto}
                            onClick={() => mudar(v.id, { publicado: !v.publicado })}
                          >
                            {v.publicado ? 'Ocultar' : 'Publicar'}
                          </button>
                          <button
                            className="botao botao--leve"
                            type="button"
                            onClick={() => setEdicao({ id: v.id, titulo: v.titulo, descricao: v.descricao, prateleira: v.prateleira })}
                          >
                            Editar
                          </button>
                          <button className="botao botao--leve" type="button" disabled={ocupado === v.id} onClick={() => apagar(v)}>Apagar</button>
                        </div>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )
      })}
    </section>
  )
}
