import type { PayslipLineType } from '../../lib/parsePayslipCsv'

export const LINE_TYPE_LABELS: Record<PayslipLineType, string> = {
  benefit_in_kind: 'Taxed benefit (not paid out)',
  pre_am: 'Pre-tax deduction (AM base)',
  am_bidrag: 'AM-bidrag (8%)',
  a_skat: 'A-skat',
  post_tax: 'Post-tax deduction',
}
