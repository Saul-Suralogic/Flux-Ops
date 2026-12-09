import React, { useEffect, useState, useRef } from 'react'
import TWProductCard from './TWProductCard'

type Product = { id: number; nombre: string; precio: number; image_url?: string; imagePath?: string | null }

export default function Products({ items = [], productsLoaded = false, onAddProduct, search, onSearchChange, category: propCategory, onCategoryChange, selectedProductId, retail=false, availability={} }: { items?: Product[]; productsLoaded?: boolean; onAddProduct?: (p: { id: number; nombre: string; precio: number; image_url?: string }) => void, search?: string, onSearchChange?: (s:string)=>void, category?: string, onCategoryChange?: (c:string)=>void, selectedProductId?: number | null; retail?:boolean; availability?:Record<number,{configured:boolean;available:number;low:boolean}> }) {
  const [filter, setFilter] = useState('')
  const [category, setCategory] = useState<string>(propCategory || 'all')
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const moreCategories = ['Unisex', 'Deportivas', 'Casual', 'Premium', 'Kids', 'Ofertas']
  useEffect(() => {
    function onDocClick(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false)
    }
    document.addEventListener('click', onDocClick)
    return () => document.removeEventListener('click', onDocClick)
  }, [])
  // prefer parent-controlled category when provided
  useEffect(() => { if (typeof propCategory === 'string') setCategory(propCategory) }, [propCategory])
  const effectiveFilter = typeof search === 'string' ? search : filter

  // add/remove handled elsewhere; this view only filters and shows products

  return (
    <div>
      <div className="panel-controls" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <button className={`chip ${category === 'all' ? 'active' : ''}`} onClick={() => { const v='all'; (onCategoryChange ? onCategoryChange(v) : setCategory(v)) }}>Todos</button>
              <button className={`chip ${category === 'Gorras' ? 'active' : ''}`} onClick={() => { const v='Gorras'; (onCategoryChange ? onCategoryChange(v) : setCategory(v)) }}>Gorras</button>
              <button className={`chip ${category === 'Calzado' ? 'active' : ''}`} onClick={() => { const v='Calzado'; (onCategoryChange ? onCategoryChange(v) : setCategory(v)) }}>Calzado</button>
              <button className={`chip ${category === 'Accesorios' ? 'active' : ''}`} onClick={() => { const v='Accesorios'; (onCategoryChange ? onCategoryChange(v) : setCategory(v)) }}>Accesorios</button>
            </div>
          </div>
        </div>
        <div ref={menuRef} style={{ position: 'relative' }}>
          <button aria-label="Opciones" title="Opciones" className="icon-btn" style={{ background: 'transparent', border: 'none', padding: 6, cursor: 'pointer' }} onClick={(e)=>{ e.stopPropagation(); setMenuOpen(open=>!open)}}>
            <svg width="18" height="14" viewBox="0 0 18 14" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M1 2h16" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/>
              <path d="M1 7h16" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/>
              <path d="M1 12h16" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
          </button>
          {menuOpen && (
            <div style={{ position: 'absolute', right: 0, marginTop: 8, background: '#fff', border: '1px solid #e5e7eb', borderRadius: 8, boxShadow: '0 6px 20px rgba(0,0,0,0.08)', zIndex: 50, minWidth: 220 }}>
              {moreCategories.map((cat) => (
                <button key={cat} onClick={() => { (onCategoryChange ? onCategoryChange(cat) : setCategory(cat)); setMenuOpen(false) }} style={{ display: 'block', width: '100%', textAlign: 'left', padding: '8px 12px', background: 'transparent', border: 'none', cursor: 'pointer' }}>
                  {cat}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="product-grid grid grid-cols-2 md:grid-cols-3 lg:grid-cols-3 gap-6">
        {!productsLoaded ? <div>Cargando productos...</div> : null}
        {items
          .filter(p => (
            category === 'all'
            || ((p as any).categoria === category)
            || ((p as any).category === category)
            || ((p as any).subcategory === category)
          ))
          .filter(p => !effectiveFilter || p.nombre.toLowerCase().includes(effectiveFilter.toLowerCase()))
          .map((p) => (
          <div key={p.id}><TWProductCard product={p} isSelected={Number(selectedProductId) === Number(p.id)} onAdd={(prod)=>{ if(onAddProduct) onAddProduct(prod)}} />{retail&&<div style={{fontSize:13,padding:'4px 8px',color:!availability[p.id]?.available?'#b91c1c':'#374151'}}>{!availability[p.id]?.configured?'Sin configurar':availability[p.id].available===0?'Agotado / sin unidades libres':availability[p.id].available+' disponibles'}{availability[p.id]?.low?' · Stock bajo':''}</div>}</div>
        ))}
      </div>
    </div>
  )
}
