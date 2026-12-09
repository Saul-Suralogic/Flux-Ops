import React from 'react'

type Item = { product_id: number; name: string; price: number; qty: number; image_url?: string; key?: string; options?: any }

export default function OrderPanel({
  items,
  onChangeQty,
  onCheckout,
  onCancel,
  user,
  selectedTable,
  onClearTable,
  
  computedTotal,
}: {
  items: Item[]
  onChangeQty: (keyOrId: string | number, qty: number) => void
  onCheckout: (tableId?: number | null) => void
  onCancel: () => void
  user?: any | null
  selectedTable?: any | null
  onClearTable?: () => void
  computedTotal?: number
  
}) {
  const total = typeof computedTotal === 'number' ? computedTotal : items.reduce((s, i) => s + i.price * i.qty, 0)

  const buildTicketHtml = (ticketItems: Item[]) => {
    const now = new Date()
    const lines = ticketItems.map(it => `\n        <tr>\n          <td style="padding:6px 8px">${escapeHtml(it.name)}</td>\n          <td style="padding:6px 8px;text-align:center">${it.qty}</td>\n          <td style="padding:6px 8px;text-align:right">$${(it.price).toFixed(2)}</td>\n          <td style="padding:6px 8px;text-align:right">$${(it.price * it.qty).toFixed(2)}</td>\n        </tr>\n      `).join('')

    const ticketNo = Math.floor(Date.now() / 1000)
    const seller = user && user.username ? user.username : '---'

    return `<!doctype html><html><head><meta charset="utf-8"><title>Ticket</title>
        <style>body{font-family: Arial, sans-serif;margin:0;padding:8px;background:#fff;color:#111}.wrap{width:320px;margin:0 auto}.header{text-align:center}.company{font-size:18px;font-weight:900}.subtitle{font-size:12px;color:#222;margin-top:2px}.meta{font-size:11px;color:#222;margin-top:6px;text-align:center}.sep{border-top:1px dashed #222;margin:8px 0}table{width:100%;font-size:12px;border-collapse:collapse}td.name{width:60%;vertical-align:top}td.qty{width:10%;text-align:right}td.price{width:15%;text-align:right}td.sub{width:15%;text-align:right}.total-row td{font-weight:700;border-top:1px solid #222;padding-top:6px}.footer{font-size:11px;margin-top:10px;text-align:center}</style>
      </head><body><div class="wrap"><div class="header"><div class="company">Restaurante</div><div class="subtitle">Restaurante Cafeteria</div><div class="meta">NIF B-57187866</div><div class="meta">Cala Alcaufar - Sant Lluis</div><div class="meta">Tlf. 971 15.18.20  971 15.17.61</div><div style="margin-top:8px;font-weight:700">PROFORMA</div><div style="margin-top:6px">Mesa número: ${selectedTable ? (selectedTable.name || selectedTable.id) : ''}</div><div class="meta">${now.toLocaleDateString()} ${now.toLocaleTimeString()}</div></div><div class="sep"></div><table><tbody>${lines}</tbody><tfoot><tr class="total-row"><td colspan="3" class="right">Total</td><td class="right">$${total.toFixed(2)}</td></tr></tfoot></table><div class="sep"></div><div style="display:flex;justify-content:space-between;font-size:12px;margin-top:8px"><div>Oper. Caja / Ticket</div><div>Fecha/Hora/Turno</div></div><div style="display:flex;justify-content:space-between;font-size:12px;margin-top:6px"><div>${seller}  ${ticketNo}</div><div>${now.toLocaleDateString()} ${now.toLocaleTimeString()}  1</div></div><div class="sep"></div><div class="footer center">Gracias por su visita<br/>I.V.A. incluido</div></div></body></html>`
  }

  const openTicketWindow = async (ticketItems: Item[]) => {
    try {
      const html = buildTicketHtml(ticketItems)

      if ((window as any).api && typeof (window as any).api.printReport === 'function') {
        const res = await (window as any).api.printReport(html)
        if (!res || !res.success) {
          console.error('printReport failed', res)
          alert('No se pudo abrir la impresión del ticket')
        }
        return
      }

      const w = window.open('', '_blank', 'width=420,height=680')
      if (!w) return alert('No se pudo abrir la ventana de ticket')
      w.document.open()
      w.document.write(html)
      w.document.close()
      w.focus()
      w.onload = () => {
        try {
          w.print()
        } catch (err) {
          console.error('window.print failed', err)
        }
      }
    } catch (e) {
      console.error('openTicketWindow error', e)
      alert('Error al abrir ticket')
    }
  }

  const escapeHtml = (s: string) => String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')

  return (
    <div className="order-panel">
      <div className="panel-header"><strong>Productos Total</strong></div>

      <div className={`order-list ${items.length === 0 ? 'order-list-empty' : ''}`}>
        {items.length === 0 && <div className="empty-msg">No hay items en la orden</div>}
        {items.map(it => (
          <div key={it.key ? it.key : it.product_id} className="order-row">
            <div className="order-meta">
              <div className="order-name">{it.name}</div>
              {it.options ? <div style={{ fontSize: 12, color: '#666', marginTop: 4 }}>{typeof it.options === 'object' ? (`Salsa: ${it.options.salsa}${it.options.extra ? ' — Extra' : ''}`) : String(it.options)}</div> : null}
              <div className="order-price">${it.price.toFixed(2)}</div>
            </div>

            <div className="order-qty">
              <button onClick={() => onChangeQty(it.key ? it.key : it.product_id, it.qty - 1)}>-</button>
              <div className="qty-val">{it.qty}</div>
              <button onClick={() => onChangeQty(it.key ? it.key : it.product_id, it.qty + 1)}>+</button>
              <button className="remove-btn" title="Eliminar" onClick={() => onChangeQty(it.key ? it.key : it.product_id, 0)} aria-label="Eliminar">🗑️</button>
            </div>
          </div>
        ))}
      </div>

      {/* Recipe modal removed in POS-only build */}

      <div className="order-footer">
        <div className="order-total">Total: <strong>${total.toFixed(2)}</strong></div>
        <div className="order-actions">
            <button className="btn ghost" onClick={() => onCancel && onCancel()}>Cancelar</button>
            <button className="btn primary" onClick={() => onCheckout && onCheckout(selectedTable ? selectedTable.id : null)}>Cobrar</button>
        </div>
      </div>
    </div>
  )
}

