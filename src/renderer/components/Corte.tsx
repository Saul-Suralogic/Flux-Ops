import RetailCashPanel from './RetailCashPanel'
import React, { useEffect, useState, useRef } from 'react'

function parseDbDate(s: any){
  if (!s) return null
  const str = String(s).trim()
  // ISO-like
  const iso = str.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (iso) return new Date(`${iso[1]}-${iso[2]}-${iso[3]}T00:00:00`)
  // dd/mm/yyyy
  const dmy = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/)
  if (dmy) return new Date(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]))
  // try Date parse
  try { const d = new Date(str); if (!Number.isNaN(d.getTime())) return new Date(d.getFullYear(), d.getMonth(), d.getDate()) } catch(e){}
  return null
}

function todayISO(){
  const d = new Date()
  const y = d.getFullYear(); const m = String(d.getMonth()+1).padStart(2,'0'); const day = String(d.getDate()).padStart(2,'0')
  return `${y}-${m}-${day}`
}

export default function Corte({ allSales = [], salesLoaded = false, ordersChangedAt = 0 }: { allSales?: any[]; salesLoaded?: boolean; ordersChangedAt?: number }){
  const [day, setDay] = useState<string>(todayISO())
  const [summary, setSummary] = useState<any>(null)
  const [sales, setSales] = useState<any[]>([])
  const [inventory, setInventory] = useState<any[]>([])
  const [notification, setNotification] = useState<string | null>(null)
  const fmt = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' })
  const containerRef = useRef<HTMLDivElement | null>(null)

  function showNotification(msg: string, ms = 4000){
    setNotification(msg)
    setTimeout(()=> setNotification(null), ms)
  }

  useEffect(() => {
    const nextSales = allSales || []
    setSales(nextSales)
    void refreshSummary(nextSales, day)
  }, [allSales, inventory, day])

  // load inventory once for low-stock calculations
  useEffect(() => {
    ;(async () => {
      try {
        const api = (window as any).api
        if (api && typeof api.getInventory === 'function') {
          const inv = await api.getInventory()
          setInventory(Array.isArray(inv) ? inv : [])
          return
        }
      } catch (e) {
        console.error('load inventory error', e)
      }
      setInventory([])
    })()
  }, [])

  useEffect(() => {
    if (!salesLoaded) return
    void refreshSummary(sales, day)
  }, [ordersChangedAt])

  function sameDay(d: Date | null, targetIso: string){
    if (!d) return false
    const [y,m,dd] = targetIso.split('-').map(Number)
    return d.getFullYear() === y && (d.getMonth()+1) === m && d.getDate() === dd
  }

  async function getCancelledOrdersCount(targetIso: string){
    try {
      const api = (window as any).api
      if (!api) return 0
      if (typeof api.getCancelledOrdersCount === 'function') {
        const count = await api.getCancelledOrdersCount(targetIso)
        return Number(count || 0)
      }
      if (typeof api.getOrders !== 'function') return 0
      const orders = await api.getOrders()
      return (orders || []).filter((order: any) => {
        if (!order || order.status !== 'cancelled') return false
        const cancelledDate = parseDbDate(order.cancelled_at || order.updated_at || order.created_at)
        return sameDay(cancelledDate, targetIso)
      }).length
    } catch (e) {
      console.error('getCancelledOrdersCount error', e)
      return 0
    }
  }

  function computeSummary(rows: any[], targetIso: string, cancelledCount = 0){
    const filtered = rows.filter(r => {
      const d = parseDbDate(r.retail_local_date || r.created_at || r.createdAt || r.date)
      return sameDay(d, targetIso)
    })
    let total = 0
    let cashCents=0, cardCents=0, unknownCents=0
    const receiptTotals=new Map<string,{amount:number;receipt:any}>()
    const ticketIds = new Set<string>()
    let discountedProducts = 0
    const byProduct: Record<string, { qty: number; revenue: number }> = {}
    const discountedOrders = new Set<string>()
    for (const s of filtered){
      const t = Number(s.total || 0)
      total += t
      const key=String(s.ticket_id||s.id)
      const entry=receiptTotals.get(key)||{amount:0,receipt:s.retail_receipt}
      entry.amount+=Math.round(t*100);receiptTotals.set(key,entry)
      ticketIds.add(String(s.ticket_id || s.id || ''))
      const pname = (s.product || s.product_nombre || ('id:'+String(s.product_id)))
      const qty = Number(s.cantidad || s.qty || 1)
      const courtesyPercent = Number(s.courtesy_percent || s.courtesyPercent || 0)
      if (!byProduct[pname]) byProduct[pname] = { qty: 0, revenue: 0 }
      byProduct[pname].qty += qty
      byProduct[pname].revenue += t
      if (courtesyPercent > 0) {
        discountedProducts += qty
        const orderName = String(s.order_name || s.customer_name || s.customerName || '').trim()
        discountedOrders.add(orderName || `sale-${String(s.id || '')}`)
      }
    }
    for(const entry of receiptTotals.values()){
      try{const r=JSON.parse(entry.receipt);const cash=Math.round(r.cash*100)-Math.round(r.change*100),card=Math.round(r.card*100);if(!Number.isSafeInteger(cash)||!Number.isSafeInteger(card)||cash<0||card<0||cash+card!==entry.amount)throw Error('Pago no conciliado');cashCents+=cash;cardCents+=card}catch{unknownCents+=entry.amount}
    }
    const products = Object.entries(byProduct).map(([name, v]) => ({ name, qty: v.qty, revenue: v.revenue })).sort((a,b)=>b.qty - a.qty)
    // compute low-stock products: default threshold of 3 units above minimum
    const threshold = 3
    let lowStockCount = 0
    try {
      for (const p of (inventory || [])) {
        const actual = Number(p.stock_actual ?? p.stockActual ?? p.stock ?? 0)
        const minimum = Number(p.stock_minimo ?? p.stockMinimo ?? p.stock_min ?? 0)
        if (Number.isNaN(actual) || Number.isNaN(minimum)) continue
        if (actual <= minimum) { lowStockCount += 1; continue }
        if ((actual - minimum) <= threshold) lowStockCount += 1
      }
    } catch (e) { lowStockCount = 0 }

    // compute previous day total and growth percent vs previous day
    let prevTotal = 0
    try {
      const [y,m,dd] = targetIso.split('-').map(Number)
      const targetDate = new Date(y, m-1, dd)
      const prevDate = new Date(targetDate.getTime() - (24 * 60 * 60 * 1000))
      const prevIso = `${prevDate.getFullYear()}-${String(prevDate.getMonth()+1).padStart(2,'0')}-${String(prevDate.getDate()).padStart(2,'0')}`
      for (const r of rows) {
        const d = parseDbDate(r.retail_local_date || r.created_at || r.createdAt || r.date)
        if (!d) continue
        const [ry,rm,rday] = [d.getFullYear(), d.getMonth()+1, d.getDate()]
        const rowIso = `${ry}-${String(rm).padStart(2,'0')}-${String(rday).padStart(2,'0')}`
        if (rowIso === prevIso) prevTotal += Number(r.total || 0)
      }
    } catch (e) { prevTotal = 0 }

    let growthPercent: number | null = null
    if (prevTotal > 0) {
      growthPercent = ((total - prevTotal) / prevTotal) * 100
    }

    setSummary({ total, cash:cashCents/100, card:cardCents/100, unknown:unknownCents/100, count: ticketIds.size, products, filtered, discountedProducts, discountedOrdersCount: discountedOrders.size, lowStockCount, cancelledCount, prevTotal, growthPercent })
  }

  async function refreshSummary(rows: any[], targetIso: string){
    const cancelledCount = await getCancelledOrdersCount(targetIso)
    computeSummary(rows, targetIso, cancelledCount)
  }

  function handleApply(){
    void refreshSummary(sales, day)
  }

  function buildReportHtml(targetDay: string, summaryObj: any) {
    if (!summaryObj) return ''
    const headerStyle = 'font-size:18px;font-weight:700;margin-bottom:8px'
    const style = `
      body{font-family: Arial, sans-serif;color:#111;background:#fff;padding:16px}
      .header{display:flex;justify-content:space-between;align-items:center;margin-bottom:12px}
      .meta{font-size:14px}
      table{width:100%;border-collapse:collapse;font-size:12px;margin-top:12px}
      table th, table td{padding:8px 10px;border:1px solid #eee;text-align:left}
      .totals{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:10px;margin-top:8px}
      .totals .item{padding:8px 10px;border-radius:8px;background:#f8f8f8;font-size:12px}
    `
    const productsRows = (summaryObj.products || []).map((p:any) => `
      <tr>
        <td>${escapeHtml(p.name)}</td>
        <td style="text-align:right">${p.qty}</td>
        <td style="text-align:right">${fmt.format(Number(p.revenue||0))}</td>
      </tr>
    `).join('')
    const detailRows = (summaryObj.filtered || []).map((r:any) => {
      const d = parseDbDate(r.retail_local_date || r.created_at || r.createdAt || r.date)
      const formattedDate = d
        ? `${String(d.getDate()).padStart(2,'0')}/${String(d.getMonth()+1).padStart(2,'0')}/${d.getFullYear()}`
        : String(r.created_at || r.createdAt || '')
      return `
        <tr>
          <td>${escapeHtml(r.order_name || r.customer_name || r.customerName || 'Sin nombre')}</td>
          <td>${escapeHtml(r.product || r.product_nombre || ('#'+String(r.product_id)))}</td>
          <td style="text-align:right">${Number(r.cantidad || r.qty || 1)}</td>
          <td style="text-align:right">${fmt.format(Number(r.total || 0))}</td>
          <td>${escapeHtml(formattedDate)}</td>
        </tr>
      `
    }).join('')
    // prepare data for chart (use products summary: labels + quantities)
    const chartLabels = JSON.stringify((summaryObj.products || []).map((p:any) => String(p.name)))
    const chartData = JSON.stringify((summaryObj.products || []).map((p:any) => Number(p.qty || 0)))

    const html = `<!doctype html><html><head><meta charset="utf-8"><title>Corte ${targetDay}</title><style>${style}
      /* canvas sizing */
      #chart-wrap{width:100%;max-width:900px;margin-top:12px}
      #salesChart{width:100%;height:320px}
    </style></head><body>
      <div class="header"><div><div style="${headerStyle}">Corte - ${targetDay}</div><div class="meta">Ventas totales: <strong>${fmt.format(summaryObj.total||0)}</strong></div></div><div class="meta">Tickets: <strong>${summaryObj.count||0}</strong></div></div>
      <div class="totals">
        <div class="item">Ventas totales: <strong>${fmt.format(summaryObj.total||0)}</strong></div>
        <div class="item">Tickets: <strong>${summaryObj.count||0}</strong></div>
        <div class="item">Productos vendidos: <strong>${summaryObj.products.length||0}</strong></div>
        <div class="item">Productos con descuento: <strong>${summaryObj.discountedProducts||0}</strong></div>
        <div class="item">Productos por agotarse: <strong>${summaryObj.lowStockCount||0}</strong></div>
        <div class="item">Crecimiento: <strong>${(typeof summaryObj.growthPercent === 'number' && Number.isFinite(summaryObj.growthPercent)) ? (summaryObj.growthPercent > 0 ? '▲ ' : (summaryObj.growthPercent < 0 ? '▼ ' : '')) + (Math.abs(Number(summaryObj.growthPercent)).toFixed(1) + '%') : '—'}</strong></div>
      </div>
      <h4 style="margin-top:18px">Detalle de ventas (${summaryObj.filtered?.length || 0})</h4>
      <table>
        <thead>
          <tr>
            <th>Nombre del pedido</th>
            <th>Producto</th>
            <th style="text-align:right">Cantidad</th>
            <th style="text-align:right">Total</th>
            <th>Fecha</th>
          </tr>
        </thead>
        <tbody>${detailRows}</tbody>
      </table>

      <!-- Reemplaza la tabla de detalle por una gráfica de barras -->
      <h4 style="margin-top:18px">Gráfica de productos vendidos</h4>
      <div id="chart-wrap"><canvas id="salesChart"></canvas></div>

      <!-- Chart.js via CDN -->
      <script src="https://cdn.jsdelivr.net/npm/chart.js"></script>
      <script>
        (function(){
          const labels = ${chartLabels};
          const data = ${chartData};
          function render(){
            try{
              const ctx = document.getElementById('salesChart').getContext('2d');
              // determine sensible max: at least 6 (was topping at 3 previously)
              const maxVal = Math.max.apply(null, data.concat(6));
              new Chart(ctx, {
                type: 'bar',
                data: {
                  labels: labels,
                  datasets: [{
                    label: 'Cantidad vendida',
                    data: data,
                    backgroundColor: '#3f3939',
                    borderColor: '#292525'
                  }]
                },
                options: {
                  responsive: true,
                  maintainAspectRatio: false,
                  scales: { y: { beginAtZero: true, max: maxVal } }
                }
              });
            }catch(e){ console.error('chart render error', e) }
          }
          if (document.readyState === 'complete' || document.readyState === 'interactive') setTimeout(render, 50); else document.addEventListener('DOMContentLoaded', render);
        })();
      </script>
      <p>Efectivo neto: ${fmt.format(summaryObj.cash||0)} · Tarjeta: ${fmt.format(summaryObj.card||0)} · Sin desglose verificado: ${fmt.format(summaryObj.unknown||0)}</p>
    </body></html>`
    return html
  }

  function escapeHtml(input: any){
    const s = input == null ? '' : String(input)
    return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\"/g,'&quot;').replace(/'/g,'&#39;')
  }

  async function handleExport(){
    try{
      // build printable HTML from the computed summary for the selected day
      if (!summary) { showNotification('No hay datos para el día seleccionado'); return }
      const html = buildReportHtml(day, summary)
      const filename = `corte-${day}.pdf`
      if (!(window as any).api || typeof (window as any).api.saveReportPdf !== 'function') {
        showNotification('API de exportación no disponible en preload.js')
        return
      }
      const res = await (window as any).api.saveReportPdf(html, filename)
      if (res && res.success) showNotification('PDF guardado en: ' + res.filePath)
      else if (res && res.canceled) {/* user cancelled save */}
      else showNotification('Error generando PDF: ' + (res && res.error ? String(res.error) : 'desconocido'))
    }catch(e){ console.error('export PDF error', e); showNotification('Error exportando PDF') }
  }

  return (
    <div className="corte">
      <div className="panel-header"><strong>Corte</strong></div>
      <div style={{padding:12}}>
          <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:12,marginBottom:12,flexWrap:'wrap'}} ref={containerRef}>
          <div style={{display:'flex',alignItems:'center',gap:8}}>
            <label style={{fontWeight:700,color:'var(--muted-dark)'}}>Día</label>
            <input type="date" value={day} onChange={(e)=>setDay(e.target.value)} />
            <button className="btn" onClick={handleApply}>Ver corte</button>
          </div>
            <div style={{display:'flex',gap:8}}>
            <button className="btn ghost" onClick={handleExport}>Exportar reporte</button>
            <button className="btn" onClick={async () => {
                try {
                  if (!summary) { showNotification('No hay datos para el día seleccionado'); return }
                  const html = buildReportHtml(day, summary)

                  // Try IPC print first (main process)
                  if ((window as any).api && typeof (window as any).api.printReport === 'function') {
                    const res = await (window as any).api.printReport(html)
                    if (!res || !res.success) {
                      console.error('printReport failed', res)
                      showNotification('Error abriendo diálogo de impresión: ' + (res && res.error ? String(res.error) : 'desconocido'))
                    }
                    return
                  }

                  // Renderer fallback: open new window with HTML and call print()
                  const w = window.open('', '_blank', 'width=900,height=700')
                  if (!w) { showNotification('No se pudo abrir la ventana de impresión'); return }
                  w.document.open()
                  w.document.write(html)
                  w.document.close()
                  // Try to print when content is ready
                  const doPrint = () => {
                    try { w.focus(); w.print(); } catch (err) { console.error('print fallback error', err); showNotification('Error al imprimir: ' + String(err)) }
                  }
                  w.onload = () => { doPrint(); setTimeout(()=>{ try{ w.close() }catch(e){} }, 600) }
                  // safety: call print after short timeout if onload didn't fire
                  setTimeout(() => { if (!w.closed) doPrint() }, 700)
                } catch (e) { console.error('print action failed', e); showNotification('Error al imprimir') }
              }}>Imprimir</button>
          </div>
        </div>

        {notification && (
          <div style={{position:'fixed',right:18,bottom:18,background:'#111',color:'#fff',padding:'10px 14px',borderRadius:8,boxShadow:'0 6px 18px rgba(0,0,0,0.25)',zIndex:9999}}>
            {notification}
          </div>
        )}

        <RetailCashPanel revision={allSales}/>
        {!salesLoaded && <div>Cargando...</div>}

        {salesLoaded && summary && (
          <>
            <div className="corte-payments" style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(180px,1fr))',gap:14,marginTop:24,marginBottom:18}}>
              {([{label:'Efectivo neto',value:summary.cash,color:'#15803d',bg:'#dcfce7',path:'M3 6h18v12H3z M12 9v6 M6 12h1 M17 12h1'},{label:'Tarjeta',value:summary.card,color:'#2563eb',bg:'#dbeafe',path:'M3 5h18v14H3z M3 10h18 M6 15h4'},{label:'Sin desglose verificado',value:summary.unknown,color:summary.unknown?'#b45309':'#15803d',bg:summary.unknown?'#fef3c7':'#dcfce7',path:summary.unknown?'M12 3l9 17H3z M12 9v4 M12 16v1':'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20 M7 12l3 3 7-7'}]).map(k=><div key={k.label} className="panel" style={{padding:'18px 16px',minHeight:84,display:'flex',alignItems:'center',gap:14,boxSizing:'border-box'}}>
                <span style={{width:42,height:42,borderRadius:'50%',background:k.bg,color:k.color,display:'grid',placeItems:'center',flexShrink:0}}><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={k.path}/></svg></span>
                <div style={{minWidth:0,display:'flex',flexDirection:'column',gap:7}}><span className="small-muted" style={{fontSize:12}}>{k.label}</span><strong style={{fontSize:22,lineHeight:1.2,fontVariantNumeric:'tabular-nums',overflowWrap:'anywhere'}}>{fmt.format(Number(k.value))}</strong></div>
              </div>)}
            </div>
            <div className="summary-cards" style={{display:'grid',gap:10,marginBottom:4,gridTemplateColumns:'repeat(auto-fit, minmax(112px, 1fr))'}}>
              <div className="panel" style={{padding:'12px 6px',minHeight:100,textAlign:'center',display:'flex',alignItems:'center',justifyContent:'center'}}>
                <div style={{display:'flex',flexDirection:'column',alignItems:'center',gap:4}}>
                  <div style={{width:28,height:28,display:'flex',alignItems:'center',justifyContent:'center',background:'rgba(34,197,94,0.08)',borderRadius:'50%',marginBottom:4}}>
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                      <rect x="2" y="7" width="20" height="10" rx="2" stroke="#16A34A" strokeWidth="1.2" fill="#ECFDF5"/>
                      <path d="M8 12c0-1.105.895-2 2-2s2 .895 2 2-.895 2-2 2-2-.895-2-2z" fill="#16A34A"/>
                      <path d="M14 10v-2" stroke="#16A34A" strokeWidth="1.2" strokeLinecap="round"/>
                    </svg>
                  </div>
                  <div style={{fontSize:18,fontWeight:700,lineHeight:1.2}}>{fmt.format(summary.total || 0)}</div>
                  <div className="small-muted" style={{fontSize:11}}>Ventas totales</div>
                </div>
              </div>

              <div className="panel" style={{padding:'12px 6px',minHeight:100,textAlign:'center',display:'flex',alignItems:'center',justifyContent:'center'}}>
                <div style={{display:'flex',flexDirection:'column',alignItems:'center',gap:4}}>
                  <div style={{width:28,height:28,display:'flex',alignItems:'center',justifyContent:'center',background:'rgba(59,130,246,0.06)',borderRadius:'50%',marginBottom:4}}>
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                      <path d="M3 7h18v10H3z" stroke="#2563EB" strokeWidth="1.2" fill="#EFF6FF"/>
                      <path d="M7 11h6" stroke="#2563EB" strokeWidth="1.6" strokeLinecap="round"/>
                    </svg>
                  </div>
                  <div style={{fontSize:18,fontWeight:700,lineHeight:1.2}}>{summary.count}</div>
                  <div className="small-muted" style={{fontSize:11}}>Tickets</div>
                </div>
              </div>

              <div className="panel" style={{padding:'12px 6px',minHeight:100,textAlign:'center',display:'flex',alignItems:'center',justifyContent:'center'}}>
                <div style={{display:'flex',flexDirection:'column',alignItems:'center',gap:4}}>
                  <div style={{width:28,height:28,display:'flex',alignItems:'center',justifyContent:'center',background:'rgba(234,179,8,0.06)',borderRadius:'50%',marginBottom:4}}>
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                      <path d="M4 7h16v10H4z" stroke="#B45309" strokeWidth="1.2" fill="#FFFBEB"/>
                      <path d="M8 12h8" stroke="#B45309" strokeWidth="1.6" strokeLinecap="round"/>
                    </svg>
                  </div>
                  <div style={{fontSize:18,fontWeight:700,lineHeight:1.2}}>{summary.products.length}</div>
                  <div className="small-muted" style={{fontSize:11}}>Productos vendidos</div>
                </div>
              </div>

              <div className="panel" style={{padding:'12px 6px',minHeight:100,textAlign:'center',display:'flex',alignItems:'center',justifyContent:'center'}}>
                <div style={{display:'flex',flexDirection:'column',alignItems:'center',gap:4}}>
                  <div style={{width:28,height:28,display:'flex',alignItems:'center',justifyContent:'center',background:'rgba(244,114,182,0.08)',borderRadius:'50%',marginBottom:4}}>
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                      <path d="M12 4l7 4v8l-7 4-7-4V8l7-4z" stroke="#DB2777" strokeWidth="1.2" fill="#FDF2F8"/>
                      <path d="M9 12h6" stroke="#DB2777" strokeWidth="1.6" strokeLinecap="round"/>
                    </svg>
                  </div>
                  <div style={{fontSize:18,fontWeight:700,lineHeight:1.2}}>{summary.discountedProducts || 0}</div>
                  <div className="small-muted" style={{fontSize:11}}>Productos con descuento</div>
                </div>
              </div>

              <div className="panel" style={{padding:'12px 6px',minHeight:100,textAlign:'center',display:'flex',alignItems:'center',justifyContent:'center'}}>
                <div style={{display:'flex',flexDirection:'column',alignItems:'center',gap:4}}>
                  <div style={{width:28,height:28,display:'flex',alignItems:'center',justifyContent:'center',background:'rgba(14,165,233,0.08)',borderRadius:'50%',marginBottom:4}}>
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                      <path d="M6 7h12a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2z" stroke="#0284C7" strokeWidth="1.2" fill="#F0F9FF"/>
                      <path d="M8 11h8" stroke="#0284C7" strokeWidth="1.6" strokeLinecap="round"/>
                      <path d="M8 14h5" stroke="#0284C7" strokeWidth="1.6" strokeLinecap="round"/>
                    </svg>
                  </div>
                  <div style={{fontSize:18,fontWeight:700,lineHeight:1.2}}>{summary.lowStockCount || 0}</div>
                  <div className="small-muted" style={{fontSize:11}}>Productos por agotarse</div>
                </div>
              </div>

              <div className="panel" style={{padding:'12px 6px',minHeight:100,textAlign:'center',display:'flex',alignItems:'center',justifyContent:'center'}}>
                <div style={{display:'flex',flexDirection:'column',alignItems:'center',gap:4}}>
                  <div style={{width:28,height:28,display:'flex',alignItems:'center',justifyContent:'center',background:'rgba(239,68,68,0.10)',borderRadius:'50%',marginBottom:4}}>
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                      <circle cx="12" cy="12" r="8" stroke="#DC2626" strokeWidth="1.4" fill="#FEF2F2"/>
                      <path d="M12 6v6" stroke="#DC2626" strokeWidth="1.8" strokeLinecap="round"/>
                      <path d="M9 13l3-3 3 3" stroke="#DC2626" strokeWidth="1.8" strokeLinecap="round" fill="none"/>
                    </svg>
                  </div>
                  {(() => {
                    const g = Number(summary.growthPercent ?? NaN)
                    if (!Number.isFinite(g)) return <div style={{fontSize:18,fontWeight:700,lineHeight:1.2}}>—</div>
                    const up = g >= 0
                    const color = up ? '#16A34A' : '#DC2626'
                    const symbol = up ? '▲' : '▼'
                    return <div style={{fontSize:18,fontWeight:700,lineHeight:1.2,color}}>{symbol} {Math.abs(g).toFixed(1)}%</div>
                  })()}
                  <div className="small-muted" style={{fontSize:11}}>Crecimiento</div>
                </div>
              </div>
            </div>

            <div style={{display:'flex',gap:12,alignItems:'flex-start',flexWrap:'wrap'}}>
              <div style={{flex:1, padding:0}}>
                <div className="panel" style={{padding:12}}>
                  <h4 style={{margin:0,textAlign:'left'}}>Detalle de ventas ({summary.filtered.length})</h4>
                  <div style={{marginTop:8,maxHeight:440,overflow:'auto',background:'#fff'}}>
                    <table className="corte-table" style={{width:'100%', tableLayout: 'fixed', borderCollapse: 'collapse'}}>
                      <thead>
                        <tr>
                            <th style={{background:'#fff',position:'sticky',top:0,zIndex:2}}>Nombre del pedido</th>
                          <th style={{background:'#fff',position:'sticky',top:0,zIndex:2}}>Producto</th>
                          <th style={{background:'#fff',position:'sticky',top:0,zIndex:2}}>Cantidad</th>
                          <th style={{background:'#fff',position:'sticky',top:0,zIndex:2}}>Total</th>
                          <th style={{background:'#fff',position:'sticky',top:0,zIndex:2}}>Fecha</th>
                        </tr>
                      </thead>
                      <tbody>
                        {summary.filtered.map((r:any)=> (
                          <tr key={r.id}>
                            <td style={{maxWidth:220,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{r.order_name || r.customer_name || r.customerName || 'Sin nombre'}</td>
                            <td style={{maxWidth:300,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{r.product || r.product_nombre || ('#'+String(r.product_id))}</td>
                            <td>{r.cantidad || r.qty || 1}</td>
                            <td>{fmt.format(Number(r.total||0))}</td>
                            <td>{(function(){
                              const d = parseDbDate(r.retail_local_date || r.created_at || r.createdAt || r.date)
                              if (!d) return (r.created_at || r.createdAt || '')
                              const dd = String(d.getDate()).padStart(2,'0')
                              const mm = String(d.getMonth()+1).padStart(2,'0')
                              const yyyy = d.getFullYear()
                              return `${dd}/${mm}/${yyyy}`
                            })()}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              {/* Top productos eliminado por petición del usuario */}
            </div>
          </>
        )}

        {salesLoaded && !summary && <div className="small-muted">Sin datos para mostrar</div>}
      </div>
    </div>
  )
}
