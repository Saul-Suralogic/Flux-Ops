import React from 'react'

type Item = { variant_id?:number; talla?:string; color?:string; product_id: number; name: string; price: number; qty: number; image_url?: string; key?: string; options?: any }

export default function OrderPanel({
  items,
  onChangeQty,
  onCheckout,
  onCancel,
  user,
  
  computedTotal,
  checkoutDisabled=false,
  limits,
}: {
  items: Item[]
  onChangeQty: (keyOrId: string | number, qty: number) => void
  onCheckout: () => void
  onCancel: () => void
  user?: any | null
  computedTotal?: number
  checkoutDisabled?:boolean
  limits?:Record<string,number>
  
}) {
  const total = typeof computedTotal === 'number' ? computedTotal : items.reduce((s, i) => s + i.price * i.qty, 0)

  const buildTicketHtml = (ticketItems: Item[]) => {
    const now = new Date()
    const lines = ticketItems.map(it => `\n        <tr>\n          <td style="padding:6px 8px">${escapeHtml(it.name)}</td>\n          <td style="padding:6px 8px;text-align:center">${it.qty}</td>\n          <td style="padding:6px 8px;text-align:right">$${(it.price).toFixed(2)}</td>\n          <td style="padding:6px 8px;text-align:right">$${(it.price * it.qty).toFixed(2)}</td>\n        </tr>\n      `).join('')

    const ticketNo = Math.floor(Date.now() / 1000)
    const seller = user && user.username ? user.username : '---'

    return `<!doctype html><html><head><meta charset="utf-8"><title>Ticket</title>
        <style>body{font-family: Arial, sans-serif;margin:0;padding:8px;background:#fff;color:#111}.wrap{width:320px;margin:0 auto}.header{text-align:center}.company{font-size:18px;font-weight:900}.subtitle{font-size:12px;color:#222;margin-top:2px}.meta{font-size:11px;color:#222;margin-top:6px;text-align:center}.sep{border-top:1px dashed #222;margin:8px 0}table{width:100%;font-size:12px;border-collapse:collapse}td.name{width:60%;vertical-align:top}td.qty{width:10%;text-align:right}td.price{width:15%;text-align:right}td.sub{width:15%;text-align:right}.total-row td{font-weight:700;border-top:1px solid #222;padding-top:6px}.footer{font-size:11px;margin-top:10px;text-align:center}</style>
      </head><body><div class="wrap"><div class="header"><div class="company">Flux Ops</div><div style="margin-top:8px;font-weight:700">PROFORMA</div><div class="meta">${now.toLocaleDateString()} ${now.toLocaleTimeString()}</div></div><div class="sep"></div><table><tbody>${lines}</tbody><tfoot><tr class="total-row"><td colspan="3" class="right">Total</td><td class="right">$${total.toFixed(2)}</td></tr></tfoot></table><div class="sep"></div><div style="display:flex;justify-content:space-between;font-size:12px;margin-top:8px"><div>Oper. Caja / Ticket</div><div>Fecha/Hora/Turno</div></div><div style="display:flex;justify-content:space-between;font-size:12px;margin-top:6px"><div>${escapeHtml(seller)}  ${ticketNo}</div><div>${now.toLocaleDateString()} ${now.toLocaleTimeString()}  1</div></div><div class="sep"></div><div class="footer center">Gracias por su visita</div></div></body></html>`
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
    <div className={`order-panel ${limits ? "retail-order" : ""}`}>
      {limits && <style>{`
.retail-order{display:flex!important;flex-direction:column!important;min-height:0;height:100%;box-sizing:border-box;background:#fff;color:#29292e;border-radius:12px;padding:12px!important;gap:12px}
.retail-order .panel-header{flex:0 0 auto;display:flex;justify-content:space-between;align-items:center;padding:8px 0 14px;border-bottom:1px solid #e5e7eb;background:transparent;box-shadow:none}
.retail-order .panel-header strong{color:#29292e!important;font-size:16px;font-weight:700;opacity:1!important;text-shadow:none!important}
.retail-order .order-list{display:flex!important;flex-direction:column!important;justify-content:flex-start!important;flex:1 1 0!important;min-height:0!important;overflow-y:auto!important;overflow-x:hidden!important;gap:8px;padding:12px 6px 8px 2px!important;scroll-padding-top:12px;box-sizing:border-box;mask-image:none!important;-webkit-mask-image:none!important}
.retail-order .order-row{display:grid!important;grid-template-columns:minmax(0,1fr) auto;align-items:center;flex:0 0 auto!important;height:auto!important;min-height:0!important;max-height:none!important;box-sizing:border-box;border:1px solid #e5e7eb;border-radius:10px;padding:12px!important;margin:0!important;background:#fff;gap:10px;box-shadow:none!important}
.retail-order .order-meta{min-width:0;height:auto!important;overflow:visible!important}
.retail-order .order-name{font-weight:600;font-size:14px;color:#29292e;line-height:1.35;overflow-wrap:anywhere;white-space:normal!important}
.retail-order .order-price{color:#64748b;font-size:12px;line-height:1.4}
.retail-order .order-qty{display:flex!important;align-items:center;gap:5px;position:static!important;flex-wrap:nowrap}
.retail-order .order-qty button{background:#f6f7f9;color:#334155;border:1px solid #e5e7eb;border-radius:6px;min-width:28px;min-height:28px}
.retail-order .order-qty button:disabled{opacity:.4}
.retail-order .order-footer{flex:0 0 auto!important;display:flex!important;flex-direction:column!important;gap:12px;background:#fff;border-top:1px solid #e5e7eb;padding-top:12px}
.retail-order .order-total{display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:14px;color:#64748b}
.retail-order .order-total strong{font-size:20px!important;color:#29292e}
.retail-order .order-actions{display:grid!important;grid-template-columns:1fr 1.4fr;gap:8px;width:100%}
.retail-order .order-actions .primary{background:#e98238;color:white;border:0;border-radius:8px}
.retail-order .order-actions .primary:disabled{opacity:.45}
.retail-order .empty-msg{color:#64748b;font-size:13px;padding:24px 8px}
`}</style>}
      <div className="panel-header"><strong>{limits ? 'Venta actual' : 'Productos Total'}</strong>{limits && <span style={{fontSize:12,color:'#64748b'}}>{items.reduce((n,i)=>n+i.qty,0)} {items.reduce((n,i)=>n+i.qty,0)===1?"unidad":"unidades"}</span>}</div>

      <div className={`order-list ${items.length === 0 ? 'order-list-empty' : ''}`}>
        {items.length === 0 && <div className="empty-msg">{limits ? "Agrega productos para iniciar una venta" : "No hay items en la orden"}</div>}
        {items.map(it => (
          <div key={it.key ? it.key : it.product_id} className="order-row">
            <div className="order-meta">
              <div className="order-name">{it.name}</div>
              {it.variant_id&&<div style={{fontSize:12}}>{it.talla||"Unitalla"} {it.color||""}{limits&&it.qty>(limits[it.key||""]??0)?" · Stock insuficiente":""}</div>}
              {it.options ? <div style={{ fontSize: 12, color: '#666', marginTop: 4 }}>{typeof it.options === 'object' ? (`Salsa: ${it.options.salsa}${it.options.extra ? ' — Extra' : ''}`) : String(it.options)}</div> : null}
              <div className="order-price">${it.price.toFixed(2)}{limits ? " / unidad" : ""}</div>{limits && <div style={{fontWeight:600,fontSize:14,marginTop:5}}>${(Math.round(it.price*100)*it.qty/100).toFixed(2)}</div>}
            </div>

            <div className="order-qty">
              <button onClick={() => onChangeQty(it.key ? it.key : it.product_id, it.qty - 1)}>-</button>
              <div className="qty-val">{it.qty}</div>
              <button disabled={!!limits&&it.qty>=(limits[it.key||""]??0)} onClick={() => onChangeQty(it.key ? it.key : it.product_id, it.qty + 1)}>+</button>
              <button className="remove-btn" title="Eliminar" onClick={() => onChangeQty(it.key ? it.key : it.product_id, 0)} aria-label="Eliminar">{limits ? "×" : "🗑️"}</button>
            </div>
          </div>
        ))}
      </div>


      <div className="order-footer">
        <div className="order-total"><span>Total:</span> <strong>${total.toFixed(2)}</strong></div>
        <div className="order-actions">
            <button className="btn ghost" onClick={() => onCancel && onCancel()}>Cancelar</button>
            <button className="btn primary" disabled={checkoutDisabled || (!!limits && items.length===0)} title={checkoutDisabled?"Cobro comercial pendiente":undefined} onClick={() => onCheckout && onCheckout()}>Cobrar</button>
        </div>
      </div>
    </div>
  )
}

