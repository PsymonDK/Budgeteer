import { useRef } from 'react'
import { Copy } from 'lucide-react'
import { toast } from 'sonner'
import { inputClass, secondaryBtn } from '../lib/styles'

interface CopyFieldProps {
  id: string
  label: string
  value: string
}

/** A read-only value with a copy button. */
export function CopyField({ id, label, value }: CopyFieldProps) {
  const inputRef = useRef<HTMLInputElement>(null)

  async function copy() {
    // Browsers only offer the clipboard API on HTTPS and localhost; many installs are plain HTTP
    // on a home network, where copying the selected field still works
    let copied = true
    try {
      await navigator.clipboard.writeText(value)
    } catch {
      inputRef.current?.select()
      copied = document.execCommand('copy')
    }
    if (copied) toast.success('Copied')
    else toast.error('Could not copy. Select the text and copy it yourself.')
  }

  return (
    <div>
      <label htmlFor={id} className="block text-xs font-medium text-gray-400 mb-1">{label}</label>
      <div className="flex gap-2">
        <input ref={inputRef} id={id} readOnly value={value} onFocus={(e) => e.target.select()} className={`${inputClass} font-mono text-xs min-w-0`} />
        <button type="button" onClick={copy} aria-label={`Copy ${label.toLowerCase()}`} className={`${secondaryBtn} shrink-0 px-3`}>
          <Copy size={15} />
        </button>
      </div>
    </div>
  )
}
