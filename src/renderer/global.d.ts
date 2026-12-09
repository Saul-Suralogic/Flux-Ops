export {}

declare global {
  interface Window {
    api: {
      getProducts: () => Promise<Array<{ id: number; nombre: string; precio: number; image_url?: string }>>
      sellProduct: (productId: number, qty?: number, staffId?: number|null, tableId?: number|null, isDelivery?: boolean|number) => Promise<{ success: boolean; lowStock?: any[]; saleId?: number }>
      getReports: () => Promise<any>
      getReports: () => Promise<any>
      createProduct: (nombre: string, precio: number, image_url?: string) => Promise<{ id: number }>
      updateProduct: (id: number, nombre: string, precio: number, image_url?: string) => Promise<{ changes: number }>
      deleteProduct: (id: number) => Promise<{ changes: number }>
      createProduct: (nombre: string, precio: number, image_url?: string) => Promise<{ id: number }>
      updateProduct: (id: number, nombre: string, precio: number, image_url?: string) => Promise<{ changes: number }>
      deleteProduct: (id: number) => Promise<{ changes: number }>
      // tables removed for POS-only build
    }
  }
}
