import React, { useEffect, useState } from 'react'

export default function RecipeModal({ productId, productName, onClose }: { productId: number; productName: string; onClose: () => void }) {
  const [items, setItems] = useState<Array<any>>([])
  const [ingredientsMap, setIngredientsMap] = useState<Record<number, any>>({})

  useEffect(() => {
    let mounted = true
    const load = async () => {
      try {
        const recipes = await (window as any).api.getRecipes()
        const inv = await (window as any).api.getInventory()
        const map: Record<number, any> = {}
        for (const i of inv) map[i.id] = i
        if (!mounted) return
        setIngredientsMap(map)
        const list = (recipes || []).filter((r: any) => r.product_id === productId)
        setItems(list)
      } catch (e) {
        console.error('Error loading recipe', e)
      }
    }
    load()
    return () => { mounted = false }
  }, [productId])

  return (
    <div className="modal-backdrop">
      <div className="modal">
        <div className="modal-header">
          <h3>Receta: {productName}</h3>
          <button className="close-btn" onClick={onClose}>Cerrar</button>
        </div>
        <div className="modal-body">
          {items.length === 0 && <div style={{ color: '#666' }}>No hay ingredientes asignados a este producto</div>}
          {items.length > 0 && (
            <ul>
              {items.map((it: any) => (
                <li key={it.id} style={{ marginBottom: 8 }}>
                  <strong>{ingredientsMap[it.ingredient_id] ? ingredientsMap[it.ingredient_id].nombre : ('#' + it.ingredient_id)}</strong>
                  : {it.cantidad_usada} {ingredientsMap[it.ingredient_id] ? ingredientsMap[it.ingredient_id].unidad : ''}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  )
}
