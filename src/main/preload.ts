import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('api', {
  getProducts: () => ipcRenderer.invoke('getProducts'),
  getRecipes: () => ipcRenderer.invoke('getRecipes'),
  getInventory: () => ipcRenderer.invoke('getInventory'),
  readInventoryCsv: () => ipcRenderer.invoke('readInventoryCsv'),
  // generic invoke wrapper for components that call api.invoke(action, ...args)
  invoke: (channel: string, ...args: any[]) => ipcRenderer.invoke(channel, ...args),
  // helper to get a product image file:// path
  getProductImagePath: (productId: number) => ipcRenderer.invoke('getProductImagePath', productId),
  createTicket: (payload: any) => ipcRenderer.invoke('createTicket', payload),
  sellProduct: (productId: number, qty = 1, staffId: number | null = null, tableId: number | null = null, isDelivery: boolean | number = false, metadata?: any) => ipcRenderer.invoke('sellProduct', productId, qty, staffId, tableId, isDelivery, metadata),
  updateTicket: (ticketId: number, patch: any) => ipcRenderer.invoke('updateTicket', ticketId, patch),
  updateSaleMetadata: (saleId: number, patch: any) => ipcRenderer.invoke('updateSaleMetadata', saleId, patch),
  checkOrderAvailability: (items: Array<{ product_id: number; qty: number }>) => ipcRenderer.invoke('checkOrderAvailability', items),
  checkCombinedOrderAvailability: (items: Array<{ product_id: number; qty: number }>) => ipcRenderer.invoke('checkCombinedOrderAvailability', items),
  getOrders: () => ipcRenderer.invoke('getOrders'),
  getCancelledOrdersCount: (targetIso: string) => ipcRenderer.invoke('getCancelledOrdersCount', targetIso),
  createOrder: (payload: any) => ipcRenderer.invoke('createOrder', payload),
  updateOrder: (orderId: number, patch: any) => ipcRenderer.invoke('updateOrder', orderId, patch),
  deleteOrder: (orderId: number) => ipcRenderer.invoke('deleteOrder', orderId),
  getUsers: () => ipcRenderer.invoke('getUsers'),
  getStaff: () => ipcRenderer.invoke('getStaff'),
  getTables: () => ipcRenderer.invoke('getTables'),
  createTable: (clave: string, nombre: string, seats: number) => ipcRenderer.invoke('createTable', clave, nombre, seats),
  updateTable: (id: number, patch: any) => ipcRenderer.invoke('updateTable', id, patch),
  assignTable: (tableId: number, saleId: number) => ipcRenderer.invoke('assignTable', tableId, saleId),
  releaseTable: (tableId: number) => ipcRenderer.invoke('releaseTable', tableId),
  runAllImports: () => ipcRenderer.invoke('runAllImports'),
  importTablesFromCsv: () => ipcRenderer.invoke('importTablesFromCsv'),
  createUser: (username: string, password: string, role = 'operator') => ipcRenderer.invoke('createUser', username, password, role),
  getAllSales: () => ipcRenderer.invoke('getAllSales'),
  // read sales CSV directly (prefer userData sales.csv, fallback to repo)
  readSalesCsv: () => ipcRenderer.invoke('readSalesCsv'),
  exportStaff: () => ipcRenderer.invoke('exportStaff'),
  exportSales: () => ipcRenderer.invoke('exportSales'),
  login: (username: string, password: string) => ipcRenderer.invoke('login', username, password),
  getReports: () => ipcRenderer.invoke('getReports'),
  exportProducts: () => ipcRenderer.invoke('exportProducts'),
  importProducts: (csvText: string) => ipcRenderer.invoke('importProducts', csvText),
  importRecipes: (csvText: string) => ipcRenderer.invoke('importRecipes', csvText),
  importRecipesFromFile: () => ipcRenderer.invoke('importRecipesFromFile'),
  exportRecipes: () => ipcRenderer.invoke('exportRecipes'),
  saveReportPdf: (html: string, filenameHint?: string) => ipcRenderer.invoke('saveReportPdf', html, filenameHint),
  printReport: (html: string) => ipcRenderer.invoke('printReport', html),
  createRecipe: (productId: number, ingredientId: number, cantidad: number) => ipcRenderer.invoke('createRecipe', productId, ingredientId, cantidad),
  deleteRecipe: (id: number) => ipcRenderer.invoke('deleteRecipe', id),
  importInventory: (csvText: string) => ipcRenderer.invoke('importInventory', csvText),
  exportInventory: () => ipcRenderer.invoke('exportInventory'),
  createIngredient: (nombre: string, unidad: string, stock_actual: number, stock_minimo: number) => ipcRenderer.invoke('createIngredient', nombre, unidad, stock_actual, stock_minimo),
  updateIngredient: (id: number, nombre: string, unidad: string, stock_actual: number, stock_minimo: number) => ipcRenderer.invoke('updateIngredient', id, nombre, unidad, stock_actual, stock_minimo),
  deleteIngredient: (id: number) => ipcRenderer.invoke('deleteIngredient', id),
  getIngredientHistory: (id: number) => ipcRenderer.invoke('getIngredientHistory', id),
  recordIngredientChange: (id: number, entry: any) => ipcRenderer.invoke('recordIngredientChange', id, entry),
  // exportStaff/exportSales already defined above
  importSales: (csvText: string) => ipcRenderer.invoke('importSales', csvText),
  createProduct: (nombre: string, precio: number, image_url?: string) => ipcRenderer.invoke('createProduct', nombre, precio, image_url),
  updateProduct: (id: number, nombre: string, precio: number, image_url?: string) => ipcRenderer.invoke('updateProduct', id, nombre, precio, image_url),
  deleteProduct: (id: number) => ipcRenderer.invoke('deleteProduct', id),
  // subscribe to main-process events
  onProductsUpdated: (cb: (...args: any[]) => void) => {
    const listener = (_: any, ...args: any[]) => cb(...args)
    ipcRenderer.on('products-updated', listener)
    return () => ipcRenderer.removeListener('products-updated', listener)
  },
  onSalesUpdated: (cb: (...args: any[]) => void) => {
    const listener = (_: any, ...args: any[]) => cb(...args)
    ipcRenderer.on('sales-updated', listener)
    return () => ipcRenderer.removeListener('sales-updated', listener)
  }
  ,
  onOrdersUpdated: (cb: (...args: any[]) => void) => {
    const listener = (_: any, ...args: any[]) => cb(...args)
    ipcRenderer.on('orders-updated', listener)
    return () => ipcRenderer.removeListener('orders-updated', listener)
  }
  ,
  onInventoryUpdated: (cb: (...args: any[]) => void) => {
    const listener = (_: any, ...args: any[]) => cb(...args)
    ipcRenderer.on('ingredients-updated', listener)
    return () => ipcRenderer.removeListener('ingredients-updated', listener)
  }
  ,
  onScannerData: (cb: (data: string) => void) => {
    const listener = (_: any, data: any) => cb(String(data))
    ipcRenderer.on('scanner-data', listener)
    return () => ipcRenderer.removeListener('scanner-data', listener)
  }
})
