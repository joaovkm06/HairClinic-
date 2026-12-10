import { createServer } from 'node:http'
import { Readable } from 'node:stream'
import { handleApiRequest } from './api-handler.js'

const port = Number(process.env.PORT || process.env.API_PORT || 3001)
const host = process.env.API_HOST || '0.0.0.0'

const server = createServer(async (nodeRequest, nodeResponse) => {
  try {
    const headers = new Headers()
    for (const [name, value] of Object.entries(nodeRequest.headers)) {
      if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(', ') : value)
    }

    const method = nodeRequest.method || 'GET'
    const request = new Request(new URL(nodeRequest.url || '/', `http://${headers.get('host') || 'localhost'}`), {
      method,
      headers,
      ...(['GET', 'HEAD'].includes(method) ? {} : { body: Readable.toWeb(nodeRequest), duplex: 'half' }),
    })
    const response = await handleApiRequest(request)
    response.headers.forEach((value, name) => nodeResponse.setHeader(name, value))
    nodeResponse.writeHead(response.status)
    nodeResponse.end(Buffer.from(await response.arrayBuffer()))
  } catch (error) {
    console.error(error)
    nodeResponse.writeHead(500, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
    nodeResponse.end(JSON.stringify({ error: 'Erro interno na API.' }))
  }
})

server.listen(port, host, () => console.log(`HairClinic API disponível em http://${host}:${port}`))

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => server.close())
}
