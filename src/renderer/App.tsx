import React, { useState, useEffect, useRef } from 'react'
import './styles/theme.css'
import Products from './components/Products'
import Reports from './components/Reports'
import Corte from './components/Corte'
import Orders from './components/Orders'
import OrderPanel from './components/OrderPanel'
import Login from './components/Login'
import Inventory from './components/Inventory'
import Recipes from './components/Recipes'
import Tables from './components/TableMap'
import InventoryReport from './components/InventoryReport'

const TABS = ['Punto de Venta', 'Proveedores', 'Inventario', 'Corte', 'Reportes'] as const

type OrderItem = { product_id: number; name: string; price: number; qty: number; image_url?: string; key?: string; options?: any }
type PendingOrderRow = { id: number; items: OrderItem[]; total: number; original_total?: number; discount_percent?: number; delivery_fee?: number; delivery_range?: string; customer_name?: string; payment_method?: 'efectivo' | 'terminal' | 'mixto'; is_delivery: number; table_id?: number | null; status: string; created_at: string; confirmed_at?: string }
type PendingOrderMeta = { customerName?: string; paymentMethod?: 'efectivo' | 'terminal' | 'mixto' }

const DELIVERY_OPTIONS = [
  { label: '0 a 4km', price: 40 },
  { label: '4 a 5km', price: 50 },
  { label: '5 a 6km', price: 60 },
  { label: '6 a 7km', price: 70 },
  { label: '7 a 8km', price: 80 },
  { label: '8 a 9km', price: 90 }
]

function normalizeProductName(value: string) {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}



export default function App() {
  // ErrorBoundary class to catch render errors and avoid blank screen
  class ErrorBoundary extends React.Component<any, { hasError: boolean; error: any; info: any }> {
    constructor(props: any) {
      super(props)
      this.state = { hasError: false, error: null, info: null }
    }
    static getDerivedStateFromError(error: any) {
      return { hasError: true, error }
    }
    componentDidCatch(error: any, info: any) {
      console.error('ErrorBoundary caught', error, info)
      this.setState({ error, info })
    }
    render() {
      if (this.state.hasError) {
        return (
          <div style={{ padding: 24 }}>
            <h2>Ha ocurrido un error en la interfaz</h2>
            <pre style={{ whiteSpace: 'pre-wrap', background: '#fff6f6', padding: 12, borderRadius: 8 }}>{String(this.state.error && this.state.error.stack ? this.state.error.stack : this.state.error)}</pre>
            <div style={{ marginTop: 12 }}>
              <button className="btn ghost" onClick={() => window.location.reload()}>Recargar</button>
            </div>
          </div>
        )
      }
      // @ts-ignore
      return this.props.children
    }
  }

  useEffect(() => {
    const onErr = (ev: ErrorEvent) => {
      console.error('window error', ev.error || ev.message)
      // show a simple alert so user can copy the message
      try { alert('Error detectado: ' + (ev.error && ev.error.message ? ev.error.message : ev.message)) } catch (e) { }
    }
    const onRej = (ev: PromiseRejectionEvent) => {
      console.error('unhandled rejection', ev.reason)
      try { alert('Promise rejection: ' + (ev.reason && ev.reason.message ? ev.reason.message : String(ev.reason))) } catch (e) { }
    }
    window.addEventListener('error', onErr)
    window.addEventListener('unhandledrejection', onRej)
    return () => { window.removeEventListener('error', onErr); window.removeEventListener('unhandledrejection', onRej) }
  }, [])

  useEffect(() => {
    let unsubscribeInv: (() => void) | null = null
    async function checkInventory() {
      try {
        if ((window as any).api && typeof (window as any).api.getInventory === 'function') {
          const inv = await (window as any).api.getInventory()
          const lowItems = Array.isArray(inv) ? inv.filter((i: any) => typeof i.stock_actual === 'number' && i.stock_actual < (Number(i.stock_minimo) || 0)) : []
          const hasLow = lowItems.length > 0
          setLowInventory(Boolean(hasLow))
          if (hasLow) {
            const id = 'low-inventory'
            const title = `Inventario bajo: ${lowItems.length} artículo(s)`
            const body = lowItems.slice(0,5).map((it:any)=>`${it.nombre} (${it.stock_actual} ${it.unidad || ''})`).join('\n')
            setNotifications((prev) => {
              const exists = prev.find(n => n.id === id)
              if (exists) return prev.map(n => n.id === id ? { ...n, title, body, read: false } : n)
              return [{ id, title, body, read: false }, ...prev]
            })
          } else {
            setNotifications((prev) => prev.filter(n => n.id !== 'low-inventory'))
          }
        }
      } catch (e) { /* ignore */ }
    }
    checkInventory()
    try {
      if ((window as any).api && typeof (window as any).api.onInventoryUpdated === 'function') {
        unsubscribeInv = (window as any).api.onInventoryUpdated(() => { checkInventory() })
      }
    } catch (e) { /* ignore */ }
    return () => { if (unsubscribeInv) unsubscribeInv() }
  }, [])
  const [tab, setTab] = useState<typeof TABS[number]>(TABS[0])
  const reportsOpen = true
  const [order, setOrder] = useState<OrderItem[]>([])
  const [selectedTable, setSelectedTable] = useState<any | null>(null)
  const [user, setUser] = useState<any | null>(null)
  const [showExportAuth, setShowExportAuth] = useState(false)
  const [exportUser, setExportUser] = useState('')
  const [exportPass, setExportPass] = useState('')
  const [exporting, setExporting] = useState(false)
  const [showImportExportPanel, setShowImportExportPanel] = useState(false)
  const exportUserRef = useRef<HTMLInputElement | null>(null)
  const exportPassRef = useRef<HTMLInputElement | null>(null)
  const productSearchRef = useRef<HTMLInputElement | null>(null)
  const customerNameRef = useRef<HTMLInputElement | null>(null)
  const [exportAuthError, setExportAuthError] = useState('')
  const [productSearch, setProductSearch] = useState('')
  const [productCategory, setProductCategory] = useState<string>('all')
  const [selectedScannedProductId, setSelectedScannedProductId] = useState<number | null>(null)
  const [sharedProducts, setSharedProducts] = useState<any[]>([])
  const [productsLoaded, setProductsLoaded] = useState(false)
  const productScrollRef = useRef<HTMLDivElement | null>(null)
  

  // Scanner input when the pistol works as keyboard or paste device.
  useEffect(() => {
    let buf = ''
    let lastTime = 0
    let clearTimer: any = null
    const onKeyDown = (e: KeyboardEvent) => {
      try {
        if (e.key === 'Enter') {
          if (buf.length > 0) {
            console.log('scan payload (enter):', buf)
            processScannedPayload(buf)
            buf = ''
            lastTime = 0
          }
          return
        }
        if (e.key && e.key.length === 1) {
          const now = Date.now()
          const delta = lastTime ? now - lastTime : 0
          lastTime = now
          if (delta > 120 && buf.length > 0) buf = e.key
          else buf += e.key
          if (clearTimer) clearTimeout(clearTimer)
          clearTimer = setTimeout(() => { buf = ''; lastTime = 0 }, 800)
        }
      } catch (err) { /* ignore */ }
    }
    const onPaste = (ev: ClipboardEvent) => {
      try {
        const txt = (ev.clipboardData && ev.clipboardData.getData('text')) || ''
        if (txt) {
          console.log('scan payload (paste):', txt)
          processScannedPayload(txt)
        }
      } catch (err) { /* ignore */ }
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('paste', onPaste as any)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('paste', onPaste as any)
      if (clearTimer) clearTimeout(clearTimer)
    }
  }, [sharedProducts])
  
  const [showRamenModal, setShowRamenModal] = useState(false)
  const [ramenProduct, setRamenProduct] = useState<{ id: number; nombre: string; precio: number; image_url?: string } | null>(null)
  const [ramenSpicy, setRamenSpicy] = useState<boolean>(false)
  const [showComboModal, setShowComboModal] = useState(false)
  const [comboProduct, setComboProduct] = useState<{ id: number; nombre: string; precio: number; image_url?: string } | null>(null)
  const [comboChangeRice, setComboChangeRice] = useState<boolean>(false)

  const [showPaymentModal, setShowPaymentModal] = useState(false)
  const [fallbackShowPaymentModal, setFallbackShowPaymentModal] = useState(false)
  const [pendingTableId, setPendingTableId] = useState<number | null>(null)
  const [previewOrderForCheckout, setPreviewOrderForCheckout] = useState<any | null>(null)
  const [processingCheckout, setProcessingCheckout] = useState(false)
  const [paymentMethod, setPaymentMethod] = useState<'efectivo' | 'terminal' | 'mixto'>('efectivo')
  const [customerName, setCustomerName] = useState('')
  const [cashAmount, setCashAmount] = useState<string>('')
  const [cardAmount, setCardAmount] = useState<string>('')
  const [courtesyPercent, setCourtesyPercent] = useState<number>(0)
  const [showDeliveryFeeModal, setShowDeliveryFeeModal] = useState(false)
  const [deliveryFee, setDeliveryFee] = useState<number>(0)
  const [deliveryRangeLabel, setDeliveryRangeLabel] = useState<string>('')
  const [paymentError, setPaymentError] = useState('')
  const [combinedAvailability, setCombinedAvailability] = useState<{ sufficient: boolean | null; insufficient?: any[] }>({ sufficient: null })
  const [checkingCombined, setCheckingCombined] = useState(false)
  const [showMissingModal, setShowMissingModal] = useState(false)
  const [isDelivery, setIsDelivery] = useState(false)
  const [ordersChangedAt, setOrdersChangedAt] = useState<number>(Date.now())
  const [activeOrderId, setActiveOrderId] = useState<number | null>(null)
  const [allSales, setAllSales] = useState<any[]>([])
  const [salesLoaded, setSalesLoaded] = useState(false)
  const [lowInventory, setLowInventory] = useState(false)
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const [notifications, setNotifications] = useState<Array<{ id: string; title: string; body?: string; read?: boolean }>>([])
  const salesRefreshTimeoutRef = useRef<number | null>(null)
  const productsRefreshTimeoutRef = useRef<number | null>(null)

  function sanitizeScannerText(raw: string) {
    return String(raw || '')
      .trim()
      .replace(/[\x00-\x1F\x7F-\x9F]/g, '')
      .replace(/\u00A0/g, ' ')
      .replace(/[\[\]«»<>|\\/]/g, ' ')
      .replace(/Ñ/g, ' ')
      .replace(/[^\p{L}\p{N}\s{}",.:-]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  }

  function parseStructuredScannerPayload(raw: string) {
    const txt = String(raw || '').trim()
    if (!txt) return null

    try {
      return JSON.parse(txt)
    } catch (e) { /* ignore */ }

    const normalized = txt
      .replace(/\[\*/g, '')
      .replace(/\*/g, '')
      .replace(/\[/g, ' ')
      .replace(/Ñ/g, ':')
      .replace(/,/g, ';')
      .replace(/\s+/g, ' ')
      .trim()

    const out: any = {}
    for (const part of normalized.split(';')) {
      const piece = String(part || '').trim()
      if (!piece) continue
      const colonIndex = piece.indexOf(':')
      const equalIndex = piece.indexOf('=')
      const separatorIndex = colonIndex >= 0 ? colonIndex : equalIndex
      if (separatorIndex < 0) continue
      const key = piece.slice(0, separatorIndex).trim().toLowerCase()
      const value = piece.slice(separatorIndex + 1).trim()
      if (!key || !value) continue
      out[key] = value
    }

    if (Object.keys(out).length === 0) return null
    return out
  }

  function processScannedPayload(raw: string) {
    const txt = String(raw || '').trim()
    if (!txt) return
    const sanitized = sanitizeScannerText(txt)
    const parsed = parseStructuredScannerPayload(txt) || parseStructuredScannerPayload(sanitized)

    let found: any = null
    if (parsed && (parsed.tipo === 'producto' || parsed.type === 'producto' || parsed.producto) && (parsed.id || parsed.product_id)) {
      const id = parsed.id || parsed.product_id
      found = sharedProducts.find((p: any) => Number(p.id) === Number(id))
    }
    if (!found && parsed && (parsed.nombre || parsed.name)) {
      const parsedName = normalizeProductName(String(parsed.nombre || parsed.name || ''))
      found = sharedProducts.find((p: any) => normalizeProductName(String(p.nombre || p.name || '')) === parsedName)
    }
    if (!found) {
      const idMatch = sanitized.match(/(?:id|product_id|producto\D*)(\d{1,8})/i) || txt.match(/(?:id|product_id|producto\D*)(\d{1,8})/i)
      if (idMatch && idMatch[1]) {
        const id = Number(idMatch[1])
        if (Number.isFinite(id)) found = sharedProducts.find((p: any) => Number(p.id) === id)
      }
    }
    if (!found && /^\d+$/.test(sanitized)) {
      found = sharedProducts.find((p: any) => Number(p.id) === Number(sanitized))
    }
    if (!found) {
      const norm = normalizeProductName(sanitized || txt)
      const tokens = norm.split(/\s+/).filter(Boolean)
      if (tokens.length > 0) {
        found = sharedProducts.find((p: any) => {
          const name = normalizeProductName(String(p.nombre || p.name || ''))
          return tokens.every(tok => name.includes(tok))
        })
      }
    }
    if (!found) {
      const norm = normalizeProductName(sanitized || txt)
      found = sharedProducts.find((p: any) => normalizeProductName(String(p.nombre || p.name || '')).includes(norm))
    }
    if (found) {
      const scannedCategory = String((found as any).categoria || (found as any).category || (found as any).subcategory || '').trim()
      if (scannedCategory) setProductCategory(scannedCategory)
      setSelectedScannedProductId(Number(found.id))
      try { setTab('Punto de Venta') } catch (e) {}
      try { handleAddProduct(found) } catch (e) {}
      window.setTimeout(() => setSelectedScannedProductId((current) => current === Number(found.id) ? null : current), 3500)
      return
    }
    // not found: no UI notification required
  }

  // helpers removed: use setShowPaymentModal / setPendingTableId directly

  const today = new Date()
  const dateLabel = 'Hoy, ' + new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long' }).format(today)
  // Candidate logo paths (try relative first, then absolute)
  const logoCandidates = ['brand/Logo.2.png', 'brand/logo.png', 'brand/logo.svg', '/brand/Logo.2.png', '/brand/logo.png', '/brand/logo.svg']
  const [topLogoSrc, setTopLogoSrc] = useState(logoCandidates[0])
  const [sideLogoSrc, setSideLogoSrc] = useState(logoCandidates[0])
  const [topLogoVisible, setTopLogoVisible] = useState(true)
  const [sideLogoVisible, setSideLogoVisible] = useState(true)

  useEffect(() => {
    // Try several possible brand logo filenames (case / variant tolerant)
    // Prefer the supplied Logo.2.png, but fall back to common names if missing.
    try {
      ;(async () => {
        for (const p of logoCandidates) {
          try {
            const res = await fetch(p, { method: 'HEAD' })
            if (res && res.ok) {
              setTopLogoSrc(p)
              setSideLogoSrc(p)
              return
            }
          } catch (e) {
            // ignore and try next
          }
        }
      })()
    } catch (e) {}
    if (showExportAuth && !showImportExportPanel) {
      // focus username when modal opens
      setTimeout(() => exportUserRef.current && exportUserRef.current.focus(), 50)
    }
    // focus customer name when payment modal opens
    if (showPaymentModal) {
      setTimeout(() => {
        try {
          const el = customerNameRef.current
          if (el) { el.focus(); el.select() }
        } catch (e) {}
      }, 60)
    }
  }, [showExportAuth, showImportExportPanel, showPaymentModal])

  async function refreshSharedSales() {
    try {
      const rows = await (window as any).api.getAllSales()
      setAllSales(Array.isArray(rows) ? rows : [])
    } catch (e) {
      console.error('shared sales refresh error', e)
      setAllSales([])
    } finally {
      setSalesLoaded(true)
    }
  }

  async function refreshSharedProducts() {
    try {
      const rows = await (window as any).api.getProducts()
      if ((window as any).api && typeof (window as any).api.invoke === 'function') {
        const prods = await Promise.all((rows || []).map(async (prod: any) => {
          try {
            const img = await (window as any).api.invoke('getProductImagePath', prod.id)
            return { ...prod, imagePath: img || null }
          } catch (e) {
            return { ...prod, imagePath: null }
          }
        }))
        setSharedProducts(prods)
      } else {
        setSharedProducts(Array.isArray(rows) ? rows : [])
      }
    } catch (e) {
      console.error('shared products refresh error', e)
      setSharedProducts([])
    } finally {
      setProductsLoaded(true)
    }
  }

  function scheduleSharedSalesRefresh() {
    try {
      if (salesRefreshTimeoutRef.current) window.clearTimeout(salesRefreshTimeoutRef.current)
      salesRefreshTimeoutRef.current = window.setTimeout(() => {
        salesRefreshTimeoutRef.current = null
        refreshSharedSales()
      }, 150)
    } catch (e) {
      refreshSharedSales()
    }
  }

  function scheduleSharedProductsRefresh() {
    try {
      if (productsRefreshTimeoutRef.current) window.clearTimeout(productsRefreshTimeoutRef.current)
      productsRefreshTimeoutRef.current = window.setTimeout(() => {
        productsRefreshTimeoutRef.current = null
        refreshSharedProducts()
      }, 150)
    } catch (e) {
      refreshSharedProducts()
    }
  }

  useEffect(() => {
    refreshSharedProducts()
    refreshSharedSales()
    let unsubProducts: (() => void) | undefined
    if ((window as any).api && typeof (window as any).api.onProductsUpdated === 'function') {
      unsubProducts = (window as any).api.onProductsUpdated(() => scheduleSharedProductsRefresh())
    }
    if ((window as any).api && typeof (window as any).api.onSalesUpdated === 'function') {
      const unsub = (window as any).api.onSalesUpdated(() => scheduleSharedSalesRefresh())
      return () => {
        try { if (salesRefreshTimeoutRef.current) window.clearTimeout(salesRefreshTimeoutRef.current) } catch (e) {}
        try { if (productsRefreshTimeoutRef.current) window.clearTimeout(productsRefreshTimeoutRef.current) } catch (e) {}
        try { unsubProducts && unsubProducts() } catch (e) {}
        try { unsub && unsub() } catch (e) {}
      }
    }
    return () => {
      try { if (salesRefreshTimeoutRef.current) window.clearTimeout(salesRefreshTimeoutRef.current) } catch (e) {}
      try { if (productsRefreshTimeoutRef.current) window.clearTimeout(productsRefreshTimeoutRef.current) } catch (e) {}
      try { unsubProducts && unsubProducts() } catch (e) {}
    }
  }, [])

  // Scanner data handler: try to match scanned payload to a product and add it to the current order
  useEffect(() => {
    if (!(window as any).api || typeof (window as any).api.onScannerData !== 'function') return
    const unsub = (window as any).api.onScannerData((raw: string) => {
      try {
        processScannedPayload(raw)
      } catch (e) {
        console.error('scanner handler error', e)
      }
    })
    return () => { try { unsub && unsub() } catch (e) {} }
  }, [sharedProducts])

  async function handleImportProductsFile() {
    const el = document.getElementById('products-file') as HTMLInputElement
    if (!el || !el.files || !el.files[0]) { alert('Seleccione un archivo'); return }
    const f = el.files[0]
    const txt = await f.text()
    const res = await (window as any).api.importProducts(txt)
    if (res && res.success) alert('Import products: creado ' + (res.created||0) + ' actualizado ' + (res.updated||0))
    else alert('Error import products: ' + (res && res.error))
  }

  async function handleImportSalesFile() {
    const el = document.getElementById('sales-file') as HTMLInputElement
    if (!el || !el.files || !el.files[0]) { alert('Seleccione un archivo'); return }
    const f = el.files[0]
    const txt = await f.text()
    const res = await (window as any).api.importSales(txt)
    if (res && res.success) alert('Import sales: insertadas ' + (res.inserted||0) + ' omitidas ' + (res.skipped||0))
    else alert('Error import sales: ' + (res && res.error))
  }

  function renderExportModal() {
    return (
      <div className="modal-backdrop">
        <div className={`modal ${paymentMethod === 'mixto' ? 'modal-large' : ''}`}>
          <div className="modal-header"><strong>Autenticación export CSV</strong><button className="close-btn" onClick={() => { setShowExportAuth(false); setShowImportExportPanel(false); setExportUser(''); setExportPass('') }}>✕</button></div>
          <div className="modal-body">
            {!showImportExportPanel ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <input ref={exportUserRef} className="search-input" placeholder="Usuario" defaultValue={exportUser} onFocus={() => setExportAuthError('')} />
                <input ref={exportPassRef} className="search-input" placeholder="Contraseña" type="password" defaultValue={exportPass} onFocus={() => setExportAuthError('')} />
                {exportAuthError ? <div style={{ color: '#c0392b', marginTop: 6 }}>{exportAuthError}</div> : null}
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 10 }}>
                  <button className="btn ghost" onClick={() => { setShowExportAuth(false); setShowImportExportPanel(false); setExportUser(''); setExportPass('') }}>Cancelar</button>
                  <button className="btn primary" onClick={() => handleExportAuthSubmit()} disabled={exporting}>{exporting ? 'Verificando...' : 'Acceder'}</button>
                </div>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ fontWeight: 600 }}>Seleccione una acción:</div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button className="btn" onClick={() => handleCreateCSVs()}>Crear CSVs</button>
                </div>
                <div style={{ fontSize: 13, color: '#666' }}>Crear CSVs escribirá los archivos exportados en la carpeta de la app.</div>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                  <button className="btn ghost" onClick={() => { setShowExportAuth(false); setShowImportExportPanel(false); setExportUser(''); setExportPass('') }}>Cerrar</button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    )
  }

  async function handleCreateCSVs() {
    try {
      setExporting(true)
      await (window as any).api.exportProducts()
      await (window as any).api.exportStaff()
      await (window as any).api.exportSales()
      alert('CSV generados en la carpeta de la app')
    } catch (e) {
      console.error('Export error', e)
      alert('Error generando CSV')
    } finally {
      setExporting(false)
    }
  }

  // runAllImports removed in POS-only build

  function handleAddProduct(p: { id: number; nombre: string; precio: number; image_url?: string }){
    const nameLower = normalizeProductName(p.nombre || '')

    // Ramen: ask if picante (+20)
    const ramenNames = ['ramen uchiha madara', 'ramen jiraiya sennin', 'ramen ichiraku delux', 'ramen kakashi sensei']
    const isRamenCategory = ((p as any).category || (p as any).categoria || '').toString().toLowerCase() === 'ramen'
    const isRamenByName = ramenNames.some(r => nameLower.includes(r))
    if (isRamenCategory || isRamenByName) {
      setRamenProduct(p)
      setRamenSpicy(false)
      setShowRamenModal(true)
      return
    }

    // Combos: ask about cambio arroz mixto (+30)
    const comboNames = ['combo personal', 'combo antojo', 'combo parejas']
    const isComboCategory = ((p as any).category || (p as any).categoria || '').toString().toLowerCase() === 'combos'
    const isComboByName = comboNames.some(c => nameLower.includes(c))
    if (isComboCategory || isComboByName) {
      setComboProduct(p)
      setComboChangeRice(false)
      setShowComboModal(true)
      return
    }

    // preserve scroll position of the products container when adding
    try {
      const el = productScrollRef.current
      const prevScroll = el ? el.scrollTop : 0
      setOrder(prev => {
        const key = String(p.id)
        const found = prev.find(i => i.key === key)
        const category = (p as any).category || (p as any).categoria || ''
        if(found) return prev.map(i => i.key === key ? { ...i, qty: i.qty + 1 } : i)
        return [{ product_id: p.id, name: p.nombre, price: p.precio, qty: 1, image_url: p.image_url, key, category }, ...prev]
      })
      requestAnimationFrame(() => { try { if (el) el.scrollTop = prevScroll } catch (e) {} })
    } catch (e) { setOrder(prev => { const key = String(p.id); const found = prev.find(i => i.key === key); const category = (p as any).category || (p as any).categoria || ''; if(found) return prev.map(i => i.key === key ? { ...i, qty: i.qty + 1 } : i); return [{ product_id: p.id, name: p.nombre, price: p.precio, qty: 1, image_url: p.image_url, key, category }, ...prev] }) }
  }

  

  function confirmAddWithRamen() {
    if (!ramenProduct) return
    const opt = { spicy: ramenSpicy }
    const extraPrice = ramenSpicy ? 20 : 0
    const key = `${ramenProduct.id}::${JSON.stringify(opt)}`
    try {
      const el = productScrollRef.current
      const prevScroll = el ? el.scrollTop : 0
      setOrder(prev => {
        const found = prev.find(i => i.key === key)
        if (found) return prev.map(i => i.key === key ? { ...i, qty: i.qty + 1 } : i)
        const nameWithOpts = `${ramenProduct.nombre}${opt.spicy ? ' (Picante)' : ''}`
        const category = (ramenProduct as any).category || (ramenProduct as any).categoria || ''
        return [{ product_id: ramenProduct.id, name: nameWithOpts, price: Number((ramenProduct.precio + extraPrice).toFixed(2)), qty: 1, image_url: ramenProduct.image_url, key, options: opt, category }, ...prev]
      })
      requestAnimationFrame(() => { try { if (el) el.scrollTop = prevScroll } catch (e) {} })
    } catch (e) {
      setOrder(prev => { const found = prev.find(i => i.key === key); if (found) return prev.map(i => i.key === key ? { ...i, qty: i.qty + 1 } : i); const nameWithOpts = `${ramenProduct.nombre}${opt.spicy ? ' (Picante)' : ''}`; const category = (ramenProduct as any).category || (ramenProduct as any).categoria || ''; return [{ product_id: ramenProduct.id, name: nameWithOpts, price: Number((ramenProduct.precio + extraPrice).toFixed(2)), qty: 1, image_url: ramenProduct.image_url, key, options: opt, category }, ...prev] })
    }
    setShowRamenModal(false)
    setRamenProduct(null)
  }

  function confirmAddWithCombo() {
    if (!comboProduct) return
    const opt = { changeRice: comboChangeRice }
    const extraPrice = comboChangeRice ? 30 : 0
    const key = `${comboProduct.id}::${JSON.stringify(opt)}`
    try {
      const el = productScrollRef.current
      const prevScroll = el ? el.scrollTop : 0
      setOrder(prev => {
        const found = prev.find(i => i.key === key)
        if (found) return prev.map(i => i.key === key ? { ...i, qty: i.qty + 1 } : i)
        const nameWithOpts = `${comboProduct.nombre}${opt.changeRice ? ' (Arroz mixto)' : ''}`
        const category = (comboProduct as any).category || (comboProduct as any).categoria || ''
        return [{ product_id: comboProduct.id, name: nameWithOpts, price: Number((comboProduct.precio + extraPrice).toFixed(2)), qty: 1, image_url: comboProduct.image_url, key, options: opt, category }, ...prev]
      })
      requestAnimationFrame(() => { try { if (el) el.scrollTop = prevScroll } catch (e) {} })
    } catch (e) {
      setOrder(prev => { const found = prev.find(i => i.key === key); if (found) return prev.map(i => i.key === key ? { ...i, qty: i.qty + 1 } : i); const nameWithOpts = `${comboProduct.nombre}${opt.changeRice ? ' (Arroz mixto)' : ''}`; const category = (comboProduct as any).category || (comboProduct as any).categoria || ''; return [{ product_id: comboProduct.id, name: nameWithOpts, price: Number((comboProduct.precio + extraPrice).toFixed(2)), qty: 1, image_url: comboProduct.image_url, key, options: opt, category }, ...prev] })
    }
    setShowComboModal(false)
    setComboProduct(null)
  }

  // Save current order as a pending "pedido" in localStorage
  async function handleSaveOrder(items: OrderItem[], isDeliveryFlag: boolean, tableId?: number | null, discountPercent = 0, deliveryCharge = 0, deliveryRange = '', meta?: PendingOrderMeta) {
    try {
      const pendingCustomerName = String(meta?.customerName || customerNameRef.current?.value || customerName || '').trim()
      const pendingPaymentMethod = (meta?.paymentMethod || paymentMethod || 'efectivo') as 'efectivo' | 'terminal' | 'mixto'
      const originalTotal = computeOrderTotal(items)
      const discountedSubtotal = Number((originalTotal * (1 - (discountPercent / 100))).toFixed(2))
      const total = Number((discountedSubtotal + deliveryCharge).toFixed(2))
      const payload = {
        items,
        total,
        original_total: originalTotal,
        discount_percent: discountPercent,
        delivery_fee: deliveryCharge,
        delivery_range: deliveryRange,
        customer_name: pendingCustomerName,
        payment_method: pendingPaymentMethod,
        is_delivery: isDeliveryFlag ? 1 : 0,
        table_id: tableId || null,
        status: 'pending'
      }
      const res = activeOrderId
        ? await (window as any).api.updateOrder(activeOrderId, { ...payload, cancelled_at: null, confirmed_at: null })
        : await (window as any).api.createOrder(payload)
      if (!res || !res.success) {
        alert('Error guardando pedido')
        return false
      }
      setOrder([])
      setCustomerName('')
      if (customerNameRef.current) customerNameRef.current.value = ''
      setPaymentMethod('efectivo')
      setCourtesyPercent(0)
      setDeliveryFee(0)
      setDeliveryRangeLabel('')
      setIsDelivery(false)
      setActiveOrderId(null)
      setOrdersChangedAt(Date.now())
      alert('Pedido guardado')
      return true
    } catch (e) {
      console.error('saveOrder error', e)
      alert('Error guardando pedido')
      return false
    }
  }

  function handleChangeQty(keyOrId: string | number, qty: number){
    setOrder(prev => {
      return prev.map(i => {
        if (typeof keyOrId === 'string' && i.key === keyOrId) return { ...i, qty: Math.max(0, qty) }
        if (typeof keyOrId === 'number' && i.product_id === keyOrId && !i.key) return { ...i, qty: Math.max(0, qty) }
        return i
      }).filter(i => i.qty > 0)
    })
  }

  function handleEditPendingOrder(pendingOrder: PendingOrderRow) {
    if (!pendingOrder || !Array.isArray(pendingOrder.items) || pendingOrder.items.length === 0) {
      alert('Este pedido no tiene productos para editar')
      return false
    }
    if (order.length > 0 && !confirm('La orden actual se reemplazará con este pedido. ¿Continuar?')) {
      return false
    }

    setOrder(
      pendingOrder.items.map(item => ({
        ...item,
        key: item.key || (item.options ? `${item.product_id}::${JSON.stringify(item.options)}` : undefined)
      }))
    )
    setIsDelivery(Boolean(pendingOrder.is_delivery))
    setPaymentMethod((pendingOrder.payment_method || 'efectivo') as 'efectivo' | 'terminal' | 'mixto')
    setCourtesyPercent(Number(pendingOrder.discount_percent || 0))
    setDeliveryFee(Number(pendingOrder.delivery_fee || 0))
    setDeliveryRangeLabel(String(pendingOrder.delivery_range || ''))
    setCustomerName(String(pendingOrder.customer_name || ''))
    setActiveOrderId(Number(pendingOrder.id || 0) || null)
    setSelectedTable(pendingOrder.table_id ? { id: pendingOrder.table_id, name: `Mesa ${pendingOrder.table_id}` } : null)
    setPendingTableId(pendingOrder.table_id ?? null)
    setTab('Punto de Venta')
    return true
  }

  async function handleCheckout(tableId?: number | null, delivery = false){
    const ticketRes = await (window as any).api.createTicket({
      customer_name: String(customerNameRef.current?.value || customerName || '').trim(),
      payment_method: String(paymentMethod || 'efectivo'),
      is_delivery: delivery ? 1 : 0,
      delivery_range: delivery ? String(deliveryRangeLabel || '') : '',
      courtesy_percent: Number(courtesyPercent || 0),
      delivery_fee: Number(deliveryFee || 0),
      items_count: order.reduce((acc, item) => acc + Number(item.qty || 0), 0),
      total: Number(finalOrderTotal || 0),
      products_snapshot: order.map(item => ({
        product_id: item.product_id,
        name: item.name,
        qty: item.qty,
        price: item.price,
        options: item.options || null
      }))
    })
    if (!ticketRes || !ticketRes.success || !ticketRes.ticket?.id) {
      alert('No se pudo crear la cuenta del ticket')
      return
    }
    const parentTicketId = Number(ticketRes.ticket.id)

    for (const item of order) {
      try {
        const res = await (window as any).api.sellProduct(item.product_id, item.qty, user?.staff_id ?? null, tableId ?? null, delivery ? 1 : 0, {
          order_id: activeOrderId,
          ticket_id: parentTicketId,
          courtesy_percent: Number(courtesyPercent || 0),
          delivery_range: delivery ? String(deliveryRangeLabel || '') : '',
          order_name: String(customerNameRef.current?.value || customerName || '').trim(),
          payment_method: String(paymentMethod || 'efectivo')
        })
        if (!res || !res.success) {
          alert('Error procesando venta')
          return
        }
        // If this item had custom options (extra price), update the sale total to include the extra
        try {
          if (item.options && res.saleId) {
            const newTotal = Number((item.price * item.qty).toFixed(2))
            await (window as any).api.adjustSaleTotal(res.saleId, newTotal)
          }
        } catch (e) {
          console.error('adjustSaleTotal failed', e)
        }
      } catch (e) {
        console.error('Error cobrando', e)
        alert('Error de comunicación al cobrar')
        return
      }
    }
    setOrder([])
    setCustomerName('')
    try { if (customerNameRef.current) customerNameRef.current.value = '' } catch (e) {}
    // inform user of success only if loop completed
    scheduleSharedSalesRefresh()
    alert('Cobrado — pedido procesado' + (delivery ? ' (A domicilio)' : ''))
  }

  // compute order total applying sushi 2x170 promo
  function computeOrderTotal(items: OrderItem[]) {
    // sushi-eligible names provided by user (case-insensitive, substring match)
    const eligibleSushis = [
      'cosmo ebi', 'cosmo chick', 'mexico nice', 'crab roll', 'steak roll', 'jessi roll', 'california', 'furikake ebi', 'vegan roll', 'mark roll', 'chipotle roll'
    ]
    const excluded = ['boneless roll', 'roca roll', 'itachi fire roll', 'sasuke amaterasu roll', 'naruto fire roll']
    // expand units
    const units: Array<{ price: number; name: string; category?: string | null }> = []
    for (const it of items) {
      for (let k = 0; k < it.qty; k++) units.push({ price: it.price, name: (it.name || '').toLowerCase() })
    }

    // collect sushi-eligible units (category contains 'sushi') and not excluded by name
    const eligibleIdx: number[] = []
    units.forEach((u, idx) => {
      const isExcluded = excluded.some(ex => u.name.includes(ex))
      const isEligible = eligibleSushis.some(s => u.name.includes(s))
      if (isEligible && !isExcluded) eligibleIdx.push(idx)
    })

    const pairs = Math.floor(eligibleIdx.length / 2)
    let total = 0
    const paired = new Set<number>()
    // mark first 2*pairs eligible indices as paired
    for (let i = 0; i < pairs * 2; i++) paired.add(eligibleIdx[i])
    // sum units: paired units contribute to pair total 170 per two
    // add paired groups
    total += pairs * 170
    // add remaining units (non-paired or non-eligible)
    for (let i = 0; i < units.length; i++) {
      if (paired.has(i)) continue
      total += units[i].price
    }
    return total
  }
  const orderTotal = computeOrderTotal(order)
  const discountedOrderTotal = Number((orderTotal * (1 - (courtesyPercent / 100))).toFixed(2))
  const finalOrderTotal = Number((discountedOrderTotal + deliveryFee).toFixed(2))

  useEffect(() => {
    if (!(showPaymentModal || fallbackShowPaymentModal)) return
    if (paymentMethod !== 'mixto') return
    setCashAmount(finalOrderTotal.toFixed(2))
    setCardAmount('0.00')
  }, [courtesyPercent, finalOrderTotal, paymentMethod, showPaymentModal, fallbackShowPaymentModal])

  function handleDeliveryToggle() {
    if (isDelivery) {
      setIsDelivery(false)
      setDeliveryFee(0)
      setDeliveryRangeLabel('')
      setShowDeliveryFeeModal(false)
      return
    }
    setIsDelivery(true)
    setShowDeliveryFeeModal(true)
  }

  function applyDeliveryOption(option: { label: string; price: number }) {
    setDeliveryFee(option.price)
    setDeliveryRangeLabel(option.label)
    setShowDeliveryFeeModal(false)
  }

  function requestCheckout(tableId?: number | null) {
    // initialize modal values
    setPendingTableId(tableId ?? null)
    if (!String(customerNameRef.current?.value || customerName || '').trim()) setPaymentMethod('efectivo')
    setCourtesyPercent(0)
    if (!isDelivery) {
      setDeliveryFee(0)
      setDeliveryRangeLabel('')
    }
    setCashAmount(finalOrderTotal.toFixed(2))
    setCardAmount('0.00')
    setPaymentError('')
    // use safe setter
    if (typeof setShowPaymentModal === 'function') setShowPaymentModal(true)
    else { console.error('setShowPaymentModal is not a function', setShowPaymentModal); setFallbackShowPaymentModal(true) }
    setCheckingCombined(false)
    setCombinedAvailability({ sufficient: true, insufficient: [] })
  }

  async function confirmPayment() {
    setPaymentError('')
    const total = finalOrderTotal
    const customerNameSnapshot = String(customerNameRef.current?.value || customerName || '').trim()
    const paymentMethodSnapshot = paymentMethod
    const deliveryRangeSnapshot = isDelivery ? String(deliveryRangeLabel || '') : ''
    const courtesyPercentSnapshot = Number(courtesyPercent || 0)
    const deliveryFeeSnapshot = Number(deliveryFee || 0)
    let cash = 0
    let card = 0
    if (paymentMethodSnapshot === 'efectivo') {
      cash = total
      card = 0
    } else if (paymentMethodSnapshot === 'terminal') {
      cash = 0
      card = total
    } else {
      cash = parseFloat(cashAmount || '0')
      card = parseFloat(cardAmount || '0')
    }
    if (isNaN(cash) || isNaN(card)) {
      setPaymentError('Importes inválidos')
      return
    }
    if (Math.abs((cash + card) - total) > 0.01) {
      setPaymentError('La suma de pagos debe ser igual al total')
      return
    }

    if (typeof setShowPaymentModal === 'function') setShowPaymentModal(false)
    else { console.error('setShowPaymentModal is not a function', setShowPaymentModal); setFallbackShowPaymentModal(false) }
    // Open preview modal before performing checkout (show ticket preview like in Pedidos)
    try {
      const preview = {
        id: Date.now(),
        items: order.slice(),
        total: finalOrderTotal,
        original_total: orderTotal,
        discount_percent: courtesyPercent,
        delivery_fee: deliveryFee,
        delivery_range: deliveryRangeLabel,
        customer_name: String(customerNameRef.current?.value || customerName || '').trim(),
        payment_method: paymentMethod,
        is_delivery: isDelivery ? 1 : 0
      }
      setPreviewOrderForCheckout(preview)
    } catch (e) {
      console.error('Error preparando preview de ticket', e)
      alert('Error preparando preview de ticket')
      return
    }
  }

  function renderPaymentModal() {
    if (!(showPaymentModal || fallbackShowPaymentModal)) return null
    return (
      <div className="modal-backdrop">
        <div className="modal">
          <div className="modal-header"><strong>Forma de pago</strong><button className="close-btn" onClick={() => { setShowPaymentModal(false); setPendingTableId(null); setCustomerName(''); setPaymentMethod('efectivo'); if (customerNameRef.current) customerNameRef.current.value = '' }}>✕</button></div>
          <div className="modal-body">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'nowrap' }}>
                <div style={{ display: 'flex', gap: 8 }} role="radiogroup" aria-label="Forma de pago">
                  <button type="button" onClick={() => setPaymentMethod('efectivo')} aria-pressed={paymentMethod === 'efectivo'} style={{ padding: '6px 10px', borderRadius: 8, border: paymentMethod === 'efectivo' ? '2px solid var(--primary)' : '1px solid var(--card-border)', background: paymentMethod === 'efectivo' ? 'rgba(255,200,150,0.1)' : 'transparent' }}>Efectivo</button>
                  <button type="button" onClick={() => setPaymentMethod('terminal')} aria-pressed={paymentMethod === 'terminal'} style={{ padding: '6px 10px', borderRadius: 8, border: paymentMethod === 'terminal' ? '2px solid var(--primary)' : '1px solid var(--card-border)', background: paymentMethod === 'terminal' ? 'rgba(255,200,150,0.1)' : 'transparent' }}>Terminal</button>
                  <button type="button" onClick={() => setPaymentMethod('mixto')} aria-pressed={paymentMethod === 'mixto'} style={{ padding: '6px 10px', borderRadius: 8, border: paymentMethod === 'mixto' ? '2px solid var(--primary)' : '1px solid var(--card-border)', background: paymentMethod === 'mixto' ? 'rgba(255,200,150,0.1)' : 'transparent' }}>Mixto</button>
                </div>
                <input
                  ref={customerNameRef}
                  type="text"
                  className="search-input"
                  value={customerName}
                  onChange={(e) => {
                    const val = e.target.value
                    const selStart = e.target.selectionStart
                    const selEnd = e.target.selectionEnd
                    setCustomerName(val)
                    requestAnimationFrame(() => {
                      try {
                        const el = customerNameRef.current
                        if (el) {
                          const start = typeof selStart === 'number' ? selStart : val.length
                          const end = typeof selEnd === 'number' ? selEnd : start
                          el.setSelectionRange(start, end)
                          el.focus()
                        }
                      } catch (err) { /* ignore */ }
                    })
                  }}
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => e.stopPropagation()}
                  placeholder="Nombre del cliente"
                  aria-label="Nombre del cliente"
                  style={{
                    width: 229,
                    minWidth: 229,
                    maxWidth: 229,
                    background: '#f1f1f1',
                    color: '#555',
                    boxShadow: 'none'
                  }}
                />
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <label style={{ fontWeight: 700 }}>¿A domicilio?</label>
                  <button
                    aria-label="A domicilio"
                    onClick={() => handleDeliveryToggle()}
                    aria-pressed={isDelivery}
                    style={{
                      width: 56,
                      height: 30,
                      padding: 4,
                      borderRadius: 999,
                      border: '1px solid var(--card-border)',
                      background: isDelivery ? 'linear-gradient(90deg,var(--primary),#e77a3f)' : 'transparent',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      position: 'relative',
                      transition: 'background .18s ease, box-shadow .18s ease'
                    }}
                  >
                    <span style={{
                      width: 22,
                      height: 22,
                      borderRadius: 999,
                      background: '#ffffff',
                      boxShadow: '0 6px 16px rgba(16,24,32,0.12)',
                      display: 'block',
                      transform: isDelivery ? 'translateX(24px)' : 'translateX(0px)',
                      transition: 'transform 180ms ease'
                    }} />
                  </button>
                </div>
                <div style={{ fontSize: 13, color: '#666' }}>{isDelivery && deliveryFee > 0 ? `${deliveryRangeLabel} (+ $${deliveryFee})` : '(Marque si el pedido es para entrega a domicilio)'}</div>
              </div>
              <div style={{ maxHeight: 220, overflow: 'auto', border: '1px solid #eee', padding: 8, marginTop: 8 }}>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead><tr><th style={{ textAlign: 'left' }}>Producto</th><th style={{ textAlign: 'center' }}>Cant.</th><th style={{ textAlign: 'right' }}>Precio</th><th style={{ textAlign: 'right' }}>Subtotal</th></tr></thead>
                  <tbody>
                    {order.map(it => (
                      <tr key={it.product_id}>
                        <td style={{ padding: '6px 8px' }}>{it.name}</td>
                        <td style={{ padding: '6px 8px', textAlign: 'center' }}>{it.qty}</td>
                        <td style={{ padding: '6px 8px', textAlign: 'right' }}>${it.price.toFixed(2)}</td>
                        <td style={{ padding: '6px 8px', textAlign: 'right' }}>${(it.price * it.qty).toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr><td colSpan={3} style={{ textAlign: 'right', fontWeight: 700 }}>Subtotal</td><td style={{ textAlign: 'right', fontWeight: 700 }}>${orderTotal.toFixed(2)}</td></tr>
                    {courtesyPercent > 0 ? <tr><td colSpan={3} style={{ textAlign: 'right', fontWeight: 700, color: '#0f766e' }}>Cortesía ({courtesyPercent}%)</td><td style={{ textAlign: 'right', fontWeight: 700, color: '#0f766e' }}>- ${(orderTotal - discountedOrderTotal).toFixed(2)}</td></tr> : null}
                    {isDelivery && deliveryFee > 0 ? <tr><td colSpan={3} style={{ textAlign: 'right', fontWeight: 700, color: '#7c3aed' }}>Domicilio ({deliveryRangeLabel})</td><td style={{ textAlign: 'right', fontWeight: 700, color: '#7c3aed' }}>+ ${deliveryFee.toFixed(2)}</td></tr> : null}
                    <tr><td colSpan={3} style={{ textAlign: 'right', fontWeight: 700 }}>Total</td><td style={{ textAlign: 'right', fontWeight: 700 }}>${finalOrderTotal.toFixed(2)}</td></tr>
                  </tfoot>
                </table>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 12, border: '1px solid #eee', borderRadius: 10, background: '#faf8f6' }}>
                <div style={{ fontWeight: 700 }}>Cortesía</div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {[0, 10, 15, 20, 100].map(percent => (
                    <button
                      key={percent}
                      type="button"
                      onClick={() => setCourtesyPercent(percent)}
                      aria-pressed={courtesyPercent === percent}
                      style={{
                        padding: '6px 10px',
                        borderRadius: 8,
                        border: courtesyPercent === percent ? '2px solid var(--primary)' : '1px solid var(--card-border)',
                        background: courtesyPercent === percent ? 'rgba(255,200,150,0.1)' : 'transparent'
                      }}
                    >
                      {percent === 0 ? 'Sin cortesía' : `${percent}%`}
                    </button>
                  ))}
                </div>
              </div>

              {paymentMethod === 'mixto' && (
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 12, color: '#555' }}>Efectivo</div>
                    <input type="text" inputMode="decimal" className="search-input" value={cashAmount} onChange={(e) => setCashAmount(e.target.value)} />
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 12, color: '#555' }}>Tarjeta/Terminal</div>
                    <input type="text" inputMode="decimal" className="search-input" value={cardAmount} onChange={(e) => setCardAmount(e.target.value)} />
                  </div>
                </div>
              )}

              {paymentError ? <div style={{ color: '#c0392b' }}>{paymentError}</div> : null}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button className="btn ghost" onClick={() => { setShowPaymentModal(false); setPendingTableId(null); setCustomerName(''); setPaymentMethod('efectivo'); if (customerNameRef.current) customerNameRef.current.value = '' }}>Cancelar</button>
                <button className="btn primary" onClick={() => confirmPayment()}>Confirmar</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    )
  }

  async function handlePreviewConfirm() {
    if (!previewOrderForCheckout) return
    try {
      setProcessingCheckout(true)
      await handleCheckout(pendingTableId ?? null, previewOrderForCheckout.is_delivery ? true : false)
      setPreviewOrderForCheckout(null)
    } catch (e) {
      console.error('Error en checkout desde preview', e)
      alert('Error procesando el cobro')
    } finally {
      setProcessingCheckout(false)
      setPendingTableId(null)
      setCustomerName('')
      try { if (customerNameRef.current) customerNameRef.current.value = '' } catch (e) {}
    }
  }

  function renderCheckoutPreview() {
    if (!previewOrderForCheckout) return null
    const po = previewOrderForCheckout
    const formatMoney = (v: number) => `$${Number(v || 0).toFixed(2)}`
    const getTicketNumber = (id: any) => String(id).padStart(6, '0')
    const formatTicketDate = (d?: string) => new Date().toLocaleString()
    return (
      <div className="modal-backdrop">
        <div className="modal">
          <div className="modal-header"><strong>Vista previa del ticket</strong><button className="close-btn" onClick={() => { if (!processingCheckout) setPreviewOrderForCheckout(null) }}>✕</button></div>
          <div className="modal-body">
            <div style={{ textAlign: 'center', marginBottom: 14 }}>
              <div style={{ fontSize: 24, fontWeight: 900, color: '#111' }}>Ticket</div>
              <div style={{ fontSize: 13, color: '#666', marginTop: 4 }}>Revisa antes de confirmar</div>
            </div>
            <div style={{ maxHeight: '60vh', overflow: 'auto' }}>
              <div style={{ borderTop: '1px dashed #111', margin: '12px 0 10px' }} />
              <div style={{ fontSize: 12, lineHeight: 1.55 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                  <span>FOLIO</span>
                  <span>{getTicketNumber(po.id)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                  <span>FECHA</span>
                  <span>{formatTicketDate()}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                  <span>TIPO</span>
                  <span>{po.is_delivery ? 'DOMICILIO' : 'RECOGER'}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                  <span>CLIENTE</span>
                  <span style={{ textAlign: 'right', maxWidth: 170 }}>{String(po.customer_name || '').trim() || 'GENERAL'}</span>
                </div>
              </div>

              <div style={{ borderTop: '1px dashed #111', margin: '12px 0 8px' }} />
              <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 8, fontSize: 12, fontWeight: 700, marginBottom: 8 }}>
                <div>DESCRIPCION</div>
                <div>IMPORTE</div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 12 }}>
                {po.items.map((it: any, idx: number) => (
                  <div key={`${po.id}-${it.key || it.product_id}-${idx}`}>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 8, alignItems: 'start' }}>
                      <div style={{ paddingRight: 6 }}>{it.name}</div>
                      <div style={{ whiteSpace: 'nowrap' }}>{formatMoney(it.price * it.qty)}</div>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 2, color: '#374151' }}>
                      <span>{it.qty} x {formatMoney(it.price)}</span>
                      {it.options ? <span style={{ textAlign: 'right', maxWidth: 170 }}>{typeof it.options === 'object' ? (`${it.options.salsa || ''}${it.options.extra ? ' + extra' : ''}`.trim()) : String(it.options)}</span> : <span />}
                    </div>
                  </div>
                ))}
              </div>

              <div style={{ borderTop: '1px dashed #111', margin: '12px 0 10px' }} />
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>SUBTOTAL</span>
                  <span>{formatMoney(Number(po.original_total || po.total || 0))}</span>
                </div>
                {Number(po.discount_percent || 0) > 0 ? (
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>CORTESIA {Number(po.discount_percent)}%</span>
                    <span>-{formatMoney((Number(po.original_total || po.total || 0) * Number(po.discount_percent || 0)) / 100)}</span>
                  </div>
                ) : null}
                {Number(po.delivery_fee || 0) > 0 ? (
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>DOMICILIO</span>
                    <span>{formatMoney(Number(po.delivery_fee || 0))}</span>
                  </div>
                ) : null}
              </div>

              <div style={{ borderTop: '1px dashed #111', margin: '10px 0 8px' }} />
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                <div style={{ fontSize: 16, fontWeight: 900 }}>TOTAL</div>
                <div style={{ fontSize: 22, fontWeight: 900 }}>{formatMoney(Number(po.total || 0))}</div>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 16, flexWrap: 'wrap' }}>
              <button className="btn ghost" onClick={() => setPreviewOrderForCheckout(null)} disabled={processingCheckout}>Volver</button>
              <button className="btn" onClick={() => handlePreviewConfirm()} disabled={processingCheckout} style={{ background: '#F59A57', color: '#fff', borderColor: 'transparent' }}>{processingCheckout ? 'Procesando...' : 'Confirmar pedido'}</button>
            </div>
          </div>
        </div>
      </div>
    )
  }

  function renderDeliveryFeeModal() {
    if (!showDeliveryFeeModal) return null
    return (
      <div className="modal-backdrop">
        <div className="modal">
          <div className="modal-header"><strong>Seleccionar distancia</strong><button className="close-btn" onClick={() => { setShowDeliveryFeeModal(false); setIsDelivery(false); setDeliveryFee(0); setDeliveryRangeLabel('') }}>✕</button></div>
          <div className="modal-body">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontSize: 13, color: '#666' }}>Seleccione la distancia para agregar el costo de envío:</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {DELIVERY_OPTIONS.map(option => (
                  <button key={option.label} className="btn ghost" onClick={() => applyDeliveryOption(option)} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span>{option.label}</span>
                    <strong>$ {option.price}</strong>
                  </button>
                ))}
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button className="btn ghost" onClick={() => { setShowDeliveryFeeModal(false); setIsDelivery(false); setDeliveryFee(0); setDeliveryRangeLabel('') }}>Cancelar</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    )
  }

  function renderMissingModal() {
    if (!showMissingModal) return null
    const list = combinedAvailability.insufficient || []
    return (
      <div className="modal-backdrop">
        <div className="modal">
          <div className="modal-header"><strong>Ingredientes faltantes</strong><button className="close-btn" onClick={() => setShowMissingModal(false)}>✕</button></div>
          <div className="modal-body">
            {list.length === 0 ? (
              <div>No hay ingredientes faltantes.</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {list.map((it: any, idx: number) => (
                  <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: 8, borderRadius: 8, background: 'var(--surface)' }}>
                    <div>
                      <div style={{ fontWeight: 700 }}>{it.nombre || `Ingrediente #${it.ingredient_id}`}</div>
                      <div style={{ fontSize: 13, color: '#666' }}>{it.missing ? 'Ingrediente no encontrado' : `${it.stock_actual} ${it.unidad} en stock`}</div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <div style={{ fontWeight: 700 }}>Necesario</div>
                      <div style={{ fontSize: 13 }}>{Number(it.required).toFixed(2)}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12 }}>
              <button className="btn ghost" onClick={() => setShowMissingModal(false)}>Cerrar</button>
            </div>
          </div>
        </div>
      </div>
    )
  }

  function renderSauceModal() {
    return null
  }

  function renderRamenModal() {
    if (!showRamenModal || !ramenProduct) return null
    return (
      <div className="modal-backdrop">
        <div className="modal">
          <div className="modal-header"><strong>Personalizar Ramen</strong><button className="close-btn" onClick={() => { setShowRamenModal(false); setRamenProduct(null) }}>✕</button></div>
          <div className="modal-body">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ fontWeight: 700 }}>{ramenProduct.nombre}</div>
              <div style={{ fontSize: 13, color: '#666' }}>¿Desea hacerlo picante? (+ $20)</div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <input type="checkbox" checked={ramenSpicy} onChange={(e) => setRamenSpicy(e.target.checked)} /> Picante (+ $20)
              </label>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button className="btn ghost" onClick={() => { setShowRamenModal(false); setRamenProduct(null) }}>Cancelar</button>
                <button className="btn primary" onClick={() => confirmAddWithRamen()}>Agregar</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    )
  }

  function renderComboModal() {
    if (!showComboModal || !comboProduct) return null
    return (
      <div className="modal-backdrop">
        <div className="modal">
          <div className="modal-header"><strong>Personalizar Combo</strong><button className="close-btn" onClick={() => { setShowComboModal(false); setComboProduct(null) }}>✕</button></div>
          <div className="modal-body">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ fontWeight: 700 }}>{comboProduct.nombre}</div>
              <div style={{ fontSize: 13, color: '#666' }}>¿Desea cambiar a arroz mixto? (+ $30)</div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <input type="checkbox" checked={comboChangeRice} onChange={(e) => setComboChangeRice(e.target.checked)} /> Cambio a arroz mixto (+ $30)
              </label>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button className="btn ghost" onClick={() => { setShowComboModal(false); setComboProduct(null) }}>Cancelar</button>
                <button className="btn primary" onClick={() => confirmAddWithCombo()}>Agregar</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    )
  }

  async function handleExportAuthSubmit() {
    setExporting(true)
    try {
      // read current values from uncontrolled inputs
      const username = exportUserRef.current ? (exportUserRef.current.value || '') : (exportUser || '')
      const password = exportPassRef.current ? (exportPassRef.current.value || '') : (exportPass || '')

      let res
      try {
        // Try normal login first
        res = await (window as any).api.login(username, password)
      } catch (e: any) {
        console.error('login threw', e)
        setExportAuthError('Error de comunicación')
        // restore focus to username
        setTimeout(() => exportUserRef.current && exportUserRef.current.focus(), 0)
        return
      }

      // If login failed, allow the special local trigger credentials to bypass auth
      if (!res || !res.success) {
        if (username === 'suralogic1' && password === 'suralogic1') {
          // treat as authorised trigger (do not create a real user)
          res = { success: true, user: { username: 'suralogic1', role: 'export-trigger' } }
        }
      }

      if (!res || !res.success) {
        // show inline error instead of alert to avoid losing focus
        setExportAuthError('Credenciales inválidas')
        setTimeout(() => {
          try {
            if (exportUserRef.current) {
              exportUserRef.current.focus()
              const len = (exportUserRef.current.value || '').length
              try { exportUserRef.current.setSelectionRange(len, len) } catch (e) { }
            } else if (exportPassRef.current) {
              exportPassRef.current.focus()
            }
          } catch (e) { /* ignore focus errors */ }
        }, 0)
        return
      }

      // auth ok — show panel with actions
      setShowImportExportPanel(true)
      // keep modal open for action selection and clear inputs
      if (exportUserRef.current) exportUserRef.current.value = ''
      if (exportPassRef.current) exportPassRef.current.value = ''
    } finally {
      setExporting(false)
    }
  }

  if (!user) {
    return (
      <div className="app-container">
        <Login onSuccess={(u: any) => setUser(u)} />
      </div>
    )
  }

  return (
    <div>
    <ErrorBoundary>
      <div className="app-container">
        <div className="topbar">
          <div className="brand">
            {topLogoVisible ? (
              <div className="logo" aria-hidden>
                <img src={topLogoSrc} alt="Logo" className="topbar-logo-img" onError={() => {
                  // try next candidate before hiding
                  const idx = logoCandidates.indexOf(topLogoSrc)
                  if (idx >= 0 && idx < logoCandidates.length - 1) {
                    setTopLogoSrc(logoCandidates[idx + 1])
                  } else {
                    setTopLogoVisible(false)
                  }
                }} />
              </div>
            ) : null}
            {/* title removed per user request */}
          </div>

          <div className="meta" style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div className="date-pill">{dateLabel}</div>
            <div className="meta-controls" style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <button className="small-red-box" title="Exportar CSV (requiere credenciales)" aria-label="Exportar CSV" onClick={() => setShowExportAuth(true)} />
              <div style={{ position: 'relative' }}>
                <button className="white-pill notif-pill icon-btn" title="Notificaciones" aria-label="Notificaciones" onClick={() => setNotificationsOpen(o => !o)} style={{ position: 'relative' }}>
                  🔔
                  {notifications.length > 0 && (
                    <span style={{ position: 'absolute', top: -6, right: -6, minWidth: 18, height: 18, padding: '0 6px', borderRadius: 12, background: '#ff4d4f', color: '#fff', fontSize: 12, fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>{notifications.length}</span>
                  )}
                </button>
                {notificationsOpen && (
                  <div style={{ position: 'absolute', right: 0, marginTop: 8, width: 360, background: '#fff', border: '1px solid rgba(0,0,0,0.06)', borderRadius: 12, boxShadow: '0 10px 30px rgba(21,25,28,0.12)', zIndex: 60, overflow: 'hidden' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 14px', background: 'linear-gradient(90deg, #fff 0%, #fbfbfb 100%)' }}>
                      <div style={{ fontWeight: 800, fontSize: 16 }}>Notificaciones</div>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                        <button className="btn ghost small" onClick={() => setNotifications([])} title="Limpiar">Limpiar</button>
                        <button className="btn ghost small" onClick={() => setNotificationsOpen(false)} title="Cerrar">✕</button>
                      </div>
                    </div>
                    <div style={{ maxHeight: 320, overflow: 'auto', padding: 10 }}>
                      {notifications.length === 0 ? (
                        <div style={{ padding: 16, color: '#666', textAlign: 'center' }}>No hay notificaciones</div>
                      ) : notifications.map(n => (
                        <div key={n.id} style={{ padding: 12, marginBottom: 8, background: '#fff', borderRadius: 10, boxShadow: '0 4px 12px rgba(16,24,40,0.04)', display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                          <div style={{ width: 44, height: 44, borderRadius: 10, background: '#fff7f6', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#ff4d4f', fontWeight: 700, fontSize: 18, border: '1px solid rgba(255,77,79,0.12)' }}>!</div>
                          <div style={{ flex: 1 }}>
                            <div style={{ fontWeight: 700, color: '#111' }}>{n.title}</div>
                            {n.body && <div style={{ whiteSpace: 'pre-wrap', marginTop: 6, color: '#444', fontSize: 13 }}>{n.body}</div>}
                          </div>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                            <button className="btn ghost small" onClick={() => { setTab('Inventario'); setNotificationsOpen(false) }}>Ir</button>
                            <button className="btn ghost small" onClick={() => setNotifications(prev => prev.filter(x => x.id !== n.id))}>Descartar</button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="white-pill admin-pill" title="Cuenta">
                <div className="admin-text">admi</div>
                <div className="avatar">{user?.username ? String(user.username).charAt(0).toUpperCase() : 'A'}</div>
              </div>
            </div>
          </div>
        </div>

      <div className="main-with-sidebar">
        <aside className="sidebar tw-sidebar w-56 p-4 flex flex-col gap-6" style={{ background: 'var(--sidebar-bg)', color: 'var(--sidebar-text)' }}>
          <div className="brand-compact">
            {/* Sidebar brand: show only text title (remove image to avoid broken icon) */}
            <div className="sidebar-brand">
              <div className="sidebar-title">Flux Ops</div>
            </div>
          </div>

          <nav className="nav" aria-label="Principal">
            {TABS.map((t) => {
              if (t === 'Reportes') {
                return (
                  <div key={t} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div
                      className={`nav-item flex items-center gap-3 p-3 rounded-lg transition`}
                      aria-disabled="true"
                    >
                      <div className="nav-icon w-10 h-10 flex items-center justify-center rounded-md bg-transparent">📊</div>
                      <div className="label font-semibold" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>{t}</div>
                    </div>
                    {reportsOpen && (
                      <div style={{ display: 'grid', gap: 8, paddingLeft: 18, paddingRight: 6 }}>
                        <div role="button" tabIndex={0} onClick={() => setTab('Ventas')} style={{ padding: '8px 12px', borderRadius: 10, background: tab === 'Ventas' ? 'rgba(255,255,255,0.06)' : 'transparent', color: tab === 'Ventas' ? '#fff' : 'inherit', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 10 }}>
                          <span style={{ width: 20, textAlign: 'center' }}>📈</span>
                          <span>Ventas</span>
                        </div>
                        <div role="button" tabIndex={0} onClick={() => setTab('Reporte Inventario')} style={{ padding: '8px 12px', borderRadius: 10, background: tab === 'Reporte Inventario' ? 'rgba(255,255,255,0.06)' : 'transparent', color: tab === 'Reporte Inventario' ? '#fff' : 'inherit', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 10 }}>
                          <span style={{ width: 20, textAlign: 'center' }}>📋</span>
                          <span>Inventario</span>
                        </div>
                      </div>
                    )}
                  </div>
                )
              }
              return (
                <div
                  key={t}
                  role="button"
                  tabIndex={0}
                  onClick={() => setTab(t)}
                  className={`nav-item flex items-center gap-3 p-3 rounded-lg cursor-pointer transition ${t === tab ? 'active' : ''}`}
                >
                  <div className="nav-icon w-10 h-10 flex items-center justify-center rounded-md bg-transparent">{
                    t === 'Punto de Venta' ? '💳' : t === 'Proveedores' ? '🤝' : t === 'Inventario' ? '📦' : t === 'Corte' ? '📈' : '📊'
                  }</div>
                  <div className="label font-semibold" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    {t}
                    {t === 'Inventario' && lowInventory && (
                      <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 18, height: 18, borderRadius: 12, background: '#ff4d4f', color: '#fff', fontSize: 12, fontWeight: 700 }}>!</span>
                    )}
                  </div>
                </div>
              )
            })}
          </nav>
          <div className="sidebar-footer">
            <div className="sidebar-copy">© {new Date().getFullYear()} Flux Ops</div>
          </div>
          </aside>

        <main className="pos-main">
          <section className="pos-left panel">
          <div className="pos-area">
            {tab === 'Punto de Venta' && (
              <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
                <div style={{ marginBottom: 12, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                  <strong>Productos</strong>
                  <div>
                    <input
                      ref={productSearchRef}
                      className="product-search"
                      placeholder="Buscar producto"
                      value={productSearch}
                      onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                        const val = e.target.value
                        const selStart = e.target.selectionStart
                        const selEnd = e.target.selectionEnd
                        setProductSearch(val)
                        // restore selection/focus after state update to avoid losing caret
                        requestAnimationFrame(() => {
                          try {
                            const el = productSearchRef.current
                            if (el) {
                              const start = typeof selStart === 'number' ? selStart : val.length
                              const end = typeof selEnd === 'number' ? selEnd : start
                              el.setSelectionRange(start, end)
                              el.focus()
                            }
                          } catch (err) { /* ignore */ }
                        })
                      }}
                      style={{ width: 320 }}
                    />
                  </div>
                </div>

                <div ref={productScrollRef} style={{ flex: 1, overflow: 'auto' }}>
                  <Products items={sharedProducts} productsLoaded={productsLoaded} onAddProduct={handleAddProduct} search={productSearch} onSearchChange={setProductSearch} category={productCategory} onCategoryChange={setProductCategory} selectedProductId={selectedScannedProductId} />
                </div>
              </div>
            )}
          {tab === 'Proveedores' && <Tables selectable={true} onSelect={(t:any)=>setSelectedTable(t ?? null)} selectedId={selectedTable ? selectedTable.id : null} />}
          {tab === 'Inventario' && <Inventory />}
          {tab === 'Reporte Inventario' && <InventoryReport />}
          {tab === 'Corte' && <Corte allSales={allSales} salesLoaded={salesLoaded} ordersChangedAt={ordersChangedAt} />}
          {tab === 'Ventas' && <Reports allSales={allSales} salesLoaded={salesLoaded} products={sharedProducts} productsLoaded={productsLoaded} />}
          </div>
        </section>

        {tab !== 'Ventas' && tab !== 'Proveedores' && tab !== 'Corte' && tab !== 'Inventario' && tab !== 'Reporte Inventario' && (
          <aside className="pos-right panel">
            <OrderPanel items={order} computedTotal={orderTotal} onChangeQty={handleChangeQty} onCheckout={requestCheckout} onCancel={() => { setOrder([]); setSelectedTable(null); setActiveOrderId(null) }} user={user} selectedTable={selectedTable} onClearTable={() => setSelectedTable(null)} />
          </aside>
        )}
        </main>

        
        {showExportAuth && renderExportModal()}
        {showPaymentModal && renderPaymentModal()}
        {previewOrderForCheckout && renderCheckoutPreview()}
        {showDeliveryFeeModal && renderDeliveryFeeModal()}
        {showMissingModal && renderMissingModal()}
        
        {showRamenModal && renderRamenModal()}
        {showComboModal && renderComboModal()}
      </div>
      </div>
    </ErrorBoundary>
    </div>
  )
}
