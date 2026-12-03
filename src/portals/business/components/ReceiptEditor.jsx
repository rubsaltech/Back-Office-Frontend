import { useMemo, useState, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Plus, X, Upload, Image as ImageIcon, Receipt, FileText, ChevronDown } from 'lucide-react'
import { Button, Field, Input, Textarea, Toggle } from '../../../shared/ui'
import { cn } from '../../../lib/cn'
import { buildReceiptHtml, LABELS, LABEL_KEYS } from '../pages/pos/print'
import { useUploadFileMutation } from '../../../store/api'

// Section toggles offered per template (all default ON). terms / thankYou let the
// user hide those lines entirely (previously they could only blank them out).
const TOGGLES = {
  thermal: ['address', 'phone', 'dateTime', 'customer', 'table', 'servedBy', 'itemsCount', 'tax', 'discount', 'youSaved', 'amountInWords'],
  full: ['address', 'phone', 'email', 'dateTime', 'tax', 'discount'],
}

const SAMPLE = {
  orderNumber: 1001, receiptCode: '900000001001', type: 'COUNTER', createdAt: new Date().toISOString(),
  customerName: 'John Smith', customerPhone: '0300-1234567', handlerName: 'Jane', tableName: 'T4',
  items: [
    { productName: 'Sample Product A', quantity: 1, unitPrice: 900, originalUnitPrice: 1000, lineTotal: 900 },
    { productName: 'Sample Product B', quantity: 2, unitPrice: 250, originalUnitPrice: 250, lineTotal: 500 },
  ],
  payments: [{ method: 'CASH', amount: 1400 }],
  subtotal: 1400, taxTotal: 0, discountTotal: 100, total: 1400,
}

// Uploads come back as a relative "/uploads/..." path. The receipt prints in a
// separate window and runs on a different host in prod (Netlify) than the file
// server (Render), so the logo URL must be absolute to the backend origin.
function absoluteUploadUrl(url) {
  if (!url || /^https?:\/\//.test(url)) return url
  const apiBase = import.meta.env.VITE_API_BASE_URL || ''
  const origin = apiBase ? apiBase.replace(/\/api\/v1\/?$/, '') : window.location.origin
  return origin + url
}

// Coerce a possibly-legacy value (plain string, or missing) into { en, es }.
const bi = (v) => (v && typeof v === 'object' ? { en: v.en || '', es: v.es || '' } : { en: v || '', es: '' })
const biLines = (arr) => (Array.isArray(arr) ? arr.map(bi) : [])

const blankTpl = () => ({
  storeName: { en: '', es: '' }, logoUrl: '', taxId: { en: '', es: '' },
  headerLines: [], footerThankYou: { en: '', es: '' }, terms: { en: '', es: '' },
  footerLines: [], labels: {}, show: {},
})

export function emptyReceiptConfig() {
  return { thermal: blankTpl(), full: blankTpl() }
}

// A pair of EN / ES inputs for one bilingual field.
function BiInput({ value, onChange, placeholder, textarea, rows = 2 }) {
  const v = bi(value)
  const ph = placeholder && typeof placeholder === 'object' ? placeholder : { en: placeholder || '', es: placeholder || '' }
  const C = textarea ? Textarea : Input
  return (
    <div className="space-y-1.5">
      {['en', 'es'].map((lng) => (
        <div key={lng} className="flex items-start gap-2">
          <span className="mt-2 inline-block w-7 shrink-0 text-center text-[10px] font-semibold uppercase text-muted">{lng}</span>
          <C
            className={textarea ? '' : 'h-9'}
            rows={textarea ? rows : undefined}
            placeholder={ph[lng]}
            value={v[lng]}
            onChange={(e) => onChange({ ...v, [lng]: e.target.value })}
          />
        </div>
      ))}
    </div>
  )
}

/** `value` = { thermal:{...}, full:{...} }; `ctx` = store name/address/phone for the preview. */
export function ReceiptEditor({ value, onChange, ctx = {} }) {
  const { t } = useTranslation()
  const [tpl, setTpl] = useState('thermal')
  const [previewLang, setPreviewLang] = useState('en')
  const [labelsOpen, setLabelsOpen] = useState(false)
  const [uploadFile, { isLoading: uploading }] = useUploadFileMutation()
  const fileRef = useRef(null)

  const cfg = value?.[tpl] ?? blankTpl()
  const setCfg = (patch) => onChange({ ...value, [tpl]: { ...cfg, ...patch } })
  const setShow = (key, on) => setCfg({ show: { ...(cfg.show || {}), [key]: on } })
  const setLabel = (key, val) => setCfg({ labels: { ...(cfg.labels || {}), [key]: val } })

  const setLine = (field, i, v) => setCfg({ [field]: biLines(cfg[field]).map((x, idx) => (idx === i ? v : x)) })
  const addLine = (field) => setCfg({ [field]: [...biLines(cfg[field]), { en: '', es: '' }] })
  const removeLine = (field, i) => setCfg({ [field]: biLines(cfg[field]).filter((_, idx) => idx !== i) })

  const previewFormat = tpl === 'full' ? 'full' : 'thermal'
  const previewHtml = useMemo(
    () => buildReceiptHtml(SAMPLE, previewFormat, { ...ctx, config: value, lang: previewLang }),
    [value, ctx, previewFormat, previewLang],
  )

  const onPickLogo = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    const fd = new FormData()
    fd.append('file', file)
    try {
      const res = await uploadFile(fd).unwrap()
      if (res?.url) setCfg({ logoUrl: absoluteUploadUrl(res.url) })
    } catch { /* ignore upload error */ }
    e.target.value = ''
  }

  const lineList = (field, label, addLabel) => (
    <div>
      <div className="mb-1 flex items-center justify-between">
        <p className="text-sm font-medium text-ink">{label}</p>
        <Button variant="secondary" size="sm" onClick={() => addLine(field)}><Plus className="h-3.5 w-3.5" /> {addLabel}</Button>
      </div>
      <div className="space-y-3">
        {biLines(cfg[field]).map((v, i) => (
          <div key={i} className="flex items-start gap-2">
            <div className="flex-1"><BiInput value={v} onChange={(nv) => setLine(field, i, nv)} /></div>
            <button type="button" onClick={() => removeLine(field, i)} className="mt-1 text-muted hover:text-danger"><X className="h-4 w-4" /></button>
          </div>
        ))}
      </div>
    </div>
  )

  return (
    <div>
      {/* template picker */}
      <div className="mb-4 grid grid-cols-2 gap-3">
        {[
          { id: 'thermal', label: t('receipt.thermal'), icon: Receipt, hint: t('receipt.thermalHint') },
          { id: 'full', label: t('receipt.full'), icon: FileText, hint: t('receipt.fullHint') },
        ].map(({ id, label, icon: Icon, hint }) => (
          <button
            key={id}
            onClick={() => setTpl(id)}
            className={cn('flex items-start gap-3 rounded-xl border p-3 text-left transition-colors',
              tpl === id ? 'border-brand-500 bg-brand-50' : 'border-line hover:bg-canvas')}
          >
            <Icon className={cn('mt-0.5 h-5 w-5', tpl === id ? 'text-brand-700' : 'text-muted')} />
            <span><span className="block text-sm font-medium text-ink">{label}</span><span className="block text-xs text-muted">{hint}</span></span>
          </button>
        ))}
      </div>

      <div className="grid gap-5 lg:grid-cols-[1fr_minmax(300px,380px)]">
        {/* ---- fields ---- */}
        <div className="max-h-[62vh] space-y-5 overflow-y-auto pr-1">
          <p className="rounded-lg bg-brand-50/60 px-3 py-2 text-xs text-muted">{t('receipt.bilingualHint')}</p>

          <Field label={t('receipt.storeName')} hint={t('receipt.storeNameHint')}>
            <BiInput value={cfg.storeName} onChange={(v) => setCfg({ storeName: v })} placeholder={ctx.storeName || ''} />
          </Field>

          <div>
            <p className="mb-1 text-sm font-medium text-ink">{t('receipt.logo')}</p>
            <div className="flex items-center gap-3">
              {cfg.logoUrl
                ? <img src={cfg.logoUrl} alt="" className="h-14 w-14 rounded-lg border border-line object-contain" />
                : <span className="flex h-14 w-14 items-center justify-center rounded-lg border border-dashed border-line text-muted"><ImageIcon className="h-5 w-5" /></span>}
              <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={onPickLogo} />
              <Button variant="secondary" size="sm" onClick={() => fileRef.current?.click()} disabled={uploading}>
                <Upload className="h-3.5 w-3.5" /> {uploading ? t('receipt.uploading') : t('receipt.uploadLogo')}
              </Button>
              {cfg.logoUrl && <button type="button" onClick={() => setCfg({ logoUrl: '' })} className="text-sm text-danger hover:text-danger-strong">{t('receipt.removeLogo')}</button>}
            </div>
          </div>

          <Field label={t('receipt.taxId')} hint={t('receipt.taxIdHint')}>
            <BiInput value={cfg.taxId} onChange={(v) => setCfg({ taxId: v })} placeholder={{ en: 'Tax ID: 1234567-8', es: 'NIF: 1234567-8' }} />
          </Field>

          {lineList('headerLines', t('receipt.headerLines'), t('receipt.addLine'))}

          <div>
            <p className="mb-2 text-sm font-medium text-ink">{t('receipt.sections')}</p>
            <div className="space-y-2 rounded-xl border border-line p-3">
              {TOGGLES[tpl].map((key) => (
                <label key={key} className="flex items-center justify-between text-sm text-ink">
                  {t(`receipt.toggles.${key}`)}
                  <Toggle checked={cfg.show?.[key] !== false} onChange={(on) => setShow(key, on)} />
                </label>
              ))}
            </div>
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <p className="text-sm font-medium text-ink">{t('receipt.terms')}</p>
              <Toggle checked={cfg.show?.terms !== false} onChange={(on) => setShow('terms', on)} />
            </div>
            {cfg.show?.terms !== false && <BiInput textarea rows={3} value={cfg.terms} onChange={(v) => setCfg({ terms: v })} placeholder={t('receipt.termsPlaceholder')} />}
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <p className="text-sm font-medium text-ink">{t('receipt.thankYou')}</p>
              <Toggle checked={cfg.show?.thankYou !== false} onChange={(on) => setShow('thankYou', on)} />
            </div>
            {cfg.show?.thankYou !== false && <BiInput value={cfg.footerThankYou} onChange={(v) => setCfg({ footerThankYou: v })} placeholder={t('receipt.thankYouPlaceholder')} />}
          </div>

          {lineList('footerLines', t('receipt.footerLines'), t('receipt.addLine'))}

          {/* ---- editable labels ---- */}
          <div className="rounded-xl border border-line">
            <button
              type="button"
              onClick={() => setLabelsOpen((o) => !o)}
              className="flex w-full items-center justify-between px-3 py-2.5 text-left"
            >
              <span>
                <span className="block text-sm font-medium text-ink">{t('receipt.labelsSection')}</span>
                <span className="block text-xs text-muted">{t('receipt.labelsHint')}</span>
              </span>
              <ChevronDown className={cn('h-4 w-4 text-muted transition-transform', labelsOpen && 'rotate-180')} />
            </button>
            {labelsOpen && (
              <div className="space-y-3 border-t border-line p-3">
                {LABEL_KEYS[tpl].map((key) => (
                  <Field key={key} label={LABELS[key].en}>
                    <BiInput
                      value={cfg.labels?.[key]}
                      onChange={(v) => setLabel(key, v)}
                      placeholder={{ en: LABELS[key].en, es: LABELS[key].es }}
                    />
                  </Field>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* ---- live preview ---- */}
        <div>
          <div className="mb-2 flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">{t('receipt.preview')}</p>
            <div className="flex overflow-hidden rounded-lg border border-line text-xs">
              {['en', 'es'].map((lng) => (
                <button
                  key={lng}
                  type="button"
                  onClick={() => setPreviewLang(lng)}
                  className={cn('px-2.5 py-1 font-semibold uppercase', previewLang === lng ? 'bg-brand-600 text-white' : 'text-muted hover:bg-canvas')}
                >
                  {lng}
                </button>
              ))}
            </div>
          </div>
          <div className="flex max-h-[62vh] justify-center overflow-auto rounded-xl border border-line bg-canvas p-3">
            <iframe
              title="receipt-preview"
              srcDoc={previewHtml}
              className="border-0 bg-white shadow-sm"
              style={{ width: tpl === 'full' ? 640 : 300, height: 560 }}
            />
          </div>
        </div>
      </div>
    </div>
  )
}
