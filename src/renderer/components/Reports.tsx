import React,{useMemo,useState,useEffect} from 'react'
import {Line,Doughnut} from 'react-chartjs-2'
import 'chart.js/auto'
import {reportMetrics} from '../reportMetrics'
const fmt=(n:number)=>new Intl.NumberFormat('es-MX',{style:'currency',currency:'MXN'}).format(n/100)
const localDay=(d:Date)=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')
const orange='#e98238',purple='#6366f1'
const css=`
.rp2{color:#29292e;min-width:0;padding:16px;box-sizing:border-box;font-size:14px}
.rp2 *{box-sizing:border-box}
.rp2 h2,.rp2 h3,.rp2 p{margin:0}
.rp2 h2{font-size:23px}.rp2 h3{font-size:15px}
.rp2 .rp-muted{color:#6b7280;font-size:12px}
.rp2 .rp-head,.rp2 .rp-filters,.rp2 .rp-tabs{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:16px}
.rp2 .rp-head{justify-content:space-between}
.rp2 .rp-filters label{display:flex;flex-direction:column;gap:4px;font-size:12px;color:#555}
.rp2 select,.rp2 input,.rp2 button{font:inherit;border:1px solid #e5e7eb;border-radius:8px;background:white;color:#29292e;padding:8px 12px;max-width:100%}
.rp2 button{cursor:pointer}.rp2 button.active{background:#e98238;color:white;border-color:#e98238}
.rp2 .rp-tabs{border-bottom:1px solid #e5e7eb;padding-bottom:10px}
.rp2 .rp-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(160px,100%),1fr));gap:12px;margin-bottom:14px}
.rp2 .rp-card{background:#fff;border:1px solid #e8e9ed;border-radius:12px;padding:16px;min-width:0;margin-bottom:12px}
.rp2 .rp-grid .rp-card{margin:0}
.rp2 .rp-value{font-size:24px;font-weight:700;margin-top:8px;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
.rp2 .rp-chart{height:245px;position:relative;margin-top:14px;min-width:0}
.rp2 .rp-row{display:flex;justify-content:space-between;gap:12px;padding:10px 0;border-bottom:1px solid #f0f1f3;overflow-wrap:anywhere}
.rp2 .rp-row:last-child{border:0}
.rp2 .rp-split{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(280px,100%),1fr));gap:12px}
.rp2 .rp-track{height:7px;background:#f0f1f3;border-radius:8px;overflow:hidden;margin-bottom:10px}
.rp2 .rp-track span{display:block;height:100%;background:#e98238;border-radius:8px}
`
export default function Reports({allSales=[],salesLoaded=false,products=[],productsLoaded=false}:{allSales?:any[];salesLoaded?:boolean;products?:any[];productsLoaded?:boolean}){
 const [tab,setTab]=useState('Resumen'),[period,setPeriod]=useState('all'),[start,setStart]=useState(''),[end,setEnd]=useState(''),[staff,setStaff]=useState('all'),[staffList,setStaffList]=useState<any[]>([]),[metric,setMetric]=useState<'units'|'revenue'>('revenue')
 useEffect(()=>{let active=true;Promise.resolve((window as any).api.getStaff()).then(s=>{if(active&&Array.isArray(s))setStaffList(s)}).catch(()=>{});return()=>{active=false}},[])
 const range=useMemo(()=>{const now=new Date(),today=localDay(now);if(period==='today')return {start:today,end:today};if(period==='week'){const d=new Date(now);d.setDate(d.getDate()-6);return {start:localDay(d),end:today}}if(period==='month')return {start:localDay(new Date(now.getFullYear(),now.getMonth(),1)),end:today};if(period==='custom')return {start,end};return {}},[period,start,end])
 const invalid=!!(range.start&&range.end&&range.start>range.end)
 const filter={...range,staff}
 const data=useMemo(()=>reportMetrics(invalid?[]:allSales,products,invalid?{}:filter),[allSales,products,range,staff,invalid])
 const sellers=useMemo(()=>{const ids=Array.from(new Set(allSales.map(s=>s.staff_id==null?'unassigned':String(s.staff_id))));return ids.map(id=>({id,name:id==='unassigned'?'Sin asignar':'Vendedor #'+id,legacyName:staffList.find(s=>String(s.id)===id)?.nombre})).filter(s=>staff==='all'||s.id===staff).map(s=>({...s,metrics:reportMetrics(invalid?[]:allSales.filter(r=>(r.staff_id==null?'unassigned':String(r.staff_id))===s.id),products,invalid?{}:range)})).sort((a,b)=>b.metrics.revenueCents-a.metrics.revenueCents)},[allSales,products,range,staff,staffList,invalid])
 const opts={responsive:true,maintainAspectRatio:false,plugins:{legend:{display:false}},scales:{y:{beginAtZero:true}}}
 const values=(r:{units:number;revenueCents:number})=>metric==='units'?r.units:r.revenueCents/100
 const ranking=(rows:any[])=>{const sorted=[...rows].sort((a,b)=>values(b)-values(a)).slice(0,10),max=Math.max(1,...sorted.map(values));return sorted.length?sorted.map((r,i)=><div key={r.id||r.name||i}><div className="rp-row"><span>{r.name}</span><strong>{metric==='units'?r.units+' uds.':fmt(r.revenueCents)}</strong></div><div className="rp-track"><span style={{width:values(r)/max*100+'%'}}/></div></div>):<p className="rp-muted">Sin ventas en este periodo.</p>}
 const payments=[{name:'Efectivo neto',amount:data.cashCents,color:orange},{name:'Tarjeta',amount:data.cardCents,color:purple},{name:'Sin desglose verificado',amount:data.unknownCents,color:'#9ca3af'}]
 if(!salesLoaded||!productsLoaded)return <div>Cargando reportes...</div>
 return <div className="rp2"><style>{css}</style>
 <div className="rp-head"><div><h2>Reportes de ventas</h2><p className="rp-muted">Análisis comercial · Información local</p></div></div>
 <div className="rp-tabs">{['Resumen','Productos','Vendedores','Pagos'].map(t=><button key={t} className={tab===t?'active':''} onClick={()=>setTab(t)}>{t}</button>)}</div>
 <div className="rp-filters"><label>Periodo<select value={period} onChange={e=>setPeriod(e.target.value)}><option value="all">Todo el historial</option><option value="today">Hoy</option><option value="week">Últimos 7 días</option><option value="month">Este mes</option><option value="custom">Personalizado</option></select></label>{period==='custom'&&<><label>Desde<input type="date" value={start} onChange={e=>setStart(e.target.value)}/></label><label>Hasta<input type="date" value={end} onChange={e=>setEnd(e.target.value)}/></label></>}<label>Vendedor<select value={staff} onChange={e=>setStaff(e.target.value)}><option value="all">Todos</option>{Array.from(new Set(allSales.filter(s=>s.staff_id!=null).map(s=>String(s.staff_id)))).map(id=><option key={id} value={id}>Vendedor #{id}</option>)}</select></label><div style={{marginLeft:'auto',display:'flex',gap:6}}>{(['units','revenue'] as const).map(m=><button key={m} className={metric===m?'active':''} onClick={()=>setMetric(m)}>{m==='units'?'Unidades':'Ingresos'}</button>)}</div></div>
 {invalid&&<p role="alert">La fecha inicial debe ser anterior a la final.</p>}
 {data.invalidRows>0&&<p role="alert">Registros excluidos por datos inválidos: {data.invalidRows}</p>}
 {tab==='Resumen'&&<><div className="rp-grid">{[['Ingresos totales',fmt(data.revenueCents)],['Tickets generados',data.tickets],['Unidades vendidas',data.units],['Ticket promedio',fmt(data.averageCents)]].map(([n,v])=><div className="rp-card" key={n}><div className="rp-muted">{n}</div><div className="rp-value">{v}</div></div>)}</div><div className="rp-card"><h3>{metric==='units'?'Unidades':'Ingresos'} por día</h3>{data.days.length?<div className="rp-chart"><Line data={{labels:data.days.map(d=>d.day),datasets:[{label:metric==='units'?'Unidades':'Ingresos',data:data.days.map(values),borderColor:orange,backgroundColor:'#e9823820',fill:true,tension:.25,pointRadius:4}]}} options={opts}/></div>:<p className="rp-muted">Sin ventas en este periodo.</p>}</div><div className="rp-split"><div className="rp-card"><h3>Productos destacados</h3>{ranking(data.products)}</div><div className="rp-card"><h3>Actividad comercial</h3><div className="rp-row"><span>Días con ventas</span><strong>{data.days.length}</strong></div><div className="rp-row"><span>Producto más vendido</span><strong>{data.products[0]?.name||'—'}</strong></div><div className="rp-row"><span>Pagos sin desglose</span><strong>{fmt(data.unknownCents)}</strong></div></div></div></>}
 {tab==='Productos'&&<><div className="rp-split"><div className="rp-card"><h3>Top productos</h3>{ranking(data.products)}</div><div className="rp-card"><h3>Categorías</h3>{ranking(data.categories)}</div></div><div className="rp-card"><h3>Variantes vendidas</h3>{ranking(data.variants)}</div></>}
 {tab==='Vendedores'&&<div className="rp-card"><h3>Rendimiento por vendedor</h3><p className="rp-muted">Identificadores registrados en ventas; nombres pendientes de validar.</p>{sellers.filter(s=>s.metrics.tickets>0).map(s=><div className="rp-row" key={s.id}><div><strong>{s.name}</strong><div className="rp-muted">{s.metrics.tickets} tickets · {s.metrics.units} unidades</div></div><strong>{fmt(s.metrics.revenueCents)}</strong></div>)}</div>}
 {tab==='Pagos'&&<div className="rp-card"><h3>Distribución de ingresos</h3><div className="rp-split"><div>{data.revenueCents>0?<div className="rp-chart"><Doughnut data={{labels:payments.map(p=>p.name),datasets:[{data:payments.map(p=>p.amount/100),backgroundColor:payments.map(p=>p.color),borderWidth:0}]}} options={{responsive:true,maintainAspectRatio:false,cutout:'70%',plugins:{legend:{display:false}}}}/></div>:<p className="rp-muted">Sin ingresos en este periodo.</p>}</div><div>{payments.map(p=><div className="rp-row" key={p.name}><span><span style={{display:'inline-block',width:9,height:9,borderRadius:'50%',background:p.color,marginRight:8}}/>{p.name}</span><strong>{fmt(p.amount)} · {data.revenueCents?(p.amount/data.revenueCents*100).toFixed(1):'0'}%</strong></div>)}<div className="rp-row"><strong>Total</strong><strong>{fmt(data.revenueCents)}</strong></div></div></div></div>}
 </div>
}
