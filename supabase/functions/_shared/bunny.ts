// Chamadas HTTP à API do Bunny Stream, com fetch injetável (testável sem rede).
// Erros não carregam detalhes do Bunny: quem chama devolve mensagem genérica.
const API = 'https://video.bunnycdn.com'

export type FetchFn = (url: string, init?: RequestInit) => Promise<Response>

export function criarBunny(fetchFn: FetchFn, biblioteca: string, chaveApi: string) {
  const chamar = async (caminho: string, metodo: string, corpo?: unknown) => {
    const resposta = await fetchFn(`${API}/library/${biblioteca}/videos${caminho}`, {
      method: metodo,
      headers: {
        AccessKey: chaveApi,
        accept: 'application/json',
        ...(corpo === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    })
    return resposta
  }

  return {
    // Cria o "espaço" do vídeo; o arquivo é enviado depois, direto do celular.
    async criarVideo(titulo: string): Promise<string> {
      const r = await chamar('', 'POST', { title: titulo })
      if (!r.ok) throw new Error('bunny')
      const { guid } = (await r.json()) as { guid?: unknown }
      if (typeof guid !== 'string') throw new Error('bunny')
      return guid
    },

    async obterVideo(id: string): Promise<{ status: unknown; length: unknown }> {
      const r = await chamar(`/${id}`, 'GET')
      if (!r.ok) throw new Error('bunny')
      const { status, length } = (await r.json()) as { status?: unknown; length?: unknown }
      return { status, length }
    },

    // 404 = já não existe no Bunny: serve ao objetivo de apagar.
    async apagarVideo(id: string): Promise<void> {
      const r = await chamar(`/${id}`, 'DELETE')
      if (!r.ok && r.status !== 404) throw new Error('bunny')
    },
  }
}
