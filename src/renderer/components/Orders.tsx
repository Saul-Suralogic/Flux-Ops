import React, { useEffect, useState } from 'react'

type Item = { product_id: number; name: string; price: number; qty: number; image_url?: string; key?: string; options?: any }

type OrderRow = { id: number; items: Item[]; total: number; original_total?: number; discount_percent?: number; delivery_fee?: number; delivery_range?: string; customer_name?: string; payment_method?: 'efectivo' | 'terminal' | 'mixto'; is_delivery: number; table_id?: number|null; status: string; created_at: string; updated_at?: string; confirmed_at?: string }

type LoggedUser = { id?: number; username?: string; role?: string; staff_id?: number | null; staff_nombre?: string | null } | null

export default function Orders({ user, onEditOrder, activeOrderId }: { user?: LoggedUser; onEditOrder?: (order: OrderRow) => boolean; activeOrderId?: number | null }) {
  const [orders, setOrders] = useState<OrderRow[]>([])
  const [loading, setLoading] = useState(false)
  const [processingIds, setProcessingIds] = useState<number[]>([])
  const [now, setNow] = useState<number>(Date.now())
  const [previewOrder, setPreviewOrder] = useState<OrderRow | null>(null)
  const visibleOrders = orders.filter(order => order.id !== activeOrderId)

  function computeOrderTotal(items: Item[]) {
    const eligibleSushis = [
      'cosmo ebi', 'cosmo chick', 'mexico nice', 'crab roll', 'steak roll', 'jessi roll', 'california', 'furikake ebi', 'vegan roll', 'mark roll', 'chipotle roll'
    ]
    const excluded = ['boneless roll', 'roca roll', 'itachi fire roll', 'sasuke amaterasu roll', 'naruto fire roll']
    const units: Array<{ price: number; name: string }> = []

    for (const it of items) {
      for (let k = 0; k < it.qty; k++) units.push({ price: it.price, name: (it.name || '').toLowerCase() })
    }

    const eligibleIdx: number[] = []
    units.forEach((u, idx) => {
      const isExcluded = excluded.some(ex => u.name.includes(ex))
      const isEligible = eligibleSushis.some(s => u.name.includes(s))
      if (isEligible && !isExcluded) eligibleIdx.push(idx)
    })

    const pairs = Math.floor(eligibleIdx.length / 2)
    const paired = new Set<number>()
    for (let i = 0; i < pairs * 2; i++) paired.add(eligibleIdx[i])

    let total = pairs * 170
    for (let i = 0; i < units.length; i++) {
      if (paired.has(i)) continue
      total += units[i].price
    }
    return total
  }

  function parseOrderDate(value?: string | null) {
    if (!value) return null
    const raw = String(value).trim()
    const dmy = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/)
    if (dmy) {
      const day = Number(dmy[1])
      const month = Number(dmy[2]) - 1
      const year = Number(dmy[3])
      const hours = Number(dmy[4] || 0)
      const minutes = Number(dmy[5] || 0)
      const seconds = Number(dmy[6] || 0)
      return new Date(year, month, day, hours, minutes, seconds)
    }
    const sqlUtc = raw.match(/^(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2})(?::(\d{2}))?$/)
    if (sqlUtc) {
      const year = Number(sqlUtc[1])
      const month = Number(sqlUtc[2]) - 1
      const day = Number(sqlUtc[3])
      const hours = Number(sqlUtc[4])
      const minutes = Number(sqlUtc[5])
      const seconds = Number(sqlUtc[6] || 0)
      return new Date(Date.UTC(year, month, day, hours, minutes, seconds))
    }
    const parsed = new Date(raw)
    return Number.isNaN(parsed.getTime()) ? null : parsed
  }

  function hasExplicitTime(value?: string | null) {
    if (!value) return false
    return /\d{1,2}:\d{2}/.test(String(value)) || /T\d{2}:\d{2}/.test(String(value))
  }

  function getOrderStartDate(order: OrderRow) {
    const createdDate = parseOrderDate(order.created_at)
    if (createdDate && hasExplicitTime(order.created_at)) return createdDate
    const updatedDate = parseOrderDate(order.updated_at || null)
    if (updatedDate) return updatedDate
    return createdDate
  }

  async function load() {
    try {
      const arr = await (window as any).api.getOrders()
      const list = Array.isArray(arr) ? arr.slice() : []
      // Group: pending orders first (newest first), then others (completed/cancelled) newest first
      const pending = list.filter((o: OrderRow) => String(o.status || 'pending') === 'pending')
      const others = list.filter((o: OrderRow) => String(o.status || '') !== 'pending')
      const byCreatedDesc = (a: OrderRow, b: OrderRow) => {
        try {
          const ta = a && a.created_at ? (parseOrderDate(a.created_at)?.getTime() || 0) : 0
          const tb = b && b.created_at ? (parseOrderDate(b.created_at)?.getTime() || 0) : 0
          return tb - ta
        } catch (e) { return 0 }
      }
      pending.sort(byCreatedDesc)
      others.sort(byCreatedDesc)
      setOrders([...pending, ...others])
    } catch (e) { setOrders([]) }
  }

  useEffect(() => { void load() }, [])

  // tick every second so elapsed timers update in the UI
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])

  // subscribe to main-process orders updates (from Firestore realtime listener)
  useEffect(() => {
    if ((window as any).api && typeof (window as any).api.onOrdersUpdated === 'function') {
      const unsub = (window as any).api.onOrdersUpdated(() => { void load() })
      return () => { try { unsub && unsub() } catch (e) {} }
    }
    return () => {}
  }, [])

  function formatElapsed(seconds: number){
    if (!Number.isFinite(seconds) || seconds < 0) return '--:--'
    const m = Math.floor(seconds / 60).toString().padStart(2,'0')
    const s = Math.floor(seconds % 60).toString().padStart(2,'0')
    return `${m}:${s}`
  }

  function formatMoney(value: number) {
    return `$${Number(value || 0).toFixed(2)}`
  }

  function formatTicketDate(value?: string) {
    const d = value ? parseOrderDate(value) : new Date()
    if (!d || Number.isNaN(d.getTime())) return ''
    return `${d.toLocaleDateString()} ${d.toLocaleTimeString()}`
  }

  function getTicketNumber(order: OrderRow) {
    return String(order.id).padStart(6, '0')
  }

  function escapeHtml(value: string) {
    return String(value || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  }

  function buildPrintableTicketHtml(order: OrderRow) {
    const originalTotal = Number(order.original_total ?? order.total ?? 0)
    const discountPercent = Number(order.discount_percent || 0)
    const discountAmount = Number(((originalTotal * discountPercent) / 100).toFixed(2))
    const deliveryFee = Number(order.delivery_fee || 0)
    const itemsHtml = order.items.map((it) => {
      const optionsText = it.options
        ? (typeof it.options === 'object'
            ? `${it.options.salsa || ''}${it.options.extra ? ' + extra' : ''}`.trim()
            : String(it.options))
        : ''

      return `
        <div class="item-row">
          <div class="item-main">
            <div class="item-name">${escapeHtml(it.name)}</div>
            <div class="item-total">${formatMoney(it.price * it.qty)}</div>
          </div>
          <div class="item-meta">
            <span>${it.qty} x ${formatMoney(it.price)}</span>
            <span>${escapeHtml(optionsText)}</span>
          </div>
        </div>
      `
    }).join('')

    return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>Ticket ${escapeHtml(getTicketNumber(order))}</title>
    <style>
      @page { size: 58mm auto; margin: 0; }
      html, body { width: 58mm; margin: 0; padding: 0; background: #fff; color: #000; }
      body { font-family: Consolas, "Lucida Console", "Courier New", monospace; font-weight: 600; -webkit-print-color-adjust: exact; print-color-adjust: exact; text-rendering: geometricPrecision; }
      .ticket { box-sizing: border-box; width: 42mm; margin: 0 0 0 3mm; padding: 1.6mm 0.8mm 2.6mm; font-size: 8.8px; line-height: 1.24; color: #000; overflow: hidden; }
      .center { text-align: center; }
      .sep { border-top: 1px dashed #000; margin: 6px 0; }
      .row { display: flex; justify-content: space-between; align-items: flex-start; gap: 2px; width: 100%; }
      .label { white-space: nowrap; font-weight: 700; flex: 0 1 auto; }
      .value { text-align: right; font-weight: 700; flex: 0 0 auto; max-width: 14mm; white-space: nowrap; overflow: hidden; }
      .item-row { margin-bottom: 6px; }
      .item-main, .item-meta { display: flex; justify-content: space-between; align-items: flex-start; gap: 2px; width: 100%; }
      .item-name { padding-right: 4px; font-weight: 700; }
      .item-total { white-space: nowrap; font-weight: 700; }
      .item-meta { color: #000; font-size: 8.1px; }
      .total { font-size: 13px; font-weight: 800; }
    </style>
  </head>
  <body>
    <div class="ticket">
      <div class="center">
        <div style="font-size:15px;font-weight:800;letter-spacing:0.4px;">DARK KITCHEN</div>
        <div style="font-size:8.8px;font-weight:700;">Guadalupe, N.L.</div>
        <div style="font-size:8.8px;font-weight:700;">Ticket de pedido</div>
      </div>
      <div class="sep"></div>
      <div class="row"><span class="label">FOLIO</span><span class="value">${escapeHtml(getTicketNumber(order))}</span></div>
      <div class="row"><span class="label">FECHA</span><span class="value">${escapeHtml(formatTicketDate(order.created_at))}</span></div>
      <div class="row"><span class="label">TIPO</span><span class="value">${order.is_delivery ? 'DOMICILIO' : 'RECOGER'}</span></div>
      <div class="row"><span class="label">CLIENTE</span><span class="value">${escapeHtml(String(order.customer_name || '').trim() || 'GENERAL')}</span></div>
      <div class="row"><span class="label">CAJERO</span><span class="value">${escapeHtml(String(user?.username || user?.staff_nombre || '---').toUpperCase())}</span></div>
      <div class="row"><span class="label">PAGO</span><span class="value">${escapeHtml(String(order.payment_method || 'efectivo').toUpperCase())}</span></div>
      <div class="sep"></div>
      <div class="row" style="font-weight:800;"><span>DESCRIPCION</span><span>IMPORTE</span></div>
      <div style="margin-top:6px;">${itemsHtml}</div>
      <div class="sep"></div>
      <div class="row"><span>SUBTOTAL</span><span>${formatMoney(originalTotal)}</span></div>
      ${discountPercent > 0 ? `<div class="row"><span>CORTESIA ${discountPercent}%</span><span>-${formatMoney(discountAmount)}</span></div>` : ''}
      ${deliveryFee > 0 ? `<div class="row"><span>DOMICILIO</span><span>${formatMoney(deliveryFee)}</span></div>` : ''}
      <div class="sep"></div>
      <div class="row total"><span>TOTAL</span><span>${formatMoney(Number(order.total || 0))}</span></div>
      <div class="sep"></div>
      <div class="center">
        <div>GRACIAS POR TU COMPRA</div>
        <div style="margin-top:6px;">DARK KITCHEN</div>
      </div>
    </div>
  </body>
</html>`
  }

  async function printOrderTicket(order: OrderRow) {
    try {
      const html = buildPrintableTicketHtml(order)

      if ((window as any).api && typeof (window as any).api.printReport === 'function') {
        const res = await (window as any).api.printReport(html)
        if (!res || !res.success) {
          throw new Error(res && res.error ? String(res.error) : 'No se pudo imprimir el ticket')
        }
        return true
      }

      const w = window.open('', '_blank', 'width=420,height=700')
      if (!w) throw new Error('No se pudo abrir la ventana de impresión')
      w.document.open()
      w.document.write(html)
      w.document.close()
      w.focus()
      w.onload = () => {
        try { w.print() } catch {}
      }
      return true
    } catch (err) {
      console.error('printOrderTicket error', err)
      alert('El pedido se confirmó, pero no se pudo imprimir el ticket.')
      return false
    }
  }

  async function confirmOrder(o: OrderRow) {
    if (!o || o.status !== 'pending') return
    setLoading(true)
    setProcessingIds(ids => Array.from(new Set([...ids, o.id])))
    try {
      const ticketRes = await (window as any).api.createTicket({
        customer_name: String(o.customer_name || '').trim(),
        payment_method: String(o.payment_method || 'efectivo'),
        is_delivery: o.is_delivery ? 1 : 0,
        delivery_range: o.is_delivery ? String(o.delivery_range || '') : '',
        courtesy_percent: Number(o.discount_percent || 0),
        delivery_fee: Number(o.delivery_fee || 0),
        items_count: o.items.reduce((acc, item) => acc + Number(item.qty || 0), 0),
        total: Number(o.total || 0),
        products_snapshot: o.items.map(item => ({
          product_id: item.product_id,
          name: item.name,
          qty: item.qty,
          price: item.price,
          options: item.options || null
        }))
      })
      if (!ticketRes || !ticketRes.success || !ticketRes.ticket?.id) {
        alert('No se pudo crear el ticket de la cuenta')
        return
      }
      const parentTicketId = Number(ticketRes.ticket.id)

      // create unit-level sales so we can apply sushi-pair promo across items
      const saleIds: number[] = []
      const units: Array<{ product_id: number; name: string; price: number; category?: string | null }> = []
      for (const it of o.items) {
        const category = (it as any).category || (it as any).categoria || null
        for (let k = 0; k < it.qty; k++) units.push({ product_id: it.product_id, name: it.name, price: it.price, category })
      }
      for (const u of units) {
        try {
          const res = await (window as any).api.sellProduct(u.product_id, 1, user?.staff_id ?? null, o.table_id || null, o.is_delivery ? 1 : 0, {
            order_id: o.id,
            ticket_id: parentTicketId,
            courtesy_percent: Number(o.discount_percent || 0),
            delivery_range: o.is_delivery ? String(o.delivery_range || '') : '',
            order_name: String(o.customer_name || '').trim(),
            payment_method: String(o.payment_method || 'efectivo')
          })
          if (!res || !res.success) {
            alert('Error al crear venta para producto ' + u.name)
            setLoading(false)
            return
          }
          if (res.saleId) saleIds.push(res.saleId)
        } catch (e) { console.error('sellProduct error', e); alert('Error comunicando con backend'); setLoading(false); return }
      }

      // apply sushi 2x170 promo across unit sales (exclude specific rolls)
      let eligibleIdx: number[] = []
      try {
        const eligibleSushis = [
          'cosmo ebi', 'cosmo chick', 'mexico nice', 'crab roll', 'steak roll', 'jessi roll', 'california', 'furikake ebi', 'vegan roll', 'mark roll', 'chipotle roll'
        ]
        const excluded = ['boneless roll', 'roca roll', 'itachi fire roll', 'sasuke amaterasu roll', 'naruto fire roll']
        eligibleIdx = []
        units.forEach((u, idx) => {
          const name = (u.name || '').toLowerCase()
          const isExcluded = excluded.some(ex => name.includes(ex))
          const isEligible = eligibleSushis.some(s => name.includes(s))
          if (isEligible && !isExcluded) eligibleIdx.push(idx)
        })
        const pairs = Math.floor(eligibleIdx.length / 2)
        for (let i = 0; i < pairs; i++) {
          const idxA = eligibleIdx[i * 2]
          const idxB = eligibleIdx[i * 2 + 1]
          const saleA = saleIds[idxA]
          const saleB = saleIds[idxB]
          // set each unit sale total to 85 so pair sums to 170
          if (saleA) await (window as any).api.adjustSaleTotal(saleA, 85)
          if (saleB) await (window as any).api.adjustSaleTotal(saleB, 85)
        }
      } catch (e) { console.error('apply sushi promo failed', e) }
      // apply options extras (salsa, spicy, combo rice) on top of paired adjustments
      try {
        const pairedCount = Math.floor(eligibleIdx.length / 2) * 2
        const pairedSet = new Set(eligibleIdx.slice(0, pairedCount))
        const finalTotals: number[] = []
        for (let i = 0; i < units.length; i++) {
          const unit = units[i] as any
          const saleId = saleIds[i]
          if (!saleId) continue
          let extra = 0
          if (unit.options) {
            if (unit.options.extra) extra += 20
            if (unit.options.spicy) extra += 20
            if (unit.options.changeRice) extra += 30
          }
          if (pairedSet.has(i)) {
            // base paired price 85 + extras
            const newTotal = 85 + extra
            finalTotals[i] = newTotal
            await (window as any).api.adjustSaleTotal(saleId, newTotal)
          } else if (unit.options && extra > 0) {
            // non-paired unit: set total to its listed price (which already includes extras when order was saved)
            finalTotals[i] = unit.price
            await (window as any).api.adjustSaleTotal(saleId, unit.price)
          } else {
            finalTotals[i] = unit.price
          }
        }

        const discountPercent = Number(o.discount_percent || 0)
        const deliveryFee = Number(o.delivery_fee || 0)
        if (discountPercent > 0 && saleIds.length > 0) {
          const factor = 1 - (discountPercent / 100)
          let discountedSum = 0
          for (let i = 0; i < saleIds.length; i++) {
            const discounted = Number(((finalTotals[i] || 0) * factor).toFixed(2))
            finalTotals[i] = discounted
            discountedSum += discounted
          }
          const expectedTotal = Number((Number(o.original_total ?? o.total ?? 0) * factor).toFixed(2))
          const roundingDiff = Number((expectedTotal - discountedSum).toFixed(2))
          if (Math.abs(roundingDiff) > 0.001) {
            finalTotals[finalTotals.length - 1] = Number((finalTotals[finalTotals.length - 1] + roundingDiff).toFixed(2))
          }
          if (deliveryFee > 0) {
            finalTotals[finalTotals.length - 1] = Number((finalTotals[finalTotals.length - 1] + deliveryFee).toFixed(2))
          }
          for (let i = 0; i < saleIds.length; i++) {
            const saleId = saleIds[i]
            if (!saleId) continue
            await (window as any).api.adjustSaleTotal(saleId, finalTotals[i])
          }
        } else if (deliveryFee > 0 && saleIds.length > 0) {
          finalTotals[finalTotals.length - 1] = Number(((finalTotals[finalTotals.length - 1] || 0) + deliveryFee).toFixed(2))
          await (window as any).api.adjustSaleTotal(saleIds[saleIds.length - 1], finalTotals[finalTotals.length - 1])
        }

        for (const saleId of saleIds) {
          if (!saleId) continue
          await (window as any).api.updateSaleMetadata(saleId, {
            courtesy_percent: Number(o.discount_percent || 0),
            delivery_range: o.is_delivery ? String(o.delivery_range || '') : '',
            order_name: String(o.customer_name || '').trim(),
            payment_method: String(o.payment_method || 'efectivo')
          })
        }
      } catch (e) { console.error('apply extras after pairing failed', e) }
      const confirmedAt = new Date().toISOString()
      // compute attended_seconds (seconds between created_at and confirmed_at) and send it
      let attendedSeconds = 0
      try {
        const createdDate = parseOrderDate(o.created_at)
        if (createdDate) {
          attendedSeconds = Math.max(0, Math.floor((new Date(confirmedAt).getTime() - createdDate.getTime()) / 1000))
        }
      } catch (e) { attendedSeconds = 0 }
      const orderUpdate = await (window as any).api.updateOrder(o.id, { status: 'completed', confirmed_at: confirmedAt, ticket_id: parentTicketId, attended_seconds: attendedSeconds })
      if (!orderUpdate || !orderUpdate.success) {
        alert('Se crearon ventas, pero no se pudo actualizar el pedido como completado')
      }
      await load()
      const printedOrder = { ...o, status: 'completed', confirmed_at: confirmedAt }
      const printed = await printOrderTicket(printedOrder)
      if (printed) {
        await (window as any).api.updateTicket(parentTicketId, { printed_ticket: 'SI' })
        for (const saleId of saleIds) {
          if (!saleId) continue
          await (window as any).api.updateSaleMetadata(saleId, { ticket: 'SI' })
        }
      }
      setPreviewOrder(current => current && current.id === o.id ? null : current)
      alert('Pedido confirmado — ventas creadas: ' + saleIds.length)
    } finally { setLoading(false) }
  }

  function openConfirmPreview(o: OrderRow) {
    if (!o || o.status !== 'pending') return
    setPreviewOrder(o)
  }

  async function handlePreviewConfirm() {
    if (!previewOrder) return
    await confirmOrder(previewOrder)
  }

  // clear processing id when orders change externally
  useEffect(() => {
    if (orders.length === 0) setProcessingIds([])
  }, [orders])

  function cancelOrder(o: OrderRow) {
    if (!o || o.status !== 'pending') return
    if (!confirm('Cancelar este pedido?')) return
    ;(async () => {
      await (window as any).api.updateOrder(o.id, { status: 'cancelled', cancelled_at: new Date().toISOString() })
      await load()
    })()
  }

  function removeOrder(o: OrderRow) {
    if (!confirm('Eliminar este pedido permanentemente?')) return
    ;(async () => {
      await (window as any).api.deleteOrder(o.id)
      await load()
    })()
  }

  function editOrder(o: OrderRow) {
    if (!o || o.status !== 'pending' || !onEditOrder) return
    const movedToPos = onEditOrder(o)
    if (!movedToPos) return
  }

  function removeOrderItem(o: OrderRow, item: Item) {
    if (!o || o.status !== 'pending') return
    if (!confirm(`Eliminar ${item.name} de este pedido?`)) return

    ;(async () => {
      const nextItems = o.items.filter(currentItem => {
        if (item.key && currentItem.key) return currentItem.key !== item.key
        return currentItem.product_id !== item.product_id
      })

      if (nextItems.length === 0) {
        await (window as any).api.deleteOrder(o.id)
        await load()
        return
      }

      const originalTotal = computeOrderTotal(nextItems)
      const discountPercent = Number(o.discount_percent || 0)
      const deliveryFee = Number(o.delivery_fee || 0)
      const discountedSubtotal = Number((originalTotal * (1 - (discountPercent / 100))).toFixed(2))

      await (window as any).api.updateOrder(o.id, {
        items: nextItems,
        original_total: originalTotal,
        total: Number((discountedSubtotal + deliveryFee).toFixed(2))
      })
      await load()
    })()
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'stretch' }}>
      {previewOrder ? (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.45)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 24,
            zIndex: 1000
          }}
          onClick={() => {
            if (processingIds.includes(previewOrder.id)) return
            setPreviewOrder(null)
          }}
        >
          <div
            style={{
              width: '100%',
              maxWidth: 520,
              maxHeight: '88vh',
              overflowY: 'auto',
              background: '#f8fafc',
              borderRadius: 20,
              boxShadow: '0 24px 60px rgba(15, 23, 42, 0.22)',
              padding: 20
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ textAlign: 'center', marginBottom: 14 }}>
              <div style={{ fontSize: 24, fontWeight: 900, color: '#111' }}>Vista previa</div>
              <div style={{ fontSize: 13, color: '#666', marginTop: 4 }}>Revisa el ticket antes de confirmar el pedido</div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'center' }}>
              <div style={{ width: 320, background: '#fffefc', color: '#111', border: '1px solid #e5e7eb', boxShadow: '0 10px 25px rgba(15, 23, 42, 0.08)', padding: '18px 16px 20px', fontFamily: '"Courier New", "Lucida Console", monospace' }}>
                <div style={{ textAlign: 'center' }}>
                  <div style={{ fontSize: 22, fontWeight: 900, letterSpacing: 1 }}>DARK KITCHEN</div>
                  <div style={{ fontSize: 12, marginTop: 4 }}>Guadalupe, N.L.</div>
                  <div style={{ fontSize: 12, marginTop: 2 }}>Ticket de pedido</div>
                </div>

                <div style={{ borderTop: '1px dashed #111', margin: '12px 0 10px' }} />

                <div style={{ fontSize: 12, lineHeight: 1.55 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                    <span>FOLIO</span>
                    <span>{getTicketNumber(previewOrder)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                    <span>FECHA</span>
                    <span>{formatTicketDate(previewOrder.created_at)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                    <span>TIPO</span>
                    <span>{previewOrder.is_delivery ? 'DOMICILIO' : 'RECOGER'}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                    <span>CLIENTE</span>
                    <span style={{ textAlign: 'right', maxWidth: 170 }}>{String(previewOrder.customer_name || '').trim() || 'GENERAL'}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                    <span>CAJERO</span>
                    <span>{String(user?.username || user?.staff_nombre || '---').toUpperCase()}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                    <span>PAGO</span>
                    <span>{String(previewOrder.payment_method || 'efectivo').toUpperCase()}</span>
                  </div>
                </div>

                <div style={{ borderTop: '1px dashed #111', margin: '12px 0 8px' }} />

                <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 8, fontSize: 12, fontWeight: 700, marginBottom: 8 }}>
                  <div>DESCRIPCION</div>
                  <div>IMPORTE</div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 12 }}>
                  {previewOrder.items.map((it, idx) => (
                    <div key={`${previewOrder.id}-${it.key || it.product_id}-${idx}`}>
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
                    <span>{formatMoney(Number(previewOrder.original_total ?? previewOrder.total ?? 0))}</span>
                  </div>
                  {Number(previewOrder.discount_percent || 0) > 0 ? (
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>CORTESIA {Number(previewOrder.discount_percent)}%</span>
                      <span>-{formatMoney((Number(previewOrder.original_total ?? previewOrder.total ?? 0) * Number(previewOrder.discount_percent || 0)) / 100)}</span>
                    </div>
                  ) : null}
                  {Number(previewOrder.delivery_fee || 0) > 0 ? (
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>DOMICILIO</span>
                      <span>{formatMoney(Number(previewOrder.delivery_fee || 0))}</span>
                    </div>
                  ) : null}
                </div>

                <div style={{ borderTop: '1px dashed #111', margin: '10px 0 8px' }} />

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                  <div style={{ fontSize: 16, fontWeight: 900 }}>TOTAL</div>
                  <div style={{ fontSize: 22, fontWeight: 900 }}>{formatMoney(Number(previewOrder.total || 0))}</div>
                </div>

                <div style={{ borderTop: '1px dashed #111', margin: '10px 0 8px' }} />

                <div style={{ textAlign: 'center', fontSize: 11, lineHeight: 1.5 }}>
                  <div>ESTE ES UN PREVIO DEL TICKET</div>
                  <div>CONFIRMA PARA PROCESAR EL PEDIDO</div>
                  <div style={{ marginTop: 6 }}>GRACIAS POR TU COMPRA</div>
                  <div style={{ marginTop: 4 }}>DARK KITCHEN</div>
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 16, flexWrap: 'wrap' }}>
              <button className="btn ghost" onClick={() => setPreviewOrder(null)} disabled={processingIds.includes(previewOrder.id)}>Volver</button>
              <button className="btn" onClick={handlePreviewConfirm} disabled={processingIds.includes(previewOrder.id)} style={{ background: '#F59A57', color: '#fff', borderColor: 'transparent' }}>
                {processingIds.includes(previewOrder.id) ? 'Procesando...' : 'Confirmar pedido'}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <div className="panel-header" style={{ width: '100%', justifyContent: 'center' }}><strong>Pedidos</strong></div>
      <div style={{ marginTop: 12, width: '100%', maxWidth: 960 }}>
        {visibleOrders.length === 0 ? <div>No hay pedidos guardados</div> : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, alignItems: 'center' }}>
            {visibleOrders.map((o, idx) => {
              const createdDate = o ? getOrderStartDate(o) : null
              const confirmedDate = o && o.confirmed_at ? parseOrderDate(o.confirmed_at) : null
              const cancelledDate = o && o.cancelled_at ? parseOrderDate(o.cancelled_at) : null
              const t = createdDate ? createdDate.getTime() : 0
              const confirmedTime = confirmedDate ? confirmedDate.getTime() : null
              const cancelledTime = cancelledDate ? cancelledDate.getTime() : null
              // If order was completed use confirmed time, if cancelled use cancelled time, otherwise use now
              const endTime = o.status === 'completed' && confirmedTime ? confirmedTime : (o.status === 'cancelled' && cancelledTime ? cancelledTime : now)
              let elapsedSec = 0
              if (o.status === 'completed' && typeof (o as any).attended_seconds !== 'undefined' && (o as any).attended_seconds !== null) {
                elapsedSec = Number((o as any).attended_seconds || 0)
              } else {
                elapsedSec = Math.max(0, Math.floor((endTime - t) / 1000))
              }
              const URGENT_SECONDS = 17 * 60 // 17 minutes
              const isUrgent = elapsedSec > URGENT_SECONDS && o.status === 'pending'
              const boxStyle: any = {
                border: isUrgent ? '2px solid rgba(239,68,68,1)' : '1px solid rgba(0,0,0,0.06)',
                padding: 14,
                borderRadius: 12,
                background: '#fff',
                boxShadow: '0 8px 20px rgba(12,18,26,0.06)',
                width: '100%'
              }
              return (
                <div key={o.id} style={boxStyle}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 12, justifyContent: 'space-between' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                          <div style={{ width: 44, height: 44, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 10, fontWeight: 800, fontSize: 14, color: o.status === 'completed' ? '#075E26' : '#7B3F00', background: o.status === 'completed' ? 'rgba(6,140,81,0.12)' : 'rgba(243,156,18,0.08)' }}>
                            {o.status === 'completed' ? 'OK' : o.status === 'pending' ? 'PD' : '??'}
                          </div>
                          <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                            <div style={{ fontWeight: 700, fontSize: 14, color: '#111', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{String(o.customer_name || '').trim() || 'Pedido sin nombre'}</div>
                            <div style={{ fontSize: 12, color: '#92400e', marginTop: 2 }}>{o.is_delivery ? 'A domicilio' : 'Para recoger'}</div>
                            <div style={{ fontSize: 12, color: '#666', display: 'flex', flexDirection: 'column' }}>
                              <div>{(function(){ const d = o.created_at ? parseOrderDate(o.created_at) : null; return d ? d.toLocaleDateString() : (o.created_at || '') })()}</div>
                              <div style={{ fontSize: 11, color: '#666', marginTop: 2 }}>{(function(){ const d = o.created_at ? parseOrderDate(o.created_at) : null; return d ? d.toLocaleTimeString() : '' })()}</div>
                              <div style={{ fontSize: 12, color: isUrgent ? '#B91C1C' : '#666', marginTop: 6, display: 'flex', alignItems: 'center', gap: 8 }}>
                                <span style={{ fontSize: 12 }}>{isUrgent ? '⏱️ Urgente' : '⏱️'}</span>
                                <span style={{ fontWeight: 700 }}>
                                  {o.status === 'completed' ? `Atendido en ${formatElapsed(elapsedSec)}` : (o.status === 'cancelled' ? `Cancelado en ${formatElapsed(elapsedSec)}` : formatElapsed(elapsedSec))}
                                </span>
                              </div>
                            </div>
                          </div>
                        </div>
                        <div style={{ textAlign: 'right' }}>
                          <div style={{ fontWeight: 900, fontSize: 18 }}>${Number(o.total || 0).toFixed(2)}</div>
                          {Number(o.discount_percent || 0) > 0 ? <div style={{ fontSize: 12, color: '#0f766e' }}>Cortesía {Number(o.discount_percent)}%</div> : null}
                          {Number(o.delivery_fee || 0) > 0 ? <div style={{ fontSize: 12, color: '#92400e' }}>Domicilio {o.delivery_range ? `${o.delivery_range} ` : ''}+${Number(o.delivery_fee).toFixed(2)}</div> : null}
                          <div style={{ fontSize: 12, color: '#666' }}>{o.items.length} items</div>
                        </div>
                      </div>
                    </div>
                  </div>
                  <div style={{ marginTop: 8 }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                      <thead>
                        <tr><th style={{ textAlign: 'left' }}>Producto</th><th style={{ textAlign: 'center' }}>Cant.</th><th style={{ textAlign: 'right' }}>Precio</th><th style={{ width: 64 }}></th></tr>
                      </thead>
                      <tbody>
                        {o.items.map((it, itemIdx) => (
                          <tr key={`${o.id}-${it.key || it.product_id}-${itemIdx}`}>
                            <td style={{ padding: '8px 6px' }}>{it.name}</td>
                            <td style={{ textAlign: 'center' }}>{it.qty}</td>
                            <td style={{ textAlign: 'right' }}>${it.price.toFixed(2)}</td>
                            <td style={{ textAlign: 'right' }}>
                              {o.status === 'pending' ? (
                                <button
                                  className="btn ghost"
                                  onClick={() => removeOrderItem(o, it)}
                                  title="Eliminar producto"
                                  aria-label={`Eliminar ${it.name}`}
                                  style={{ borderRadius: 8, padding: '6px 10px', minWidth: 0 }}
                                >
                                  🗑️
                                </button>
                              ) : null}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
                    {o.status === 'pending' ? (
                      <button className="btn ghost" onClick={() => editOrder(o)} title="Editar en Punto de Venta" style={{ borderRadius: 8, padding: '8px 12px' }}>
                        ✏️ Editar
                      </button>
                    ) : null}
                    {o.status === 'pending' ? (
                      <button className="btn" onClick={() => openConfirmPreview(o)} disabled={processingIds.includes(o.id)} style={{ background: '#F59A57', color: '#fff', borderColor: 'transparent' }}>
                        {processingIds.includes(o.id) ? 'Procesando...' : 'Confirmar'}
                      </button>
                    ) : null}
                    {o.status !== 'pending' ? (
                      <button className="btn ghost" onClick={async () => { try { await printOrderTicket(o) } catch (e) { console.error('print failed', e) } }} style={{ borderRadius: 8, padding: '8px 12px' }}>Re-Imprimir</button>
                    ) : null}
                    {o.status === 'pending' ? <button className="btn ghost" onClick={() => cancelOrder(o)}>Cancelar</button> : null}
                    <button className="btn ghost" onClick={() => removeOrder(o)} style={{ borderRadius: 8, padding: '8px 12px' }}>Eliminar</button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
