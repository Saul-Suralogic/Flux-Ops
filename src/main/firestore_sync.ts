import admin from 'firebase-admin'
import { dbApi } from './database_clean'
import { BrowserWindow } from 'electron'
import fs from 'fs'
import path from 'path'

let initialized = false
let _syncOnce: (() => Promise<void>) | null = null
// If set to '1' or 'true', avoid syncing sales to/from Firestore and disable sales listeners.
const SALES_IMPORT_ONLY = (process.env.SALES_IMPORT_ONLY === '1' || String(process.env.SALES_IMPORT_ONLY).toLowerCase() === 'true')

export function initFirestoreSync(opts?: { pollMs?: number }) {
  if (initialized) return
  if (SALES_IMPORT_ONLY) {
    console.log('[main][firestore] init skipped due to SALES_IMPORT_ONLY')
    return
  }
  try {
    // If packaged, attempt to locate bundled service account under resources/secrets
    try {
      if (!process.env.FIREBASE_SERVICE_ACCOUNT && !process.env.GOOGLE_APPLICATION_CREDENTIALS) {
        const resPath = (process as any).resourcesPath || process.resourcesPath || ''
        const candidate = path.join(resPath, 'secrets', 'service-account.json')
        if (fs.existsSync(candidate)) {
          process.env.GOOGLE_APPLICATION_CREDENTIALS = candidate
          console.log('[main][firestore] found bundled service account at', candidate)
        }
      }
    } catch (e) { /* ignore */ }

    const sa = process.env.FIREBASE_SERVICE_ACCOUNT
    if (sa) {
      const parsed = JSON.parse(sa)
      admin.initializeApp({ credential: admin.credential.cert(parsed) })
    } else if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
      admin.initializeApp()
    } else {
      console.warn('[main][firestore] No service account configured (set FIREBASE_SERVICE_ACCOUNT or GOOGLE_APPLICATION_CREDENTIALS)')
      return
    }
  } catch (e) {
    console.error('[main][firestore] init error', e && (e as Error).message)
    return
  }

  const businessId = process.env.FIREBASE_BUSINESS_ID || 'default-business'
  const pollMs = (opts && opts.pollMs) || Number(process.env.FIREBASE_SYNC_POLL_MS) || 30000

  async function syncOnce() {
    try {
      const tables = ['products','staff','recipes','ingredients','lots','stock_movements','orders','tickets','sales']
      const db = admin.firestore()

      // build lookup maps for denormalization
      const prodList = dbApi.getProducts() || []
      const prodMap: Record<number,string> = {}
      for (const p of prodList) prodMap[p.id] = p.nombre
      const staffList = dbApi.getStaff() || []
      const staffMap: Record<number,string> = {}
      for (const s of staffList) staffMap[s.id] = s.nombre

      for (const table of tables) {
        const pending = dbApi.getUnsynced(table) || []
        if (!pending.length) continue

        // When in CSV-only mode, skip syncing sales to remote
        if (SALES_IMPORT_ONLY && table === 'sales') {
          console.log('[main][firestore] SALES_IMPORT_ONLY enabled — skipping sync of local sales to Firestore')
          continue
        }

        if (table === 'recipes') {
          // group recipes by product_id and write one doc per product
          const groups: Record<number, any[]> = {}
          for (const r of pending) {
            groups[r.product_id] = groups[r.product_id] || []
            groups[r.product_id].push(r)
          }
          for (const pidStr of Object.keys(groups)) {
            const pid = Number(pidStr)
            const rows = groups[pid]
            const ingredientes = rows.map((rr: any) => ({ ingredient_id: rr.ingredient_id, ingredient_nombre: rr.ingredient_nombre || '', unidad: rr.unidad || '', cantidad_usada: rr.cantidad_usada }))
            const payload: any = {
              product_id: pid,
              product_nombre: prodMap[pid] || '',
              ingredientes,
              // preserve existing updated_at if present, otherwise set server timestamp
              updated_at: rows[0].updated_at || admin.firestore.FieldValue.serverTimestamp(),
              origin: process.env.SYNC_ORIGIN || 'desktop',
              synced_at: admin.firestore.FieldValue.serverTimestamp()
            }
            try {
              const docRef = db.doc(`businesses/${businessId}/recipes/${pid}`)
              await docRef.set(payload, { merge: true })
              // mark all recipe rows in this group as synced
              for (const rr of rows) { try { dbApi.markSynced('recipes', rr.id) } catch (e) { /* ignore */ } }
              console.log('[main][firestore] synced recipes for product', pid)
            } catch (e) { console.error('[main][firestore] failed to sync recipes for', pid, e && (e as Error).message) }
          }
          continue
        }

        for (const row of pending) {
          try {
            const remoteDocSegment = table === 'orders' && row.firestore_doc_id && String(row.firestore_doc_id).trim()
              ? String(row.firestore_doc_id).trim()
              : String(row.id)
            const docRef = db.doc(`businesses/${businessId}/${table}/${remoteDocSegment}`)
            const payload: any = { ...row }
            if (table === 'orders') {
              const cn = String(payload.customer_name || '').trim()
              payload.order_name = cn || String(payload.order_name || '').trim()
            }
            // If this is an order marked as deleted locally, delete remote doc instead of setting
            if (table === 'orders' && String(row.status || '').toLowerCase() === 'deleted') {
              try {
                await docRef.delete()
                try { dbApi.markSynced(table, row.id) } catch (e) { console.error('[main][firestore] markSynced error', e && (e as Error).message) }
                console.log('[main][firestore] deleted remote order', row.id)
                continue
              } catch (e) {
                console.error('[main][firestore] failed to delete remote order', row.id, e && (e as Error).message)
                // fallthrough to attempt set below (optional)
              }
            }
            // denormalize names for sales
            if (table === 'sales') {
              payload.product_nombre = prodMap[row.product_id] || ''
              payload.staff_nombre = staffMap[row.staff_id] || ''
            }
            // convert timestamp-like fields to Firestore Timestamp where possible
            for (const k of ['created_at','updated_at','caducidad']) {
              if (payload[k]) {
                try { payload[k] = admin.firestore.Timestamp.fromDate(new Date(payload[k])) } catch (e) { /* leave as-is */ }
              }
            }
            delete payload.synced
            delete payload.last_synced_at
            if (table === 'orders') delete payload.firestore_doc_id
            // add synced_at server timestamp
            // ensure origin/updated_at for idempotency
            payload.origin = process.env.SYNC_ORIGIN || 'desktop'
            if (!payload.updated_at) payload.updated_at = admin.firestore.FieldValue.serverTimestamp()
            payload.synced_at = admin.firestore.FieldValue.serverTimestamp()
            await docRef.set(payload, { merge: true })
            try { dbApi.markSynced(table, row.id) } catch (e) { console.error('[main][firestore] markSynced error', e && (e as Error).message) }
            console.log('[main][firestore] synced', table, row.id)
          } catch (err) {
            console.error('[main][firestore] failed to sync', table, row.id, err && (err as Error).message)
          }
        }
      }
    } catch (e) {
      console.error('[main][firestore] syncOnce top error', e && (e as Error).message)
    }
  }

  _syncOnce = syncOnce
  // initial attempt
  syncOnce().catch((e) => console.error('[main][firestore] initial sync error', e && (e as Error).message))
  // periodic worker
  setInterval(() => { if (_syncOnce) _syncOnce().catch((e) => console.error('[main][firestore] periodic sync error', e && (e as Error).message)) }, pollMs)

  // Optionally enable realtime listeners to keep local DB updated from Firestore
  try {
    const enableRealtime = process.env.FIRESTORE_READ_REALTIME && (process.env.FIRESTORE_READ_REALTIME === '1' || String(process.env.FIRESTORE_READ_REALTIME).toLowerCase() === 'true')
    if (enableRealtime) {
      try {
        const dbRemote = admin.firestore()
        const businessPath = `businesses/${businessId}`
        // products listener
        const localOrigin = process.env.SYNC_ORIGIN || 'desktop'
        const realtimeOrdersOnly = process.env.FIRESTORE_REALTIME_ORDERS_ONLY && (process.env.FIRESTORE_REALTIME_ORDERS_ONLY === '1' || String(process.env.FIRESTORE_REALTIME_ORDERS_ONLY).toLowerCase() === 'true')
        if (!realtimeOrdersOnly) {
        dbRemote.collection(`${businessPath}/products`).onSnapshot(snapshot => {
          try {
            for (const change of snapshot.docChanges()) {
              try {
                const idRaw = change.doc.id
                const data = change.doc.data() || {}
                if (data.origin && data.origin === localOrigin) {
                  // ignore changes originated from this instance
                  console.log('[main][firestore] skipping product change from same origin', { id: idRaw, origin: data.origin })
                  continue
                }
                console.log('[main][firestore] product change', { type: change.type, id: idRaw, dataPreview: Object.keys(data).slice(0,6) })
                const idNum = Number(idRaw)
                try {
                  dbApi.upsertProductFromRemote(isNaN(idNum) ? undefined as any : idNum, data)
                  try {
                    // notify renderer windows that products changed
                    for (const w of BrowserWindow.getAllWindows()) {
                      try { w.webContents.send('products-updated', { id: isNaN(idNum) ? idRaw : idNum, type: change.type }) } catch (e) { /* ignore per-window errors */ }
                    }
                  } catch (e) { /* ignore */ }
                } catch (e) { console.error('[main][firestore] upsertProductFromRemote error', e && (e as Error).message) }
              } catch (e) { console.error('[main][firestore] product change error', e && (e as Error).message) }
            }
          } catch (e) { console.error('[main][firestore] products snapshot handler error', e && (e as Error).message) }
        }, (err: any) => console.error('[main][firestore] products onSnapshot error', err && err.message))

        // staff listener
        dbRemote.collection(`${businessPath}/staff`).onSnapshot(snapshot => {
          try {
            for (const change of snapshot.docChanges()) {
              try {
                const idRaw = change.doc.id
                const data = change.doc.data() || {}
                if (data.origin && data.origin === localOrigin) {
                  console.log('[main][firestore] skipping staff change from same origin', { id: idRaw, origin: data.origin })
                  continue
                }
                console.log('[main][firestore] staff change', { type: change.type, id: idRaw, dataPreview: Object.keys(data).slice(0,6) })
                const idNum = Number(idRaw)
                try {
                  dbApi.upsertStaffFromRemote(isNaN(idNum) ? undefined as any : idNum, data)
                  try {
                    for (const w of BrowserWindow.getAllWindows()) {
                      try { w.webContents.send('staff-updated', { id: isNaN(idNum) ? idRaw : idNum, type: change.type }) } catch (e) { }
                    }
                  } catch (e) { /* ignore */ }
                } catch (e) { console.error('[main][firestore] upsertStaffFromRemote error', e && (e as Error).message) }
              } catch (e) { console.error('[main][firestore] staff change error', e && (e as Error).message) }
            }
          } catch (e) { console.error('[main][firestore] staff snapshot handler error', e && (e as Error).message) }
        }, (err: any) => console.error('[main][firestore] staff onSnapshot error', err && err.message))

        // ingredients listener
        dbRemote.collection(`${businessPath}/ingredients`).onSnapshot(snapshot => {
          try {
            for (const change of snapshot.docChanges()) {
              try {
                const idRaw = change.doc.id
                const data = change.doc.data() || {}
                if (data.origin && data.origin === localOrigin) {
                  console.log('[main][firestore] skipping ingredient change from same origin', { id: idRaw, origin: data.origin })
                  continue
                }
                console.log('[main][firestore] ingredient change', { type: change.type, id: idRaw, dataPreview: Object.keys(data).slice(0,6) })
                const idNum = Number(idRaw)
                try {
                  dbApi.upsertIngredientFromRemote(isNaN(idNum) ? undefined as any : idNum, data)
                  try {
                    for (const w of BrowserWindow.getAllWindows()) {
                      try { w.webContents.send('ingredients-updated', { id: isNaN(idNum) ? idRaw : idNum, type: change.type }) } catch (e) { }
                    }
                  } catch (e) { /* ignore */ }
                } catch (e) { console.error('[main][firestore] upsertIngredientFromRemote error', e && (e as Error).message) }
              } catch (e) { console.error('[main][firestore] ingredient change error', e && (e as Error).message) }
            }
          } catch (e) { console.error('[main][firestore] ingredients snapshot handler error', e && (e as Error).message) }
        }, (err: any) => console.error('[main][firestore] ingredients onSnapshot error', err && err.message))

        // sales listener (skip entirely in CSV-only mode)
        if (SALES_IMPORT_ONLY) {
          console.log('[main][firestore] realtime sales listener disabled due to SALES_IMPORT_ONLY')
        } else {
          dbRemote.collection(`${businessPath}/sales`).onSnapshot(snapshot => {
          try {
            for (const change of snapshot.docChanges()) {
              try {
                const idRaw = change.doc.id
                const data = change.doc.data() || {}
                if (data.origin && data.origin === localOrigin) {
                  console.log('[main][firestore] skipping sales change from same origin', { id: idRaw, origin: data.origin })
                  continue
                }
                console.log('[main][firestore] sales change', { type: change.type, id: idRaw, dataPreview: Object.keys(data).slice(0,6) })
                const idNum = Number(idRaw)
                try {
                  dbApi.upsertSaleFromRemote(isNaN(idNum) ? undefined as any : idNum, data)
                  try {
                    for (const w of BrowserWindow.getAllWindows()) {
                      try { w.webContents.send('sales-updated', { id: isNaN(idNum) ? idRaw : idNum, type: change.type }) } catch (e) { }
                    }
                  } catch (e) { /* ignore */ }
                } catch (e) { console.error('[main][firestore] upsertSaleFromRemote error', e && (e as Error).message) }
              } catch (e) { console.error('[main][firestore] sales change error', e && (e as Error).message) }
            }
          } catch (e) { console.error('[main][firestore] sales snapshot handler error', e && (e as Error).message) }
          }, (err: any) => console.error('[main][firestore] sales onSnapshot error', err && err.message))
        }

        }

        // orders listener (always enabled when realtime is enabled)
        dbRemote.collection(`${businessPath}/orders`).onSnapshot(snapshot => {
          try {
            for (const change of snapshot.docChanges()) {
              try {
                const idRaw = change.doc.id
                if (change.type === 'removed') {
                  try {
                    if (/^\d+$/.test(idRaw)) {
                      const n = parseInt(idRaw, 10)
                      if (n > 0) dbApi.markOrderDeletedFromFirestore(n)
                    } else {
                      dbApi.markOrderDeletedByFirestoreDocId(idRaw)
                    }
                    for (const w of BrowserWindow.getAllWindows()) {
                      try { w.webContents.send('orders-updated', { id: idRaw, type: change.type }) } catch (e) { }
                    }
                  } catch (e) { console.error('[main][firestore] markOrderDeletedFromFirestore error', e && (e as Error).message) }
                  continue
                }
                const data = change.doc.data() || {}
                // debug: log origin and preview
                try { console.log('[main][firestore] orders change received', { type: change.type, id: idRaw, origin: data.origin || null, keys: Object.keys(data).slice(0,6) }) } catch (e) {}
                // If running in read-only orders mode, do not upsert into local DB — just notify renderer with remote payload
                const readOnlyOrders = process.env.FIRESTORE_ORDERS_READ_ONLY && (process.env.FIRESTORE_ORDERS_READ_ONLY === '1' || String(process.env.FIRESTORE_ORDERS_READ_ONLY).toLowerCase() === 'true')
                if (readOnlyOrders) {
                  try {
                    // sanitize remote data: convert timestamps and items_snapshot
                    const sd: any = { ...(data || {}) }
                    // parse items
                    try { sd.items = typeof sd.items_snapshot === 'string' ? JSON.parse(sd.items_snapshot) : (sd.items || []) } catch (e) { sd.items = [] }
                    for (const f of ['created_at','updated_at','confirmed_at','cancelled_at','synced_at']) {
                      try {
                        const v = sd[f]
                        if (!v) continue
                        if (typeof v === 'object') {
                          if (typeof (v as any).toDate === 'function') sd[f] = (v as any).toDate().toISOString()
                          else if (typeof (v as any)._seconds === 'number') {
                            const secs = Number((v as any)._seconds || 0)
                            const nanos = Number((v as any)._nanoseconds || 0)
                            sd[f] = new Date(secs * 1000 + Math.round(nanos / 1e6)).toISOString()
                          }
                        }
                      } catch (e) { /* ignore */ }
                    }
                    for (const w of BrowserWindow.getAllWindows()) {
                      try { w.webContents.send('orders-updated', { id: idRaw, type: change.type, remote: sd }) } catch (e) { }
                    }
                  } catch (e) { /* ignore */ }
                  continue
                }
                if (data.origin && data.origin === localOrigin) {
                  console.log('[main][firestore] skipping orders change from same origin', { id: idRaw, origin: data.origin })
                  continue
                }
                try {
                  const up = dbApi.upsertOrderFromRemote(idRaw, data)
                  if (!up) {
                    console.warn('[main][firestore] upsertOrderFromRemote returned null for', idRaw, 'payloadId:', data?.id)
                  } else {
                    console.log('[main][firestore] upsertOrderFromRemote ok for', idRaw, 'localId=', up && up.id)
                  }
                  try {
                    for (const w of BrowserWindow.getAllWindows()) {
                      try { w.webContents.send('orders-updated', { id: idRaw, type: change.type }) } catch (e) { }
                    }
                  } catch (e) { /* ignore */ }
                } catch (e) { console.error('[main][firestore] upsertOrderFromRemote error', e && (e as Error).message) }
              } catch (e) { console.error('[main][firestore] orders change error', e && (e as Error).message) }
            }
          } catch (e) { console.error('[main][firestore] orders snapshot handler error', e && (e as Error).message) }
        }, (err: any) => console.error('[main][firestore] orders onSnapshot error', err && err.message))

        console.log('[main][firestore] realtime listeners enabled for products, sales, and orders')
      } catch (e) { console.error('[main][firestore] failed to enable realtime listeners', e && (e as Error).message) }
    }
  } catch (e) { console.error('[main][firestore] realtime setup error', e && (e as Error).message) }

  initialized = true
  console.log('[main][firestore] initialized, businessId=', businessId)
}

export function triggerImmediateSync() {
  if (_syncOnce) _syncOnce().catch((e) => console.error('[main][firestore] triggerImmediateSync error', e && (e as Error).message))
}

// Helpers to fetch remote data on demand. These upsert into local DB to keep ids/info consistent.
export async function getRemoteProducts(businessIdArg?: string) {
  try {
    // ensure initialization attempt (no-op if already initialized)
    try { initFirestoreSync() } catch (e) { /* ignore */ }
    if (!admin.apps || admin.apps.length === 0) {
      console.warn('[main][firestore] admin not initialized; cannot fetch remote products')
      return []
    }
    const db = admin.firestore()
    const businessId = businessIdArg || process.env.FIREBASE_BUSINESS_ID || 'default-business'
    const snap = await db.collection(`businesses/${businessId}/products`).get()
    const out: any[] = []
    for (const doc of snap.docs) {
      const data = doc.data() || {}
      const idRaw = doc.id
      const idNum = Number(idRaw)
      try {
        const local = dbApi.upsertProductFromRemote(isNaN(idNum) ? undefined as any : idNum, data)
        if (local) out.push(local)
      } catch (e) {
        console.error('[main][firestore] getRemoteProducts upsert error', e && (e as Error).message)
      }
    }
    return out
  } catch (e) {
    console.error('[main][firestore] getRemoteProducts error', e && (e as Error).message)
    return []
  }
}

export async function getRemoteIngredients(businessIdArg?: string) {
  try {
    try { initFirestoreSync() } catch (e) { /* ignore */ }
    if (!admin.apps || admin.apps.length === 0) {
      console.warn('[main][firestore] admin not initialized; cannot fetch remote ingredients')
      return []
    }
    const db = admin.firestore()
    const businessId = businessIdArg || process.env.FIREBASE_BUSINESS_ID || 'default-business'
    const snap = await db.collection(`businesses/${businessId}/ingredients`).get()
    const out: any[] = []
    for (const doc of snap.docs) {
      const data = doc.data() || {}
      const idRaw = doc.id
      const idNum = Number(idRaw)
      try {
        const local = dbApi.upsertIngredientFromRemote(isNaN(idNum) ? undefined as any : idNum, data)
        if (local) out.push(local)
      } catch (e) {
        console.error('[main][firestore] getRemoteIngredients upsert error', e && (e as Error).message)
      }
    }
    return out
  } catch (e) {
    console.error('[main][firestore] getRemoteIngredients error', e && (e as Error).message)
    return []
  }
}

export async function getRemoteStaff(businessIdArg?: string) {
  try {
    try { initFirestoreSync() } catch (e) { /* ignore */ }
    if (!admin.apps || admin.apps.length === 0) {
      console.warn('[main][firestore] admin not initialized; cannot fetch remote staff')
      return []
    }
    const db = admin.firestore()
    const businessId = businessIdArg || process.env.FIREBASE_BUSINESS_ID || 'default-business'
    const snap = await db.collection(`businesses/${businessId}/staff`).get()
    const out: any[] = []
    for (const doc of snap.docs) {
      const data = doc.data() || {}
      const idRaw = doc.id
      const idNum = Number(idRaw)
      try {
        const local = dbApi.upsertStaffFromRemote(isNaN(idNum) ? undefined as any : idNum, data)
        if (local) out.push(local)
      } catch (e) {
        console.error('[main][firestore] getRemoteStaff upsert error', e && (e as Error).message)
      }
    }
    return out
  } catch (e) {
    console.error('[main][firestore] getRemoteStaff error', e && (e as Error).message)
    return []
  }
}

export async function getRemoteSales(businessIdArg?: string) {
  try {
    try { initFirestoreSync() } catch (e) { /* ignore */ }
    if (SALES_IMPORT_ONLY) {
      console.log('[main][firestore] getRemoteSales skipped due to SALES_IMPORT_ONLY')
      return []
    }
    if (!admin.apps || admin.apps.length === 0) {
      console.warn('[main][firestore] admin not initialized; cannot fetch remote sales')
      return []
    }
    const db = admin.firestore()
    const businessId = businessIdArg || process.env.FIREBASE_BUSINESS_ID || 'default-business'
    const snap = await db.collection(`businesses/${businessId}/sales`).get()
    const out: any[] = []
    for (const doc of snap.docs) {
      const data = doc.data() || {}
      const idRaw = doc.id
      const idNum = Number(idRaw)
      try {
        const local = dbApi.upsertSaleFromRemote(isNaN(idNum) ? undefined as any : idNum, data)
        if (local) {
          // fetch enriched row with product/staff names
          try {
            const enriched = dbApi.getSaleWithNames(local.id)
            if (enriched) out.push(enriched)
            else out.push(local)
          } catch (ee) { out.push(local) }
        }
      } catch (e) {
        console.error('[main][firestore] getRemoteSales upsert error', e && (e as Error).message)
      }
    }
    return out
  } catch (e) {
    console.error('[main][firestore] getRemoteSales error', e && (e as Error).message)
    return []
  }
}

export async function getRemoteOrders(businessIdArg?: string) {
  try {
    try { initFirestoreSync() } catch (e) { /* ignore */ }
    if (!admin.apps || admin.apps.length === 0) {
      console.warn('[main][firestore] admin not initialized; cannot fetch remote orders')
      return []
    }
    const db = admin.firestore()
    const businessId = businessIdArg || process.env.FIREBASE_BUSINESS_ID || 'default-business'
    const snap = await db.collection(`businesses/${businessId}/orders`).get()
    const out: any[] = []
    for (const doc of snap.docs) {
      const data = doc.data() || {}
      const idRaw = doc.id
      try {
        const local = dbApi.upsertOrderFromRemote(idRaw, data)
        if (local) out.push(local)
      } catch (e) {
        console.error('[main][firestore] getRemoteOrders upsert error', e && (e as Error).message)
      }
    }
    return out
  } catch (e) {
    console.error('[main][firestore] getRemoteOrders error', e && (e as Error).message)
    return []
  }
}

// Fetch remote orders without upserting into local DB (read-only mode)
export async function getRemoteOrdersRaw(businessIdArg?: string) {
  try {
    try { initFirestoreSync() } catch (e) { /* ignore */ }
    if (!admin.apps || admin.apps.length === 0) {
      console.warn('[main][firestore] admin not initialized; cannot fetch remote orders (raw)')
      return []
    }
    const db = admin.firestore()
    const businessId = businessIdArg || process.env.FIREBASE_BUSINESS_ID || 'default-business'
    const snap = await db.collection(`businesses/${businessId}/orders`).get()
    const out: any[] = []
    for (const doc of snap.docs) {
      const data = doc.data() || {}
      const idRaw = doc.id
      out.push({ id: idRaw, data })
    }
    return out
  } catch (e) {
    console.error('[main][firestore] getRemoteOrdersRaw error', e && (e as Error).message)
    return []
  }
}
