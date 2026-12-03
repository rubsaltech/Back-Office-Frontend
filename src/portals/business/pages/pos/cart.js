// Pure cart/order helpers for the POS. No React — easy to reason about and test.

const uid = () => Math.random().toString(36).slice(2) + Date.now().toString(36)

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0)

/** Effective unit price = manual override if set, else the base product price. */
export function unitPrice(line) {
  return line.overridePrice != null ? num(line.overridePrice) : num(line.basePrice)
}

export function lineTotal(line) {
  return unitPrice(line) * (line.quantity || 1)
}

/** True when this line's price was manually changed from the catalog price. */
export function isOverridden(line) {
  return line.overridePrice != null && num(line.overridePrice) !== num(line.basePrice)
}

/** Build a cart line from a product + a chosen variant (price/stock live on the variant).
 *  For a capture-at-sale product, pass `captures` (array of {labelName: value} maps,
 *  one per unit); the line's quantity is then the number of captured units. */
export function makeLine({ product, variant, seatNumber, quantity, specialInstructions, units, captures }) {
  const v = variant || defaultVariant(product)
  const serial = Array.isArray(units)
  const capture = Array.isArray(captures)
  return {
    uid: uid(),
    productId: product.id,
    variantId: v?.id ?? null,
    name: product.name,
    variantName: v && !v.isDefault ? v.variantName : null,
    basePrice: num(v?.price),
    overridePrice: null, // manual per-line price; null = use basePrice
    taxRate: num(v?.taxRate), // per-variant tax %, applied at totals time
    taxInclusive: Boolean(v?.taxInclusive),
    serial,
    unitIds: serial ? units.map((u) => u.id) : null,
    serials: serial ? units.map((u) => u.serial) : null,
    capture,
    captures: capture ? captures : null,
    quantity: serial ? units.length : capture ? captures.length : (quantity || 1),
    seatNumber: seatNumber ?? null,
    specialInstructions: specialInstructions || '',
  }
}

/** The default (single) variant of a product. */
export function defaultVariant(product) {
  const vs = product?.variants ?? []
  return vs.find((v) => v.isDefault) ?? vs[0] ?? null
}

const round2 = (n) => Math.round(n * 100) / 100

/** Order totals, mirroring the backend computation so the preview matches.
 *  Each line's gross is what the customer pays for it. For an INCLUSIVE line the
 *  tax is inside that gross (net = gross/(1+rate%)); for EXCLUSIVE the tax is
 *  added on top. Total = net subtotal + tax − discount. */
export function totals(lines, discount) {
  let subtotal = 0 // net (pre-tax)
  let taxTotal = 0
  lines.forEach((l) => {
    const gross = lineTotal(l)
    const rate = num(l.taxRate)
    if (l.taxInclusive) {
      const net = rate > 0 ? round2((gross * 100) / (100 + rate)) : gross
      subtotal += net
      taxTotal += round2(gross - net)
    } else {
      subtotal += gross
      taxTotal += round2((gross * rate) / 100)
    }
  })
  let discountTotal = 0
  if (discount && num(discount.value) > 0) {
    discountTotal =
      discount.type === 'PERCENTAGE' ? (subtotal * num(discount.value)) / 100 : num(discount.value)
    if (discountTotal > subtotal) discountTotal = subtotal
  }
  return { subtotal, taxTotal, discountTotal, total: subtotal + taxTotal - discountTotal }
}

/**
 * Rebuild editable cart lines from a placed order (for an exchange/return).
 * Looks each line's product + variant up in the loaded catalogue so prices,
 * tax and serialized units are reconstructed. Each kept line preserves the price
 * the customer was originally charged (as a per-line override). Items whose
 * product/variant no longer exist are skipped and counted in `missing`.
 */
export function orderToLines(order, products) {
  const lines = []
  let missing = 0
  for (const it of order?.items || []) {
    const p = products.find((x) => x.id === it.productId)
    const v = p?.variants?.find((x) => x.id === it.variantId) || (p ? defaultVariant(p) : null)
    if (!p || !v) { missing++; continue }
    const qty = it.quantity || 1
    const net = num(it.unitPrice)
    const taxPerUnit = qty > 0 ? num(it.taxAmount) / qty : 0
    // Cart overridePrice is a GROSS price; the stored unitPrice is net. For an
    // inclusive variant the original gross = net + its tax; for exclusive gross = net.
    const grossUnit = v.taxInclusive ? round2(net + taxPerUnit) : round2(net)
    const serialized = v.trackingType === 'SERIAL' && Array.isArray(it.unitIds) && it.unitIds.length > 0
    const line = serialized
      ? makeLine({
          product: p, variant: v,
          units: it.unitIds.map((id, i) => ({ id, serial: (it.serials || [])[i] ?? '' })),
          seatNumber: it.seatNumber ?? null, specialInstructions: it.specialInstructions || '',
        })
      : makeLine({
          product: p, variant: v, seatNumber: it.seatNumber ?? null,
          quantity: qty, specialInstructions: it.specialInstructions || '',
        })
    line.overridePrice = grossUnit !== num(v.price) ? grossUnit : null
    lines.push(line)
  }
  return { lines, missing }
}

/** Convert the client cart + context into the POST /orders payload. */
export function toOrderPayload({ type, table, customer, kitchenNote, discount, lines, payment, checkout }) {
  const c = checkout || {}
  return {
    type,
    tableId: table?.id ?? null,
    guestCount: customer?.guests ?? 1,
    customerId: c.customerId ?? null,
    customerName: c.customerName ?? customer?.name ?? null,
    customerPhone: c.customerPhone ?? customer?.phone ?? null,
    customerAddress: customer?.address ?? null,
    amountReceived: c.amountReceived ?? null,
    kitchenNote: kitchenNote || null,
    discountType: discount && num(discount.value) > 0 ? discount.type : null,
    discountValue: discount && num(discount.value) > 0 ? num(discount.value) : null,
    items: lines.map((l, i) => ({
      productId: l.productId,
      variantId: l.variantId ?? null,
      seatNumber: l.seatNumber ?? null,
      quantity: l.quantity || 1,
      specialInstructions: l.specialInstructions || null,
      // Send the manual price only when it was changed; else the server uses the catalog price.
      unitPrice: l.overridePrice != null ? num(l.overridePrice) : null,
      // Serialized lines carry the specific units (IMEIs) being sold.
      unitIds: l.unitIds ?? null,
      // Capture-at-sale lines carry the captured values, one map per unit.
      captures: l.captures ?? null,
      sortOrder: i,
    })),
    payment: payment?.method
      ? { method: payment.method, deviceId: payment.deviceId ?? null }
      : null,
  }
}
