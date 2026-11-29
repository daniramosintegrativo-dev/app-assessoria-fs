// Player do Bunny embutido (iframe 16:9, largura total). O link vem da Edge
// Function e expira em 2 h; quem usa busca um novo a cada abertura.
export default function PlayerVideo({ url, aoFechar }: { url: string; aoFechar: () => void }) {
  return (
    <div className="player">
      <div className="player__quadro">
        <iframe
          title="Player de vídeo"
          src={url}
          allow="accelerometer; gyroscope; autoplay; encrypted-media; picture-in-picture"
          allowFullScreen
        />
      </div>
      <button className="botao botao--leve" type="button" onClick={aoFechar}>Fechar</button>
    </div>
  )
}
