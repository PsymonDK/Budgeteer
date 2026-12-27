import { FastifyInstance, FastifyRequest } from 'fastify'
import { createMcpHandler } from '@modelcontextprotocol/server'
import { requireApiToken } from '../plugins/authenticate'
import { createBudgeteerMcpServer, type ApiCall } from '../lib/mcpServer'

/** Where the agent reached the API, for an address it can send a file to. The web container's nginx passes the /api prefix. */
function apiAddress(request: FastifyRequest): string {
  const prefix = request.headers['x-forwarded-prefix']
  return `${request.protocol}://${request.host}${typeof prefix === 'string' && /^(\/[\w-]+)+$/.test(prefix) ? prefix : ''}`
}

/**
 * /mcp — the Model Context Protocol endpoint for AI agents (Streamable HTTP, no session kept).
 * In Docker it's reached through the web container as /api/mcp.
 */
export async function mcpRoutes(fastify: FastifyInstance, { version }: { version: string }) {
  fastify.route({
    method: ['GET', 'POST', 'DELETE'],
    url: '/mcp',
    preHandler: requireApiToken,
    handler: async (request, reply) => {
      const authorization = request.headers.authorization!
      const api: ApiCall = async (method, url, body) => {
        // Runs the route in-process. The caller's address keeps rate limiting per client.
        const res = await fastify.inject({ method, url, headers: { authorization }, remoteAddress: request.ip, ...(body && { payload: body }) })
        return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null }
      }

      const handler = createMcpHandler(
        () => createBudgeteerMcpServer({ api, userId: request.user.sub, version, address: apiAddress(request), canWrite: request.apiToken!.scope === 'WRITE' }),
        { onerror: (err) => request.log.warn({ err }, 'MCP request failed') },
      )
      // Ends an open stream when the client goes away
      const abort = new AbortController()
      reply.raw.on('close', () => abort.abort())

      const headers = new Headers()
      for (const [name, value] of Object.entries(request.headers)) {
        if (typeof value === 'string' && name !== 'content-length' && name !== 'transfer-encoding' && name !== 'connection') headers.set(name, value)
      }
      const response = await handler.fetch(
        new Request('http://budgeteer/mcp', {
          method: request.method,
          headers,
          signal: abort.signal,
          ...(request.method === 'POST' && { body: JSON.stringify(request.body ?? null) }),
        }),
      )
      return reply.send(response)
    },
  })
}
