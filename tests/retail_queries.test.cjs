const {test}=require('node:test')
const assert=require('node:assert/strict')
const {retailInventorySql,retailProductsSql}=require('../dist/main/retail_queries.js')
test('retail queries distinguish catalog products and configured variants',async()=>{
 const SQL=await require('sql.js')(),db=new SQL.Database()
 try{
 db.run("CREATE TABLE products(id,nombre,precio,category,subcategory,descripcion,image_url);CREATE TABLE product_variants(id,product_id,sku,talla,color,activo);CREATE TABLE inventory_stock(variant_id,stock_actual,stock_minimo);INSERT INTO products VALUES(1,'A',10,'Gorras','','',''),(2,'B',20,'Calzado','','','');INSERT INTO product_variants VALUES(1,1,'A-S','S',NULL,1),(2,1,'A-M','M',NULL,1);INSERT INTO inventory_stock VALUES(1,4,5),(2,6,2)")
 const inv=db.exec(retailInventorySql)[0];assert.equal(inv.values.length,2);assert.equal(inv.values.reduce((s,x)=>s+x[inv.columns.indexOf('stock_actual')],0),10)
 const prod=db.exec(retailProductsSql)[0];assert.deepEqual(prod.values.map(x=>x[prod.columns.indexOf('stock_configured')]),[1,0])
 }finally{db.close()}
})
