import React,{useState,useRef} from 'react'
type Line={variant_id?:number;name:string;price:number;qty:number;talla?:string;color?:string}
export default function RetailCheckout({items,onClose,onSuccess}:{items:Line[];onClose:()=>void;onSuccess:()=>void}){
 const total=items.reduce((n,l)=>n+Math.round(l.price*100)*l.qty,0)
 const money=(n:number)=>new Intl.NumberFormat('es-MX',{style:'currency',currency:'MXN'}).format(n/100)
 const [method,setMethod]=useState('efectivo'),[cash,setCash]=useState((total/100).toFixed(2)),[card,setCard]=useState(''),[approved,setApproved]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[result,setResult]=useState<any>(null),[uncertain,setUncertain]=useState(false)
 const pending=useRef<any>(null), lock=useRef(false)
 const parse=(s:string)=>/^\d+(\.\d{1,2})?$/.test(s)?Math.round(Number(s)*100):NaN
 const c=method==='terminal'?0:parse(cash), k=method==='terminal'?total:method==='mixto'?parse(card):0
 const valid=Number.isSafeInteger(c)&&Number.isSafeInteger(k)&&c>=total-k&&k>=0&&(method!=='mixto'||(k>0&&k<total))&&(method==='efectivo'||approved)
 async function confirm(){
 if(lock.current||(!valid&&!pending.current))return
 lock.current=true;setBusy(true);setError('')
 try{
 if(!pending.current){pending.current={uuid:crypto.randomUUID(),method,cash:c/100,card:k/100,lines:items.map(l=>({variant_id:l.variant_id,qty:l.qty,price:l.price}))}}
 const r=await (window as any).api.invoke('checkoutRetail',pending.current)
 if(!r?.success){if(!uncertain){pending.current=null}setError(r?.error||'No se pudo confirmar el cobro');return}
 setResult(r);setUncertain(false);onSuccess()
 }catch(e){setUncertain(true);setError('Respuesta no confirmada. Reintenta el mismo cobro sin cerrar esta ventana.')}
 finally{lock.current=false;setBusy(false)}
 }
 return <div className="flux-pay-overlay" role="dialog" aria-modal="true" aria-label="Confirmar cobro"><style>{`
 .flux-pay-overlay{position:fixed;inset:0;z-index:9999;background:#11182788;display:flex;align-items:center;justify-content:center;padding:20px}
 .flux-pay{width:480px;max-width:100%;max-height:90vh;overflow:auto;background:white;color:#29292e;border-radius:16px;padding:24px;box-sizing:border-box;font-size:14px;box-shadow:0 20px 60px #0003}
 .flux-pay h2{font-size:20px;margin:0 0 12px;color:#29292e}
 .flux-pay button{border:1px solid #ddd;border-radius:8px;background:white;color:#29292e;padding:10px;cursor:pointer;font-size:14px}
 .flux-pay button:disabled{opacity:.5;cursor:default}
 .flux-pay input:not([type=checkbox]){width:100%;box-sizing:border-box;padding:10px;border:1px solid #ddd;border-radius:8px;color:#29292e;background:white;margin:6px 0 12px}
 .flux-pay .pay-primary{background:#e98238;color:white;border:0;font-weight:600;flex:1}
 .flux-pay .pay-row{display:flex;justify-content:space-between;gap:10px;align-items:center;margin:10px 0}
 .flux-pay .pay-total{background:#f6f7f9;text-align:center;padding:16px;border-radius:10px;margin:12px 0}
 `}</style><section className="flux-pay">
 {result?<><h2>Venta registrada</h2><div className="pay-total"><strong style={{fontSize:24,color:'#15803d'}}>{money(Math.round(result.total*100))}</strong></div><p>Ticket #{result.ticket_id}</p><p>Cambio: {money(Math.round(result.change*100))}</p><p>Guardado en SQLite.</p><button className="pay-primary" style={{width:'100%'}} onClick={onClose}>Nueva venta</button></>:<>
 <h2>Confirmar cobro</h2><div className="pay-total">Total a pagar<br/><strong style={{fontSize:26}}>{money(total)}</strong></div>
 <div style={{maxHeight:120,overflow:'auto'}}>{items.map(l=><div className="pay-row" key={l.variant_id}><span>{l.name} × {l.qty}</span><strong>{money(Math.round(l.price*100)*l.qty)}</strong></div>)}</div>
 <p>Método de pago</p><div className="pay-row">{[['efectivo','Efectivo'],['terminal','Tarjeta'],['mixto','Mixto']].map(([id,label])=><button key={id} disabled={busy||uncertain} style={{flex:1,borderColor:method===id?'#e98238':'#ddd',background:method===id?'#fff7ed':'white'}} onClick={()=>{setMethod(id);setApproved(false)}}>{label}</button>)}</div>
 {method==='mixto'&&<label>Importe con tarjeta<input disabled={busy||uncertain} inputMode="decimal" value={card} onChange={e=>setCard(e.target.value)}/></label>}
 {method!=='terminal'&&<><label>Efectivo recibido<input disabled={busy||uncertain} inputMode="decimal" value={cash} onChange={e=>setCash(e.target.value)}/></label><div className="pay-row">{[Math.max(0,total-k)/100,500,1000,2000].filter(Number.isFinite).map((n,i)=><button key={i} disabled={busy||uncertain} onClick={()=>setCash(n.toFixed(2))}>{money(n*100)}</button>)}</div></>}
 {method!=='efectivo'&&<label><input type="checkbox" checked={approved} disabled={busy||uncertain} onChange={e=>setApproved(e.target.checked)}/> Pago aprobado en terminal externa</label>}
 <div className="pay-total pay-row"><span>Cambio</span><strong style={{color:'#15803d'}}>{money(Math.max(0,c+k-total)||0)}</strong></div>
 {error&&<p role="alert" style={{color:'#b91c1c'}}>{error}</p>}
 <div className="pay-row"><button disabled={busy||uncertain} onClick={onClose}>Cancelar</button><button className="pay-primary" disabled={busy||(!valid&&!uncertain)} onClick={confirm}>{busy?'Procesando…':uncertain?'Reintentar mismo cobro':'Confirmar cobro'}</button></div>
 </>}
 </section></div>
}
