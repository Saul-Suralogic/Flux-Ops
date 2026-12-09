import React, { useMemo, useState } from 'react'

type RecipeIngredient = {
  nombre: string
  cantidad: string
  costo: string
}

type DemoRecipe = {
  id: number
  producto: string
  categoria: string
  rendimiento: string
  tiempo: string
  margen: string
  estado: 'Activa' | 'Borrador'
  nota: string
  ingredientes: RecipeIngredient[]
}

const DEMO_RECIPES: DemoRecipe[] = [
  {
    id: 1,
    producto: 'Hamburguesa Clásica',
    categoria: 'Cocina',
    rendimiento: '1 porción',
    tiempo: '9 min',
    margen: '68%',
    estado: 'Activa',
    nota: 'La carne se trabaja en gramos para descontar inventario con precisión por pieza vendida.',
    ingredientes: [
      { nombre: 'Pan hamburguesa', cantidad: '1 pza', costo: '$4.00' },
      { nombre: 'Carne (res)', cantidad: '180 g', costo: '$21.50' },
      { nombre: 'Queso amarillo', cantidad: '1 reb', costo: '$3.20' },
      { nombre: 'Cebolla', cantidad: '25 g', costo: '$0.90' }
    ]
  },
  {
    id: 2,
    producto: 'Papas Sazonadas',
    categoria: 'Freidora',
    rendimiento: '1 canasta',
    tiempo: '6 min',
    margen: '74%',
    estado: 'Activa',
    nota: 'Conviene mostrar esta receta al usuario porque es simple y sirve para ajustar merma por lote.',
    ingredientes: [
      { nombre: 'Papa prefrita', cantidad: '220 g', costo: '$8.80' },
      { nombre: 'Sal sazonada', cantidad: '5 g', costo: '$0.35' },
      { nombre: 'Salsa catsup', cantidad: '30 g', costo: '$1.10' }
    ]
  },
  {
    id: 3,
    producto: 'Malteada Vainilla',
    categoria: 'Barra',
    rendimiento: '16 oz',
    tiempo: '4 min',
    margen: '70%',
    estado: 'Activa',
    nota: 'La idea es que el gerente pueda detectar rápido qué insumos se mueven más en bebidas.',
    ingredientes: [
      { nombre: 'Helado vainilla', cantidad: '180 g', costo: '$9.40' },
      { nombre: 'Leche', cantidad: '220 ml', costo: '$3.10' },
      { nombre: 'Jarabe vainilla', cantidad: '20 ml', costo: '$1.25' },
      { nombre: 'Crema batida', cantidad: '25 g', costo: '$2.00' }
    ]
  },
  {
    id: 4,
    producto: 'Sandwich Club',
    categoria: 'Cocina',
    rendimiento: '1 porción',
    tiempo: '8 min',
    margen: '63%',
    estado: 'Borrador',
    nota: 'Ejemplo de receta en borrador para probar cómo se vería antes de publicarla al equipo.',
    ingredientes: [
      { nombre: 'Pan blanco', cantidad: '3 reb', costo: '$2.40' },
      { nombre: 'Jamón', cantidad: '60 g', costo: '$5.20' },
      { nombre: 'Queso manchego', cantidad: '40 g', costo: '$4.50' },
      { nombre: 'Tomate', cantidad: '35 g', costo: '$0.85' }
    ]
  }
]

export default function Recipes() {
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState<number>(DEMO_RECIPES[0].id)

  const visibleRecipes = useMemo(() => {
    const term = query.trim().toLowerCase()
    if (!term) return DEMO_RECIPES
    return DEMO_RECIPES.filter((recipe) => {
      return recipe.producto.toLowerCase().includes(term) || recipe.categoria.toLowerCase().includes(term)
    })
  }, [query])

  const selectedRecipe = visibleRecipes.find((recipe) => recipe.id === selectedId) || visibleRecipes[0] || DEMO_RECIPES[0]

  return (
    <div className="recipes-demo">
      <section className="recipes-hero panel">
        <div className="recipes-hero-copy">
          <span className="recipes-kicker">Vista de prueba</span>
          <h2>Recetas reactivadas con foco en claridad operativa</h2>
          <p>
            Esta maqueta muestra c&oacute;mo podr&iacute;a verse la secci&oacute;n para consultar recetas por producto,
            revisar ingredientes y luego editar cada ficha desde una sola pantalla.
          </p>
          <div className="recipes-hero-metrics">
            <div className="recipes-metric-card">
              <strong>4</strong>
              <span>recetas demo</span>
            </div>
            <div className="recipes-metric-card">
              <strong>11</strong>
              <span>ingredientes visibles</span>
            </div>
            <div className="recipes-metric-card">
              <strong>1</strong>
              <span>flujo unificado</span>
            </div>
          </div>
        </div>
        <div className="recipes-hero-preview">
          <div className="recipes-preview-card recipes-preview-card-main">
            <span>Modo gerente</span>
            <strong>Ver receta, costo y rendimiento sin salir de la pantalla</strong>
          </div>
          <div className="recipes-preview-card">
            <span>Pr&oacute;ximo paso</span>
            <strong>Conectar edici&oacute;n real con productos e inventario</strong>
          </div>
        </div>
      </section>

      <section className="recipes-workbench">
        <div className="recipes-sidebar panel">
          <div className="recipes-section-head">
            <div>
              <span className="recipes-eyebrow">Cat&aacute;logo</span>
              <h3>Recetas por producto</h3>
            </div>
            <button className="btn ghost small" type="button">Nueva receta</button>
          </div>

          <input
            className="recipes-search"
            placeholder="Buscar receta o categor&iacute;a"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />

          <div className="recipes-list">
            {visibleRecipes.map((recipe) => {
              const ingredientCount = recipe.ingredientes.length
              const isActive = recipe.id === selectedRecipe.id
              return (
                <button
                  key={recipe.id}
                  type="button"
                  className={`recipes-list-item ${isActive ? 'active' : ''}`}
                  onClick={() => setSelectedId(recipe.id)}
                >
                  <div className="recipes-list-item-top">
                    <span className={`recipes-state ${recipe.estado === 'Activa' ? 'is-active' : 'is-draft'}`}>{recipe.estado}</span>
                    <span className="recipes-category-chip">{recipe.categoria}</span>
                  </div>
                  <strong>{recipe.producto}</strong>
                  <span>{ingredientCount} ingredientes</span>
                  <div className="recipes-list-item-meta">
                    <small>{recipe.tiempo}</small>
                    <small>{recipe.rendimiento}</small>
                    <small>{recipe.margen} margen</small>
                  </div>
                </button>
              )
            })}
            {visibleRecipes.length === 0 && (
              <div className="recipes-empty-state">
                No hay coincidencias para esa b&uacute;squeda.
              </div>
            )}
          </div>
        </div>

        <div className="recipes-detail panel">
          <div className="recipes-section-head recipes-section-head-detail">
            <div>
              <span className="recipes-eyebrow">Detalle</span>
              <h3>{selectedRecipe.producto}</h3>
            </div>
            <div className="recipes-detail-actions">
              <button className="btn ghost small" type="button">Duplicar</button>
              <button className="btn primary small" type="button">Editar receta</button>
            </div>
          </div>

          <div className="recipes-summary-grid">
            <div className="recipes-summary-card">
              <span>Rendimiento</span>
              <strong>{selectedRecipe.rendimiento}</strong>
            </div>
            <div className="recipes-summary-card">
              <span>Tiempo prep</span>
              <strong>{selectedRecipe.tiempo}</strong>
            </div>
            <div className="recipes-summary-card">
              <span>Margen estimado</span>
              <strong>{selectedRecipe.margen}</strong>
            </div>
          </div>

          <div className="recipes-detail-layout">
            <div className="recipes-ingredients-card">
              <div className="recipes-subhead">
                <h4>Ingredientes</h4>
                <span>{selectedRecipe.ingredientes.length} l&iacute;neas</span>
              </div>

              <div className="recipes-ingredient-table">
                {selectedRecipe.ingredientes.map((ingredient) => (
                  <div key={`${selectedRecipe.id}-${ingredient.nombre}`} className="recipes-ingredient-row">
                    <div>
                      <strong>{ingredient.nombre}</strong>
                      <span>Descuento autom&aacute;tico desde inventario</span>
                    </div>
                    <div className="recipes-ingredient-values">
                      <span>{ingredient.cantidad}</span>
                      <strong>{ingredient.costo}</strong>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <aside className="recipes-notes-card">
              <div className="recipes-subhead">
                <h4>Resumen visual</h4>
                <span>Mock UI</span>
              </div>
              <p>{selectedRecipe.nota}</p>

              <div className="recipes-next-steps">
                <div>
                  <span>Siguiente mejora</span>
                  <strong>Edici&oacute;n por bloques</strong>
                </div>
                <div>
                  <span>Integraci&oacute;n</span>
                  <strong>Productos + Inventario</strong>
                </div>
                <div>
                  <span>Modo de prueba</span>
                  <strong>Sin guardar cambios</strong>
                </div>
              </div>
            </aside>
          </div>
        </div>
      </section>
    </div>
  )
}
 
