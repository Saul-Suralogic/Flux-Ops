import crypto from 'crypto'
type Actor={id:number;username:string}
function actorCheck(a:Actor){if(!a||!Number.isSafeInteger(a.id)||a.id<=0||!a.username)throw Error('Sesión requerida')}
function cents(n:number){if(typeof n!=='number'||!Number.isFinite(n)||n<0||!Number.isSafeInteger(Math.round(n*100))||Math.abs(n*100-Math.round(n*100))>0.000001)throw Error('Importe inválido');return Math.round(n*100)}
export function prepareRetailCash(db:any){
 db.exec("CREATE TABLE IF NOT EXISTS retail_cash_sessions (uuid TEXT PRIMARY KEY, open_slot INTEGER UNIQUE CHECK(open_slot IS NULL OR open_slot=1), opened_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, opened_by INTEGER NOT NULL, opened_username TEXT NOT NULL, opening_cents INTEGER NOT NULL CHECK(opening_cents>=0), first_ticket_id INTEGER NOT NULL, closed_at TEXT, closed_by INTEGER, closed_username TEXT, expected_cents INTEGER, counted_cents INTEGER, difference_cents INTEGER, last_ticket_id INTEGER)")
 db.exec("CREATE TABLE IF NOT EXISTS retail_cash_movements (uuid TEXT PRIMARY KEY, session_uuid TEXT NOT NULL REFERENCES retail_cash_sessions(uuid), kind TEXT NOT NULL CHECK(kind IN ('entrada','retiro')), amount_cents INTEGER NOT NULL CHECK(amount_cents>0), reason TEXT NOT NULL, actor_id INTEGER NOT NULL, actor_username TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)")
}
export function openRetailCash(db:any,amount:number,actor:Actor){
 actorCheck(actor);const opening=cents(amount)
 return db.transaction(()=>{
 if(db.prepare('SELECT uuid FROM retail_cash_sessions WHERE open_slot=1').get())throw Error('Ya existe una caja abierta')
 const uuid=crypto.randomUUID(),last=db.prepare('SELECT COALESCE(MAX(id),0) AS id FROM tickets').get().id
 db.prepare('INSERT INTO retail_cash_sessions(uuid,open_slot,opened_by,opened_username,opening_cents,first_ticket_id) VALUES(?,1,?,?,?,?)').run([uuid,actor.id,actor.username,opening,last])
 return cashStatus(db)
 })()
}
export function cashStatus(db:any){
 const session=db.prepare('SELECT * FROM retail_cash_sessions WHERE open_slot=1').get()
 if(!session)return null
 const tickets=db.prepare('SELECT t.id,t.total,r.result FROM tickets t LEFT JOIN retail_checkout_receipts r ON r.ticket_id=t.id WHERE t.id>? ORDER BY t.id').all([session.first_ticket_id])
 let cash=0,card=0,unknown=0
 for(const t of tickets){const total=cents(t.total);try{const r=JSON.parse(t.result),net=cents(r.cash)-cents(r.change),paid=cents(r.card);if(net<0||net+paid!==total)throw Error('Pago inválido');cash+=net;card+=paid}catch{unknown+=total}}
 const movements=db.prepare('SELECT * FROM retail_cash_movements WHERE session_uuid=? ORDER BY created_at,uuid').all([session.uuid])
 let entries=0,withdrawals=0
 for(const m of movements){if(m.kind==='entrada')entries+=m.amount_cents;else withdrawals+=m.amount_cents}
 return {...session,cash_cents:cash,card_cents:card,unknown_cents:unknown,entries_cents:entries,withdrawals_cents:withdrawals,expected_cents:session.opening_cents+cash+entries-withdrawals,tickets:tickets.length,movements}
}
export function moveRetailCash(db:any,input:{kind:string;amount:number;reason:string},actor:Actor){
 actorCheck(actor);const amount=cents(input.amount),reason=String(input.reason||'').trim()
 if(!amount||!reason||reason.length>500||!['entrada','retiro'].includes(input.kind))throw Error('Movimiento inválido')
 return db.transaction(()=>{
 const s=cashStatus(db);if(!s)throw Error('Caja cerrada')
 if(input.kind==='retiro'&&amount>s.expected_cents)throw Error('Efectivo insuficiente')
 db.prepare('INSERT INTO retail_cash_movements(uuid,session_uuid,kind,amount_cents,reason,actor_id,actor_username) VALUES(?,?,?,?,?,?,?)').run([crypto.randomUUID(),s.uuid,input.kind,amount,reason,actor.id,actor.username])
 return cashStatus(db)
 })()
}
export function closeRetailCash(db:any,amount:number,actor:Actor){
 actorCheck(actor);const counted=cents(amount)
 return db.transaction(()=>{
 const s=cashStatus(db);if(!s)throw Error('Caja cerrada');if(s.unknown_cents)throw Error('Existen pagos sin conciliar')
 const last=db.prepare('SELECT COALESCE(MAX(id),0) AS id FROM tickets').get().id
 db.prepare('UPDATE retail_cash_sessions SET open_slot=NULL,closed_at=CURRENT_TIMESTAMP,closed_by=?,closed_username=?,expected_cents=?,counted_cents=?,difference_cents=?,last_ticket_id=? WHERE uuid=? AND open_slot=1').run([actor.id,actor.username,s.expected_cents,counted,counted-s.expected_cents,last,s.uuid])
 return db.prepare('SELECT * FROM retail_cash_sessions WHERE uuid=?').get([s.uuid])
 })()
}
