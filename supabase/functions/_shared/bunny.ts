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
      // Sem resposta em 10 s, desiste (a função não fica presa).
      signal: AbortSignal.timeout(10000),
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

    // null = o Bunny diz 404 (o vídeo não existe mais). Qualquer outro erro lança:
    // quem chama não pode confundir "fora do ar" com "não existe".
    async obterVideo(id: string): Promise<{ status: unknown; length: unknown; storageSize: unknown } | null> {
      const r = await chamar(`/${id}`, 'GET')
      if (r.status === 404) return null
      if (!r.ok) throw new Error('bunny')
      const { status, length, storageSize } = (await r.json()) as {
        status?: unknown
        length?: unknown
        storageSize?: unknown
      }
      return { status, length, storageSize }
    },

    // 404 = já não existe no Bunny: serve ao objetivo de apagar.
    async apagarVideo(id: string): Promise<void> {
      const r = await chamar(`/${id}`, 'DELETE')
      if (!r.ok && r.status !== 404) throw new Error('bunny')
    },
  }
}
