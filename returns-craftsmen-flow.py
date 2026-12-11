# Credit sale -> partial customer return (debt first) -> purchase -> supplier return; craftsmen: add, duplicate, edit, hide, restore.
from playwright.sync_api import sync_playwright
errs=[]
with sync_playwright() as p:
    b=p.chromium.launch(); ctx=b.new_context(viewport={'width':390,'height':850}, locale='ar', service_workers='block'); pg=ctx.new_page()
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type=='error' else None)
    pg.goto('http://localhost:8765/index.html'); pg.wait_for_selector('#go')
    pg.fill('#name','المالك'); pg.fill('#c1','1234'); pg.fill('#c2','1234'); pg.click('#go'); pg.wait_for_selector('.tile.sell')
    pg.evaluate("window.__app.engine.products.update('dict-11',{salePrice:'20',purchasePrice:'10'})")
    # sale: 5 x 20 = 100, paid 40 -> debt 60
    pg.click('.tile.sell'); pg.wait_for_selector('#list .res'); pg.fill('#q','11'); pg.press('#q','Enter'); pg.wait_for_selector('.sline'); pg.fill('.sline .n','5'); pg.press('.sline .n','Enter')
    pg.click('#pay'); pg.wait_for_selector('#pwpaid'); pg.fill('#pwpaid','40'); pg.fill('#pwn','عمر'); pg.fill('#pwp','0612345678'); pg.click('.mbtns2 .gold'); pg.wait_for_timeout(900)
    pg.click('#hdrBack'); pg.wait_for_selector('.tile[data-id=returns]')
    # customer return: choose which return, search by customer name, return 4 (=80): 60 reduces the debt, 20 refunded
    pg.click('.tile[data-id=returns]'); pg.wait_for_selector('.sheet'); pg.click('.sheet .btn.gold >> text=إرجاع من زبون'); pg.wait_for_selector('#main .res')
    pg.fill('#q','عمر'); pg.wait_for_timeout(400); print('invoices found:', pg.locator('#main .res').count())
    pg.click('#main .res'); pg.wait_for_selector('.ret-line'); pg.fill('.rq','4'); print('preview total:', pg.inner_text('#rt')); pg.screenshot(path='/tmp/shots/ret_1.png')
    pg.fill('.rq','9'); pg.click('#go'); pg.wait_for_timeout(500); print('exceeds ->', pg.inner_text('.toast'))
    pg.fill('.rq','4'); pg.click('#go'); pg.wait_for_selector('.sheet'); print('result:', pg.inner_text('.sheet').replace('\n',' | ')); pg.screenshot(path='/tmp/shots/ret_2.png')
    pg.click('.mbtns .gold'); pg.wait_for_selector('.tile[data-id=customers]')
    pg.click('.tile[data-id=customers]'); pg.wait_for_selector('#sum'); print('customer debts after return:', pg.inner_text('#sum'))
    pg.click('#hdrBack'); pg.wait_for_selector('.tile[data-id=returns]')
    # a second return shows what is left (1 piece) and the "all" button
    pg.click('.tile[data-id=returns]'); pg.click('.sheet .btn.gold >> text=إرجاع من زبون'); pg.wait_for_selector('#main .res'); pg.click('#main .res'); pg.wait_for_selector('.ret-line')
    print('line info:', pg.inner_text('.ret-line').replace('\n',' | ')); pg.click('.rall'); print('all ->', pg.input_value('.rq'))
    # purchase 10 x 10 (30 paid, 70 due), then return 3 (=30) to the supplier: all of it reduces the due
    pg.click('#hdrBack'); pg.click('#hdrBack'); pg.wait_for_selector('.tile[data-id=returns]')
    pg.evaluate("""async()=>{const e=window.__app.engine; const p=(await e.products.search('11'))[0]; await e.purchase({supplier:{name:'مورد',phone:'0611111111'},lines:[{productId:p.id,qty:10,price:'10'}],paid:'30'});}""")
    pg.click('.tile[data-id=returns]'); pg.click('.sheet .btn.gold >> text=إرجاع للمورد'); pg.wait_for_selector('#main .res'); pg.click('#main .res'); pg.wait_for_selector('.ret-line')
    pg.fill('.rq','3'); print('supplier preview:', pg.inner_text('#rt')); pg.click('#go'); pg.wait_for_selector('.sheet'); print('supplier result:', pg.inner_text('.sheet').replace('\n',' | ')); pg.click('.mbtns .gold')
    pg.wait_for_selector('.tile[data-id=suppliers]'); pg.click('.tile[data-id=suppliers]'); pg.wait_for_selector('#sum'); print('supplier dues:', pg.inner_text('#sum')); pg.click('#hdrBack'); pg.wait_for_selector('.tile[data-id=craftsmen]')
    # craftsmen
    pg.click('.tile[data-id=craftsmen]'); pg.wait_for_selector('#add'); print('empty:', pg.inner_text('#list').strip())
    pg.click('#add'); pg.fill('#n','حسن'); pg.fill('#tr','سباك'); pg.fill('#ph','0661234567'); pg.fill('#di','الحي المحمدي'); pg.click('.mbtns .gold'); pg.wait_for_selector('.cft')
    pg.click('#add'); pg.fill('#n','آخر'); pg.fill('#tr','كهربائي'); pg.fill('#ph','0661234567'); pg.click('.mbtns .gold'); pg.wait_for_timeout(300); print('duplicate ->', pg.inner_text('#perr')); pg.click('.mbtns .btn >> text=إلغاء')
    pg.click('.cft .phead'); pg.wait_for_selector('[data-a=edit]'); print('links:', pg.locator('.cft a').evaluate_all('a=>a.map(x=>x.href)')); pg.screenshot(path='/tmp/shots/cft_1.png')
    pg.click('[data-a=edit]'); pg.fill('#tr','سباك وكهرباء'); pg.click('.mbtns .gold'); pg.wait_for_timeout(400); print('after edit:', pg.inner_text('.cft').replace('\n',' | '))
    pg.click('[data-a=del]'); pg.wait_for_selector('.sheet'); pg.click('.mbtns .gold'); pg.wait_for_timeout(400); print('after delete:', pg.inner_text('#list').strip())
    pg.click('.dbt-tab[data-h="1"]'); pg.wait_for_selector('.cft'); pg.click('.cft .phead'); pg.click('[data-a=restore]'); pg.wait_for_timeout(400)
    pg.click('.dbt-tab[data-h="0"]'); pg.wait_for_selector('.cft'); print('restored:', pg.locator('.cft').count())
    b.close()
print('errors:', errs)
