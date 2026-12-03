import { useState, useMemo, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { Search, Minus, Plus, Trash2, Utensils, Wrench, Smartphone, RotateCcw, X } from 'lucide-react'
import { cn } from '../../../../lib/cn'
import { money } from '../../../../lib/format'
import { Button } from '../../../../shared/ui'
import { Loading, ErrorState } from '../../../../shared/States'
import {
  useGetAllCategoriesQuery, useGetProductsQuery, useGetPaymentDevicesQuery, useCreateOrderMutation,
  useLazyLookupUnitQuery, useExchangeOrderMutation,
} from '../../../../store/api'
import { apiErrorMessage } from '../../../../lib/apiError'
import { makeLine, lineTotal, totals, toOrderPayload, isOverridden, defaultVariant, orderToLines } from './cart'
import { DiscountModal } from './DiscountModal'
import { CheckoutModal } from './CheckoutModal'
import { PriceModal } from './PriceModal'
import { VariantPickerModal } from './VariantPickerModal'
import { UnitPickerModal } from './UnitPickerModal'

// Price shown on a product tile: the variant price, or a min–max range.
function priceLabel(p) {
  const prices = (p.variants ?? []).map((v) => Number(v.price) || 0)
  if (!prices.length) return money(0)
  const min = Math.min(...prices)
  const max = Math.max(...prices)
  return min === max ? money(min) : `${money(min)} – ${money(max)}`
}

// 32-bit signed max — effectively "no page limit", so the whole catalogue loads.
const ALL_PRODUCTS = 2147483647

export function OrderBuilder({ type, table, customer, vertical, onCancel, onPlaced, onToast, onService, initialExchange = null }) {
  const { t } = useTranslation()
  const showSeats = Boolean(vertical?.hasSeats)
  const showTableRow = Boolean(vertical?.hasFloorTables && table)
  const CartIcon = vertical?.cartIcon || Utensils
  const noteLabel = vertical?.noteKey ? t(vertical.noteKey) : t('pos.builder.kitchenNote')

  const [search, setSearch] = useState('')
  const [categoryId, setCategoryId] = useState(null)
  const [lines, setLines] = useState([])
  const [seat, setSeat] = useState(1)
  const [kitchenNote, setKitchenNote] = useState('')
  const [discount, setDiscount] = useState(null)
  const [showDiscount, setShowDiscount] = useState(false)
  const [showCheckout, setShowCheckout] = useState(false)
  const [priceEdit, setPriceEdit] = useState(null) // cart line whose price is being changed
  const [variantPick, setVariantPick] = useState(null) // product whose variant is being chosen
  const [unitPick, setUnitPick] = useState(null) // { product, variant } whose IMEIs are being picked
  const [scanHit, setScanHit] = useState(null) // { unit, product, variant } found by typing/scanning an IMEI
  const [exchangeOf, setExchangeOf] = useState(null) // original order being exchanged/returned (null = normal sale)

  const { data: categories = [], isLoading: catLoading } = useGetAllCategoriesQuery()
  // Load the ENTIRE product catalogue in one request (MAX_INT page size) and
  // filter by category/search client-side — no server-side paging.
  const productsQ = useGetProductsQuery({ size: ALL_PRODUCTS })
  const { data: devices = [] } = useGetPaymentDevicesQuery()
  const [createOrder, { isLoading: placing }] = useCreateOrderMutation()
  const [exchangeOrder, { isLoading: exchanging }] = useExchangeOrderMutation()
  const [lookupUnit] = useLazyLookupUnitQuery()
  const busy = placing || exchanging

  const products = productsQ.data?.content ?? []

  const visibleProducts = useMemo(() => {
    const q = search.trim().toLowerCase()
    const matches = (p) =>
      (p.name && p.name.toLowerCase().includes(q)) ||
      (p.sku && p.sku.toLowerCase().includes(q)) ||
      (p.barcode && p.barcode.toLowerCase().includes(q)) ||
      (p.categoryName && p.categoryName.toLowerCase().includes(q)) ||
      (p.description && p.description.toLowerCase().includes(q))
    return products.filter((p) =>
      (categoryId == null || p.categoryId === categoryId) && (!q || matches(p)),
    )
  }, [products, categoryId, search])

  // When the typed text matches no product by name/SKU/barcode, try it as an IMEI
  // (debounced) and surface the matching phone as a result card to tap/add.
  useEffect(() => {
    const q = search.trim()
    setScanHit(null)
    if (q.length < 4 || visibleProducts.length > 0) return
    let cancelled = false
    const timer = setTimeout(async () => {
      try {
        const u = await lookupUnit(q).unwrap()
        if (cancelled || !u) return
        const p = products.find((pp) => (pp.variants ?? []).some((v) => v.id === u.variantId))
        const v = p?.variants?.find((x) => x.id === u.variantId)
        if (p && v) setScanHit({ unit: u, product: p, variant: v })
      } catch { if (!cancelled) setScanHit(null) }
    }, 350)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [search, visibleProducts.length, products, lookupUnit])

  const addScanHit = () => {
    const { unit, product, variant } = scanHit
    if (unit.status !== 'IN_STOCK') { onToast({ type: 'error', message: t('pos.scan.notInStock') }); return }
    if (lines.some((l) => (l.unitIds || []).includes(unit.unitId))) { onToast({ type: 'error', message: t('pos.scan.alreadyInCart') }); return }
    addUnits(product, variant, [{ id: unit.unitId, serial: unit.serial }])
    setSearch(''); setScanHit(null)
  }

  const t3 = totals(lines, discount)

  // ---- cart ops ----
  const changeQty = (uid, delta) =>
    setLines((ls) => ls.map((l) => (l.uid === uid ? { ...l, quantity: Math.max(1, l.quantity + delta) } : l)))
  const removeLine = (uid) => setLines((ls) => ls.filter((l) => l.uid !== uid))
  const setLinePrice = (uid, price) =>
    setLines((ls) => ls.map((l) => (l.uid === uid ? { ...l, overridePrice: price } : l)))

  // Add a specific product+variant to the cart; tapping the same variant again
  // just bumps its quantity (same seat) instead of stacking duplicate lines.
  // A serial-tracked variant instead opens the IMEI picker (sell specific units).
  const addVariant = (p, variant) => {
    if (variant && variant.trackingType === 'SERIAL') {
      setUnitPick({ product: p, variant })
      return
    }
    const seatNumber = showSeats ? seat : null
    const variantId = variant?.id ?? null
    setLines((ls) => {
      const existing = ls.find((l) => !l.serial && l.productId === p.id && l.variantId === variantId && l.seatNumber === seatNumber)
      if (existing) {
        return ls.map((l) => (l.uid === existing.uid ? { ...l, quantity: l.quantity + 1 } : l))
      }
      return [...ls, makeLine({ product: p, variant, seatNumber, quantity: 1, specialInstructions: '' })]
    })
    onToast({ type: 'success', message: t('pos.toasts.itemAdded') })
  }

  // Add the chosen serialized units (IMEIs) of a variant as a cart line, merging
  // into the existing serial line for the same variant + seat.
  const addUnits = (p, variant, units) => {
    if (!units.length) return
    const seatNumber = showSeats ? seat : null
    const variantId = variant?.id ?? null
    setLines((ls) => {
      const existing = ls.find((l) => l.serial && l.productId === p.id && l.variantId === variantId && l.seatNumber === seatNumber)
      if (existing) {
        return ls.map((l) => (l.uid === existing.uid ? {
          ...l,
          unitIds: [...l.unitIds, ...units.map((u) => u.id)],
          serials: [...l.serials, ...units.map((u) => u.serial)],
          quantity: l.quantity + units.length,
        } : l))
      }
      return [...ls, makeLine({ product: p, variant, units, seatNumber, specialInstructions: '' })]
    })
    onToast({ type: 'success', message: t('pos.toasts.itemAdded') })
  }

  // Resolve a scanned/typed code (on Enter): an exact variant/product barcode or
  // SKU adds that item; otherwise try it as an IMEI → add that exact piece.
  const onScan = async () => {
    const q = search.trim()
    if (!q) return
    for (const p of products) {
      const v = (p.variants ?? []).find((x) => (x.barcode && x.barcode === q) || (x.sku && x.sku === q))
      if (v && v.trackingType !== 'SERIAL') { addVariant(p, v); setSearch(''); return }
      if (p.barcode === q || p.sku === q) { addVariant(p, defaultVariant(p)); setSearch(''); return }
    }
    try {
      const u = await lookupUnit(q).unwrap()
      if (u && u.status === 'IN_STOCK') {
        const p = products.find((pp) => (pp.variants ?? []).some((v) => v.id === u.variantId))
        const v = p?.variants?.find((x) => x.id === u.variantId)
        if (p && v) {
          if (lines.some((l) => (l.unitIds || []).includes(u.unitId))) {
            onToast({ type: 'error', message: t('pos.scan.alreadyInCart') }); setSearch(''); return
          }
          addUnits(p, v, [{ id: u.unitId, serial: u.serial }]); setSearch(''); return
        }
      } else if (u) {
        onToast({ type: 'error', message: t('pos.scan.notInStock') }); return
      }
    } catch { /* no unit with that code — fall through to the no-match notice */ }
    onToast({ type: 'error', message: t('pos.scan.noMatch', { code: q }) })
  }

  // Load an order (scanned on the Replace/Give-back page) into the cart for editing.
  const loadExchange = (order) => {
    const { lines: xl, missing } = orderToLines(order, products)
    if (xl.length === 0) { onToast({ type: 'error', message: t('pos.exchange.empty') }); return }
    const num = order.originalOrderNumber ?? order.orderNumber
    setLines(xl)
    setExchangeOf(order)
    setDiscount(order.discountType && Number(order.discountValue) > 0
      ? { type: order.discountType, value: Number(order.discountValue) } : null)
    setSearch('')
    onToast({
      type: missing > 0 ? 'error' : 'success',
      message: missing > 0 ? t('pos.exchange.loadedPartial', { number: num, missing }) : t('pos.exchange.loaded', { number: num }),
    })
  }

  // Abandon the exchange and return to a clean new sale.
  const cancelExchange = () => { setExchangeOf(null); setLines([]); setDiscount(null) }

  // Preload an order passed in from the Replace/Give-back page (once products load).
  useEffect(() => {
    if (initialExchange && !exchangeOf && products.length > 0) {
      loadExchange(initialExchange)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialExchange, products.length])

  // Tapping a product: variant products open a picker; simple products add directly.
  const addProduct = (p) => {
    const vs = p.variants ?? []
    if (p.hasVariants && vs.length > 1) {
      setVariantPick(p)
    } else {
      addVariant(p, defaultVariant(p))
    }
  }

  // Units of this variant already in the cart (a serial can only be sold once).
  const excludeUnitIds = unitPick
    ? lines.filter((l) => l.serial && l.variantId === unitPick.variant?.id).flatMap((l) => l.unitIds || [])
    : []

  const place = async (checkout) => {
    if (lines.length === 0) { onToast({ type: 'error', message: t('pos.toasts.emptyCart') }); return }
    try {
      const payload = toOrderPayload({
        type, table,
        customer: customer || { guests: 1 },
        kitchenNote, discount, lines,
        payment: checkout.payment, checkout,
      })
      let order
      if (exchangeOf) {
        // Re-bill against the original order's customer so the account reconciles.
        order = await exchangeOrder({
          originalOrderId: exchangeOf.id,
          ...payload,
          customerId: exchangeOf.customerId ?? payload.customerId,
          customerName: exchangeOf.customerName ?? payload.customerName,
          customerPhone: exchangeOf.customerPhone ?? payload.customerPhone,
        }).unwrap()
      } else {
        order = await createOrder(payload).unwrap()
      }
      setShowCheckout(false)
      onToast({
        type: 'success',
        message: exchangeOf ? t('pos.exchange.done', { number: order.orderNumber }) : t('pos.toasts.placed', { number: order.orderNumber }),
      })
      onPlaced(order)
    } catch (e) {
      onToast({ type: 'error', message: apiErrorMessage(e) })
    }
  }

  if (catLoading || productsQ.isLoading) return <Loading label={t('common.loading')} />
  if (productsQ.isError) return <ErrorState error={productsQ.error} />

  return (
    <div className="flex h-full flex-col">
      {/* Search bar */}
      <div className="flex items-center gap-3 border-b border-line px-4 py-3 sm:px-6">
        <div className="relative max-w-xl flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <input
            value={search} onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onScan() } }}
            placeholder={t('pos.builder.searchScan')}
            className="h-11 w-full rounded-xl border border-line bg-canvas pl-10 pr-3 text-sm placeholder:text-muted focus:border-brand-400 focus:bg-white focus:outline-none"
          />
        </div>
        {onService && (
          <Button variant="secondary" onClick={onService} className="shrink-0">
            <Wrench className="h-4 w-4" /> {t('pos.service.button')}
          </Button>
        )}
      </div>

      {exchangeOf && (
        <div className="flex items-center gap-3 border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900 sm:px-6">
          <RotateCcw className="h-4 w-4 shrink-0" />
          <span className="min-w-0 flex-1">
            {t('pos.exchange.banner', { number: exchangeOf.originalOrderNumber ?? exchangeOf.orderNumber })}
          </span>
          <button onClick={cancelExchange} className="flex items-center gap-1 rounded-lg border border-amber-300 px-2 py-1 text-xs font-medium hover:bg-amber-100">
            <X className="h-3.5 w-3.5" /> {t('pos.exchange.cancel')}
          </button>
        </div>
      )}

      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[320px_180px_1fr]">
        {/* ---------------- Cart column ---------------- */}
        <div className="flex min-h-0 flex-col border-b border-line lg:border-b-0 lg:border-r">
          <div className="flex-1 overflow-y-auto">
            {lines.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center text-muted">
                <CartIcon className="h-10 w-10 text-brand-200" />
                <p className="whitespace-pre-line text-lg font-medium text-ink">{t('pos.builder.noItems')}</p>
              </div>
            ) : (
              lines.map((l) => (
                <div key={l.uid} className="flex items-center gap-2 border-b border-line/70 px-4 py-3">
                  <button onClick={() => setPriceEdit(l)} className="min-w-0 flex-1 text-left" title={t('pos.price.title')}>
                    <p className="truncate text-sm font-medium text-ink">{l.name}{l.variantName ? <span className="text-brand-700"> · {l.variantName}</span> : null} <span className="text-muted">(x{l.quantity})</span></p>
                    <p className="truncate text-xs text-muted">
                      {showSeats && l.seatNumber != null && <>{t('pos.builder.seat')}: {l.seatNumber} · </>}
                      {isOverridden(l) && <><span className="text-muted line-through">{money(l.basePrice)}</span> <span className="font-semibold text-brand-700">{money(l.overridePrice)}</span> · </>}
                      {money(lineTotal(l))}
                    </p>
                    {l.serial && l.serials?.length > 0 && (
                      <p className="truncate font-mono text-[10px] text-muted">{l.serials.join(', ')}</p>
                    )}
                    {l.capture && l.captures?.length > 0 && (
                      <p className="truncate font-mono text-[10px] text-muted">{l.captures.map((u) => Object.values(u).join('/')).join(', ')}</p>
                    )}
                  </button>
                  {!l.serial && !l.capture && <button onClick={() => changeQty(l.uid, -1)} className="flex h-7 w-7 items-center justify-center rounded-lg bg-warning-bg text-warning"><Minus className="h-3.5 w-3.5" /></button>}
                  {!l.serial && !l.capture && <button onClick={() => changeQty(l.uid, 1)} className="flex h-7 w-7 items-center justify-center rounded-lg bg-success-bg text-success"><Plus className="h-3.5 w-3.5" /></button>}
                  <button onClick={() => removeLine(l.uid)} className="flex h-7 w-7 items-center justify-center rounded-lg bg-danger-bg text-danger"><Trash2 className="h-3.5 w-3.5" /></button>
                </div>
              ))
            )}
          </div>

          {/* Totals + footer */}
          <div className="border-t border-line">
            <div className="bg-brand-50/70 px-4 py-3 text-sm">
              <div className="flex justify-between text-muted"><span>{t('pos.builder.includingTax')}</span><span>{money(t3.taxTotal)}</span></div>
              {t3.discountTotal > 0 && (
                <div className="flex justify-between text-success"><span>{t('pos.builder.discount')}</span><span>−{money(t3.discountTotal)}</span></div>
              )}
              <div className="mt-1 flex justify-between text-base font-bold text-ink"><span>{t('pos.builder.total')}</span><span>{money(t3.total)}</span></div>
            </div>

            {showSeats && (
              <div className="flex items-center justify-between border-t border-line px-4 py-2 text-sm">
                <span className="font-medium text-ink">{showTableRow ? `${t('pos.builder.table')}: ${table?.name ?? '—'}` : ''}</span>
                <span className="flex items-center gap-2 text-muted">
                  {t('pos.builder.seat')}:
                  <button onClick={() => setSeat((s) => Math.max(1, s - 1))} className="flex h-6 w-6 items-center justify-center rounded border border-line">−</button>
                  <span className="w-4 text-center font-semibold text-ink">{seat}</span>
                  <button onClick={() => setSeat((s) => s + 1)} className="flex h-6 w-6 items-center justify-center rounded border border-line">+</button>
                </span>
              </div>
            )}

            <div className="border-t border-line px-4 py-2">
              <input
                value={kitchenNote} onChange={(e) => setKitchenNote(e.target.value)}
                placeholder={noteLabel}
                className="h-9 w-full rounded-lg border border-line bg-canvas px-3 text-sm placeholder:text-muted focus:border-brand-400 focus:bg-white focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2 px-4 py-3">
              <Button variant="danger" size="sm" onClick={onCancel}>{t('pos.builder.cancel')}</Button>
              <Button variant="secondary" size="sm" onClick={() => setShowDiscount(true)} className={cn(discount && 'border-brand-400 text-brand-700')}>{t('pos.builder.discount')}</Button>
            </div>
            <div className="px-4 pb-4">
              <Button className="w-full" onClick={() => setShowCheckout(true)} disabled={busy || lines.length === 0}>
                {busy ? t('common.saving') : exchangeOf ? t('pos.exchange.confirm') : t('pos.builder.confirmOrder')}
              </Button>
            </div>
          </div>
        </div>

        {/* ---------------- Category column ---------------- */}
        <div className="flex min-h-0 flex-col overflow-y-auto border-b border-line p-2 lg:border-b-0 lg:border-r">
          <CategoryButton active={categoryId == null} onClick={() => setCategoryId(null)} label={t('inventory.tabs.products') /* All */} allLabel />
          {categories.map((c) => (
            <CategoryButton key={c.id} active={categoryId === c.id} onClick={() => setCategoryId(c.id)} label={c.name} />
          ))}
        </div>

        {/* ---------------- Products ---------------- */}
        <div className="grid min-h-0 grid-cols-1">
            <div className="min-h-0 overflow-y-auto p-3 sm:p-4">
              {scanHit && (
                <button
                  onClick={addScanHit}
                  className="mb-3 flex w-full items-center gap-3 rounded-2xl border border-brand-300 bg-brand-50 p-3 text-left transition hover:bg-brand-100 active:scale-[0.99]"
                >
                  <Smartphone className="h-6 w-6 shrink-0 text-brand-600" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-ink">
                      {scanHit.product.name}{!scanHit.variant.isDefault ? ` · ${scanHit.variant.variantName}` : ''}
                    </span>
                    <span className="block truncate font-mono text-xs text-muted">{scanHit.unit.serial}</span>
                  </span>
                  <span className="shrink-0 text-sm font-medium">
                    {scanHit.unit.status === 'IN_STOCK'
                      ? <span className="text-brand-700">{t('pos.scan.addFound')}</span>
                      : <span className="text-danger">{t('pos.scan.notInStock')}</span>}
                  </span>
                </button>
              )}
              {visibleProducts.length === 0 ? (
                <p className="py-10 text-center text-sm text-muted">{scanHit ? '' : t('pos.builder.noProducts')}</p>
              ) : (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {visibleProducts.map((p) => (
                    <button
                      key={p.id}
                      onClick={() => addProduct(p)}
                      className="flex min-h-[72px] flex-col items-center justify-center rounded-2xl border border-transparent bg-brand-50/60 p-3 text-center text-sm font-medium text-ink transition hover:bg-brand-50 active:scale-[0.98]"
                    >
                      <span>{p.name}</span>
                      <span className="mt-1 text-xs text-muted">{priceLabel(p)}</span>
                      {p.hasVariants && (p.variants ?? []).length > 1 && (
                        <span className="mt-0.5 text-[10px] font-medium text-brand-600">{t('pos.builder.variantsCount', { count: p.variants.length })}</span>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

      <DiscountModal open={showDiscount} current={discount} onClose={() => setShowDiscount(false)}
        onApply={(d) => { setDiscount(d && d.value > 0 ? d : null); setShowDiscount(false) }} />
      <CheckoutModal
        open={showCheckout} total={t3.total} devices={devices} allowCod={type === 'DELIVERY'} busy={busy}
        onClose={() => setShowCheckout(false)} onConfirm={place} onToast={onToast} />
      <PriceModal
        open={!!priceEdit} line={priceEdit} onClose={() => setPriceEdit(null)}
        onApply={(price) => { setLinePrice(priceEdit.uid, price); setPriceEdit(null) }}
      />
      <VariantPickerModal
        open={!!variantPick} product={variantPick} onClose={() => setVariantPick(null)}
        onPick={(variant) => { addVariant(variantPick, variant); setVariantPick(null) }}
      />
      <UnitPickerModal
        open={!!unitPick} product={unitPick?.product} variant={unitPick?.variant} excludeIds={excludeUnitIds}
        onClose={() => setUnitPick(null)}
        onConfirm={(units) => { addUnits(unitPick.product, unitPick.variant, units); setUnitPick(null) }}
      />
    </div>
  )
}

function CategoryButton({ active, onClick, label, allLabel }) {
  const { t } = useTranslation()
  return (
    <button
      onClick={onClick}
      className={cn('mb-1.5 w-full rounded-xl px-3 py-3 text-left text-sm font-medium transition-colors',
        active ? 'bg-brand-700 text-white shadow-sm' : 'text-muted hover:bg-canvas hover:text-ink')}
    >
      {allLabel ? t('common.all', 'All') : label}
    </button>
  )
}

