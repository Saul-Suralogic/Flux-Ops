import React, { useEffect, useState } from 'react'
import BigButton from './BigButton'
import { getProducts } from '../devApi'

type Product = { id: number; nombre: string; precio: number; image_url?: string }

export default function POS({ onAddProduct } : { onAddProduct?: (p: {id:number; nombre:string; precio:number; image_url?:string}) => void }) {
  const [products, setProducts] = useState<Product[]>([])

  useEffect(() => {
    ;(async () => {
      const p = await getProducts()
      setProducts(p)
    })()
  }, [])

  return (
    <div>
      <div className="panel-header">
        <strong>Productos</strong>
      </div>
      <div className="product-grid">
        {products.map((p) => (
          <BigButton key={p.id} variant="pink" onClick={() => onAddProduct ? onAddProduct(p) : undefined}>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
              {p.image_url && <img src={p.image_url} alt={p.nombre} style={{ height: 64, width: 120, objectFit: 'cover', borderRadius: 8, marginBottom: 8 }} />}
              <div>{p.nombre}</div>
              <div style={{ fontSize: 13, opacity: 0.9 }}>${p.precio}</div>
            </div>
          </BigButton>
        ))}
      </div>
    </div>
  )
}
