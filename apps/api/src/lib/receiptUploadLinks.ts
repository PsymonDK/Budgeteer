// One-time addresses an agent sends a receipt file to. MCP carries text, so a photo can't go
// through a tool call: the agent gets an address and sends the file from the computer it's on.
// Kept in memory: they last minutes, and an agent asks for a new one after a restart.
import crypto from 'crypto'
import { hashToken } from './sessions'

export const UPLOAD_LINK_MINUTES = 10

export interface UploadLink {
  householdId: string
  userId: string
  /** The access token that asked for it, which must still work when the file arrives */
  apiTokenId: string
  expiresAt: number
}

const links = new Map<string, UploadLink>()

export function createUploadLink(link: Omit<UploadLink, 'expiresAt'>, now = Date.now()): string {
  for (const [key, { expiresAt }] of links) if (expiresAt <= now) links.delete(key)
  const secret = crypto.randomBytes(32).toString('base64url')
  links.set(hashToken(secret), { ...link, expiresAt: now + UPLOAD_LINK_MINUTES * 60_000 })
  return secret
}

/** What the address is for, and makes it unusable. Null when it's unknown, used or expired. */
export function useUploadLink(secret: string, now = Date.now()): UploadLink | null {
  const key = hashToken(secret)
  const link = links.get(key)
  links.delete(key)
  return link && link.expiresAt > now ? link : null
}
