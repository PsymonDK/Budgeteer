import { useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { toast } from 'sonner'
import { api, mcpUrl } from '../../api/client'
import { qk } from '../../api/queryKeys'
import type { ApiToken, CreatedApiToken } from '../../api/types'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { CopyField } from '../../components/CopyField'
import { FormError } from '../../components/FormError'
import { PageLoader } from '../../components/LoadingSpinner'
import { Modal } from '../../components/Modal'
import { getApiError } from '../../lib/apiError'
import { inputClass, primaryBtn, primaryBtnSm, secondaryBtn } from '../../lib/styles'
import { AgentChangesCard } from './AgentChangesCard'
import { cardClass } from './cardClass'

const EXPIRY_OPTIONS = [
  { value: '30', label: '30 days' },
  { value: '90', label: '90 days' },
  { value: '365', label: '1 year' },
  { value: '', label: 'Never' },
]

const SCOPE_OPTIONS: { value: ApiToken['scope']; label: string; hint: string }[] = [
  { value: 'READ', label: 'Read only', hint: "Sees your budget, but can't change anything." },
  {
    value: 'WRITE',
    label: 'Read and make changes',
    hint: 'Can also enter your income, jobs, expenses and savings, and mark payments as paid. The agent is told to show you each change and wait for your yes in the chat. Budgeteer can\'t check that it asked, but lists every change here so you can undo it.',
  },
]

const labelClass = 'block text-xs font-medium text-gray-400 mb-1'
const formatDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' })

// ── Tab 4: Access tokens ─────────────────────────────────────────────────────

export function AccessTokensTab() {
  const queryClient = useQueryClient()
  const [showCreate, setShowCreate] = useState(false)
  const [created, setCreated] = useState<CreatedApiToken | null>(null)
  const [revokeTarget, setRevokeTarget] = useState<ApiToken | null>(null)

  const { data: tokens = [], isLoading, isLoadingError } = useQuery({
    queryKey: qk.apiTokens(),
    queryFn: async () => (await api.get<ApiToken[]>('/users/me/api-tokens')).data,
  })

  const revokeMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/users/me/api-tokens/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: qk.apiTokens() })
      setRevokeTarget(null)
      toast.success('Token revoked')
    },
    onError: (err) => toast.error(getApiError(err, 'Failed to revoke the token')),
  })

  return (
    <div className="space-y-6">
      <div className={cardClass}>
        <div className="flex flex-col sm:flex-row items-start justify-between gap-4 mb-4">
          <div>
            <h2 className="text-base font-semibold">Access tokens</h2>
            <p className="text-xs text-gray-500 mt-1">
              Let an AI agent or a script read your budget, and enter payslips and expenses for you if you allow it. A token
              sees what you see in your households. What an agent reads is sent to its AI provider, unless the model runs on your own hardware.
            </p>
          </div>
          <button onClick={() => setShowCreate(true)} className={`${primaryBtnSm} shrink-0 flex items-center gap-1.5`}>
            <Plus size={14} /> New token
          </button>
        </div>

        {isLoadingError ? null : isLoading ? (
          <PageLoader />
        ) : tokens.length === 0 ? (
          <p className="text-sm text-gray-500">No tokens yet.</p>
        ) : (
          <ul className="space-y-2">
            {tokens.map((token) => (
              <li key={token.id} className="flex items-center justify-between gap-3 bg-gray-800 rounded-lg px-4 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">
                    {token.name} <span className="font-mono text-xs font-normal text-gray-500">{token.hint}…</span>
                  </p>
                  <p className="text-xs text-gray-500 mt-0.5">
                    {token.scope === 'WRITE' ? 'Can make changes' : 'Read only'}
                    {' · '}
                    {token.isExpired
                      ? <span className="text-red-400">Expired {formatDate(token.expiresAt!)}</span>
                      : token.expiresAt ? `Expires ${formatDate(token.expiresAt)}` : 'Never expires'}
                    {' · '}
                    {token.lastUsedAt ? `Last used ${formatDate(token.lastUsedAt)}` : 'Never used'}
                  </p>
                </div>
                <button onClick={() => setRevokeTarget(token)} className="shrink-0 text-xs text-gray-400 hover:text-red-400 transition-colors">
                  Revoke
                </button>
              </li>
            ))}
          </ul>
        )}

        {showCreate && (
          <CreateTokenModal
            onClose={() => setShowCreate(false)}
            onCreated={(token) => {
              queryClient.invalidateQueries({ queryKey: qk.apiTokens() })
              setShowCreate(false)
              setCreated(token)
            }}
          />
        )}

        {created && <CreatedTokenModal token={created} onClose={() => setCreated(null)} />}

        {revokeTarget && (
          <ConfirmDialog
            title="Revoke token"
            onClose={() => setRevokeTarget(null)}
            onConfirm={() => revokeMutation.mutate(revokeTarget.id)}
            confirmLabel={revokeMutation.isPending ? 'Revoking…' : 'Revoke'}
            pending={revokeMutation.isPending}
          >
            <p className="text-sm text-gray-400 mb-4">
              Whatever uses <span className="text-white font-medium">{revokeTarget.name}</span> loses access right away. This can't be undone.
            </p>
          </ConfirmDialog>
        )}
      </div>
      <AgentChangesCard />
    </div>
  )
}

function CreateTokenModal({ onClose, onCreated }: { onClose: () => void; onCreated: (token: CreatedApiToken) => void }) {
  const [name, setName] = useState('')
  const [scope, setScope] = useState<ApiToken['scope']>('READ')
  const [expiry, setExpiry] = useState('365')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')

  const createMutation = useMutation({
    mutationFn: async () => (await api.post<CreatedApiToken>('/users/me/api-tokens', {
      name,
      scope,
      expiresInDays: expiry ? Number(expiry) : null,
      currentPassword: password,
    })).data,
    onSuccess: onCreated,
    onError: (err) => setError(getApiError(err, 'Failed to create the token')),
  })

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError('')
    if (!name.trim()) { setError('Name is required'); return }
    createMutation.mutate()
  }

  return (
    <Modal title="New access token" onClose={onClose} size="sm">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="token-name" className={labelClass}>Name</label>
          <input id="token-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={100}
            placeholder="e.g. Claude Code on my laptop" className={inputClass} autoFocus />
        </div>
        <fieldset>
          <legend className={labelClass}>What it may do</legend>
          <div className="space-y-2">
            {SCOPE_OPTIONS.map((o) => (
              <label key={o.value} className="flex items-start gap-2.5 cursor-pointer">
                <input type="radio" name="token-scope" value={o.value} checked={scope === o.value} onChange={() => setScope(o.value)} className="mt-1 shrink-0" />
                <span>
                  <span className="block text-sm">{o.label}</span>
                  <span className="block text-xs text-gray-500">{o.hint}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <div>
          <label htmlFor="token-expiry" className={labelClass}>Expires after</label>
          <select id="token-expiry" value={expiry} onChange={(e) => setExpiry(e.target.value)} className={inputClass}>
            {EXPIRY_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="token-password" className={labelClass}>Your password</label>
          <input id="token-password" type="password" autoComplete="current-password" value={password}
            onChange={(e) => setPassword(e.target.value)} className={inputClass} required />
          <p className="text-xs text-gray-500 mt-1">Changing your password later revokes all your tokens.</p>
        </div>
        <FormError message={error} />
        <div className="flex gap-3">
          <button type="submit" disabled={createMutation.isPending} className={`flex-1 ${primaryBtn}`}>
            {createMutation.isPending ? 'Creating…' : 'Create token'}
          </button>
          <button type="button" onClick={onClose} className={`flex-1 ${secondaryBtn}`}>Cancel</button>
        </div>
      </form>
    </Modal>
  )
}

function CreatedTokenModal({ token, onClose }: { token: CreatedApiToken; onClose: () => void }) {
  const url = mcpUrl()
  return (
    <Modal title="Token created" onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm text-gray-400">Copy it now. For safety it isn't shown again.</p>
        <CopyField id="created-token" label="Token" value={token.token} />
        <CopyField
          id="created-claude"
          label="Command for Claude Code"
          value={`claude mcp add --scope user --transport http budgeteer ${url} --header "Authorization: Bearer ${token.token}"`}
        />
        <CopyField id="created-url" label="MCP address for other agents" value={url} />
        <p className="text-xs text-gray-500">
          Other agents need a "Streamable HTTP" server with the header <span className="font-mono">Authorization: Bearer</span> followed
          by the token. The address has to be reachable from where the agent runs.
        </p>
        <button onClick={onClose} className={`w-full ${primaryBtn}`}>Done</button>
      </div>
    </Modal>
  )
}
