import { useState } from 'react'
import { ChevronRight, Link2, Link2Off, Receipt, Search, Trash2 } from 'lucide-react'
import { useTranslation } from '../../../../i18n'
import { useTripStore } from '../../../../store/tripStore'
import { useSettingsStore } from '../../../../store/settingsStore'
import { useToast } from '../../../../components/shared/Toast'
import { formatMoney } from '../../../../utils/formatters'
import { catMeta } from '../../../../components/Budget/costsCategories'
import { useExpenseLinks } from '../../../../components/Planner/useRecordLinks'
import type { ExpenseLinks } from '../../../../components/Planner/BookingCostsSection'
import type { BudgetItem } from '../../../../types'
import { AddFieldButton, FormSheetSection } from './PlSheetChrome'
import { LinkedRecordAction, LinkedRecordRow } from '../../../../components/shared/LinkedRecordRow'

// Past this many the list gets a search field, a trip can collect a lot of expenses.
const SEARCH_FROM = 6

interface MLinkedCostsProps {
  reservationId?: number | null
  placeId?: number | null
  /** "The booking" or "the place" is saved before the editor opens. */
  hintKey: string
  hintText?: string
  showHint?: boolean
  createDisabled: boolean
  onCreate: () => void
  onEdit: (item: BudgetItem) => void
}

/**
 * The Costs block of the phone booking, transport and place sheets (#2084):
 * the expenses linked here (tap to edit, unlink keeps the expense, delete),
 * then "create expense" and, once the record exists, an inline list of the
 * trip's unlinked expenses to link one from. Same logic as the desktop block,
 * through useExpenseLinks.
 */
export default function MLinkedCosts({ reservationId = null, placeId = null, hintKey, createDisabled, onCreate, onEdit }: MLinkedCostsProps) {
  const { t } = useTranslation()
  const toast = useToast()
  const tripId = useTripStore(s => s.trip?.id)
  const deleteBudgetItem = useTripStore(s => s.deleteBudgetItem)
  const links = useExpenseLinks(reservationId, placeId)
  const remove = async (item: BudgetItem) => {
    if (!tripId) return
    try { await deleteBudgetItem(tripId, item.id) } catch { toast.error(t('common.unknownError')) }
  }
  return <MLinkedCostsView links={links} hintKey={hintKey} createDisabled={createDisabled} onCreate={onCreate} onEdit={onEdit} onRemove={remove} />
}

export function MLinkedCostsView({ links, hintKey, hintText, showHint = true, createDisabled, onCreate, onEdit, onRemove, actionsDisabled = false, linkDisabled = false }: Omit<MLinkedCostsProps, 'reservationId' | 'placeId'> & {
  links: ExpenseLinks
  onRemove: (item: BudgetItem) => void | Promise<unknown>
  actionsDisabled?: boolean
  linkDisabled?: boolean
}) {
  const { t, locale } = useTranslation()
  const tripCurrency = useTripStore(s => s.trip?.currency)
  const displayCurrency = useSettingsStore(s => s.settings.default_currency)
  const base = (displayCurrency || tripCurrency || 'EUR').toUpperCase()
  const { targetId, linked, unlinked, link, unlink } = links
  const [picking, setPicking] = useState(false)
  const [query, setQuery] = useState('')

  // In the expense's own currency; one saved without a currency is in the trip's (#2525).
  const money = (item: BudgetItem) => formatMoney(item.total_price, item.currency || tripCurrency || base, locale)
  const needle = query.trim().toLowerCase()
  const offered = needle ? unlinked.filter(i => i.name.toLowerCase().includes(needle)) : unlinked

  return (
    <FormSheetSection title={t(linked.length > 0 ? 'reservations.linkedExpenses' : 'reservations.costsLabel')} className="mt-4">
      {linked.length > 0 && (
        <div className="mb-2 flex flex-col gap-[6px]">
          {linked.map(item => {
            const meta = catMeta(item.category)
            const Icon = meta.Icon
            return (
              <LinkedRecordRow key={item.id} mobile name={item.name} detail={t(meta.labelKey)} icon={<Icon size={15} strokeWidth={2} />}
                color={meta.color} amount={money(item)} onEdit={() => onEdit(item)} editLabel={t('common.edit')} disabled={actionsDisabled}>
                <LinkedRecordAction mobile label={t('reservations.unlinkExpense')} icon={<Link2Off size={14} strokeWidth={2} />}
                  onClick={() => void unlink(item)} disabled={actionsDisabled} />
                <LinkedRecordAction mobile label={t('reservations.removeExpense')} icon={<Trash2 size={14} strokeWidth={2} />}
                  onClick={() => void onRemove(item)} disabled={actionsDisabled} danger />
              </LinkedRecordRow>
            )
          })}
        </div>
      )}

      <div className={`grid gap-2 ${targetId ? 'grid-cols-2' : 'grid-cols-1'}`}>
        <AddFieldButton icon={Receipt} label={t('common.create')} ariaLabel={t('reservations.createExpense')} onClick={onCreate} disabled={actionsDisabled || createDisabled} />
        {/* Linking needs the record to exist, so it waits for the first save. */}
        {targetId !== null && (
          <AddFieldButton icon={Link2} label={t('files.link')} disabled={actionsDisabled || linkDisabled} onClick={() => setPicking(v => !v)} pressed={picking} ariaExpanded={picking} />
        )}
      </div>

      {picking && targetId !== null && !actionsDisabled && !linkDisabled && (
        <div className="mt-2 rounded-[13px] border border-[color:var(--m-rowbr)] bg-[color:var(--m-ic)] p-1">
          {unlinked.length >= SEARCH_FROM && (
            <div className="mx-1 mb-1 mt-1 flex items-center gap-2 rounded-[10px] bg-[color:var(--m-ic)] px-[10px] py-[7px] trek-field-focus">
              <Search size={13} strokeWidth={2} className="flex-none text-m-faint" />
              <input value={query} onChange={e => setQuery(e.target.value)} enterKeyHint="search" placeholder={t('common.search')}
                className="min-w-0 flex-1 bg-transparent text-[0.78125rem] text-m-ink outline-none placeholder:text-m-faint" />
            </div>
          )}
          {offered.length === 0 ? (
            <div className="px-[10px] py-[10px] text-center font-geist text-[0.6875rem] text-m-faint">{t('reservations.noUnlinkedExpenses')}</div>
          ) : (
            <div className="flex max-h-[232px] flex-col overflow-y-auto">
              {offered.map(item => {
                const meta = catMeta(item.category)
                const Icon = meta.Icon
                return (
                  <button key={item.id} type="button"
                    onClick={async () => { await link(item); setPicking(false); setQuery('') }}
                    className="flex w-full items-center gap-[10px] rounded-[10px] px-[10px] py-[8px] text-start active:bg-[color:var(--m-ic)]">
                    <Icon size={14} strokeWidth={2} className="flex-none" style={{ color: meta.color }} />
                    <span dir="auto" className="min-w-0 flex-1 truncate text-[0.78125rem] font-medium text-m-ink">{item.name}</span>
                    <span className="flex-none font-geist text-[0.71875rem] tabular-nums text-m-muted">{money(item)}</span>
                    <ChevronRight size={13} strokeWidth={2} className="flex-none text-m-faint" />
                  </button>
                )
              })}
            </div>
          )}
        </div>
      )}

      {showHint && linked.length === 0 && <p className="mt-2 text-caption leading-snug text-m-muted">{hintText ?? t(hintKey)}</p>}
    </FormSheetSection>
  )
}
