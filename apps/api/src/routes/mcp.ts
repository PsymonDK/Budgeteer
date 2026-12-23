import { FastifyInstance } from 'fastify'
import { createMcpHandler } from '@modelcontextprotocol/server'
import { requireApiToken } from '../plugins/authenticate'
import { createBudgeteerMcpServer, type ApiGet } from '../lib/mcpServer'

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
      const get: ApiGet = async (url) => {
        // Runs the route in-process. The caller's address keeps rate limiting per client.
        const res = await fastify.inject({ method: 'GET', url, headers: { authorization }, remoteAddress: request.ip })
        return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null }
      }

      const handler = createMcpHandler(
        () => createBudgeteerMcpServer({ get, userId: request.user.sub, version }),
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
