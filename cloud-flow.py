# Whole stack in a real browser: main device -> trial -> data -> invitation -> second device -> subscription -> suggestion
from playwright.sync_api import sync_playwright
errs=[]
INIT="window.__DROGRES_CLOUD__={url:'http://localhost:8766',key:'anon'}"
def page(b,name,vp):
    ctx=b.new_context(viewport=vp, locale='ar', service_workers='block'); ctx.add_init_script(INIT)
    pg=ctx.new_page(); pg.on('pageerror', lambda e: errs.append((name,str(e))))
    pg.on('console', lambda m: errs.append((name,m.text)) if m.type=='error' else None); return ctx,pg
with sync_playwright() as p:
    b=p.chromium.launch()
    ctxA,A=page(b,'A',{'width':390,'height':850})
    A.goto('http://localhost:8765/index.html'); A.wait_for_selector('#go')
    A.fill('#name','المالك'); A.fill('#c1','1234'); A.fill('#c2','1234'); A.click('#go'); A.wait_for_selector('.tile.sell')
    A.click('.tile[data-id=admin]'); A.wait_for_selector('#cSync')
    print('A before:', A.inner_text('#cSub').replace('\n',' | ')[:120])
    A.click('#syMain'); A.fill('#pl','متجر التجربة'); A.fill('#pc','مدينة 1'); A.fill('#pt','0611111111'); A.click('.mbtns .gold')
    A.wait_for_selector('#syCode', timeout=8000); A.wait_for_timeout(800)
    print('A sub card:', A.inner_text('#cSub').replace('\n',' | ')[:200]); A.screenshot(path='/tmp/shots/flow_1_main.png', full_page=True)
    # data written on A through the real engine, then synced
    A.evaluate("window.__app.engine.products.create({name:'منتج تجريبي',category:'1',unit:'قطعة',cost_price:10000,sale_price:15000,qty:5000}).catch(e=>console.error(String(e.message)))")
    A.click('#syNow'); A.wait_for_timeout(800)
    A.click('#syCode'); A.wait_for_selector('.codebox'); code=A.inner_text('.codebox').strip(); print('invite code:', code); A.click('.mbtns .gold')
    # device B joins
    ctxB,B=page(b,'B',{'width':390,'height':850})
    B.goto('http://localhost:8765/index.html'); B.wait_for_selector('#link'); B.click('#link'); B.wait_for_selector('#code')
    B.fill('#code','AAAA-BBBB-CCCC'); B.click('#go'); B.click('.mbtns .gold'); B.wait_for_timeout(600); print('B wrong code:', B.inner_text('#err'))
    B.fill('#code',code); B.click('#go'); B.click('.mbtns .gold')
    B.wait_for_selector('#code', timeout=15000); B.wait_for_timeout(2500)
    print('B after link (login screen):', B.locator('#code').count()==1)
    B.fill('#code','1234'); B.click('#go'); B.wait_for_selector('.tile.sell', timeout=8000)
    n=B.evaluate("window.__app.engine.products.list ? 'has-list' : Object.keys(window.__app.engine.products).join(',')"); print('B products API:', n)
    cnt=B.evaluate("window.__app.store.export().products.length"); print('B products synced:', cnt)
    B.click('.tile[data-id=admin]'); B.wait_for_selector('#cSync'); B.wait_for_timeout(500); print('B sync card:', B.inner_text('#cSync').replace('\n',' | ')[:160])
    B.screenshot(path='/tmp/shots/flow_2_second.png', full_page=True)
    # suggestions from A
    A.fill('#sb','أضيفوا طباعة الفاتورة بالواتساب كصورة'); A.click('#ss'); A.wait_for_timeout(800); print('A suggestions:', A.inner_text('#cSug').replace('\n',' | ')[:200])
    # subscription code on A
    A.click('#redeem'); A.fill('#lc','DRG-AAAAA-BBBBB-CCCCC'); A.click('.mbtns .gold'); A.wait_for_timeout(500); print('A bad license:', A.inner_text('#e')); A.click('.mbtns >> text=إلغاء')
    A.screenshot(path='/tmp/shots/flow_3_sub.png', full_page=True)
    b.close()
print('errors:', errs)
