import { describe, it, expect } from 'vitest'
import { createUploadLink, UPLOAD_LINK_MINUTES, useUploadLink } from './receiptUploadLinks'

describe('receipt upload links', () => {
  const link = { householdId: 'h1', userId: 'u1', apiTokenId: 't1' }

  it('works once', () => {
    const secret = createUploadLink(link)
    expect(useUploadLink(secret)).toMatchObject(link)
    expect(useUploadLink(secret)).toBeNull()
    expect(useUploadLink('guess')).toBeNull()
  })

  it('stops working after a few minutes', () => {
    const end = UPLOAD_LINK_MINUTES * 60_000
    expect(useUploadLink(createUploadLink(link, 0), end - 1)).not.toBeNull()
    expect(useUploadLink(createUploadLink(link, 0), end)).toBeNull()
  })
})
