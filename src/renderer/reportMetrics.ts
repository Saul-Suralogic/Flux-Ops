type Sale=Record<string,any>
type Product=Record<string,any>
export function saleDay(s:Sale):string{
 const raw=String(s.retail_local_date||s.created_at||'')
 const iso=raw.match(/^(\d{4}-\d{2}-\d{2})/)
 const dmy=raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/)
 const day=iso?iso[1]:dmy?dmy[3]+'-'+dmy[2].padStart(2,'0')+'-'+dmy[1].padStart(2,'0'):''
 const d=new Date(day+'T00:00:00Z')
 return day&&!Number.isNaN(d.getTime())&&d.toISOString().slice(0,10)===day?day:''
}
const money=(v:any)=>Math.round(Number(v)*100)
export function reportMetrics(rows:Sale[],products:Product[],filter:{start?:string;end?:string;staff?:number|string}={}){
 if(filter.start&&filter.end&&filter.start>filter.end)throw Error('Rango inválido')
 const catalog=new Map(products.map(p=>[String(p.id),p]))
 const tickets=new Map<string,{amount:number;receipt:any;conflict:boolean}>()
 const days=new Map<string,{day:string;units:number;revenueCents:number}>()
 const items=new Map<string,{id:string;name:string;units:number;revenueCents:number}>()
 const variants=new Map<string,{id:string;name:string;units:number;revenueCents:number}>()
 const categories=new Map<string,{name:string;units:number;revenueCents:number}>()
 let units=0,revenueCents=0,invalidRows=0
 for(const s of rows){
 const day=saleDay(s)
 if(filter.staff!=null&&filter.staff!=='all'&&String(s.staff_id)!==String(filter.staff))continue
 if(!day){invalidRows++;continue}
 if((filter.start&&day<filter.start)||(filter.end&&day>filter.end))continue
 const qty=Number(s.cantidad),amount=money(s.total)
 if(s.total==null||!Number.isSafeInteger(amount)||amount<0||!Number.isSafeInteger(qty)||qty<=0||s.id==null){invalidRows++;continue}
 const key=s.ticket_id!=null?'ticket:'+s.ticket_id:'sale:'+s.id
 const ticket=tickets.get(key)||{amount:0,receipt:s.retail_receipt,conflict:false}
 if(ticket.receipt!==s.retail_receipt)ticket.conflict=true
 ticket.amount+=amount;tickets.set(key,ticket)
 units+=qty;revenueCents+=amount
 const d=days.get(day)||{day,units:0,revenueCents:0};d.units+=qty;d.revenueCents+=amount;days.set(day,d)
 const id=String(s.product_id??'unknown'),p=catalog.get(id),name=String(s.product||p?.nombre||'#'+id)
 const item=items.get(id)||{id,name,units:0,revenueCents:0};item.units+=qty;item.revenueCents+=amount;items.set(id,item)
 const vid=s.variant_id==null?'unassigned:'+id:String(s.variant_id)
 const variant=variants.get(vid)||{id:vid,name:String(s.variant_sku||s.sku||name+(s.variant_id==null?' · Sin variante':' · Variante '+vid)),units:0,revenueCents:0};variant.units+=qty;variant.revenueCents+=amount;variants.set(vid,variant)
 const cat=String(p?.subcategory||p?.category||p?.categoria||'Sin categoría')
 const category=categories.get(cat)||{name:cat,units:0,revenueCents:0};category.units+=qty;category.revenueCents+=amount;categories.set(cat,category)
 }
 let cashCents=0,cardCents=0,unknownCents=0
 for(const t of tickets.values()){
 try{if(t.conflict)throw Error();const r=JSON.parse(t.receipt);if(![r.cash,r.change,r.card].every(v=>typeof v==='number'&&Number.isFinite(v)&&v>=0))throw Error();const cash=money(r.cash)-money(r.change),card=money(r.card);if(cash<0||!Number.isSafeInteger(cash)||!Number.isSafeInteger(card)||cash+card!==t.amount)throw Error();cashCents+=cash;cardCents+=card}catch{unknownCents+=t.amount}
 }
 const rank=<T extends {units:number}>(a:Map<string,T>)=>Array.from(a.values()).sort((a,b)=>b.units-a.units)
 return {units,revenueCents,tickets:tickets.size,averageCents:tickets.size?Math.round(revenueCents/tickets.size):0,invalidRows,cashCents,cardCents,unknownCents,days:Array.from(days.values()).sort((a,b)=>a.day.localeCompare(b.day)),products:rank(items),variants:rank(variants),categories:rank(categories)}
}
