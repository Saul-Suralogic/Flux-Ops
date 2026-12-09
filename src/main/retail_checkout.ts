import crypto from 'crypto'
type Actor={id:number;username:string}
function cents(n:any){if(typeof n!=='number'||!Number.isFinite(n)||n<0||!Number.isSafeInteger(Math.round(n*100))||Math.abs(n*100-Math.round(n*100))>0.000001)throw new Error('Importe inválido');return Math.round(n*100)}
export function checkoutRetail(db:any,input:any,actor:Actor){
 if(!actor||!Number.isSafeInteger(actor.id)||actor.id<=0||!actor.username)throw new Error('Sesión requerida')
 const key=input?.uuid,method=input?.method
 if(typeof key!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key)||!['efectivo','terminal','mixto'].includes(method)||!Array.isArray(input.lines)||!input.lines.length||input.lines.length>500)throw new Error('Cobro inválido')
 const seen=new Set<number>()
 const lines=input.lines.map((l:any)=>{if(!Number.isSafeInteger(l.variant_id)||l.variant_id<=0||!Number.isSafeInteger(l.qty)||l.qty<=0||seen.has(l.variant_id))throw new Error('Variante o cantidad inválida');seen.add(l.variant_id);return {variant_id:l.variant_id,qty:l.qty,price:cents(l.price)}}).sort((a:any,b:any)=>a.variant_id-b.variant_id)
 const cash=cents(input.cash??0),card=cents(input.card??0)
 const fingerprint=JSON.stringify({lines,method,cash,card,actor:actor.id})
 return db.transaction(()=>{
 const previous=db.prepare('SELECT fingerprint,result FROM retail_checkout_receipts WHERE uuid=?').get([key])
 if(previous){if(previous.fingerprint!==fingerprint)throw new Error('Identificador de cobro reutilizado');return JSON.parse(previous.result)}
 let total=0,units=0
 const rows=lines.map((l:any)=>{const r=db.prepare('SELECT v.id,v.product_id,v.sku,v.talla,v.color,p.nombre,p.precio,s.stock_actual FROM product_variants v JOIN products p ON p.id=v.product_id JOIN inventory_stock s ON s.variant_id=v.id WHERE v.id=? AND v.activo=1').get([l.variant_id]);if(!r||r.stock_actual<l.qty)throw new Error('Existencias insuficientes');if(cents(r.precio)!==l.price)throw new Error('Precio actualizado; confirma nuevamente');total+=l.price*l.qty;units+=l.qty;if(!Number.isSafeInteger(total)||!Number.isSafeInteger(units))throw new Error('Total inválido');return {...r,qty:l.qty,lineTotal:l.price*l.qty}})
 if((method==='efectivo'&&(card!==0||cash<total))||(method==='terminal'&&(cash!==0||card!==total))||(method==='mixto'&&(card<=0||card>=total||cash<total-card)))throw new Error('Pago insuficiente o inválido')
 const change=cash-(total-card)
 const ticket=db.prepare('INSERT INTO tickets(payment_method,items_count,total,products_snapshot) VALUES(?,?,?,?)').run([method,units,total/100,JSON.stringify(rows)]).lastInsertRowid
 for(const r of rows){
 const sale=db.prepare('INSERT INTO sales(uuid,product_id,variant_id,cantidad,total,ticket_id,payment_method,staff_id) VALUES(?,?,?,?,?,?,?,?)').run([crypto.randomUUID(),r.product_id,r.id,r.qty,r.lineTotal/100,ticket,method,actor.id]).lastInsertRowid
 const after=r.stock_actual-r.qty
 if(db.prepare('UPDATE inventory_stock SET stock_actual=?,updated_at=CURRENT_TIMESTAMP WHERE variant_id=? AND stock_actual=?').run([after,r.id,r.stock_actual]).changes!==1)throw new Error('Stock actualizado')
 db.prepare('INSERT INTO inventory_movements(uuid,variant_id,sale_id,tipo,cantidad,stock_anterior,stock_posterior,staff_id,referencia) VALUES(?,?,?,?,?,?,?,?,?)').run([crypto.randomUUID(),r.id,sale,'venta',-r.qty,r.stock_actual,after,actor.id,JSON.stringify({motivo:'Venta',username:actor.username,ticket_uuid:key})])
 }
 const result={uuid:key,ticket_id:ticket,total:total/100,change:change/100,units,method,cash:cash/100,card:card/100}
 db.prepare('INSERT INTO retail_checkout_receipts(uuid,ticket_id,fingerprint,result) VALUES(?,?,?,?)').run([key,ticket,fingerprint,JSON.stringify(result)])
 return result
 })()
}
export function prepareRetailCheckout(db:any){
 db.exec('CREATE TABLE IF NOT EXISTS retail_checkout_receipts(uuid TEXT PRIMARY KEY,ticket_id INTEGER NOT NULL UNIQUE REFERENCES tickets(id),fingerprint TEXT NOT NULL,result TEXT NOT NULL)')
}
