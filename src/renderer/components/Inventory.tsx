import React, { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import RetailCatalog from './RetailCatalog'

type Ingredient = {
  id: number
  nombre: string
  unidad: string
  stock_actual: number
  stock_minimo: number
  talla?: string | null
}

export default function Inventory() {
  const [retail, setRetail] = useState<boolean | null>(null)
  useEffect(() => { (window as any).api.invoke('getRetailMode').then((v: any) => setRetail(v === true)).catch(() => setRetail(false)) }, [])
  if (retail === null) return <div>Cargando inventario...</div>
  return retail ? <RetailCatalog /> : <LegacyInventory />
}

function LegacyInventory() {
  const [items, setItems] = useState<Ingredient[]>([])
  const [search, setSearch] = useState('')
  const [name, setName] = useState('')
  const [unit, setUnit] = useState('')
  const [stock, setStock] = useState<number>(0)
  const [minStock, setMinStock] = useState<number>(0)
  const [editingId, setEditingId] = useState<number | null>(null)
  const [showAddForm, setShowAddForm] = useState(false)
  const nameInputRef = React.useRef<HTMLInputElement | null>(null)
  const [expandedId, setExpandedId] = useState<string | number | null>(null)
  // Detail modal & history
  const [detailOpen, setDetailOpen] = useState(false)
  const [detailItem, setDetailItem] = useState<Ingredient | null>(null)
  const [history, setHistory] = useState<Array<{ id?: number; date: string; user?: string; action: string; note?: string }>>([])
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null)
  const [toasts, setToasts] = useState<Array<{ id: number; msg: string; type?: 'success' | 'warn' | 'error' }>>([])

  const showToast = (msg: string, type: 'success' | 'warn' | 'error' = 'success') => {
    const id = Date.now() + Math.floor(Math.random() * 1000)
    setToasts((s) => [...s, { id, msg, type }])
    setTimeout(() => setToasts((s) => s.filter(t => t.id !== id)), 3500)
  }

  const buildInventoryKey = (item: Partial<Ingredient>) => [
    String(item.nombre || '').trim().toLowerCase(),
    String(item.unidad || '').trim().toLowerCase(),
    String(Number(item.stock_actual || 0)),
    String(Number(item.stock_minimo || 0))
  ].join('|')

  const load = async () => {
    const api = (window as any).api
    const inv = await api.getInventory()

    if (await api.invoke('getRetailMode')) { setItems(Array.isArray(inv) ? inv : []); return }

    // try IPC readInventoryCsv, fallback to fetching /inventory.csv when handler missing
    let csvInv: any[] = []
    if (api && typeof api.readInventoryCsv === 'function') {
      try {
        const res = await api.readInventoryCsv()
        if (Array.isArray(res)) csvInv = res
      } catch (e) {
        csvInv = []
      }
    }

    if ((!csvInv || !csvInv.length)) {
      try {
        const resp = await fetch('/inventory.csv')
        if (resp.ok) {
          const txt = await resp.text()
          const lines = txt.replace(/\r/g, '').split('\n').map((l: string) => l.trim()).filter((l: string) => l.length)
          if (lines.length > 1) {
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
              rows.push(obj)
            }
            csvInv = rows
          }
        }
      } catch (e) { /* ignore fetch fallback errors */ }
    }

    const csvBuckets = new Map<string, Array<{ talla?: string | null }>>()
    for (const row of Array.isArray(csvInv) ? csvInv : []) {
      const key = buildInventoryKey(row)
      const bucket = csvBuckets.get(key) || []
      bucket.push({ talla: (row as any).talla ?? (row as any).Talla ?? null })
      csvBuckets.set(key, bucket)
    }

    const merged = (Array.isArray(inv) ? inv : []).map((item: Ingredient) => {
      const key = buildInventoryKey(item)
      const bucket = csvBuckets.get(key)
      if (bucket && bucket.length) {
        const match = bucket.shift()
        return { ...item, talla: match?.talla ?? item.talla ?? null }
      }
      return item
    })

    setItems(merged)
  }

  useEffect(() => {
    load()
    const interval = setInterval(load, 5000)
    let unsubscribe: (() => void) | null = null
    if ((window as any).api && typeof (window as any).api.onInventoryUpdated === 'function') {
      try {
        unsubscribe = (window as any).api.onInventoryUpdated(() => {
          load()
        })
      } catch (e) { /* ignore */ }
    }
    return () => { clearInterval(interval); if (unsubscribe) unsubscribe() }
  }, [])

  const save = async () => {
    if (!name) return alert('Nombre requerido')
    if (editingId) {
      await (window as any).api.updateIngredient(editingId, name, unit, stock, minStock)
      try { await recordChange(editingId, 'actualización', `Nombre:${name} Unidad:${unit} Stock:${stock} Min:${minStock}`) } catch (e) {}
      setEditingId(null)
    } else {
      const res = await (window as any).api.createIngredient(name, unit, stock, minStock)
      // if API returns created id, record creation
      try {
        const newId = res && res.id ? res.id : null
        if (newId) await recordChange(newId, 'creación', `Nombre:${name} Unidad:${unit} Stock:${stock} Min:${minStock}`)
      } catch (e) {}
    }
    setName('')
    setUnit('')
    setStock(0)
    setMinStock(0)
    setShowAddForm(false)
    load()
    showToast('Artículo guardado', 'success')
  }

  const focusAddIngredient = () => {
    setEditingId(null)
    setShowAddForm(true)
    // focus the name field shortly after showing
    setTimeout(() => { try { nameInputRef.current && nameInputRef.current.focus() } catch (e) {} }, 50)
  }

  const filtered = search ? items.filter(i => i.nombre.toLowerCase().includes(search.toLowerCase())) : items

  const edit = (it: Ingredient) => {
    setEditingId(it.id)
    setName(it.nombre)
    setUnit(it.unidad)
    setStock(it.stock_actual)
    setMinStock(it.stock_minimo)
  }

  const remove = async (id: number) => {
    if (!confirm('¿Eliminar artículo?')) return
    await (window as any).api.deleteIngredient(id)
    load()
  }

  const downloadInventoryCsv = () => {
    try {
      const headers = ['id', 'nombre', 'unidad', 'talla', 'stock_actual', 'stock_minimo']
      const rows = items.map(i => [
        String(i.id ?? ''),
        String(i.nombre ?? ''),
        String(i.unidad ?? ''),
        String((i as any).talla ?? ''),
        String(i.stock_actual ?? ''),
        String(i.stock_minimo ?? '')
      ])
      const escape = (v: string) => {
        if (v == null) return ''
        if (v.includes(',') || v.includes('"') || v.includes('\n')) return '"' + v.replace(/"/g, '""') + '"'
        return v
      }
      const csv = [headers.join(','), ...rows.map(r => r.map(escape).join(','))].join('\n')
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = 'inventory.csv'
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
      showToast('CSV descargado', 'success')
    } catch (e) {
      console.error('downloadInventoryCsv error', e)
      showToast('Error descargando CSV', 'error')
    }
  }

  // History handling: attempt server APIs, fallback to localStorage
  const loadHistory = async (ingredientId: number) => {
    try {
      if ((window as any).api && typeof (window as any).api.getIngredientHistory === 'function') {
        const h = await (window as any).api.getIngredientHistory(ingredientId)
        setHistory(Array.isArray(h) ? h : [])
        return
      }
    } catch (e) { /* ignore */ }
    // fallback: load from localStorage
    try {
      const key = `ingredient_history_${ingredientId}`
      const raw = localStorage.getItem(key)
      setHistory(raw ? JSON.parse(raw) : [])
    } catch (e) { setHistory([]) }
  }

  useEffect(() => {
    let mounted = true
    const gen = async () => {
      try {
        if (!detailItem) { setQrDataUrl(null); return }
        // QR payload: minimal JSON with id and nombre (can be changed)
        // Use spanish key 'tipo' and a clearer value so scanners don't display 'type.ingredient'
        const payload = JSON.stringify({ tipo: 'producto', id: detailItem.id, nombre: detailItem.nombre })
        const dataUrl = await QRCode.toDataURL(payload, { errorCorrectionLevel: 'H', margin: 1, width: 256 })
        if (mounted) setQrDataUrl(dataUrl)
      } catch (e) { if (mounted) setQrDataUrl(null) }
    }
    gen()
    return () => { mounted = false }
  }, [detailItem])

  const recordChange = async (ingredientId: number, action: string, note?: string) => {
    const entry = { id: Date.now(), date: new Date().toISOString(), user: ((window as any).api && typeof (window as any).api.getCurrentUser === 'function') ? ((await (window as any).api.getCurrentUser())?.username || 'local') : 'local', action, note }
    try {
      if ((window as any).api && typeof (window as any).api.recordIngredientChange === 'function') {
        await (window as any).api.recordIngredientChange(ingredientId, entry)
        await loadHistory(ingredientId)
        return
      }
      if ((window as any).api && typeof (window as any).api.addIngredientNote === 'function') {
        await (window as any).api.addIngredientNote(ingredientId, entry)
        await loadHistory(ingredientId)
        return
      }
    } catch (e) { /* ignore server failure, fallback to local */ }

    // fallback localStorage append
    try {
      const key = `ingredient_history_${ingredientId}`
      const raw = localStorage.getItem(key)
      const arr = raw ? JSON.parse(raw) : []
      arr.unshift(entry)
      localStorage.setItem(key, JSON.stringify(arr))
      setHistory(arr)
    } catch (e) { /* ignore */ }
  }

  

  const renderNote = (note?: string | null) => {
    if (!note) return null
    // parse key:value pairs like "Nombre:Aceite ... Unidad:ml Stock:2000"
    const re = /([A-Za-zÁÉÍÓÚáéíóúñÑ0-9_]+):([\s\S]*?)(?=(?:[A-Za-zÁÉÍÓÚáéíóúñÑ0-9_]+:)|$)/g
    const parts: Array<{ k: string; v: string }> = []
    let m: RegExpExecArray | null
    while ((m = re.exec(note)) !== null) {
      parts.push({ k: m[1], v: m[2].trim() })
    }
    if (parts.length <= 1) return <div className="history-note">{note}</div>
    return (
      <div className="history-note">
        {parts.map(p => (
          <div key={p.k} className="history-field">
            <div className="history-field-label">{p.k}:</div>
            <div className="history-field-value">{p.v}</div>
          </div>
        ))}
      </div>
    )
  }

  return (
    <div>
      {items.some(i => typeof i.stock_actual === 'number' && i.stock_actual < (i.stock_minimo || 0)) && (
        <div className="low-stock-banner">
          <strong>Atención:</strong>
          Hay artículos con stock por debajo del mínimo. Revisa los artículos en rojo.
        </div>
      )}
      <div className="inventory-panel">
        <div className="inventory-header">
          <div className="inventory-title">Inventario</div>
          <div className="inventory-controls">
            <input className="search-input" placeholder="Buscar productos..." value={search} onChange={(e) => setSearch(e.target.value)} />
            <div className="control-group">
              <input id="inventory-file" type="file" accept=".csv" style={{ display: 'none' }} onChange={async (e) => {
                try {
                  const f = (e.target as HTMLInputElement).files && (e.target as HTMLInputElement).files![0]
                  if (!f) return
                  const txt = await f.text()
                  const res = await (window as any).api.importInventory(txt)
                  if (res && res.success) {
                    alert('Import OK. Creado: ' + (res.created||0) + ' Actualizado: ' + (res.updated||0))
                    await load()
                  } else alert('Import error: ' + (res && res.error))
                } catch (err) { console.error('importInventory error', err); alert('Error importando CSV') }
              }} />
              <button className="btn ghost" onClick={() => downloadInventoryCsv()}>Importar CSV</button>
              <button className="btn ghost" onClick={() => { const api = (window as any).api; const res = api?.exportInventory && api.exportInventory(); res && res.then((r: any) => r && alert('CSV actualizado')) }}>Exportar CSV</button>
              <button className="btn primary" onClick={focusAddIngredient}>{editingId ? 'Editar producto' : 'Agregar producto'}</button>
            </div>
          </div>
        </div>

        {(showAddForm || editingId) && (
          <div className="inventory-controls" style={{ marginBottom: 12 }}>
            <input ref={nameInputRef} placeholder="Nombre" value={name} onChange={(e) => setName(e.target.value)} className="search-input" />
            <input placeholder="Unidad" value={unit} onChange={(e) => setUnit(e.target.value)} className="search-input" style={{ width: 120 }} />
            <input placeholder="Stock" type="number" value={stock} onChange={(e) => setStock(Number(e.target.value))} className="search-input" style={{ width: 120 }} />
            <input placeholder="Stock min" type="number" value={minStock} onChange={(e) => setMinStock(Number(e.target.value))} className="search-input" style={{ width: 120 }} />
            <div className="control-group">
              <button className="btn" onClick={save}>{editingId ? 'Actualizar' : 'Agregar'}</button>
              <button className="btn ghost" onClick={() => { setEditingId(null); setShowAddForm(false); setName(''); setUnit(''); setStock(0); setMinStock(0) }}>Cancelar</button>
            </div>
          </div>
        )}

        <div className="inventory-list">
          {(() => {
            const groups: Record<string, any[]> = {}
            for (const it of filtered) {
              const name = String(it.nombre || '').trim() || ('#' + String(it.id))
              groups[name] = groups[name] || []
              groups[name].push(it)
            }
            return Object.keys(groups).map((name) => {
              const variants = groups[name]
              const anyLow = variants.some(v => (typeof v.stock_actual === 'number') && Number(v.stock_actual) < Number(v.stock_minimo || 0))
              return (
                <div key={name} className={`ingredient-row ${anyLow ? 'low' : ''}`} style={{ cursor: 'pointer', display: 'block' }}>
                  <div onClick={() => setExpandedId(expandedId === name ? null : name)} style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16 }}>
                    <div className="ingredient-meta" style={{ flex: 1, minWidth: 0 }}>
                      <div className="ingredient-name">{name}</div>
                      <div style={{ marginTop: 4, color: '#666', fontSize: 13 }}>
                        <strong style={{ marginRight: 8 }}>{variants.length} talla(s)</strong>
                        <span>{variants[0].stock_actual} {variants[0].unidad} • Min {variants[0].stock_minimo}</span>
                      </div>
                    </div>
                    <div className="ingredient-actions" onClick={(e) => e.stopPropagation()}>
                      <button className="btn danger small" onClick={() => remove(variants[0].id)}>Eliminar</button>
                    </div>
                  </div>
                  {expandedId === name && (
                    <div style={{ width: '100%', marginTop: 20, display: 'flex', flexDirection: 'column', gap: 0, background: '#fff', borderRadius: 18, border: '1px solid rgba(0,0,0,0.04)', overflow: 'hidden' }}>
                      {variants.map((v, index) => {
                        const lowStock = Number(v.stock_actual) <= Number(v.stock_minimo)
                        return (
                          <div
                            key={v.id}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: 16,
                              padding: '18px 22px',
                              background: lowStock ? '#fff6f6' : '#ffffff',
                              borderTop: index === 0 ? 'none' : '1px solid rgba(0,0,0,0.06)'
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: 16, minWidth: 0 }}>
                              <div style={{ width: 64, height: 64, borderRadius: 32, background: '#fde9ec', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 26, color: '#e84b5a', flexShrink: 0 }}>📏</div>
                              <div>
                                <div style={{ fontWeight: 800, fontSize: 20, lineHeight: 1.1 }}>{String((v as any).talla ?? '—')}</div>
                                <div style={{ color: '#666', fontSize: 13, marginTop: 6 }}>{v.stock_actual} {v.unidad} • Min {v.stock_minimo}</div>
                              </div>
                            </div>
                            <div style={{ display: 'flex', gap: 10, flexShrink: 0 }}>
                              <button className="btn ghost small" onClick={(e) => { e.stopPropagation(); edit(v) }}>Editar</button>
                              <button className="btn ghost small" onClick={(e) => { e.stopPropagation(); setDetailItem(v); setDetailOpen(true); loadHistory(v.id) }}>Detalle</button>
                              <button className="btn danger small" onClick={(e) => { e.stopPropagation(); remove(v.id) }}>Eliminar</button>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              )
            })
          })()}
        </div>
      </div>
      <div className="toasts">
        {toasts.map(t => (
          <div key={t.id} className={`toast ${t.type || ''}`}>{t.msg}</div>
        ))}
      </div>
      {detailOpen && detailItem && (
        <div className="modal-backdrop">
          <div className="modal" style={{ maxWidth: 980, padding: 20 }}>
              <div className="modal-header" style={{ paddingBottom: 12, borderBottom: '1px solid rgba(0,0,0,0.05)' }}><strong style={{ fontSize: 20 }}>Detalle: {detailItem.nombre}</strong><button className="close-btn" onClick={() => { setDetailOpen(false); setDetailItem(null) }}>✕</button></div>
              <div className="modal-body">
                <div style={{ display: 'flex', gap: 18, alignItems: 'flex-start' }}>
                  <div style={{ flex: '1 1 48%' }}>
                    <div style={{ fontWeight: 700, marginBottom: 8 }}>Información</div>
                    <div style={{ marginTop: 6 }}><strong>Unidad:</strong> {detailItem.unidad}</div>
                    <div style={{ marginTop: 6 }}><strong>Tallas disponibles:</strong> {items.filter(i => String(i.nombre) === String(detailItem.nombre)).length}</div>
                    <div style={{ marginTop: 6 }}><strong>Stock actual:</strong> {detailItem.stock_actual}</div>
                    <div style={{ marginTop: 6 }}><strong>Stock mínimo:</strong> {detailItem.stock_minimo}</div>
                  </div>
                  <div style={{ flex: '1 1 24%' }}>
                    <div style={{ fontWeight: 700, marginBottom: 8 }}>Acciones rápidas</div>
                    <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <button className="btn" style={{ padding: '12px 18px', borderRadius: 12, fontWeight: 700 }} onClick={() => { setEditingId(detailItem.id); setDetailOpen(false) }}>Editar Producto</button>
                      <button className="btn ghost" style={{ padding: '12px 18px', borderRadius: 12, fontWeight: 700 }} onClick={() => { navigator.clipboard && navigator.clipboard.writeText(detailItem.nombre); showToast('Copiado al portapapeles', 'success') }}>Copiar nombre</button>
                    </div>
                  </div>
                  <div style={{ flex: '1 1 28%', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                    <div style={{ fontWeight: 700, marginBottom: 6 }}>QR</div>
                    <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
                      {qrDataUrl ? (
                        <>
                          <img src={qrDataUrl} alt={`QR ${detailItem.nombre}`} style={{ width: 200, height: 200, background: '#fff', padding: 10, borderRadius: 8, boxShadow: '0 6px 18px rgba(0,0,0,0.06)' }} />
                          <div style={{ display: 'flex', gap: 10 }}>
                            <button className="btn" style={{ padding: '10px 14px', borderRadius: 10 }} onClick={() => { navigator.clipboard?.writeText(qrDataUrl); showToast('QR copiado', 'success') }}>Copiar QR</button>
                            <a className="btn ghost" style={{ padding: '10px 14px', borderRadius: 10 }} href={qrDataUrl} download={`${detailItem.nombre.replace(/\s+/g,'_')}_qr.png`}>Descargar</a>
                          </div>
                        </>
                      ) : (
                        <div className="small-muted">Generando QR...</div>
                      )}
                    </div>
                  </div>
                </div>

              

              <div style={{ marginTop: 16 }}>
                <div style={{ fontWeight: 700 }}>Historial de cambios</div>
                {history.length === 0 ? (
                  <div className="small-muted" style={{ marginTop: 8 }}>No hay historial disponible.</div>
                ) : (
                  <div className="history-list">
                    {history.map(h => (
                      <div key={String(h.id) + h.date} className={`history-item ${h.action || ''}`}>
                        <div className="history-head">
                          <div className="history-badge">{h.action}</div>
                          <div className="history-meta">{new Date(h.date).toLocaleString()} • Por: {h.user || 'desconocido'}</div>
                        </div>
                        {h.note && renderNote(h.note)}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}