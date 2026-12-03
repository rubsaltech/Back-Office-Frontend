import { useState } from 'react'
import { useSelector } from 'react-redux'
import { useTranslation } from 'react-i18next'
import { Search, ScanLine, ArrowLeft } from 'lucide-react'
import { Button } from '../../../../shared/ui'
import { OrderBuilder } from '../pos/OrderBuilder'
import { InvoiceModal } from '../pos/InvoiceModal'
import { PosToast } from '../pos/PosOverlay'
import { verticalFor } from '../pos/verticals'
import { useGetStoresQuery, useLazyLookupOrderByReceiptQuery } from '../../../../store/api'
import { selectActiveStoreId } from '../../../../store/storeSlice'
import { apiErrorMessage } from '../../../../lib/apiError'

// Replace / give-back: a dedicated place to scan or type a receipt barcode. Once a
// receipt resolves to its (still-active) order, the normal POS cart opens in
// exchange mode preloaded with those items — the cashier edits and re-bills, and
// a new receipt is issued with the same barcode (see OrderBuilder / print.js).
export default function ReplacePage() {
  const { t } = useTranslation()
  const [code, setCode] = useState('')
  const [exchange, setExchange] = useState(null) // the looked-up order
  const [invoiceId, setInvoiceId] = useState(null)
  const [toast, setToast] = useState(null)
  const [lookup, { isFetching }] = useLazyLookupOrderByReceiptQuery()

  const { data: stores = [] } = useGetStoresQuery()
  const activeStoreId = useSelector(selectActiveStoreId)
  const activeStore = stores.find((s) => s.id === activeStoreId) || stores.find((s) => s.main) || stores[0] || null
  const vertical = verticalFor(activeStore?.type)

  const find = async () => {
    const q = code.trim()
    if (!q) return
    try {
      const order = await lookup(q).unwrap()
      setExchange(order)
    } catch (e) {
      setToast({ type: 'error', message: apiErrorMessage(e, t('replace.notFound')) })
    }
  }

  const reset = () => { setExchange(null); setCode('') }

  return (
    <div className="flex h-[calc(100vh-9rem)] flex-col rounded-2xl border border-line bg-white">
      {!exchange ? (
        <div className="flex h-full flex-col items-center justify-center gap-6 p-8 text-center">
          <ScanLine className="h-12 w-12 text-brand-300" />
          <div>
            <h1 className="text-xl font-bold text-ink">{t('replace.title')}</h1>
            <p className="mt-1 max-w-md text-sm text-muted">{t('replace.hint')}</p>
          </div>
          <div className="flex w-full max-w-md items-center gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
              <input
                autoFocus
                value={code}
                onChange={(e) => setCode(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); find() } }}
                placeholder={t('replace.placeholder')}
                className="h-11 w-full rounded-xl border border-line bg-canvas pl-10 pr-3 text-sm placeholder:text-muted focus:border-brand-400 focus:bg-white focus:outline-none"
              />
            </div>
            <Button onClick={find} disabled={isFetching || !code.trim()}>
              {isFetching ? t('common.loading') : t('replace.find')}
            </Button>
          </div>
        </div>
      ) : (
        <>
          <div className="flex items-center gap-3 border-b border-line px-4 py-3">
            <button onClick={reset} className="flex h-9 items-center gap-1.5 rounded-xl border border-line px-3 text-sm font-medium text-ink hover:bg-canvas">
              <ArrowLeft className="h-4 w-4" /> {t('replace.another')}
            </button>
            <h1 className="truncate text-lg font-bold text-ink">{t('replace.title')}</h1>
          </div>
          <div className="min-h-0 flex-1">
            <OrderBuilder
              type={exchange.type}
              table={null}
              customer={null}
              vertical={vertical}
              initialExchange={exchange}
              onCancel={reset}
              onPlaced={(placed) => { setInvoiceId(placed.id); reset() }}
              onToast={setToast}
            />
          </div>
        </>
      )}

      <InvoiceModal orderId={invoiceId} open={!!invoiceId} onClose={() => setInvoiceId(null)} />
      <PosToast toast={toast} onDone={() => setToast(null)} />
    </div>
  )
}
