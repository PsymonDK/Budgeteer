import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Plus, Pencil } from 'lucide-react'
import { api } from '../../api/client'
import { qk } from '../../api/queryKeys'
import { Modal } from '../../components/Modal'
import { inputClass, primaryBtn, secondaryBtn } from '../../lib/styles'
import type { Category } from '../../api/types'
import { Page } from '../../components/Page'
import { PageHeader } from '../../components/PageHeader'
import { DataTable, type DataColumn } from '../../components/DataTable'

type TabType = 'system' | 'custom'

export function CategoriesAdminPage() {
  const queryClient = useQueryClient()
  const [tab, setTab] = useState<TabType>('system')
  const [addOpen, setAddOpen] = useState(false)
  const [editTarget, setEditTarget] = useState<Category | null>(null)

  // Add form state
  const [addName, setAddName] = useState('')
  const [addType, setAddType] = useState<'EXPENSE' | 'SAVINGS'>('EXPENSE')

  // Edit form state
  const [editName, setEditName] = useState('')

  const { data: categories = [], isLoading, isLoadingError } = useQuery<Category[]>({
    queryKey: qk.categoriesAdmin(),
    queryFn: async () => (await api.get<Category[]>('/categories')).data,
  })

  const systemCategories = categories.filter((c) => c.isSystemWide)
  const customCategories = categories.filter((c) => !c.isSystemWide)

  const addMutation = useMutation({
    mutationFn: (body: { name: string; categoryType: 'EXPENSE' | 'SAVINGS' }) =>
      api.post('/admin/categories', body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: qk.categoriesAdmin() })
      toast.success('Category created')
      setAddOpen(false)
      setAddName('')
      setAddType('EXPENSE')
    },
    onError: (err: { response?: { data?: { error?: string } } }) => {
      toast.error(err.response?.data?.error ?? 'Failed to create category')
    },
  })

  const updateMutation = useMutation({
    mutationFn: ({ id, body }: { id: string; body: { name?: string; isActive?: boolean } }) =>
      api.patch(`/admin/categories/${id}`, body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: qk.categoriesAdmin() })
      toast.success('Category updated')
      setEditTarget(null)
    },
    onError: (err: { response?: { data?: { error?: string } } }) => {
      toast.error(err.response?.data?.error ?? 'Failed to update category')
    },
  })

  const promoteMutation = useMutation({
    mutationFn: (id: string) => api.post(`/categories/${id}/promote`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: qk.categoriesAdmin() })
      toast.success('Category promoted to system-wide')
    },
    onError: () => toast.error('Failed to promote category'),
  })

  function openEdit(c: Category) {
    setEditTarget(c)
    setEditName(c.name)
  }

  function handleAdd(e: React.FormEvent) {
    e.preventDefault()
    addMutation.mutate({ name: addName.trim(), categoryType: addType })
  }

  function handleEdit(e: React.FormEvent) {
    e.preventDefault()
    if (!editTarget) return
    const body: { name?: string } = {}
    if (editName.trim() && editName.trim() !== editTarget.name) body.name = editName.trim()
    if (Object.keys(body).length === 0) { setEditTarget(null); return }
    updateMutation.mutate({ id: editTarget.id, body })
  }

  function toggleActive(c: Category) {
    updateMutation.mutate({ id: c.id, body: { isActive: !c.isActive } })
  }

  const tabBtn = (active: boolean) =>
    `px-4 py-2 text-sm font-medium rounded-lg transition-colors ${
      active ? 'bg-gray-800 text-white' : 'text-gray-400 hover:text-white'
    }`

  return (
    <Page template="list">
      <PageHeader
        title="Categories"
        subtitle="Manage system-wide categories available to all households."
        action={tab === 'system' ? (
          <button onClick={() => setAddOpen(true)} className={`${primaryBtn} flex items-center gap-2`}>
            <Plus size={14} />
            Add category
          </button>
        ) : undefined}
      />

      {/* Tabs */}
      <div className="flex gap-2 mb-6">
        <button className={tabBtn(tab === 'system')} onClick={() => setTab('system')}>
          System-wide ({systemCategories.length})
        </button>
        <button className={tabBtn(tab === 'custom')} onClick={() => setTab('custom')}>
          Custom ({customCategories.length})
        </button>
      </div>

      {isLoadingError ? null : isLoading ? (
        <div className="text-gray-500 text-sm">Loading…</div>
      ) : tab === 'system' ? (
        <SystemCategoryTable
          categories={systemCategories}
          onEdit={openEdit}
          onToggleActive={toggleActive}
          isPending={updateMutation.isPending}
        />
      ) : (
        <CustomCategoryTable
          categories={customCategories}
          onPromote={(id) => promoteMutation.mutate(id)}
          isPending={promoteMutation.isPending}
        />
      )}

      {/* Add modal */}
      {addOpen && (
        <Modal title="Add system category" onClose={() => setAddOpen(false)} size="sm">
          <form onSubmit={handleAdd} className="space-y-4">
            <div>
              <label htmlFor="categories-admin-page-name" className="block text-sm text-gray-400 mb-1">Name</label>
              <input id="categories-admin-page-name"
                className={inputClass}
                placeholder="e.g. Entertainment"
                value={addName}
                onChange={(e) => setAddName(e.target.value)}
                required
                autoFocus
              />
            </div>
            <div>
              <label htmlFor="categories-admin-page-type" className="block text-sm text-gray-400 mb-1">Type</label>
              <select id="categories-admin-page-type"
                className={inputClass}
                value={addType}
                onChange={(e) => setAddType(e.target.value as 'EXPENSE' | 'SAVINGS')}
              >
                <option value="EXPENSE">Expense</option>
                <option value="SAVINGS">Savings</option>
              </select>
            </div>
            <div className="flex justify-end gap-3 pt-2">
              <button type="button" onClick={() => setAddOpen(false)} className={secondaryBtn}>
                Cancel
              </button>
              <button type="submit" disabled={addMutation.isPending} className={primaryBtn}>
                {addMutation.isPending ? 'Creating…' : 'Create'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Edit modal */}
      {editTarget && (
        <Modal title="Rename category" onClose={() => setEditTarget(null)} size="sm">
          <form onSubmit={handleEdit} className="space-y-4">
            <div>
              <label htmlFor="categories-admin-page-name-2" className="block text-sm text-gray-400 mb-1">Name</label>
              <input id="categories-admin-page-name-2"
                className={inputClass}
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                required
                autoFocus
              />
            </div>
            <div className="flex justify-end gap-3 pt-2">
              <button type="button" onClick={() => setEditTarget(null)} className={secondaryBtn}>
                Cancel
              </button>
              <button type="submit" disabled={updateMutation.isPending} className={primaryBtn}>
                {updateMutation.isPending ? 'Saving…' : 'Save'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </Page>
  )
}

function TypeBadge({ category: c }: { category: Category }) {
  return (
    <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${
      c.categoryType === 'SAVINGS' ? 'bg-emerald-900/50 text-emerald-300' : 'bg-gray-800 text-gray-400'
    }`}>
      {c.categoryType === 'SAVINGS' ? 'Savings' : 'Expense'}
    </span>
  )
}

const typeLabel = (c: Category) => (c.categoryType === 'SAVINGS' ? 'Savings' : 'Expense')
const inUse = (c: Category) => c._count.expenses + c._count.savingsEntries

function SystemCategoryTable({
  categories,
  onEdit,
  onToggleActive,
  isPending,
}: {
  categories: Category[]
  onEdit: (c: Category) => void
  onToggleActive: (c: Category) => void
  isPending: boolean
}) {
  if (categories.length === 0) {
    return <div className="text-center py-20 text-gray-500">No system categories found.</div>
  }

  const columns: DataColumn<Category>[] = [
    { key: 'name', header: 'Name', cell: (c) => <span className="text-white font-medium">{c.name}</span> },
    { key: 'type', header: 'Type', priority: 2, cell: (c) => <TypeBadge category={c} />, summary: typeLabel },
    { key: 'inUse', header: 'In use', priority: 2, cell: (c) => <span className="text-gray-400">{inUse(c)}</span>, summary: (c) => `${inUse(c)} in use` },
    {
      key: 'status', header: 'Status', priority: 3,
      cell: (c) => c.isActive
        ? <span className="text-xs bg-emerald-900/50 text-emerald-300 px-2 py-0.5 rounded-full">Active</span>
        : <span className="text-xs bg-gray-800 text-gray-500 px-2 py-0.5 rounded-full">Inactive</span>,
      summary: (c) => (c.isActive ? null : 'Inactive'),
    },
    {
      key: 'actions', header: <span className="sr-only">Actions</span>, align: 'right',
      cell: (c) => (
        <span className="inline-flex items-center justify-end gap-3">
          <button onClick={() => onEdit(c)} className="p-1 text-gray-400 hover:text-white transition-colors" aria-label={`Rename ${c.name}`}>
            <Pencil size={14} />
          </button>
          <button
            onClick={() => onToggleActive(c)}
            disabled={isPending}
            className={`text-xs transition-colors disabled:opacity-40 ${c.isActive ? 'text-gray-500 hover:text-red-400' : 'text-gray-500 hover:text-emerald-400'}`}
          >
            {c.isActive ? 'Deactivate' : 'Activate'}
          </button>
        </span>
      ),
    },
  ]

  return <DataTable rows={categories} columns={columns} rowClassName={(c) => (c.isActive ? '' : 'opacity-50')} />
}

function CustomCategoryTable({
  categories,
  onPromote,
  isPending,
}: {
  categories: Category[]
  onPromote: (id: string) => void
  isPending: boolean
}) {
  if (categories.length === 0) {
    return <div className="text-center py-20 text-gray-500">No custom household categories yet.</div>
  }

  const columns: DataColumn<Category>[] = [
    { key: 'name', header: 'Name', cell: (c) => <span className="text-white font-medium">{c.name}</span> },
    { key: 'type', header: 'Type', priority: 2, cell: (c) => <TypeBadge category={c} />, summary: typeLabel },
    { key: 'createdBy', header: 'Created by', priority: 3, cell: (c) => <span className="text-gray-300">{c.createdBy.name}</span>, summary: (c) => c.createdBy.name },
    { key: 'inUse', header: 'In use', priority: 2, cell: (c) => <span className="text-gray-400">{inUse(c)}</span>, summary: (c) => `${inUse(c)} in use` },
    {
      key: 'actions', header: <span className="sr-only">Actions</span>, align: 'right',
      cell: (c) => (
        <button
          onClick={() => onPromote(c.id)}
          disabled={isPending}
          className="text-xs text-amber-400 hover:text-amber-300 transition-colors disabled:opacity-50"
        >
          <span className="@[520px]/table:hidden">Promote</span>
          <span className="hidden @[520px]/table:inline">Promote to system-wide</span>
        </button>
      ),
    },
  ]

  return (
    <>
      <p className="text-sm text-gray-400 mb-4">
        Promote a household category to make it available to all households as a system-wide category.
      </p>
      <DataTable rows={categories} columns={columns} />
    </>
  )
}
