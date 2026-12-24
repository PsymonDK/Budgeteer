import type { ItemForm, TaxCardForm } from './types'

const field = 'w-full bg-gray-700 border border-gray-600 rounded px-2 py-1.5 text-white text-sm focus:outline-none focus:ring-1 focus:ring-amber-400'

interface ItemsEditorProps {
  title: string
  hint: string
  placeholder: string
  items: ItemForm[]
  onChange: (items: ItemForm[]) => void
  /** Ask whether pension is calculated from each item */
  withPension?: boolean
}

function ItemsEditor({ title, hint, placeholder, items, onChange, withPension }: ItemsEditorProps) {
  const edit = (i: number, change: Partial<ItemForm>) => onChange(items.map((item, idx) => (idx === i ? { ...item, ...change } : item)))
  return (
    <fieldset>
      <legend className="block text-xs text-gray-400">{title}</legend>
      <p className="text-xs text-gray-500 mb-1">{hint}</p>
      {items.map((item, i) => (
        <div key={i} className="flex gap-2 mb-2 items-center">
          <input aria-label={`${title}: name`} type="text" value={item.label} onChange={(e) => edit(i, { label: e.target.value })}
            placeholder={placeholder} className={`${field} flex-1 min-w-0`} />
          <div className="w-28 shrink-0">
            <input aria-label={`${title}: amount per month`} type="number" value={item.monthlyAmount} onChange={(e) => edit(i, { monthlyAmount: e.target.value })}
              placeholder="Amount" min="0" step="0.01" className={field} />
          </div>
          {withPension && (
            <label className="flex items-center gap-1 text-xs text-gray-400 shrink-0">
              <input type="checkbox" checked={!!item.pensionable} onChange={(e) => edit(i, { pensionable: e.target.checked })} /> Pension
            </label>
          )}
          <button type="button" aria-label={`Remove ${item.label || 'item'}`} onClick={() => onChange(items.filter((_, idx) => idx !== i))}
            className="text-red-400 hover:text-red-300 text-sm px-1">×</button>
        </div>
      ))}
      <button type="button" onClick={() => onChange([...items, { label: '', monthlyAmount: '', ...(withPension && { pensionable: false }) }])}
        className="text-xs text-gray-400 hover:text-white border border-gray-600 px-2 py-1 rounded transition-colors">+ Add item</button>
    </fieldset>
  )
}

interface TaxCardFieldsProps {
  /** Makes the field ids unique on the page */
  idPrefix: string
  form: TaxCardForm
  onChange: (form: TaxCardForm) => void
  /** The date follows from a payslip */
  fixedDate?: boolean
}

/** The fields of a Danish tax card: typed on the job card, or filled in from a payslip. */
export function TaxCardFields({ idPrefix, form, onChange, fixedDate }: TaxCardFieldsProps) {
  type TextField = 'effectiveFrom' | 'traekprocent' | 'personfradragMonthly' | 'pensionEmployeePct' | 'pensionEmployerPct' | 'atpAmount' | 'municipality'
  const input = (key: TextField, label: string, props: React.InputHTMLAttributes<HTMLInputElement>) => (
    <div>
      <label htmlFor={`${idPrefix}-${key}`} className="block text-xs text-gray-400 mb-1">{label}</label>
      <input id={`${idPrefix}-${key}`} value={form[key]} onChange={(e) => onChange({ ...form, [key]: e.target.value })} className={field} {...props} />
    </div>
  )
  const number = { type: 'number', min: '0', step: '0.01' }
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {input('effectiveFrom', 'Effective from', { type: 'date', required: true, readOnly: fixedDate })}
        {input('traekprocent', 'Trækprocent (%)', { ...number, max: '100', required: true, placeholder: '38.00' })}
        {input('personfradragMonthly', 'Deduction (fradrag) / month', { ...number, required: true, placeholder: 'As on the payslip' })}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {input('pensionEmployeePct', 'Pension employee %', { ...number, max: '100', placeholder: '4.00' })}
        {input('pensionEmployerPct', 'Pension employer %', { ...number, max: '100', placeholder: '8.00' })}
        {input('atpAmount', 'ATP override (DKK)', { ...number, placeholder: '99 (default)' })}
      </div>
      {input('municipality', 'Municipality (optional)', { type: 'text', placeholder: 'e.g. Copenhagen' })}
      <ItemsEditor title="Deductions before tax (bruttolønsordning)" hint="Taken from your gross pay, such as payment for a car or phone scheme." placeholder="e.g. Car scheme"
        items={form.bruttoItems} onChange={(bruttoItems) => onChange({ ...form, bruttoItems })} />
      <ItemsEditor title="Taxed benefits" hint="Taxed but not paid out, such as fri bil or fri telefon. Tick Pension if your pension is calculated from it too." placeholder="e.g. Company car" withPension
        items={form.benefitItems} onChange={(benefitItems) => onChange({ ...form, benefitItems })} />
      <ItemsEditor title="Deductions after tax" hint="Fixed amounts taken from your net pay, such as canteen, staff club or a share scheme." placeholder="e.g. Canteen"
        items={form.netItems} onChange={(netItems) => onChange({ ...form, netItems })} />
    </div>
  )
}
