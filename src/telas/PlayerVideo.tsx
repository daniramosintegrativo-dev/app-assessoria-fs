// Player do Bunny embutido (iframe 16:9, largura total). O link vem da Edge
// Function e expira em 2 h; quem usa busca um novo a cada abertura.
const PREFIXO_BUNNY = 'https://iframe.mediadelivery.net/embed/'

export default function PlayerVideo({ url, aoFechar }: { url: string; aoFechar: () => void }) {
  // Segunda camada: só embute endereço do player do Bunny (nunca outro site).
  const valido = url.startsWith(PREFIXO_BUNNY)
  return (
    <div className="player">
      {valido ? (
        <div className="player__quadro">
          <iframe
            title="Player de vídeo"
            src={url}
            allow="accelerometer; gyroscope; autoplay; encrypted-media; picture-in-picture"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
            loading="lazy"
          />
        </div>
      ) : (
        <p className="erro" role="alert">Não foi possível abrir o vídeo.</p>
      )}
      <button className="botao botao--leve" type="button" onClick={aoFechar}>Fechar</button>
    </div>
  )
}
