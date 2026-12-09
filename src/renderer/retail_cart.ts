export type RetailVariant = {id:number;product_id:number;talla?:string;color?:string;sku:string;stock_actual:number;stock_minimo:number}
export type RetailLine = {variant_id?:number;qty:number}
export function remainingStock(v:RetailVariant, lines:RetailLine[]) {
 return Math.max(0,v.stock_actual-lines.filter(l=>l.variant_id===v.id).reduce((sum,l)=>sum+l.qty,0))
}
export function canSetQuantity(v:RetailVariant|undefined, lines:RetailLine[], qty:number) {
 return Number.isSafeInteger(qty)&&qty>=0&&(qty===0||!!v&&qty<=remainingStock(v,lines))
}
