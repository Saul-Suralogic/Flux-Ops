import { app, BrowserWindow, ipcMain, protocol, dialog } from 'electron'
import path from 'path'
import { pathToFileURL } from 'url'
import fs from 'fs'
import isDev from 'electron-is-dev'
import { initDatabase, dbApi, normalizeCreatedAt, readInventoryCsv } from './database_clean'
import { getRemoteProducts } from './firestore_sync'
import { ensureImagesDir, getImagePathForProduct } from './images'
import { initFirestoreSync, triggerImmediateSync, getRemoteSales, getRemoteOrders, getRemoteOrdersRaw, getRemoteIngredients } from './firestore_sync'

function sameDayValue(raw: any, targetIso: string) {
  if (!raw || !targetIso) return false
  const [targetYear, targetMonth, targetDay] = String(targetIso).split('-').map(Number)
  if (!targetYear || !targetMonth || !targetDay) return false
  try {
    if (typeof raw === 'object' && typeof raw.toDate === 'function') raw = raw.toDate().toISOString()
  } catch (e) { /* ignore */ }
  const normalized = (() => {
    try { return normalizeCreatedAt(raw) } catch (e) { return String(raw || '') }
  })()
  const dmy = String(normalized || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/)
  if (dmy) {
    return Number(dmy[1]) === targetDay && Number(dmy[2]) === targetMonth && Number(dmy[3]) === targetYear
  }
  const iso = String(raw || '').match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (iso) {
    return Number(iso[1]) === targetYear && Number(iso[2]) === targetMonth && Number(iso[3]) === targetDay
  }
  return false
}

function countCancelledOrdersForDay(rows: any[], targetIso: string) {
  return (rows || []).filter((order: any) => {
    if (!order || String(order.status || '') !== 'cancelled') return false
    return sameDayValue(order.cancelled_at || order.updated_at || order.created_at, targetIso)
  }).length
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js')
    }
  })

  if (isDev) {
    win.loadURL('http://localhost:5173')
    try {
      win.webContents.openDevTools()
    } catch (e) { /* ignore */ }
    win.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
      console.error('[main] renderer did-fail-load', { errorCode, errorDescription, validatedURL })
      try {
        const msg = `<h2>Renderer failed to load</h2><p>Error ${errorCode}: ${String(errorDescription)}</p><p>URL: ${String(validatedURL)}</p><p>Please ensure <strong>npm run dev</strong> started Vite on <code>http://localhost:5173</code>.</p>`
        win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(`<!doctype html><html><body style="font-family:system-ui,Inter,Arial;margin:24px;">${msg}</body></html>`))
      } catch (e) { /* ignore */ }
    })
    win.webContents.on('crashed', () => console.error('[main] renderer process crashed'))
    win.on('unresponsive', () => console.error('[main] window unresponsive'))
    // forward renderer console logs to main process for easier debugging
    try {
      win.webContents.on('console-message', (_event, level, message, line, sourceId) => {
        try { console.log(`[renderer console] level=${level} line=${line} source=${sourceId} msg=${String(message)}`) } catch (e) {}
      })
    } catch (e) { /* ignore */ }
  } else {
    // In packaged app `dist/main` is placed under resources/app/main
    // and renderer files are under resources/app/renderer — one level up.
    // Use a single ".." to reach the renderer folder from __dirname.
    const indexPath = path.join(__dirname, '../renderer/index.html')
    console.log('[main] loadFile indexPath=', indexPath)
    win.loadFile(indexPath)
  }

  // After renderer load, query basic DOM info to help diagnose blank UI
  try {
    win.webContents.once('did-finish-load', async () => {
      try {
        const title = await win.webContents.executeJavaScript('document.title')
        const hasRoot = await win.webContents.executeJavaScript('!!document.getElementById("root")')
        const htmlLen = await win.webContents.executeJavaScript('document.documentElement.innerHTML.length')
        console.log('[main] did-finish-load renderer', { title, hasRoot, htmlLen })
      } catch (e) {
        console.error('[main] did-finish-load exec error', e && (e as Error).message)
      }
    })
  } catch (e) { /* ignore */ }
}

app.whenReady().then(async () => {
  console.log('[main] process.env.NODE_ENV=', process.env.NODE_ENV, 'ELECTRON_IS_DEV=', process.env.ELECTRON_IS_DEV, 'npm_lifecycle_event=', process.env.npm_lifecycle_event)
  console.log('[main] electron-is-dev detected isDev=', isDev)
  const userData = app.getPath('userData')

  // simplified: keep product/staff/sales exports; inventory/recipes removed for POS-only build
  // ensure images folder exists under userData/product_images
  const imagesRoot = ensureImagesDir(userData)

  // register a custom protocol to serve local image files to the renderer
  try {
    protocol.registerFileProtocol('local-image', (request, callback) => {
      try {
        const encoded = request.url.replace('local-image://', '')
        const filePath = decodeURIComponent(encoded)
        callback({ path: filePath })
      } catch (err) {
        console.error('[main] local-image protocol error', err)
        callback({ error: -6 })
      }
    })
  } catch (e) {
    console.warn('[main] protocol.registerFileProtocol failed', e && (e as Error).message)
  }
  try {
    console.log('[main] initDatabase start, userData=', userData)
    await initDatabase(userData)
    console.log('[main] initDatabase OK')
    // initialize Firestore sync only when explicitly enabled via env var
    try {
      // Auto-enable sync for packaged installs if a bundled service account exists
      if (!isDev && !process.env.FIREBASE_SYNC_ON_START) {
        try {
          const saCandidates = [
            path.join(process.resourcesPath || process.cwd(), 'secrets', 'service-account.json'),
            path.join(process.cwd(), 'secrets', 'service-account.json')
          ]
          const found = saCandidates.find(p => fs.existsSync(p))
          if (found) {
            process.env.FIREBASE_SYNC_ON_START = '1'
            process.env.FIRESTORE_USE_REMOTE_PRODUCTS = process.env.FIRESTORE_USE_REMOTE_PRODUCTS || '1'
            process.env.FIRESTORE_USE_REMOTE_SALES = process.env.FIRESTORE_USE_REMOTE_SALES || '1'
            process.env.GOOGLE_APPLICATION_CREDENTIALS = process.env.GOOGLE_APPLICATION_CREDENTIALS || found
            console.log('[main] auto-enabled Firestore sync; service account found at', found)
          }
        } catch (e) { /* ignore */ }
      }

      const enabled = process.env.FIREBASE_SYNC_ON_START && (process.env.FIREBASE_SYNC_ON_START === '1' || String(process.env.FIREBASE_SYNC_ON_START).toLowerCase() === 'true')
      if (enabled) {
        initFirestoreSync()
      } else {
        console.log('[main] firestore sync not started (set FIREBASE_SYNC_ON_START=1 to enable)')
      }
    } catch (e) { console.error('[main] initFirestoreSync error', e && (e as Error).message) }
  } catch (err) {
    console.error('[main] initDatabase error', err && (err as Error).message, err)
  }

  // Automatic imports: if products.csv or sales.csv exist in userData or app folder, import into DB
  // NOTE: skip automatic imports while running in development (vite) to avoid unwanted DB changes
  if (!isDev) {
    try {
      const child = require('child_process')
      // Only import inventory and recipes automatically on start
      const targets = [
        {
          name: 'inventory',
          candidates: [path.join(userData, 'inventory.csv'), path.join(process.cwd(), 'inventory.csv'), path.join(process.resourcesPath || process.cwd(), 'inventory.csv')],
          scripts: [path.join(process.cwd(), 'scripts', 'import_inventory_csv.js'), path.join(__dirname, '..', '..', 'scripts', 'import_inventory_csv.js'), path.join(__dirname, '..', 'scripts', 'import_inventory_csv.js')]
        },
        {
          name: 'recipes',
          candidates: [path.join(userData, 'recipes.csv'), path.join(process.cwd(), 'recipes.csv'), path.join(process.resourcesPath || process.cwd(), 'recipes.csv')],
          scripts: [path.join(process.cwd(), 'scripts', 'import_recipes_csv.js'), path.join(__dirname, '..', '..', 'scripts', 'import_recipes_csv.js'), path.join(__dirname, '..', 'scripts', 'import_recipes_csv.js')]
        }
      ]

      for (const t of targets) {
        try {
          const csvPath = t.candidates.find(p => fs.existsSync(p))
          const scriptPath = t.scripts.find(p => fs.existsSync(p))
          if (csvPath && scriptPath) {
            console.log('[main] automatic import:', t.name, 'importing', csvPath, 'using', scriptPath)
            try {
              const proc = child.spawn('node', [scriptPath, csvPath], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
              if (proc.stdout) proc.stdout.on('data', (d: any) => console.log(`[import ${t.name}]`, String(d).trim()))
              if (proc.stderr) proc.stderr.on('data', (d: any) => console.error(`[import ${t.name}] ERR`, String(d).trim()))
              proc.on('close', (code: number) => console.log(`[main] import ${t.name} finished with code`, code))
              proc.on('error', (err: any) => console.error('[main] import spawn error', err && err.message))
              try { proc.unref && proc.unref() } catch (e) { /* ignore */ }
            } catch (err) { console.warn('[main] spawn failed for', t.name, err && (err as Error).message) }
          } else if (csvPath && !scriptPath) {
            console.warn('[main] found', t.name, 'CSV but import script not found; csv=', csvPath)
          }
        } catch (inner) { console.error('[main] automatic import error for target', t.name, inner && (inner as Error).message) }
      }
    } catch (e) {
      console.error('[main] automatic import error', e && (e as Error).message)
    }
  } else {
    console.log('[main] skipping automatic imports in dev mode')
  }

  // createWindow will be called after IPC handlers are registered

  ipcMain.handle('getProducts', async () => {
    const useRemote = (process.env.FIRESTORE_USE_REMOTE_PRODUCTS && (process.env.FIRESTORE_USE_REMOTE_PRODUCTS === '1' || String(process.env.FIRESTORE_USE_REMOTE_PRODUCTS).toLowerCase() === 'true')) || (process.env.FIRESTORE_READ_REALTIME && (process.env.FIRESTORE_READ_REALTIME === '1' || String(process.env.FIRESTORE_READ_REALTIME).toLowerCase() === 'true'))
    if (useRemote) {
      try {
        const rem = await getRemoteProducts()
        return (rem || []).map(({ image_url, ...rest }: any) => rest)
      } catch (e) {
        console.error('[main] getProducts remote error', e && (e as Error).message)
      }
    }
    const prods = dbApi.getProducts() || []
    return prods.map(({ image_url, ...rest }: any) => rest)
  })
  ipcMain.handle('getRecipes', () => {
    try {
      return dbApi.getRecipes() || []
    } catch (e) {
      console.error('[main] getRecipes error', e && (e as Error).message)
      return []
    }
  })
  ipcMain.handle('getInventory', async () => {
    try {
      const useRemote = (process.env.FIRESTORE_USE_REMOTE_INGREDIENTS && (process.env.FIRESTORE_USE_REMOTE_INGREDIENTS === '1' || String(process.env.FIRESTORE_USE_REMOTE_INGREDIENTS).toLowerCase() === 'true')) || (process.env.FIRESTORE_READ_REALTIME && (process.env.FIRESTORE_READ_REALTIME === '1' || String(process.env.FIRESTORE_READ_REALTIME).toLowerCase() === 'true'))
      if (useRemote) {
        try { const rem = await getRemoteIngredients(); /* rem upserts into local DB */ } catch (e) { console.error('[main] getInventory remote error', e && (e as Error).message) }
      }
      return dbApi.getInventory() || []
    } catch (e) {
      console.error('[main] getInventory error', e && (e as Error).message)
      return []
    }
  })
  ipcMain.handle('readInventoryCsv', async () => {
    try {
      return readInventoryCsv()
    } catch (e) {
      console.error('[main] readInventoryCsv error', e && (e as Error).message)
      return []
    }
  })
  ipcMain.handle('getProductImagePath', (_e, productId: number) => {
    const p = getImagePathForProduct(userData, productId)
    return p ? `local-image://${encodeURIComponent(p)}` : null
  })
  ipcMain.handle('sellProduct', async (_e, productId: number, qty = 1, staffId: number | null = null, tableId: number | null = null, isDelivery: boolean | number = false, metadata: any = null) => {
    const res = dbApi.sellProduct(productId, qty, staffId, tableId, isDelivery, metadata)
    if (res && res.success) {
      // sale succeeded; trigger immediate sync if configured
      // trigger an immediate Firestore sync attempt for this new sale
      try { triggerImmediateSync() } catch (e) { /* ignore */ }
      try {
        for (const w of BrowserWindow.getAllWindows()) {
          try { w.webContents.send('sales-updated', { type: 'local-sale', saleId: res.saleId || null }) } catch (e) { /* ignore */ }
        }
      } catch (e) { /* ignore */ }
    }
    return res
  })
  ipcMain.handle('createTicket', (_e, payload: any) => {
    try {
      const res = dbApi.createTicket(payload || {})
      try { triggerImmediateSync() } catch (e) { /* ignore */ }
      return { success: true, ticket: res }
    } catch (e) {
      return { success: false, error: (e && (e as Error).message) || 'unknown' }
    }
  })
  ipcMain.handle('updateTicket', (_e, ticketId: number, patch: any) => {
    try {
      const res = dbApi.updateTicket(ticketId, patch || {})
      try { triggerImmediateSync() } catch (e) { /* ignore */ }
      return res
    } catch (e) {
      return { success: false, error: (e && (e as Error).message) || 'unknown' }
    }
  })
  ipcMain.handle('adjustSaleTotal', (_e, saleId: number, newTotal: number) => {
    try {
      const res = dbApi.updateSaleTotal(saleId, newTotal)
      try { triggerImmediateSync() } catch (e) { /* ignore */ }
      if (res && res.success) {
        try {
          for (const w of BrowserWindow.getAllWindows()) {
            try { w.webContents.send('sales-updated', { type: 'sale-total-adjusted', saleId }) } catch (e) { /* ignore */ }
          }
        } catch (e) { /* ignore */ }
      }
      return res
    } catch (e) {
      console.error('[main] adjustSaleTotal error', e && (e as Error).message)
      return { success: false, error: (e && (e as Error).message) || 'unknown' }
    }
  })
  ipcMain.handle('updateSaleMetadata', (_e, saleId: number, patch: any) => {
    try {
      const res = dbApi.updateSaleMetadata(saleId, patch || {})
      try { triggerImmediateSync() } catch (e) { /* ignore */ }
      if (res && res.success) {
        try {
          for (const w of BrowserWindow.getAllWindows()) {
            try { w.webContents.send('sales-updated', { type: 'sale-metadata-updated', saleId }) } catch (e) { /* ignore */ }
          }
        } catch (e) { /* ignore */ }
      }
      return res
    } catch (e) {
      console.error('[main] updateSaleMetadata error', e && (e as Error).message)
      return { success: false, error: (e && (e as Error).message) || 'unknown' }
    }
  })
  // inventory/recipes handlers removed for POS-only build
  ipcMain.handle('checkCombinedOrderAvailability', (_e, items: Array<{ product_id: number; qty: number }>) => dbApi.checkCombinedOrderAvailability(items))
  ipcMain.handle('getUsers', () => dbApi.getUsers())
  ipcMain.handle('createUser', (_e, username: string, password: string, role = 'operator') => dbApi.createUser(username, password, role))
  ipcMain.handle('getOrders', async () => {
    const readOnlyOrders = process.env.FIRESTORE_ORDERS_READ_ONLY && (process.env.FIRESTORE_ORDERS_READ_ONLY === '1' || String(process.env.FIRESTORE_ORDERS_READ_ONLY).toLowerCase() === 'true')
    const useRemote = readOnlyOrders || (process.env.FIRESTORE_USE_REMOTE_SALES && (process.env.FIRESTORE_USE_REMOTE_SALES === '1' || String(process.env.FIRESTORE_USE_REMOTE_SALES).toLowerCase() === 'true')) || (process.env.FIRESTORE_READ_REALTIME && (process.env.FIRESTORE_READ_REALTIME === '1' || String(process.env.FIRESTORE_READ_REALTIME).toLowerCase() === 'true'))
    if (useRemote) {
      try {
        if (readOnlyOrders) {
          // fetch remote docs without upserting into local DB
          const rem = await getRemoteOrdersRaw()
          // map remote docs to shape renderer expects
          const out = (rem || []).map(({ id, data }: any) => {
            const d = { ...(data || {}) }
            // ensure numeric id when possible
            const idNum = Number(d.id || id)
            const parsedId = Number.isFinite(idNum) && idNum > 0 ? idNum : id
            // parse items_snapshot
            let items = []
            try { items = typeof d.items_snapshot === 'string' ? JSON.parse(d.items_snapshot) : (d.items || []) } catch (e) { items = [] }
            // convert Firestore Timestamp objects or plain {_seconds,_nanoseconds} into ISO strings
            for (const f of ['created_at','updated_at','confirmed_at','cancelled_at','synced_at']) {
              try {
                const v = d[f]
                if (!v) continue
                if (typeof v === 'object') {
                  if (typeof (v as any).toDate === 'function') d[f] = (v as any).toDate().toISOString()
                  else if (typeof (v as any)._seconds === 'number') {
                    const secs = Number((v as any)._seconds || 0)
                    const nanos = Number((v as any)._nanoseconds || 0)
                    d[f] = new Date(secs * 1000 + Math.round(nanos / 1e6)).toISOString()
                  }
                }
              } catch (e) { /* ignore */ }
            }
            return { id: parsedId, ...d, items }
          })
          return out
        } else {
          await getRemoteOrders()
        }
      } catch (e) {
        console.error('[main] getOrders remote error', e && (e as Error).message)
      }
    }
    return dbApi.getOrders()
  })
  ipcMain.handle('getCancelledOrdersCount', async (_e, targetIso: string) => {
    const useRemote = (process.env.FIRESTORE_USE_REMOTE_SALES && (process.env.FIRESTORE_USE_REMOTE_SALES === '1' || String(process.env.FIRESTORE_USE_REMOTE_SALES).toLowerCase() === 'true')) || (process.env.FIRESTORE_READ_REALTIME && (process.env.FIRESTORE_READ_REALTIME === '1' || String(process.env.FIRESTORE_READ_REALTIME).toLowerCase() === 'true'))
    if (useRemote) {
      try {
        const remoteOrders = await getRemoteOrders()
        return countCancelledOrdersForDay(remoteOrders || [], targetIso)
      } catch (e) {
        console.error('[main] getCancelledOrdersCount remote error', e && (e as Error).message)
      }
    }
    return countCancelledOrdersForDay(dbApi.getOrders() || [], targetIso)
  })
  ipcMain.handle('createOrder', (_e, payload: any) => {
    try {
      const order = dbApi.createOrder(payload || {})
      try { triggerImmediateSync() } catch (e) { /* ignore */ }
      return { success: true, order }
    } catch (e) {
      return { success: false, error: (e && (e as Error).message) || 'unknown' }
    }
  })
  ipcMain.handle('updateOrder', (_e, orderId: number, patch: any) => {
    try {
      const res = dbApi.updateOrder(orderId, patch || {})
      try { triggerImmediateSync() } catch (e) { /* ignore */ }
      return res
    } catch (e) {
      return { success: false, error: (e && (e as Error).message) || 'unknown' }
    }
  })
  ipcMain.handle('deleteOrder', (_e, orderId: number) => {
    try {
      const res = dbApi.deleteOrder(orderId)
      try { triggerImmediateSync() } catch (e) { /* ignore */ }
      return res
    } catch (e) {
      return { success: false, error: (e && (e as Error).message) || 'unknown' }
    }
  })
  ipcMain.handle('login', (_e, username: string, password: string) => {
    try {
      const u = dbApi.authenticateUser(username, password)
      if (!u) return { success: false }
      return { success: true, user: u }
    } catch (e) {
      return { success: false }
    }
  })
  ipcMain.handle('getReports', () => dbApi.getReports())
  ipcMain.handle('getStaff', () => dbApi.getStaff())
  ipcMain.handle('getAllSales', async () => {
    const useRemote = (process.env.FIRESTORE_USE_REMOTE_SALES && (process.env.FIRESTORE_USE_REMOTE_SALES === '1' || String(process.env.FIRESTORE_USE_REMOTE_SALES).toLowerCase() === 'true')) || (process.env.FIRESTORE_READ_REALTIME && (process.env.FIRESTORE_READ_REALTIME === '1' || String(process.env.FIRESTORE_READ_REALTIME).toLowerCase() === 'true'))
    if (useRemote) {
      try {
        const rem = await getRemoteSales()
        return rem || []
      } catch (e) {
        console.error('[main] getAllSales remote error', e && (e as Error).message)
      }
    }
    return dbApi.getAllSales()
  })
  // read sales.csv from userData (preferred) or repo and return parsed rows
  ipcMain.handle('readSalesCsv', () => {
    try {
      const userSales = path.join(userData, 'sales.csv')
      const repoSales = path.join(process.cwd(), 'sales.csv')
      const target = fs.existsSync(userSales) ? userSales : (fs.existsSync(repoSales) ? repoSales : null)
      if (!target) return []
      const txt = fs.readFileSync(target, 'utf8')
      const lines = txt.replace(/\r/g, '').split('\n').map(l => l.trim()).filter(l => l.length)
      if (lines.length < 2) return []
      const header = lines[0].split(',').map(h => h.trim().replace(/^"|"$/g, ''))
      const rows: any[] = []
      for (const row of lines.slice(1)) {
        const cols: string[] = []
        let cur = '', inQ = false
        for (let i = 0; i < row.length; i++) {
          const ch = row[i]
          if (ch === '"') { inQ = !inQ; continue }
          if (ch === ',' && !inQ) { cols.push(cur); cur = ''; continue }
          cur += ch
        }
        if (cur.length || row.endsWith(',')) cols.push(cur)
        const obj: any = {}
        for (let i = 0; i < header.length; i++) obj[header[i]] = (cols[i] || '').trim()
        const normalized: any = {
          id: obj.id ? Number(obj.id) : null,
          product_id: obj.product_id ? Number(obj.product_id) : (obj.productId ? Number(obj.productId) : null),
          product: obj.product || obj.product_nombre || obj.productName || '',
          staff_id: obj.staff_id ? Number(obj.staff_id) : (obj.staffId ? Number(obj.staffId) : null),
          staff: obj.staff || obj.staff_nombre || '',
          cantidad: obj.cantidad ? Number(obj.cantidad) : (obj.qty ? Number(obj.qty) : 0),
          total: obj.total ? Number(obj.total) : 0,
            is_delivery: (obj.is_delivery || obj.isDelivery || obj.delivery) ? (obj.is_delivery ? Number(obj.is_delivery) : (obj.isDelivery ? Number(obj.isDelivery) : (obj.delivery ? (obj.delivery==='1' || obj.delivery === 'true' ? 1 : 0) : 0))) : 0,
            created_at: obj.created_at || obj.createdAt || ''
        }
        rows.push(normalized)
      }
      return rows
    } catch (e) {
      console.error('[main] readSalesCsv error', e && (e as Error).message)
      return []
    }
  })
  ipcMain.handle('createProduct', async (_e, nombre: string, precio: number) => {
    const res = dbApi.createProduct(nombre, precio)
    try { triggerImmediateSync() } catch (e) { }
    try {
      for (const w of BrowserWindow.getAllWindows()) {
        try { w.webContents.send('products-updated', { type: 'local-create', id: res?.lastInsertRowid || null }) } catch (e) { /* ignore */ }
      }
    } catch (e) { /* ignore */ }
    return res
  })
  ipcMain.handle('updateProduct', async (_e, id: number, nombre: string, precio: number) => {
    const res = dbApi.updateProduct(id, nombre, precio)
    try { triggerImmediateSync() } catch (e) { }
    try {
      for (const w of BrowserWindow.getAllWindows()) {
        try { w.webContents.send('products-updated', { type: 'local-update', id }) } catch (e) { /* ignore */ }
      }
    } catch (e) { /* ignore */ }
    return res
  })
  ipcMain.handle('deleteProduct', async (_e, id: number) => {
    const res = dbApi.deleteProduct(id)
    try { triggerImmediateSync() } catch (e) { }
    try {
      for (const w of BrowserWindow.getAllWindows()) {
        try { w.webContents.send('products-updated', { type: 'local-delete', id }) } catch (e) { /* ignore */ }
      }
    } catch (e) { /* ignore */ }
    return res
  })
  ipcMain.handle('exportProducts', () => {
    try {
      const prods = dbApi.getProducts() || []
      const header = ['id','nombre','precio','image_url'].join(',')
      const escape = (v: any) => {
        if (v === null || v === undefined) return ''
        if (typeof v === 'number') return String(v)
        return '"' + String(v).replace(/"/g, '""') + '"'
      }
      const lines = prods.map((p: any) => [p.id, p.nombre, p.precio, p.image_url].map(escape).join(','))
      const csv = [header, ...lines].join('\r\n')
      const out = path.join(userData, 'products.csv')
      fs.writeFileSync(out, csv)
      try { fs.writeFileSync(path.join(process.cwd(), 'products.csv'), csv) } catch (e) { }
      return { success: true }
    } catch (e) {
      console.error('[main] exportProducts handler error', e && (e as Error).message)
      return { success: false, error: (e && (e as Error).message) || 'unknown' }
    }
  })
  ipcMain.handle('exportInventory', () => {
    try {
      const inv = dbApi.getInventory() || []
      const header = ['id','nombre','unidad','stock_actual','stock_minimo'].join(',')
      const escape = (v: any) => {
        if (v === null || v === undefined) return ''
        if (typeof v === 'number') return String(v)
        return '"' + String(v).replace(/"/g, '""') + '"'
      }
      const lines = inv.map((r: any) => [r.id, r.nombre, r.unidad, r.stock_actual, r.stock_minimo].map(escape).join(','))
      const csv = [header, ...lines].join('\r\n')
      const out = path.join(userData, 'inventory.csv')
      fs.writeFileSync(out, csv)
      try { fs.writeFileSync(path.join(process.cwd(), 'inventory.csv'), csv) } catch (e) { }
      return { success: true }
    } catch (e) {
      console.error('[main] exportInventory error', e && (e as Error).message)
      return { success: false }
    }
  })

  ipcMain.handle('exportRecipes', () => {
    try {
      const recs = dbApi.getRecipes() || []
      const header = ['id','product_id','ingredient_id','cantidad_usada'].join(',')
      const escape = (v: any) => {
        if (v === null || v === undefined) return ''
        if (typeof v === 'number') return String(v)
        return '"' + String(v).replace(/"/g, '""') + '"'
      }
      const lines = recs.map((r: any) => [r.id, r.product_id, r.ingredient_id, r.cantidad_usada].map(escape).join(','))
      const csv = [header, ...lines].join('\r\n')
      const out = path.join(userData, 'recipes.csv')
      fs.writeFileSync(out, csv)
      try { fs.writeFileSync(path.join(process.cwd(), 'recipes.csv'), csv) } catch (e) { }
      return { success: true }
    } catch (e) {
      console.error('[main] exportRecipes error', e && (e as Error).message)
      return { success: false, error: (e && (e as Error).message) || 'unknown' }
    }
  })

  ipcMain.handle('saveReportPdf', async (_e, html: string, filenameHint?: string) => {
    try {
      // create a hidden window to render the provided HTML
      const win = new BrowserWindow({ show: false, webPreferences: { offscreen: false } })
      await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(String(html)))
      // wait until content finished loading
      await new Promise<void>((resolve) => {
        win.webContents.once('did-finish-load', () => resolve())
        setTimeout(() => resolve(), 500)
      })
      const pdf = await win.webContents.printToPDF({ printBackground: true })
      const defaultName = filenameHint || `reporte-${new Date().toISOString().slice(0,10)}.pdf`
      const { canceled, filePath } = await dialog.showSaveDialog({ defaultPath: path.join(userData, defaultName), filters: [{ name: 'PDF', extensions: ['pdf'] }] })
      if (canceled || !filePath) { try { win.close() } catch {} ; return { success: false, canceled: true } }
      fs.writeFileSync(filePath, pdf)
      try { win.close() } catch {}
      return { success: true, filePath }
    } catch (err) {
      console.error('[main] saveReportPdf error', err && (err as Error).message)
      return { success: false, error: (err && (err as Error).message) || 'unknown' }
    }
  })
  ipcMain.handle('printReport', async (_e, html: string) => {
    let win: BrowserWindow | null = null
    try {
      // create a temporary visible window to render the report and open print dialog
      win = new BrowserWindow({ show: true, width: 900, height: 800, webPreferences: { offscreen: false } })
      await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(String(html)))
      // wait until loaded
      await new Promise<void>((resolve) => {
        win!.webContents.once('did-finish-load', () => {
          try { win!.show() } catch (e) {}
          resolve()
        })
        setTimeout(() => resolve(), 500)
      })
      const printed = await new Promise<boolean>((resolve) => {
        try {
          win!.webContents.print({ printBackground: true }, (success, failureReason) => {
            if (!success) console.error('[main] printReport failed:', failureReason)
            resolve(success)
          })
        } catch (err) { console.error('[main] printReport exception', err); resolve(false) }
      })
      try { win.close() } catch (e) {}
      return { success: printed }
    } catch (err) {
      console.error('[main] printReport error', err && (err as Error).message)
      try { if (win) win.close() } catch (e) {}
      return { success: false, error: (err && (err as Error).message) || 'unknown' }
    }
  })

  ipcMain.handle('createRecipe', (_e, product_id: number, ingredient_id: number, cantidad_usada: number) => {
    try {
      return dbApi.createRecipe(product_id, ingredient_id, cantidad_usada)
    } catch (e) {
      console.error('[main] createRecipe error', e && (e as Error).message)
      return { error: (e && (e as Error).message) || 'unknown' }
    }
  })

  ipcMain.handle('deleteRecipe', (_e, id: number) => {
    try {
      dbApi.deleteRecipe(id)
      return { success: true }
    } catch (e) {
      console.error('[main] deleteRecipe error', e && (e as Error).message)
      return { success: false, error: (e && (e as Error).message) || 'unknown' }
    }
  })

  ipcMain.handle('importRecipes', async (_e, csvText: string) => {
    try {
      if (!csvText || typeof csvText !== 'string') return { success: false, error: 'no csv' }
      const lines = csvText.replace(/\r/g, '').split('\n').map((l: string) => l.trim()).filter((l: string) => l.length)
      if (lines.length < 2) return { success: false, error: 'no rows' }
      const header = lines[0].split(',').map((h: string) => h.trim().replace(/^"|"$/g, ''))
      let created = 0, updated = 0
      const existing = dbApi.getRecipes() || []
      for (const row of lines.slice(1)) {
        const cols: string[] = []
        let cur = '', inQ = false
        for (let i = 0; i < row.length; i++) {
          const ch = row[i]
          if (ch === '"') { inQ = !inQ; continue }
          if (ch === ',' && !inQ) { cols.push(cur); cur = ''; continue }
          cur += ch
        }
        if (cur.length || row.endsWith(',')) cols.push(cur)
        const obj: any = {}
        for (let i = 0; i < header.length; i++) obj[header[i]] = (cols[i] || '').trim()
        const id = obj.id ? Number(obj.id) : null
        const product_id = obj.product_id ? Number(obj.product_id) : null
        const ingredient_id = obj.ingredient_id ? Number(obj.ingredient_id) : null
        const cantidad_usada = obj.cantidad_usada ? Number(String(obj.cantidad_usada).replace(/[^0-9.\-]/g, '')) : 0

        if (!product_id || !ingredient_id) continue

        const foundById = id ? existing.find((r: any) => Number(r.id) === Number(id)) : null
        const dup = existing.find((r: any) => Number(r.product_id) === Number(product_id) && Number(r.ingredient_id) === Number(ingredient_id))
        if (foundById) {
          dbApi.updateRecipe(foundById.id, product_id, ingredient_id, cantidad_usada)
          updated++
        } else if (dup) {
          dbApi.updateRecipe(dup.id, product_id, ingredient_id, cantidad_usada)
          updated++
        } else {
          dbApi.createRecipe(product_id, ingredient_id, cantidad_usada)
          created++
        }
      }
      return { success: true, created, updated }
    } catch (e: any) {
      console.error('[main] importRecipes error', e && e.message)
      return { success: false, error: e && e.message }
    }
  })

  // import recipes reading recipes.csv from userData or repo path
  ipcMain.handle('importRecipesFromFile', async () => {
    try {
      const userRecipes = path.join(userData, 'recipes.csv')
      const repoRecipes = path.join(process.cwd(), 'recipes.csv')
      const target = fs.existsSync(userRecipes) ? userRecipes : (fs.existsSync(repoRecipes) ? repoRecipes : null)
      if (!target) return { success: false, error: 'recipes.csv not found' }
      const txt = fs.readFileSync(target, 'utf8')
      if (importRecipesFromText) {
        return importRecipesFromText(txt)
      }
      return { success: false, error: 'no importer' }
    } catch (e: any) {
      console.error('[main] importRecipesFromFile error', e && e.message)
      return { success: false, error: e && e.message }
    }
  })
  ipcMain.handle('exportStaff', () => {
    try {
      const staff = dbApi.getStaff() || []
      const escape = (v: any) => {
        if (v === null || v === undefined) return ''
        if (typeof v === 'number') return String(v)
        return '"' + String(v).replace(/"/g, '""') + '"'
      }
      const header = ['id','nombre','role'].join(',')
      const lines = staff.map((s: any) => [s.id, s.nombre, s.role].map(escape).join(','))
      const csv = [header, ...lines].join('\r\n')
      const out = path.join(userData, 'staff.csv')
      fs.writeFileSync(out, csv)
      try { fs.writeFileSync(path.join(process.cwd(), 'staff.csv'), csv) } catch (e) { }
      return { success: true }
    } catch (e) {
      console.error('[main] exportStaff handler error', e && (e as Error).message)
      return { success: false, error: (e && (e as Error).message) || 'unknown' }
    }
  })

  ipcMain.handle('exportSales', () => {
    try {
      const rows = dbApi.getAllSales() || []
      const escape = (v: any) => {
        if (v === null || v === undefined) return ''
        if (typeof v === 'number') return String(v)
        return '"' + String(v).replace(/"/g, '""') + '"'
      }
      const header = ['id','product_id','product','staff_id','staff','cantidad','total','is_delivery','created_at','synced'].join(',')
      const lines = rows.map((r: any) => [r.id, r.product_id, r.product, r.staff_id, r.staff, r.cantidad, r.total, (r.is_delivery ? 1 : 0), r.created_at, r.synced].map(escape).join(','))
      const csv = [header, ...lines].join('\r\n')
      const out = path.join(userData, 'sales.csv')
      fs.writeFileSync(out, csv)
      try { fs.writeFileSync(path.join(process.cwd(), 'sales.csv'), csv) } catch (e) { }
      return { success: true }
    } catch (e) {
      console.error('[main] exportSales handler error', e && (e as Error).message)
      return { success: false, error: (e && (e as Error).message) || 'unknown' }
    }
  })

  // Tables (seating) IPC handlers
  ipcMain.handle('getTables', () => dbApi.getTables())
  ipcMain.handle('createTable', (_e, clave: string, nombre: string, seats: number) => dbApi.createTable(clave, nombre, seats))
  ipcMain.handle('assignTable', (_e, tableId: number, saleId: number) => dbApi.assignTable(tableId, saleId))
  ipcMain.handle('releaseTable', (_e, tableId: number) => dbApi.releaseTable(tableId))
  ipcMain.handle('updateTable', (_e, id: number, patch: any) => dbApi.updateTable(id, patch))

  // run all imports by reading CSV files from userData (if present)
  ipcMain.handle('runAllImports', async () => {
    const results: Record<string, any> = {}
    try {
      const files = [
        { name: 'products', path: path.join(userData, 'products.csv'), handler: (txt: string) => importProductsFromText(txt) },
        { name: 'sales', path: path.join(userData, 'sales.csv'), handler: (txt: string) => importSalesFromText(txt) },
        { name: 'staff', path: path.join(userData, 'staff.csv'), handler: null },
        { name: 'tables', path: path.join(userData, 'tables.csv'), handler: null },
        { name: 'lots', path: path.join(userData, 'lots.csv'), handler: null },
        { name: 'inventory', path: path.join(userData, 'inventory.csv'), handler: null },
        { name: 'recipes', path: path.join(userData, 'recipes.csv'), handler: null }
      ]
      const child = require('child_process')
      for (const f of files) {
        try {
          if (fs.existsSync(f.path)) {
            const txt = fs.readFileSync(f.path, 'utf8')
            if (f.handler) {
              results[f.name] = await f.handler(txt)
            } else if (f.name === 'tables') {
              const lines = txt.replace(/\r/g, '').split('\n').map((l: string) => l.trim()).filter((l: string) => l.length)
              if (lines.length > 1) {
                const header = lines[0].split(',').map(h => h.trim().replace(/^"|"$/g, ''))
                results['tables'] = { created: 0, updated: 0 }
                for (const row of lines.slice(1)) {
                  const cols: string[] = []
                  let cur = '', inQ = false
                  for (let i = 0; i < row.length; i++) {
                    const ch = row[i]
                    if (ch === '"') { inQ = !inQ; continue }
                    if (ch === ',' && !inQ) { cols.push(cur); cur = ''; continue }
                    cur += ch
                  }
                  if (cur.length || row.endsWith(',')) cols.push(cur)
                  const obj: any = {}
                  for (let i = 0; i < header.length; i++) obj[header[i]] = (cols[i] || '').trim()
                  const clave = obj.clave || obj.key || obj.id || ''
                  const nombre = obj.nombre || obj.name || ''
                  const seats = obj.seats ? Number(obj.seats) : (obj.seating ? Number(obj.seating) : 1)
                  const existing = (dbApi.getTables() || []).find((t: any) => String(t.clave) === String(clave))
                  if (existing) {
                    dbApi.updateTable(existing.id, { nombre, seats })
                    results['tables'].updated++
                  } else {
                    dbApi.createTable(clave, nombre, seats)
                    results['tables'].created++
                  }
                }
              } else {
                results['tables'] = { created: 0, updated: 0, note: 'no rows' }
              }
            } else {
              // try to find an import script and spawn it (non-blocking)
              const scriptPath = path.join(process.cwd(), 'scripts', `import_${f.name}_csv.js`)
              if (fs.existsSync(scriptPath)) {
                await new Promise((resolve) => {
                  const proc = child.spawn('node', [scriptPath, f.path], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
                  proc.on('close', () => resolve(null))
                  proc.on('error', () => resolve(null))
                })
                results[f.name] = { success: true }
              } else {
                results[f.name] = { skipped: 'no handler' }
              }
            }
          } else {
            results[f.name] = { skipped: 'not found' }
          }
        } catch (e: any) {
          results[f.name] = { error: e && e.message }
        }
      }
      return { success: true, results }
    } catch (e: any) {
      console.error('[main] runAllImports error', e && e.message)
      return { success: false, error: e && e.message }
    }
  })

  // Import tables CSV only (quick handler used by Tables UI)
  ipcMain.handle('importTablesFromCsv', async () => {
    try {
      const userTables = path.join(userData, 'tables.csv')
      const repoTables = path.join(process.cwd(), 'tables.csv')
      const target = fs.existsSync(userTables) ? userTables : (fs.existsSync(repoTables) ? repoTables : null)
      if (!target) return { success: false, error: 'tables.csv not found' }
      const txt = fs.readFileSync(target, 'utf8')
      const lines = txt.replace(/\r/g, '').split('\n').map(l => l.trim()).filter(l => l.length)
      if (lines.length < 2) return { success: false, error: 'no rows' }
      const header = lines[0].split(',').map(h => h.trim().replace(/^"|"$/g, ''))
      const results: any = { created: 0, updated: 0, assigned: 0 }
      const existing = dbApi.getTables() || []
      for (const row of lines.slice(1)) {
        const cols: string[] = []
        let cur = '', inQ = false
        for (let i = 0; i < row.length; i++) {
          const ch = row[i]
          if (ch === '"') { inQ = !inQ; continue }
          if (ch === ',' && !inQ) { cols.push(cur); cur = ''; continue }
          cur += ch
        }
        if (cur.length || row.endsWith(',')) cols.push(cur)
        const obj: any = {}
        for (let i = 0; i < header.length; i++) obj[header[i]] = (cols[i] || '').trim()
        const clave = obj.clave || obj.key || obj.id || ''
        const nombre = obj.nombre || obj.name || ''
        const seats = obj.seats ? Number(obj.seats) : (obj.seating ? Number(obj.seating) : 1)
        const status = obj.status || ''
        const currentSaleId = obj.current_sale_id ? (obj.current_sale_id === '' ? null : Number(obj.current_sale_id)) : null

        const found = existing.find((t: any) => String(t.clave) === String(clave))
        if (found) {
          try { dbApi.updateTable(found.id, { nombre, seats, status }) } catch (e) { /* ignore per-row */ }
          results.updated++
          if (currentSaleId) {
            try { dbApi.assignTable(found.id, currentSaleId); results.assigned++ } catch (e) { /* ignore */ }
          }
        } else {
          try {
            const created = dbApi.createTable(clave, nombre, seats)
            results.created++
            if (currentSaleId && created && created.id) {
              try { dbApi.assignTable(created.id, currentSaleId); results.assigned++ } catch (e) { /* ignore */ }
            }
          } catch (e) { /* ignore */ }
        }
      }
      return { success: true, results }
    } catch (e: any) {
      console.error('[main] importTablesFromCsv error', e && e.message)
      return { success: false, error: e && e.message }
    }
  })

  // window will be created after all IPC handlers are registered

  // end tables/imports handlers

  ipcMain.handle('importProducts', async (_e, csvText: string) => {
    try {
      return importProductsFromText(csvText)
    } catch (e) {
      console.error('[main] importProducts error', e && (e as Error).message)
      return { success: false, error: (e && (e as Error).message) || 'unknown' }
    }
  })

  // Import inventory from CSV text (used by renderer file upload)
  ipcMain.handle('importInventory', async (_e, csvText: string) => {
    try {
      if (!csvText || typeof csvText !== 'string') return { success: false, error: 'no csv' }
      const lines = csvText.replace(/\r/g, '').split('\n').map((l: string) => l.trim()).filter((l: string) => l.length)
      if (lines.length < 2) return { success: false, error: 'no rows' }
      const header = lines[0].split(',').map((h: string) => h.trim().replace(/^"|"$/g, ''))
      const hasTalla = header.some((h: string) => String(h).toLowerCase() === 'talla')
      let created = 0, updated = 0
      const existing = dbApi.getInventory() || []
      for (const row of lines.slice(1)) {
        const cols: string[] = []
        let cur = '', inQ = false
        for (let i = 0; i < row.length; i++) {
          const ch = row[i]
          if (ch === '"') { inQ = !inQ; continue }
          if (ch === ',' && !inQ) { cols.push(cur); cur = ''; continue }
          cur += ch
        }
        if (cur.length || row.endsWith(',')) cols.push(cur)
        const obj: any = {}
        for (let i = 0; i < header.length; i++) obj[header[i]] = (cols[i] || '').trim()
        const id = obj.id ? Number(obj.id) : null
        const nombre = obj.nombre || obj.name || ''
        const unidad = obj.unidad || obj.unit || ''
        const stock_actual = obj.stock_actual ? Number(String(obj.stock_actual).replace(/[^0-9.\-]/g, '')) : 0
        const stock_minimo = obj.stock_minimo ? Number(String(obj.stock_minimo).replace(/[^0-9.\-]/g, '')) : 0

        const foundById = id ? (existing.find((x: any) => Number(x.id) === Number(id))) : null
        // If CSV contains 'talla' we treat rows as distinct variants and avoid merging by name
        const foundByName = (!foundById && !hasTalla && nombre) ? existing.find((x: any) => String(x.nombre).toLowerCase() === String(nombre).toLowerCase()) : null
        if (foundById) {
          dbApi.updateIngredient(foundById.id, nombre || foundById.nombre, unidad || foundById.unidad, stock_actual, stock_minimo)
          updated++
        } else if (foundByName) {
          dbApi.updateIngredient(foundByName.id, nombre || foundByName.nombre, unidad || foundByName.unidad, stock_actual, stock_minimo)
          updated++
        } else {
          // create a new ingredient row; if talla exists it will be a separate row (DB schema doesn't have talla column)
          dbApi.createIngredient(nombre || 'Unnamed', unidad || '', stock_actual || 0, stock_minimo || 0)
          created++
        }
      }
      return { success: true, created, updated }
    } catch (e: any) {
      console.error('[main] importInventory error', e && e.message)
      return { success: false, error: e && e.message }
    }
  })

  // ingredient CRUD from renderer
  ipcMain.handle('createIngredient', async (_e, nombre: string, unidad: string, stock_actual: number, stock_minimo: number) => {
    try {
      const created = dbApi.createIngredient(nombre || 'Unnamed', unidad || '', Number(stock_actual || 0), Number(stock_minimo || 0))
      try { triggerImmediateSync() } catch (e) { /* ignore */ }
      try { for (const w of BrowserWindow.getAllWindows()) { try { w.webContents.send('ingredients-updated', { id: created && created.id ? created.id : null, type: 'added' }) } catch (e) {} } } catch (e) {}
      return created
    } catch (e: any) { console.error('[main] createIngredient error', e && e.message); return { success: false, error: e && e.message } }
  })

  ipcMain.handle('updateIngredient', async (_e, id: number, nombre: string, unidad: string, stock_actual: number, stock_minimo: number) => {
    try {
      const updated = dbApi.updateIngredient(id, nombre || '', unidad || '', Number(stock_actual || 0), Number(stock_minimo || 0))
      try { triggerImmediateSync() } catch (e) { /* ignore */ }
      try { for (const w of BrowserWindow.getAllWindows()) { try { w.webContents.send('ingredients-updated', { id, type: 'modified' }) } catch (e) {} } } catch (e) {}
      return updated
    } catch (e: any) { console.error('[main] updateIngredient error', e && e.message); return { success: false, error: e && e.message } }
  })

  ipcMain.handle('deleteIngredient', async (_e, id: number) => {
    try {
      const res = dbApi.deleteIngredient(id)
      try { triggerImmediateSync() } catch (e) { /* ignore */ }
      try { for (const w of BrowserWindow.getAllWindows()) { try { w.webContents.send('ingredients-updated', { id, type: 'removed' }) } catch (e) {} } } catch (e) {}
      return res
    } catch (e: any) { console.error('[main] deleteIngredient error', e && e.message); return { success: false, error: e && e.message } }
  })

  // lightweight history handlers: store in localStorage-like file or return empty (renderer has fallback)
  ipcMain.handle('getIngredientHistory', async (_e, id: number) => {
    try { return [] } catch (e) { return [] }
  })

  ipcMain.handle('recordIngredientChange', async (_e, id: number, entry: any) => {
    try { return { success: false, error: 'not_implemented' } } catch (e) { return { success: false, error: 'failed' } }
  })

  ipcMain.handle('importSales', async (_e, csvText: string) => {
    try {
      return importSalesFromText(csvText)
    } catch (e) {
      console.error('[main] importSales error', e && (e as Error).message)
      return { success: false, error: (e && (e as Error).message) || 'unknown' }
    }
  })

  // helper: import products from CSV text
  function importProductsFromText(csvText: string) {
    const lines = csvText.replace(/\r/g, '').split('\n').map((l: string) => l.trim()).filter((l: string) => l.length)
    if (lines.length < 2) return { success: false, error: 'no rows' }
    const header = lines[0].split(',').map(h => h.trim().replace(/^"|"$/g, ''))
    const rows = lines.slice(1)
    const prods = dbApi.getProducts() || []
    const idMap: Record<string, any> = {}
    for (const p of prods) { idMap[String(p.id)] = p }
    let created = 0, updated = 0
    for (const row of rows) {
      const cols: string[] = []
      let cur = '', inQ = false
      for (let i = 0; i < row.length; i++) {
        const ch = row[i]
        if (ch === '"') { inQ = !inQ; continue }
        if (ch === ',' && !inQ) { cols.push(cur); cur = ''; continue }
        cur += ch
      }
      if (cur.length || row.endsWith(',')) cols.push(cur)
      const obj: any = {}
      for (let i = 0; i < header.length; i++) obj[header[i]] = (cols[i] || '').trim()
      const id = obj.id ? Number(obj.id) : null
      const nombre = obj.nombre || obj.name || ''
      const precio = obj.precio ? Number(obj.precio) : 0
      try {
        if (id && idMap[String(id)]) {
          dbApi.updateProduct(id, nombre, precio)
          updated++
        } else {
          dbApi.createProduct(nombre, precio)
          created++
        }
      } catch (e) {
        // ignore row errors
      }
    }
    return { success: true, created, updated }
  }

  // helper: import sales from CSV text (creates individual sale records)
  function importSalesFromText(csvText: string) {
    const lines = csvText.replace(/\r/g, '').split('\n').map((l: string) => l.trim()).filter((l: string) => l.length)
    if (lines.length < 2) return { success: false, error: 'no rows' }
    const header = lines[0].split(',').map(h => h.trim().replace(/^"|"$/g, ''))
    const rows = lines.slice(1)
    let created = 0
    for (const row of rows) {
      const cols: string[] = []
      let cur = '', inQ = false
      for (let i = 0; i < row.length; i++) {
        const ch = row[i]
        if (ch === '"') { inQ = !inQ; continue }
        if (ch === ',' && !inQ) { cols.push(cur); cur = ''; continue }
        cur += ch
      }
      if (cur.length || row.endsWith(',')) cols.push(cur)
      const obj: any = {}
      for (let i = 0; i < header.length; i++) obj[header[i]] = (cols[i] || '').trim()
      const order_id = obj.order_id ? Number(obj.order_id) : (obj.orderId ? Number(obj.orderId) : null)
      const ticket_id = obj.ticket_id ? Number(obj.ticket_id) : (obj.ticketId ? Number(obj.ticketId) : null)
      const product_id = obj.product_id ? Number(obj.product_id) : (obj.productId ? Number(obj.productId) : null)
      const cantidad = obj.cantidad ? Number(obj.cantidad) : (obj.qty ? Number(obj.qty) : 1)
      const total = obj.total ? Number(obj.total) : 0
      const staff_id = obj.staff_id ? Number(obj.staff_id) : (obj.staffId ? Number(obj.staffId) : null)
      const table_id = obj.table_id ? Number(obj.table_id) : (obj.tableId ? Number(obj.tableId) : null)
      const is_delivery = (obj.is_delivery || obj.isDelivery || obj.delivery) ? (obj.is_delivery ? Number(obj.is_delivery) : (obj.isDelivery ? Number(obj.isDelivery) : (obj.delivery ? (obj.delivery==='1' || obj.delivery === 'true' ? 1 : 0) : 0))) : 0
      const ticket = String(obj.ticket || '')
      let created_at: string | null = obj.created_at || obj.createdAt || obj.date || null
      try { if (created_at) created_at = normalizeCreatedAt(created_at) } catch (e) { /* keep raw */ }
      try {
        if (product_id) {
          dbApi.createSale(product_id, cantidad, total, staff_id, table_id, is_delivery ? 1 : 0, created_at, ticket, ticket_id, order_id)
          created++
        }
      } catch (e) {
        // ignore per-row errors
      }
    }
    return { success: true, created }
  }

  // helper: import recipes from CSV text (product_id, ingredient_id, cantidad_usada)
  function importRecipesFromText(csvText: string) {
    const lines = csvText.replace(/\r/g, '').split('\n').map((l: string) => l.trim()).filter((l: string) => l.length)
    if (lines.length < 2) return { success: false, error: 'no rows' }
    const header = lines[0].split(',').map(h => h.trim().replace(/^"|"$/g, ''))
    const rows = lines.slice(1)
    const existing = dbApi.getRecipes ? dbApi.getRecipes() : []
    let created = 0, updated = 0
    for (const row of rows) {
      const cols: string[] = []
      let cur = '', inQ = false
      for (let i = 0; i < row.length; i++) {
        const ch = row[i]
        if (ch === '"') { inQ = !inQ; continue }
        if (ch === ',' && !inQ) { cols.push(cur); cur = ''; continue }
        cur += ch
      }
      if (cur.length || row.endsWith(',')) cols.push(cur)
      const obj: any = {}
      for (let i = 0; i < header.length; i++) obj[header[i]] = (cols[i] || '').trim()
      const id = obj.id ? Number(obj.id) : null
      const product_id = obj.product_id ? Number(obj.product_id) : (obj.productId ? Number(obj.productId) : null)
      const ingredient_id = obj.ingredient_id ? Number(obj.ingredient_id) : (obj.ingredientId ? Number(obj.ingredientId) : null)
      const cantidad_usada = obj.cantidad_usada ? Number(String(obj.cantidad_usada).replace(/[^0-9.\-]/g, '')) : 0

      if (!product_id || !ingredient_id) continue

      const foundById = id ? existing.find((r: any) => Number(r.id) === Number(id)) : null
      const dup = existing.find((r: any) => Number(r.product_id) === Number(product_id) && Number(r.ingredient_id) === Number(ingredient_id))
      try {
        if (foundById) {
          dbApi.updateRecipe(foundById.id, product_id, ingredient_id, cantidad_usada)
          updated++
        } else if (dup) {
          dbApi.updateRecipe(dup.id, product_id, ingredient_id, cantidad_usada)
          updated++
        } else {
          dbApi.createRecipe(product_id, ingredient_id, cantidad_usada)
          created++
        }
      } catch (e) {
        // ignore per-row errors
      }
    }
    return { success: true, created, updated }
  }
    try {
      // attempt to initialize a serial scanner listener if available
      try {
        const portModule = require('serialport')
        const parserModule = require('@serialport/parser-readline')
        const SerialPort = portModule && (portModule.SerialPort || portModule)
        const ReadlineParser = parserModule && parserModule.ReadlineParser
        if (SerialPort && ReadlineParser) {
          (async () => {
            const portPath = process.env.SCANNER_PORT || 'COM4'
            const baudCandidates = [9600, 115200, 19200, 38400]
            let openedPort: any = null
              for (const br of baudCandidates) {
              try {
                const p = new SerialPort({ path: portPath, baudRate: br, autoOpen: false })
                await new Promise((resolve, reject) => p.open((err: any) => err ? reject(err) : resolve(true)))
                openedPort = p
                console.log('[main] opened serial port', portPath, 'baudRate=', br)
                break
              } catch (err) {
                try { console.warn('[main] serial open failed', portPath, br, (err && (err as any).message) || String(err)) } catch {}
              }
            }
            if (openedPort) {
              try {
                const parser = openedPort.pipe(new ReadlineParser({ delimiter: '\r\n' }))
                parser.on('data', (line: any) => {
                  try { console.log('[main] scanner data:', String(line)) } catch (e) {}
                  try {
                    for (const w of BrowserWindow.getAllWindows()) {
                      try { w.webContents.send('scanner-data', String(line)) } catch (e) { /* ignore */ }
                    }
                  } catch (e) { /* ignore */ }
                })
                openedPort.on('error', (err: any) => console.warn('[main] serial port error', (err && (err as any).message) || String(err)))
              } catch (e) { console.warn('[main] serial parser setup failed', (e && (e as any).message) || String(e)) }
            } else {
              console.log('[main] no serial port opened for scanner')
            }
          })()
        } else {
          console.log('[main] serialport modules not available')
        }
      } catch (e) {
        console.log('[main] serialport init skipped or failed', (e && (e as any).message) || String(e))
      }

      createWindow()
      console.log('[main] createWindow OK')
    } catch (err) {
      console.error('[main] createWindow error', (err && (err as any).message) || String(err), err)
    }
  })

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
