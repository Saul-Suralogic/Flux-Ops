// ─── InventoryReport ─────────────────────────────────────────────────────────
import React, { useEffect, useState, useRef } from 'react'

// ── Types ─────────────────────────────────────────────────────────────────────
type InventoryRow = {
  id: string
  product_id?: number
  category?: string
  nombre: string
  talla?: string
  unidad?: string
  stock_actual: number
  stock_minimo: number
}
// ── KPI Card ──────────────────────────────────────────────────────────────────
function KpiCard({ label, sublabel, value, icon, iconBg, highlight }: {
  label: string; sublabel: string; value: number | string; icon: string; iconBg: string; highlight?: boolean
}) {
  return (
    <div style={{ padding: '14px', borderRadius: 14, background: '#fff', boxShadow: '0 6px 20px rgba(16,24,32,0.04)', border: '1px solid #f3f4f6', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <div style={{ width: 48, height: 48, flexShrink: 0, borderRadius: 12, background: iconBg, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20 }}>{icon}</div>
        <div>
          <div style={{ fontSize: 12, color: '#6b7280', fontWeight: 700 }}>{label}</div>
          <div style={{ fontSize: 11, color: '#98a2b3', marginTop: 4 }}>{sublabel}</div>
        </div>
      </div>
      <div style={{ textAlign: 'right' }}>
        <div style={{ fontSize: 26, fontWeight: 800, color: highlight ? '#ef4444' : '#111', lineHeight: 1 }}>{value}</div>
      </div>
    </div>
  )
}

// ── Bar chart (SVG) ───────────────────────────────────────────────────────────
function BarChart({ data, maxVal }: { data: { name: string; value: number; color: string }[]; maxVal: number }) {
  // Responsive bar chart tuned for typical dashboard widths
  const chartH = 180
  const topOffset = 28 // leave room for value labels above bars
  const barAreaH = chartH
  // Choose wider bars when few categories, narrow when many
  const barW = data.length <= 3 ? 140 : 90
  const gap = data.length <= 3 ? 28 : 20
  const leftPadding = 40
  const rightMargin = 44
  const totalW = leftPadding + data.length * barW + Math.max(0, data.length - 1) * gap + rightMargin + 10
  const ticks = [0, 0.25, 0.5, 0.75, 1]
  return (
    <svg width="100%" viewBox={`0 0 ${totalW} ${topOffset + barAreaH + 40}`} style={{ overflow: 'visible', display: 'block' }}>
      {ticks.map((f, idx) => {
        const y = topOffset + Math.round(barAreaH - f * barAreaH)
        const val = Math.round(maxVal * f)
        return (
          <g key={idx}>
            <line x1={0} y1={y} x2={totalW - rightMargin} y2={y} stroke="#edf1f5" strokeWidth="1" />
            <text x={totalW - 12} y={y + 6} textAnchor="end" fontSize="11" fill="#a0a8b8">{val}</text>
          </g>
        )
      })}
      {data.map((d, i) => {
        const x = leftPadding + i * (barW + gap)
        const h = maxVal === 0 ? 0 : Math.max(44, (d.value / maxVal) * barAreaH)
        const y = topOffset + (barAreaH - h)
        return (
          <g key={d.name}>
            <rect x={x} y={y} width={barW} height={h} rx={14} fill={d.color} />
            <text x={x + barW / 2} y={y - 10} textAnchor="middle" fontSize="20" fontWeight={800} fill="#111827">{d.value}</text>
            <text x={x + barW / 2} y={topOffset + barAreaH + 26} textAnchor="middle" fontSize="14" fill="#6b7280">{d.name}</text>
          </g>
        )
      })}
    </svg>
  )
}
// ── CSV parser ────────────────────────────────────────────────────────────────
function parseCSV(text: string): InventoryRow[] {
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean)
  if (lines.length <= 1) return []
  const headers = lines[0].split(',').map(h => h.trim())
  return lines.slice(1).map(line => {
    const cols = line.split(',')
    const obj: any = {}
    headers.forEach((h, i) => { obj[h] = cols[i] ?? '' })
    return {
      id: String(obj.id || obj.sku || ''),
      nombre: String(obj.nombre || obj.name || ''),
      talla: obj.talla || obj.size || '',
      unidad: obj.unidad || obj.unit || '',
      stock_actual: Number(obj.stock_actual ?? obj.qty ?? 0),
      stock_minimo: Number(obj.stock_minimo ?? obj.min_stock ?? 0),
    }
  })
}

// ── SVG Donut chart ───────────────────────────────────────────────────────────
function DonutChart({ segments, total }: { segments: { value: number; color: string }[]; total: number }) {
  // Larger, more centered donut so it fills the card area better
  const size = 180
  const cx = size / 2
  const cy = size / 2
  const r = 66
  const sw = 20
  const circ = 2 * Math.PI * r
  if (total === 0) return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      <circle cx={cx} cy={cy} r={r} fill="none" stroke="#E5E3E1" strokeWidth={sw} />
      <text x={cx} y={cy + 6} textAnchor="middle" fill="#7A7A7A" fontSize="14">Sin datos</text>
    </svg>
  )
  const arcs: { dash: number; offset: number; color: string }[] = []
  let consumed = 0
  for (const seg of segments) {
    if (seg.value <= 0) continue
    const dash = (seg.value / total) * circ
    arcs.push({ dash, offset: consumed, color: seg.color })
    consumed += dash
  }
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      <circle cx={cx} cy={cy} r={r} fill="none" stroke="#F0EFEE" strokeWidth={sw} />
      {arcs.map((arc, i) => (
        <circle key={i} cx={cx} cy={cy} r={r} fill="none" stroke={arc.color} strokeWidth={sw}
          strokeLinecap="butt"
          strokeDasharray={`${arc.dash} ${circ - arc.dash}`}
          strokeDashoffset={circ / 4 - arc.offset} />
      ))}
      <text x={cx} y={cy - 8} textAnchor="middle" fill="#243041" fontSize="26" fontWeight={800}>{total}</text>
      <text x={cx} y={cy + 22} textAnchor="middle" fill="#98a2b3" fontSize="12">variantes</text>
    </svg>
  )
}

export default function InventoryReport() {
  const [catalog, setCatalog] = useState<any[]>([])
  const [retail, setRetail] = useState(false)
  const [rows, setRows] = useState<InventoryRow[]>([])
  const [loading, setLoading] = useState(true)
  const [dateFrom, setDateFrom] = useState<string>(() => {
    const d = new Date(); d.setDate(d.getDate() - 7)
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`
  })
  const [dateTo, setDateTo] = useState<string>(() => {
    const d = new Date()
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`
  })
  const [notification, setNotification] = useState<string | null>(null)
  const [pageSize, setPageSize] = useState<number>(20)
  const [currentPage, setCurrentPage] = useState<number>(1)
  const containerRef = useRef<HTMLDivElement | null>(null)

  const totalPages = pageSize === 0 ? 1 : Math.max(1, Math.ceil(rows.length / pageSize))
  // Keep currentPage within bounds when rows/pageSize change
  if (currentPage > totalPages) setCurrentPage(totalPages)

  const displayedRows = pageSize === 0 ? rows : rows.slice((currentPage - 1) * pageSize, currentPage * pageSize)

  useEffect(() => {
    void (async () => {
      setLoading(true)
      try {
        const api = (window as any).api
        if (api && await api.invoke('getRetailMode')) {
          setRetail(true)
          const [inv, products] = await Promise.all([api.getInventory(), api.getProducts()])
          setRows(inv.map((x: any) => ({...x, id: String(x.id)})))
          setCatalog(products)
          return
        }
        if ((window as any).api && typeof (window as any).api.invoke === 'function') {
          try {
            const res = await (window as any).api.invoke('readInventoryCsv')
            if (Array.isArray(res) && res.length > 0) {
              setRows(res.map((r: any) => ({
                id: String(r.id || r.sku || ''),
                nombre: String(r.nombre || r.name || ''),
                talla: r.talla || r.size || '',
                unidad: r.unidad || r.unit || '',
                stock_actual: Number(r.stock_actual || r.qty || 0),
                stock_minimo: Number(r.stock_minimo || r.min_stock || 0),
              })))
              setLoading(false)
              return
            }
          } catch (e) { /* fallback */ }
        }
        const resp = await fetch('/inventory.csv')
        if (!resp.ok) throw new Error('failed fetch')
        const txt = await resp.text()
        setRows(parseCSV(txt))
      } catch (e) {
        console.error('Failed to load inventory.csv', e)
        setRows([])
      } finally {
        setLoading(false)
      }
    })()
  }, [])

  function showNotification(msg: string, ms = 3500) {
    setNotification(msg)
    setTimeout(() => setNotification(null), ms)
  }

  function escapeHtml(s: any) {
    const t = s == null ? '' : String(s)
    return t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
  }

  function getStatus(r: InventoryRow): 'Óptimo' | 'Bajo' | 'Sin Stock' {
    if (Number(r.stock_actual) === 0) return 'Sin Stock'
    if (Number(r.stock_actual) <= Number(r.stock_minimo)) return 'Bajo'
    return 'Óptimo'
  }

  const totalSKUs = rows.length
  const uniqueProducts = retail ? catalog.length : new Set(rows.map(x => x.product_id ?? x.nombre)).size
  const unconfigured = catalog.filter(x => !x.stock_configured)
  const totalUnits = rows.reduce((s, r) => s + (Number(r.stock_actual) || 0), 0)
  const totalMin = rows.reduce((s, r) => s + (Number(r.stock_minimo) || 0), 0)
  const belowMin = rows.filter(r => Number(r.stock_actual) <= Number(r.stock_minimo))
  const noStock = rows.filter(r => Number(r.stock_actual) === 0)
  const lowStock = rows.filter(r => Number(r.stock_actual) > 0 && Number(r.stock_actual) <= Number(r.stock_minimo))
  const optimal = rows.filter(r => Number(r.stock_actual) > Number(r.stock_minimo))

  const BAR_COLORS = ['#22c55e', '#3b82f6', '#f59e0b', '#a855f7', '#ef4444', '#14b8a6']
  const byCategory = rows.reduce<Record<string, number>>((acc, r) => {
    const cat = r.category || (r.nombre || '').split(' ')[0] || 'Otros'
    acc[cat] = (acc[cat] || 0) + (Number(r.stock_actual) || 0)
    return acc
  }, {})
  const categoryData = Object.keys(byCategory).map((k, i) => ({ name: k, value: byCategory[k], color: BAR_COLORS[i % BAR_COLORS.length] }))
  const maxCatVal = Math.max(1, ...categoryData.map(c => c.value))

  function buildReportHtml() {
    const fmt = (d: string) => d.split('-').reverse().join('/')
    const rowsHtml = rows.map(r => {
      const st = getStatus(r)
      const badgeColor = st === 'Óptimo' ? '#16a34a' : st === 'Bajo' ? '#d97706' : '#dc2626'
      const badgeBg = st === 'Óptimo' ? '#f0fdf4' : st === 'Bajo' ? '#fffbeb' : '#fef2f2'
      return `<tr>
        <td>${escapeHtml(r.id)}</td><td>${escapeHtml(r.nombre)}</td>
        <td>${escapeHtml(r.talla)}</td><td>${escapeHtml(r.unidad)}</td>
        <td style="text-align:right">${Number(r.stock_actual)}</td>
        <td style="text-align:right">${Number(r.stock_minimo)}</td>
        <td><span style="padding:3px 10px;border-radius:20px;font-size:12px;font-weight:700;color:${badgeColor};background:${badgeBg}">${st}</span></td>
      </tr>`
    }).join('')
    const catLabels = JSON.stringify(categoryData.map(c => c.name))
    const catValues = JSON.stringify(categoryData.map(c => c.value))
    const catColors = JSON.stringify(categoryData.map(c => c.color))
    return `<!doctype html><html><head><meta charset="utf-8"><title>Reporte Inventario</title>
    <style>body{font-family:Arial,Helvetica,sans-serif;color:#111;padding:24px}h2{margin:0 0 4px}.date{color:#6b7280;font-size:13px;margin-bottom:16px}.kpis{display:flex;gap:14px;margin-bottom:20px}.kpi{flex:1;padding:12px 14px;border:1px solid #e5e7eb;border-radius:10px}.kpi .lbl{font-size:12px;color:#6b7280}.kpi .val{font-size:26px;font-weight:800}.kpi.alert .val{color:#ef4444}h4{margin:0 0 8px;font-size:15px}table{width:100%;border-collapse:collapse;font-size:13px}th{text-align:left;padding:9px 8px;border-bottom:2px solid #e5e7eb;font-weight:700}td{padding:8px;border-bottom:1px solid #f3f4f6}.chart-wrap{height:220px;margin-bottom:20px}</style>
    </head><body>
    <h2>Reporte de Inventario</h2><div class="date">${fmt(dateFrom)} — ${fmt(dateTo)}</div>
    <div class="kpis">
      <div class="kpi"><div class="lbl">Productos</div><div class="val">${uniqueProducts} (${totalSKUs} variantes)</div></div>
      <div class="kpi"><div class="lbl">Stock Total</div><div class="val">${totalUnits}</div></div>
      <div class="kpi"><div class="lbl">Stock Mínimo Total</div><div class="val">${totalMin}</div></div>
      <div class="kpi ${belowMin.length > 0 ? 'alert' : ''}"><div class="lbl">Bajo Mínimo</div><div class="val">${belowMin.length}</div></div>
    </div>
    <h4>Stock por Categoría</h4><div class="chart-wrap"><canvas id="cc"></canvas></div>
    <h4>Detalle de Inventario (${rows.length})</h4>
    <table><thead><tr><th>ID</th><th>Nombre</th><th>Talla</th><th>Unidad</th><th style="text-align:right">Stock</th><th style="text-align:right">Mínimo</th><th>Estado</th></tr></thead><tbody>${rowsHtml}</tbody></table>
    <script src="https://cdn.jsdelivr.net/npm/chart.js@4/dist/chart.umd.min.js"></script>
    <script>(function(){const ctx=document.getElementById('cc').getContext('2d');new Chart(ctx,{type:'bar',data:{labels:${catLabels},datasets:[{data:${catValues},backgroundColor:${catColors},borderRadius:6}]},options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{display:false}}}})})();</script>
    </body></html>`
  }

  async function handleExport() {
    if (!rows.length) { showNotification('No hay datos para exportar'); return }
    try {
      if ((window as any).api && typeof (window as any).api.saveReportPdf === 'function') {
        const res = await (window as any).api.saveReportPdf(buildReportHtml(), `inventario-${dateTo}.pdf`)
        showNotification(res?.success ? 'PDF guardado: ' + res.filePath : 'Exportación cancelada')
        return
      }
      const w = window.open('', '_blank', 'width=960,height=750')
      if (!w) { showNotification('No se pudo abrir ventana'); return }
      w.document.open(); w.document.write(buildReportHtml()); w.document.close()
    } catch (e) { showNotification('Error exportando') }
  }

  return (
    <div ref={containerRef} style={{ padding: '20px 24px', background: '#f5f5f5', minHeight: '100%', boxSizing: 'border-box' }}>
      {/* ── Header ── */}
      <div style={{ background: '#fff', borderRadius: 16, padding: '20px 24px', marginBottom: 18, boxShadow: '0 2px 12px rgba(0,0,0,0.06)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 22, fontWeight: 800 }}>Reporte de Inventario</h2>
          <div style={{ color: '#9ca3af', fontSize: 13, marginTop: 2 }}>Resumen y análisis del inventario actual</div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 16 }}>📅</span>
          <input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)} style={{ border: '1px solid #e5e7eb', borderRadius: 8, padding: '6px 8px', fontSize: 13 }} />
          <span style={{ color: '#9ca3af' }}>—</span>
          <input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)} style={{ border: '1px solid #e5e7eb', borderRadius: 8, padding: '6px 8px', fontSize: 13 }} />
          <button onClick={handleExport} style={{ marginLeft: 8, padding: '8px 18px', borderRadius: 10, background: '#fff', border: '1.5px solid #e5e7eb', fontWeight: 700, fontSize: 14, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6 }}>
            ↧ Exportar
          </button>
        </div>
      </div>

      {notification && (
        <div style={{ position: 'fixed', right: 18, bottom: 18, background: '#111', color: '#fff', padding: '10px 16px', borderRadius: 10, boxShadow: '0 6px 18px rgba(0,0,0,0.25)', zIndex: 9999 }}>{notification}</div>
      )}

      {loading ? (
        <div style={{ padding: 32, color: '#6b7280', textAlign: 'center' }}>Cargando inventario...</div>
      ) : (
        <>
          {/* KPI cards */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))', gap: 14, marginBottom: 18 }}>
            <KpiCard label="Productos" sublabel={`${totalSKUs} variantes`} value={uniqueProducts} icon="📦" iconBg="#fff3e8" />
            <KpiCard label="Stock total" sublabel="Unidades disponibles" value={totalUnits} icon="📬" iconBg="#eff6ff" />
            <KpiCard label="Stock mínimo" sublabel="Unidades requeridas" value={totalMin} icon="🛡️" iconBg="#f3f0ff" />
            <KpiCard label="Bajo mínimo" sublabel="Variantes por reponer" value={belowMin.length} icon="⚠️" iconBg="#fff1f2" highlight={belowMin.length > 0} />
            {retail && <KpiCard label="Sin configurar" sublabel="Productos pendientes" value={unconfigured.length} icon="⚠️" iconBg="#fff3e8" highlight={unconfigured.length > 0} />}
            {retail && <KpiCard label="Configurados" sublabel="Productos con inventario" value={catalog.length - unconfigured.length} icon="✓" iconBg="#f0fdf4" />}
          </div>
          {retail && unconfigured.length > 0 && (
            <details style={{ background: '#fff', borderRadius: 14, padding: '16px 20px', marginBottom: 18, border: '1px solid #f3f4f6' }}>
              <summary style={{ cursor: 'pointer', fontWeight: 700, color: '#92400e' }}>Ver los {unconfigured.length} productos sin configurar</summary>
              <ul style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 8, paddingLeft: 22, marginBottom: 0 }}>
                {unconfigured.map(p => <li key={p.id}>{p.nombre}</li>)}
              </ul>
            </details>
          )}

          {/* ── Charts row ── */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginBottom: 18 }}>
            {/* Donut */}
            <div style={{ background: '#fff', borderRadius: 16, padding: '18px 20px', boxShadow: '0 2px 10px rgba(0,0,0,0.05)', minHeight: 220 }}>
              <div style={{ fontWeight: 800, fontSize: 16, marginBottom: 12, color: '#243041' }}>Estado del Inventario</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 36 }}>
                  <div style={{ width: 200, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <DonutChart total={rows.length} segments={[
                    { value: optimal.length, color: '#22c55e' },
                    { value: lowStock.length, color: '#f59e0b' },
                    { value: noStock.length, color: '#ef4444' },
                  ]} />
                </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 14, paddingTop: 0 }}>
                  {[
                    { label: 'Stock Óptimo', count: optimal.length, color: '#22c55e' },
                    { label: 'Stock Bajo', count: lowStock.length, color: '#f59e0b' },
                    { label: 'Sin Stock', count: noStock.length, color: '#ef4444' },
                  ].map(item => (
                    <div key={item.label} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                      <span style={{ width: 12, height: 12, borderRadius: '50%', background: item.color, flexShrink: 0, display: 'inline-block' }} />
                      <div>
                        <div style={{ fontWeight: 800, fontSize: 14, lineHeight: 1.1, color: '#243041' }}>{item.label}</div>
                        <div style={{ fontSize: 12, color: '#98a2b3', marginTop: 4 }}>{item.count} variantes ({rows.length ? Math.round(item.count / rows.length * 100) : 0}%)</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
            {/* Bar chart */}
            <div style={{ background: '#fff', borderRadius: 16, padding: '18px 20px', boxShadow: '0 2px 10px rgba(0,0,0,0.05)', minHeight: 220 }}>
              <div style={{ fontWeight: 800, fontSize: 13.5, marginBottom: 8, color: '#243041' }}>Stock por Categoría</div>
              <BarChart data={categoryData} maxVal={maxCatVal} />
            </div>
          </div>

          {/* ── Full inventory table ── */}
          <div style={{ background: '#fff', borderRadius: 16, padding: '20px 22px', boxShadow: '0 2px 12px rgba(0,0,0,0.06)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
              <div style={{ fontWeight: 800, fontSize: 16 }}>Detalle de Inventario ({rows.length})</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, color: '#6b7280' }}>
                <div>Mostrar</div>
                <select value={pageSize} onChange={e => { setPageSize(Number(e.target.value)); setCurrentPage(1); }} style={{ padding: '6px 8px', borderRadius: 8, border: '1px solid #e5e7eb', background: '#fff' }}>
                  <option value={10}>10</option>
                  <option value={20}>20</option>
                  <option value={50}>50</option>
                  <option value={0}>Todo</option>
                </select>
                {pageSize !== 0 && totalPages > 1 && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <button onClick={() => setCurrentPage(p => Math.max(1, p - 1))} disabled={currentPage === 1} style={{ padding: '6px 10px', borderRadius: 8, border: '1px solid #e5e7eb', background: '#fff', cursor: currentPage === 1 ? 'default' : 'pointer' }}>‹</button>
                    <div style={{ display: 'flex', gap: 6 }}>
                      {Array.from({ length: totalPages }).map((_, idx) => {
                        const pg = idx + 1
                        return (
                          <button key={pg} onClick={() => setCurrentPage(pg)} style={{ padding: '6px 10px', borderRadius: 8, border: currentPage === pg ? '1px solid #374151' : '1px solid #e5e7eb', background: currentPage === pg ? '#f3f4f6' : '#fff', fontWeight: currentPage === pg ? 700 : 500, cursor: 'pointer' }}>{pg}</button>
                        )
                      })}
                    </div>
                    <button onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))} disabled={currentPage === totalPages} style={{ padding: '6px 10px', borderRadius: 8, border: '1px solid #e5e7eb', background: '#fff', cursor: currentPage === totalPages ? 'default' : 'pointer' }}>›</button>
                  </div>
                )}
              </div>
            </div>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
                <thead>
                  <tr style={{ borderBottom: '2px solid #f3f4f6' }}>
                    {['ID', 'Nombre', 'Talla', 'Unidad', 'Stock', 'Mínimo', 'Estado'].map(h => (
                      <th key={h} style={{ textAlign: h === 'Stock' || h === 'Mínimo' ? 'right' : 'left', padding: '10px 12px', fontWeight: 700, color: '#374151', fontSize: 13 }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {displayedRows.map((r, i) => {
                    const st = getStatus(r)
                    const badgeStyle: React.CSSProperties = st === 'Óptimo'
                      ? { color: '#16a34a', background: '#f0fdf4', border: '1px solid #bbf7d0' }
                      : st === 'Bajo'
                      ? { color: '#d97706', background: '#fffbeb', border: '1px solid #fde68a' }
                      : { color: '#dc2626', background: '#fef2f2', border: '1px solid #fecaca' }
                    return (
                      <tr key={r.id + i} style={{ borderBottom: '1px solid #f9fafb' }}>
                        <td style={{ padding: '10px 12px', color: '#6b7280' }}>{r.id}</td>
                        <td style={{ padding: '10px 12px', fontWeight: 500 }}>{r.nombre}</td>
                        <td style={{ padding: '10px 12px', color: '#6b7280' }}>{r.talla || '—'}</td>
                        <td style={{ padding: '10px 12px', color: '#6b7280' }}>{r.unidad || '—'}</td>
                        <td style={{ padding: '10px 12px', textAlign: 'right', fontWeight: 600 }}>{r.stock_actual}</td>
                        <td style={{ padding: '10px 12px', textAlign: 'right', color: '#6b7280' }}>{r.stock_minimo}</td>
                        <td style={{ padding: '10px 12px' }}>
                          <span style={{ ...badgeStyle, padding: '3px 12px', borderRadius: 20, fontSize: 12, fontWeight: 700 }}>{st}</span>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
