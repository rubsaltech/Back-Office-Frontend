// Receipt printing for the POS invoice. Opens a dedicated print window with ONLY
// the receipt (fast), sized per format. Each store can customize its receipt via
// a config object (ctx.config = { thermal:{...}, full:{...} }): store-name
// override, logo, tax-id line, header/footer lines, terms text, every printed
// label, and section toggles. Every text field is bilingual ({ en, es }); the
// cashier picks the print language per receipt (ctx.lang = 'en' | 'es').
//   - thermal : 80mm / 58mm roll (normal customers)
//   - full    : A4 invoice (customers submitting the bill to a company)

import { money } from '../../../../lib/format.js'
import { barcodeSvg } from '../tags/tags-print.js'

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

// Pick the chosen language from a bilingual value, falling back to the other.
// Accepts a plain string too (older stored configs), so nothing breaks on load.
const pick = (v, lang) => {
  if (v == null) return ''
  if (typeof v === 'object') return String(v[lang] || v.en || v.es || '')
  return String(v)
}

// Line label: product name, plus the variant when it isn't the hidden default.
const itemName = (it) =>
  esc(it.productName) + (it.variantName && it.variantName !== 'Default' ? ` (${esc(it.variantName)})` : '')

// Serials (IMEIs) sold on a line, as a small sub-line of HTML (empty when none).
const serialsHtml = (it, imeiWord, cls = 'note') =>
  it.serials && it.serials.length ? `<div class="${cls}">${esc(imeiWord)}: ${esc(it.serials.join(', '))}</div>` : ''

// Capture-at-sale values (e.g. IMEI1/IMEI2) per unit, one sub-line each.
const capturesHtml = (it, cls = 'note') =>
  (it.captures && it.captures.length)
    ? it.captures.map((u) => `<div class="${cls}">${esc(Object.entries(u).map(([k, v]) => `${k}: ${v}`).join(' · '))}</div>`).join('')
    : ''

// Account lines on the receipt. For a customer with a running account, show the
// previous balance (if any) and the new balance (khata style); for a walk-in,
// just a "Balance Due" line when they underpaid.
const balanceDueRow = (order, cls, cfg, lang) => {
  const row = (c, a, b) => `<div class="${c}"><span>${esc(a)}</span><span>${b}</span></div>`
  const paid = (order.payments ?? []).reduce((s, p) => s + Number(p.amount || 0), 0)
  if (order.customerBalanceAfter != null) {
    const nb = Number(order.customerBalanceAfter)
    const prev = Math.round((nb - Number(order.total || 0) + paid) * 100) / 100
    let out = ''
    if (Math.abs(prev) > 0.001) {
      out += row('row', L(cfg, prev > 0 ? 'previousBalance' : 'previousAdvance', lang), money(Math.abs(prev)))
    }
    const key = nb > 0.001 ? 'balanceDue' : nb < -0.001 ? 'advanceCredit' : 'settledUp'
    out += row(cls, L(cfg, key, lang), money(Math.abs(nb)))
    return out
  }
  const bal = Number(order.total || 0) - paid
  return bal > 0.001 ? row(cls, L(cfg, 'balanceDue', lang), money(bal)) : ''
}

// Built-in default texts (used when the store hasn't overridden them). Bilingual.
export const DEFAULTS = {
  thermalTerms: {
    en: 'Goods once sold are taken back only on exchange within 7 days with receipt.',
    es: 'La mercancía vendida solo se acepta en cambio dentro de los 7 días con recibo.',
  },
  thermalThankYou: { en: 'Thank you! Visit Again', es: '¡Gracias! Vuelva pronto' },
  fullTerms: {
    en: 'Payment due upon receipt. Goods once sold are taken back only on exchange within 7 days with this invoice.',
    es: 'Pago a la recepción. La mercancía vendida solo se acepta en cambio dentro de los 7 días con esta factura.',
  },
  fullThankYou: { en: 'Thank you for your business.', es: 'Gracias por su compra.' },
}

// Every printed label, with its English + Spanish defaults. A store may override
// any of these (cfg.labels[key] = { en, es }); blank falls back to the default.
export const LABELS = {
  // thermal + shared
  invoice: { en: 'INVOICE', es: 'FACTURA' },
  billNo: { en: 'Bill No', es: 'Factura N.º' },
  date: { en: 'Date', es: 'Fecha' },
  customer: { en: 'Customer', es: 'Cliente' },
  contact: { en: 'Contact', es: 'Contacto' },
  table: { en: 'Table', es: 'Mesa' },
  servedBy: { en: 'Served by', es: 'Atendido por' },
  imei: { en: 'IMEI', es: 'IMEI' },
  items: { en: 'Items', es: 'Artículos' },
  qty: { en: 'Qty', es: 'Cant.' },
  subTotal: { en: 'Sub Total', es: 'Subtotal' },
  tax: { en: 'Tax', es: 'Impuesto' },
  discount: { en: 'Discount', es: 'Descuento' },
  total: { en: 'TOTAL', es: 'TOTAL' },
  youSaved: { en: 'YOU SAVED', es: 'AHORRASTE' },
  paid: { en: 'Paid', es: 'Pagado' },
  previousBalance: { en: 'Previous balance', es: 'Saldo anterior' },
  previousAdvance: { en: 'Previous advance', es: 'Anticipo anterior' },
  balanceDue: { en: 'Balance due', es: 'Saldo pendiente' },
  advanceCredit: { en: 'Advance / credit', es: 'Anticipo / crédito' },
  settledUp: { en: 'Settled up', es: 'Saldado' },
  // full page
  billTo: { en: 'Bill To', es: 'Facturar a' },
  invoiceNo: { en: 'Invoice #', es: 'Factura n.º' },
  issued: { en: 'Issued', es: 'Emitido' },
  balanceDueFull: { en: 'Balance Due', es: 'Saldo pendiente' },
  editedOf: { en: 'Edited order of', es: 'Pedido editado de' },
  alreadyPaid: { en: 'Already paid', es: 'Ya pagado' },
  refund: { en: 'Refund to customer', es: 'Reembolso al cliente' },
  collect: { en: 'Collect from customer', es: 'Cobrar al cliente' },
  itemCol: { en: 'Item', es: 'Artículo' },
  priceCol: { en: 'Price', es: 'Precio' },
  totalCol: { en: 'Total', es: 'Total' },
  subtotal: { en: 'Subtotal', es: 'Subtotal' },
  termsHeading: { en: 'Terms & Conditions', es: 'Términos y Condiciones' },
}

// Keys the editor exposes per template (drives both the form and this renderer).
export const LABEL_KEYS = {
  thermal: ['invoice', 'billNo', 'editedOf', 'date', 'customer', 'contact', 'table', 'servedBy', 'imei',
    'items', 'qty', 'subTotal', 'tax', 'discount', 'total', 'youSaved', 'paid',
    'alreadyPaid', 'refund', 'collect',
    'previousBalance', 'previousAdvance', 'balanceDue', 'advanceCredit', 'settledUp'],
  full: ['invoice', 'billTo', 'invoiceNo', 'issued', 'balanceDueFull', 'editedOf', 'itemCol', 'qty',
    'priceCol', 'totalCol', 'subtotal', 'tax', 'discount', 'total', 'paid',
    'alreadyPaid', 'refund', 'collect', 'termsHeading'],
}

// Resolve a label: store override (bilingual) → built-in default → English default.
function L(cfg, key, lang) {
  const override = cfg?.labels?.[key]
  const v = override ? pick(override, lang) : ''
  if (v.trim()) return v
  const d = LABELS[key] || {}
  return d[lang] || d.en || ''
}

// Exchange settlement rows: what the customer already paid on the superseded
// receipt, and the refund due (or extra to collect) at the counter. Empty when
// this isn't an exchange. `rowCls`/`strongCls` let each template style its rows.
function settlementRows(order, cfg, lang, rowCls, strongCls) {
  const prev = order.exchangePrevPaid
  if (prev == null) {
    return ''
  }
  const paid = Number(prev)
  const diff = Math.round((paid - Number(order.total || 0)) * 100) / 100
  const row = (c, a, b) => `<div class="${c}"><span>${esc(a)}</span><span>${b}</span></div>`
  let out = row(rowCls, L(cfg, 'alreadyPaid', lang), money(paid))
  if (diff > 0.001) {
    out += row(strongCls, L(cfg, 'refund', lang), money(diff))
  } else if (diff < -0.001) {
    out += row(strongCls, L(cfg, 'collect', lang), money(Math.abs(diff)))
  }
  return out
}

// A section is shown unless the config explicitly turns it off.
const show = (cfg, key) => cfg?.show?.[key] !== false
// Bilingual line list → clean HTML-ready strings in the chosen language.
const lines = (arr, lang) =>
  (Array.isArray(arr) ? arr.map((s) => pick(s, lang).trim()).filter(Boolean) : [])
// Bilingual free text with a bilingual fallback default.
const text = (v, fallback, lang) => {
  const s = pick(v, lang).trim()
  return s !== '' ? pick(v, lang) : pick(fallback, lang)
}

function fmtDateTime(iso) {
  try {
    const d = new Date(iso)
    return {
      date: d.toLocaleDateString(undefined, { day: '2-digit', month: '2-digit', year: 'numeric' }),
      time: d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }),
    }
  } catch {
    return { date: '', time: '' }
  }
}

// --- number to words (whole units) for the thermal "amount in words" line ---
const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten',
  'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen']
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']

function below1000(n) {
  let out = ''
  if (n >= 100) { out += ONES[Math.floor(n / 100)] + ' Hundred'; n %= 100; if (n) out += ' and ' }
  if (n >= 20) { out += TENS[Math.floor(n / 10)]; if (n % 10) out += ' ' + ONES[n % 10] }
  else if (n > 0) out += ONES[n]
  return out.trim()
}

function amountInWords(value) {
  let n = Math.round(Number(value) || 0)
  if (n === 0) return 'Zero Only'
  const scales = [['Million', 1000000], ['Thousand', 1000]]
  let words = ''
  for (const [name, factor] of scales) {
    if (n >= factor) { words += below1000(Math.floor(n / factor)) + ' ' + name + ' '; n %= factor }
  }
  if (n > 0) words += below1000(n)
  return words.trim() + ' Only'
}

function priceChanged(it) {
  return it.originalUnitPrice != null && Number(it.originalUnitPrice) !== Number(it.unitPrice)
}
function unitPriceHtml(it) {
  return priceChanged(it)
    ? `<s>${money(it.originalUnitPrice)}</s> ${money(it.unitPrice)}`
    : money(it.unitPrice)
}

function openPrintWindow(html) {
  const w = window.open('', '_blank', 'width=420,height=640')
  if (!w) {
    alert('Please allow pop-ups to print the receipt.')
    return
  }
  w.document.open()
  w.document.write(html)
  w.document.close()
  const go = () => { w.focus(); w.print() }
  if (w.document.readyState === 'complete') setTimeout(go, 150)
  else w.onload = () => setTimeout(go, 150)
  w.onafterprint = () => w.close()
}

// ---------------------------------------------------------------- thermal ----
function thermalHtml(order, ctx, mm = 80, cfg = {}, lang = 'en') {
  const small = mm <= 58
  const pad = small ? '3mm 2mm' : '6mm 4mm'
  const fs = small ? 9 : 11
  const big = small ? 12 : 16
  const { date, time } = fmtDateTime(order.createdAt)
  const name = esc(text(cfg.storeName, { en: ctx.storeName || 'Store', es: ctx.storeName || 'Store' }, lang))
  const taxId = pick(cfg.taxId, lang).trim()
  const terms = text(cfg.terms, DEFAULTS.thermalTerms, lang)
  const thankYou = text(cfg.footerThankYou, DEFAULTS.thermalThankYou, lang)
  const isExchange = order.originalOrderNumber != null && order.originalOrderNumber !== order.orderNumber

  const rows = (order.items ?? []).map((it, i) => `
    <tr>
      <td class="l">${i + 1}. ${itemName(it)}${serialsHtml(it, L(cfg, 'imei', lang))}${capturesHtml(it)}${it.specialInstructions ? `<div class="note">${esc(it.specialInstructions)}</div>` : ''}</td>
    </tr>
    <tr class="sub">
      <td class="l"><span>${it.quantity} x ${unitPriceHtml(it)}</span><span class="r">${money(it.lineTotal)}</span></td>
    </tr>`).join('')

  const saved = (show(cfg, 'youSaved') && Number(order.discountTotal) > 0)
    ? `<div class="saved">${esc(L(cfg, 'youSaved', lang))} ${money(order.discountTotal)}</div>` : ''

  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><title>Receipt #${esc(order.orderNumber)}</title>
  <style>
    @page { size: ${mm}mm auto; margin: 0; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    /* Thermal heads print thin strokes faintly — render everything bold + pure
       black so the receipt comes out as dark as native prints on the same printer. */
    body { width: ${mm}mm; margin: 0; padding: ${pad}; font-family: 'Courier New', monospace; font-size: ${fs}px; color: #000; font-weight: 700; }
    .c { text-align: center; }
    .b { font-weight: 800; }
    .big { font-size: ${big}px; font-weight: 800; }
    .logo { max-width: ${small ? 60 : 50}%; max-height: ${small ? 60 : 80}px; margin: 0 auto 4px; display: block; }
    .hr { border-top: 1px dashed #000; margin: 6px 0; }
    table { width: 100%; border-collapse: collapse; }
    td { padding: 1px 0; vertical-align: top; }
    .l { text-align: left; }
    .r { float: right; text-align: right; }
    .note { font-size: 10px; font-style: italic; }
    .row { display: flex; justify-content: space-between; }
    .saved { text-align: center; border: 1px solid #000; padding: 4px; margin: 6px 0; font-weight: 700; }
    .words { font-size: 10px; margin-top: 4px; }
    .terms { font-size: 9px; margin-top: 6px; }
    .edited { text-align: center; font-weight: 800; margin: 2px 0; }
    .bc { margin-top: 6px; line-height: 0; text-align: center; }
    .bc svg { max-width: 90%; height: auto; }
  </style></head><body>
    ${cfg.logoUrl ? `<img class="logo" src="${esc(cfg.logoUrl)}" alt="" />` : ''}
    <div class="c big">${name}</div>
    ${lines(cfg.headerLines, lang).map((l) => `<div class="c">${esc(l)}</div>`).join('')}
    ${show(cfg, 'address') && ctx.address ? `<div class="c">${esc(ctx.address)}</div>` : ''}
    ${show(cfg, 'phone') && ctx.phone ? `<div class="c">${esc(L(cfg, 'contact', lang))}: ${esc(ctx.phone)}</div>` : ''}
    ${taxId ? `<div class="c">${esc(taxId)}</div>` : ''}
    <div class="hr"></div>
    <div class="c b">${esc(L(cfg, 'invoice', lang))}</div>
    ${isExchange ? `<div class="edited">${esc(L(cfg, 'editedOf', lang))} #${esc(order.originalOrderNumber)}</div>` : ''}
    <div class="row"><span>${esc(L(cfg, 'billNo', lang))}: ${esc(order.orderNumber)}</span><span>${esc(order.type)}</span></div>
    ${show(cfg, 'dateTime') ? `<div class="row"><span>${esc(L(cfg, 'date', lang))}: ${date}</span><span>${time}</span></div>` : ''}
    ${show(cfg, 'customer') && order.customerName ? `<div>${esc(L(cfg, 'customer', lang))}: ${esc(order.customerName)}</div>` : ''}
    ${show(cfg, 'customer') && order.customerPhone ? `<div>${esc(L(cfg, 'contact', lang))}: ${esc(order.customerPhone)}</div>` : ''}
    ${show(cfg, 'table') && order.tableName ? `<div>${esc(L(cfg, 'table', lang))}: ${esc(order.tableName)}</div>` : ''}
    ${show(cfg, 'servedBy') && order.handlerName ? `<div>${esc(L(cfg, 'servedBy', lang))}: ${esc(order.handlerName)}</div>` : ''}
    <div class="hr"></div>
    <table>${rows}</table>
    <div class="hr"></div>
    ${show(cfg, 'itemsCount') ? `<div class="row"><span>${esc(L(cfg, 'items', lang))}: ${(order.items ?? []).length}</span><span>${esc(L(cfg, 'qty', lang))}: ${(order.items ?? []).reduce((s, i) => s + i.quantity, 0)}</span></div><div class="hr"></div>` : ''}
    <div class="row"><span>${esc(L(cfg, 'subTotal', lang))}</span><span>${money(order.subtotal)}</span></div>
    ${show(cfg, 'tax') ? `<div class="row"><span>${esc(L(cfg, 'tax', lang))}</span><span>${money(order.taxTotal)}</span></div>` : ''}
    ${show(cfg, 'discount') && Number(order.discountTotal) > 0 ? `<div class="row"><span>${esc(L(cfg, 'discount', lang))}</span><span>- ${money(order.discountTotal)}</span></div>` : ''}
    <div class="row b big"><span>${esc(L(cfg, 'total', lang))}</span><span>${money(order.total)}</span></div>
    ${saved}
    ${show(cfg, 'amountInWords') ? `<div class="words">${esc(amountInWords(order.total))}</div>` : ''}
    <div class="hr"></div>
    ${(order.payments ?? []).map((p) => `<div class="row"><span>${esc(L(cfg, 'paid', lang))} (${esc(p.method)})</span><span>${money(p.amount)}</span></div>`).join('')}
    ${balanceDueRow(order, 'row b', cfg, lang)}
    ${settlementRows(order, cfg, lang, 'row', 'row b big')}
    ${show(cfg, 'terms') && terms ? `<div class="terms">${esc(terms)}</div>` : ''}
    ${lines(cfg.footerLines, lang).map((l) => `<div class="c">${esc(l)}</div>`).join('')}
    ${show(cfg, 'thankYou') && thankYou ? `<div class="c b" style="margin-top:8px">${esc(thankYou)}</div>` : ''}
    ${order.receiptCode ? `<div class="hr"></div><div class="bc">${barcodeSvg(order.receiptCode, { height: 32, fontSize: 12, width: 1.4 })}</div>` : ''}
  </body></html>`
}

// --------------------------------------------------------------- full page ----
function fullHtml(order, ctx, cfg = {}, lang = 'en') {
  const { date } = fmtDateTime(order.createdAt)
  const fallbackName = ctx.businessName || ctx.storeName || 'Business'
  const name = esc(text(cfg.storeName, { en: fallbackName, es: fallbackName }, lang))
  const taxId = pick(cfg.taxId, lang).trim()
  const terms = text(cfg.terms, DEFAULTS.fullTerms, lang)
  const thankYou = text(cfg.footerThankYou, DEFAULTS.fullThankYou, lang)
  const isExchange = order.originalOrderNumber != null && order.originalOrderNumber !== order.orderNumber

  const rows = (order.items ?? []).map((it) => `
    <tr>
      <td>${itemName(it)}${serialsHtml(it, L(cfg, 'imei', lang))}${capturesHtml(it)}${it.specialInstructions ? `<div class="note">${esc(it.specialInstructions)}</div>` : ''}</td>
      <td class="c">${it.quantity}</td>
      <td class="r">${unitPriceHtml(it)}</td>
      <td class="r">${money(it.lineTotal)}</td>
    </tr>`).join('')

  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><title>Invoice #${esc(order.orderNumber)}</title>
  <style>
    @page { size: A4; margin: 18mm; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: Arial, Helvetica, sans-serif; font-size: 13px; color: #1f2937; }
    .head { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 28px; }
    .title { font-size: 34px; font-weight: 800; letter-spacing: 1px; }
    .biz { text-align: right; }
    .biz .name { font-size: 18px; font-weight: 700; }
    .biz .muted, .muted { color: #6b7280; }
    .logo { max-height: 70px; max-width: 220px; margin-bottom: 6px; }
    .meta { display: flex; justify-content: space-between; margin-bottom: 24px; }
    .meta h4 { margin: 0 0 6px; font-size: 12px; text-transform: uppercase; color: #6b7280; letter-spacing: .5px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 16px; }
    th { background: #111827; color: #fff; text-align: left; padding: 10px; font-size: 12px; }
    th.c, td.c { text-align: center; }
    th.r, td.r { text-align: right; }
    td { padding: 10px; border-bottom: 1px solid #e5e7eb; }
    .note { font-size: 11px; color: #6b7280; }
    .totals { width: 42%; margin-left: auto; }
    .totals .row { display: flex; justify-content: space-between; padding: 6px 0; }
    .totals .grand { border-top: 2px solid #111827; margin-top: 6px; padding-top: 10px; font-size: 16px; font-weight: 800; }
    .foot { margin-top: 40px; font-size: 12px; color: #6b7280; }
    .foot h4 { color: #111827; margin: 0 0 6px; }
  </style></head><body>
    <div class="head">
      <div><div class="title">${esc(L(cfg, 'invoice', lang))}</div><div class="muted">#${esc(String(order.orderNumber).padStart(6, '0'))}</div></div>
      <div class="biz">
        ${cfg.logoUrl ? `<img class="logo" src="${esc(cfg.logoUrl)}" alt="" />` : ''}
        <div class="name">${name}</div>
        ${lines(cfg.headerLines, lang).map((l) => `<div class="muted">${esc(l)}</div>`).join('')}
        ${show(cfg, 'address') && ctx.address ? `<div class="muted">${esc(ctx.address)}</div>` : ''}
        ${show(cfg, 'phone') && ctx.phone ? `<div class="muted">${esc(ctx.phone)}</div>` : ''}
        ${show(cfg, 'email') && ctx.email ? `<div class="muted">${esc(ctx.email)}</div>` : ''}
        ${taxId ? `<div class="muted">${esc(taxId)}</div>` : ''}
      </div>
    </div>

    <div class="meta">
      <div>
        <h4>${esc(L(cfg, 'billTo', lang))}</h4>
        <div class="name">${esc(order.customerName || '—')}</div>
        ${order.customerAddress ? `<div class="muted">${esc(order.customerAddress)}</div>` : ''}
        ${order.customerPhone ? `<div class="muted">${esc(order.customerPhone)}</div>` : ''}
      </div>
      <div style="text-align:right">
        <div><span class="muted">${esc(L(cfg, 'invoiceNo', lang))}:</span> ${esc(order.orderNumber)}</div>
        ${isExchange ? `<div><b>${esc(L(cfg, 'editedOf', lang))} #${esc(order.originalOrderNumber)}</b></div>` : ''}
        ${show(cfg, 'dateTime') ? `<div><span class="muted">${esc(L(cfg, 'issued', lang))}:</span> ${date}</div>` : ''}
        <div><span class="muted">${esc(L(cfg, 'balanceDueFull', lang))}:</span> <b>${money(order.total)}</b></div>
      </div>
    </div>

    <table>
      <thead><tr><th>${esc(L(cfg, 'itemCol', lang))}</th><th class="c">${esc(L(cfg, 'qty', lang))}</th><th class="r">${esc(L(cfg, 'priceCol', lang))}</th><th class="r">${esc(L(cfg, 'totalCol', lang))}</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>

    <div class="totals">
      <div class="row"><span class="muted">${esc(L(cfg, 'subtotal', lang))}</span><span>${money(order.subtotal)}</span></div>
      ${show(cfg, 'tax') ? `<div class="row"><span class="muted">${esc(L(cfg, 'tax', lang))}</span><span>${money(order.taxTotal)}</span></div>` : ''}
      ${show(cfg, 'discount') && Number(order.discountTotal) > 0 ? `<div class="row"><span class="muted">${esc(L(cfg, 'discount', lang))}</span><span>- ${money(order.discountTotal)}</span></div>` : ''}
      <div class="row grand"><span>${esc(L(cfg, 'total', lang))}</span><span>${money(order.total)}</span></div>
      ${(order.payments ?? []).map((p) => `<div class="row"><span class="muted">${esc(L(cfg, 'paid', lang))} (${esc(p.method)})</span><span>${money(p.amount)}</span></div>`).join('')}
      ${balanceDueRow(order, 'row grand', cfg, lang)}
      ${settlementRows(order, cfg, lang, 'row', 'row grand')}
    </div>

    <div class="foot">
      ${show(cfg, 'terms') && terms ? `<h4>${esc(L(cfg, 'termsHeading', lang))}</h4><div>${esc(terms)}</div>` : ''}
      ${lines(cfg.footerLines, lang).map((l) => `<div>${esc(l)}</div>`).join('')}
      ${show(cfg, 'thankYou') && thankYou ? `<div style="margin-top:16px;text-align:center">${esc(thankYou)}</div>` : ''}
      ${order.receiptCode ? `<div style="margin-top:18px;text-align:center;line-height:0">${barcodeSvg(order.receiptCode, { height: 40, fontSize: 14, width: 1.6 })}</div>` : ''}
    </div>
  </body></html>`
}

/** Resolve the template config for a format from ctx.config = { thermal, full }. */
function cfgFor(ctx, format) {
  const all = ctx.config || {}
  return (format === 'full' ? all.full : all.thermal) || {}
}

/** Build the receipt HTML. format = 'thermal' (80mm) | 'thermal58' (58mm) | 'full'. */
export function buildReceiptHtml(order, format, ctx = {}) {
  const cfg = cfgFor(ctx, format)
  const lang = ctx.lang === 'es' ? 'es' : 'en'
  if (format === 'full') return fullHtml(order, ctx, cfg, lang)
  if (format === 'thermal58') return thermalHtml(order, ctx, 58, cfg, lang)
  return thermalHtml(order, ctx, 80, cfg, lang)
}

/** Print the order invoice. */
export function printReceipt(order, format, ctx = {}) {
  if (!order) return
  openPrintWindow(buildReceiptHtml(order, format, ctx))
}
