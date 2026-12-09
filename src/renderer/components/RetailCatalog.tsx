import React, {useEffect,useState} from 'react'
export default function RetailCatalog() {
 const api=(window as any).api
 const [products,setProducts]=useState<any[]>([]),[variants,setVariants]=useState<any[]>([])
 const [search,setSearch]=useState(''),[product,setProduct]=useState<any>(null),[variant,setVariant]=useState<any>(null)
 const [message,setMessage]=useState(''),[busy,setBusy]=useState(false)
 const load=async()=>{const [p,v]=await Promise.all([api.getProducts(),api.getInventory()]);setProducts(p);setVariants(v)}
 useEffect(()=>{load().catch(e=>setMessage(String(e)))},[])
 const save=async(channel:string,input:any)=>{
  setBusy(true);setMessage('')
  try{const r=await api.invoke(channel,input);if(!r?.success)throw Error(r?.error||'No se guardó');setProduct(null);setVariant(null);await load();setMessage('Guardado correctamente')}
  catch(e){setMessage(String(e))}finally{setBusy(false)}
 }
 const field=(obj:any,set:any,key:string,label:string,type='text')=><label style={{display:'grid',gap:4}}>{label}<input className="search-input" type={type} min={type==='number'?0:undefined} step={key==='precio'?'0.01':type==='number'?'1':undefined} value={obj[key]??''} onChange={e=>set({...obj,[key]:type==='number'?(e.target.value===''?'':Number(e.target.value)):e.target.value})}/></label>
 const download=()=>{const keys=['id','product_id','nombre','sku','talla','color','unidad','stock_actual','stock_minimo'];const csv=[keys.join(','),...variants.map(v=>keys.map(k=>'"'+String(v[k]??'').replace(/"/g,'""')+'"').join(','))].join('\n');const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='inventory.csv';a.click();URL.revokeObjectURL(url)}
 return <div className="inventory-panel">
 <div className="inventory-header"><div className="inventory-title">Inventario</div><div className="inventory-controls"><input className="search-input" placeholder="Buscar productos..." value={search} onChange={e=>setSearch(e.target.value)}/><button className="btn ghost" disabled title="Importación comercial pendiente">Importar CSV</button><button className="btn ghost" onClick={download}>Exportar CSV</button><button className="btn primary" onClick={()=>{setVariant(null);setProduct({nombre:'',category:'',precio:0,subcategory:'',descripcion:''})}}>Agregar producto</button></div></div>
 {message&&<p role="status">{message}</p>}
 {product&&<form onSubmit={e=>{e.preventDefault();save('saveRetailProduct',product)}} style={{display:'flex',flexWrap:'wrap',gap:12,padding:16}}>
 {field(product,setProduct,'nombre','Nombre')}{field(product,setProduct,'category','Categoría')}{field(product,setProduct,'subcategory','Subcategoría')}{field(product,setProduct,'precio','Precio','number')}{field(product,setProduct,'descripcion','Descripción')}
 <button className="btn primary" disabled={busy}>Guardar producto</button><button type="button" className="btn ghost" onClick={()=>setProduct(null)}>Cancelar</button></form>}
 {variant&&<form onSubmit={e=>{e.preventDefault();save('saveRetailVariant',variant)}} style={{display:'flex',flexWrap:'wrap',gap:12,padding:16}}>
 <strong>{products.find(p=>p.id===variant.product_id)?.nombre}</strong>{field(variant,setVariant,'talla','Talla')}{field(variant,setVariant,'color','Color')}{field(variant,setVariant,'stock_minimo','Stock mínimo','number')}
 <span>Las variantes nuevas comienzan con 0 unidades.</span><button className="btn primary" disabled={busy}>Guardar variante</button><button type="button" className="btn ghost" onClick={()=>setVariant(null)}>Cancelar</button></form>}
 <div className="inventory-list">{products.filter(p=>p.nombre.toLowerCase().includes(search.toLowerCase())).map(p=>{const rows=variants.filter(v=>v.product_id===p.id);return <div key={p.id} className="ingredient-row" style={{display:'block'}}>
 <div style={{display:'flex',justifyContent:'space-between',gap:12,flexWrap:'wrap'}}><div><strong>{p.nombre}</strong><div>{p.category} · ${Number(p.precio).toFixed(2)} · {rows.length?rows.length+' variantes':'Sin configurar'}</div></div><div><button className="btn ghost" onClick={()=>{setVariant(null);setProduct({...p})}}>Editar producto</button> <button className="btn primary" onClick={()=>{setProduct(null);setVariant({product_id:p.id,talla:'Unitalla',color:'',stock_minimo:0})}}>Agregar variante</button></div></div>
 {rows.map(v=><div key={v.id} style={{display:'flex',justifyContent:'space-between',gap:8,padding:'10px 0',borderTop:'1px solid #eee',flexWrap:'wrap'}}><span>{v.talla||'Unitalla'} {v.color||''} · {v.sku}</span><span style={{color:v.stock_actual<v.stock_minimo?'#dc2626':undefined}}>Stock: {v.stock_actual} · Mínimo: {v.stock_minimo}</span><button className="btn ghost" onClick={()=>{setProduct(null);setVariant({...v})}}>Editar variante</button></div>)}
 </div>})}</div></div>
}
