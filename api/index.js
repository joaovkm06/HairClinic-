import { handleApiRequest } from '../server/api-handler.js'

export default {
  async fetch(request) {
    const url = new URL(request.url)
    const route = url.searchParams.get('route')
    if (!route) return Response.json({ error: 'Rota não informada.' }, { status: 400 })

    url.pathname = `/api/${route}`
    url.searchParams.delete('route')
    return handleApiRequest(new Request(url, request))
  },
}
