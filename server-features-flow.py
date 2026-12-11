# Commercial model in a real browser: WhatsApp, voice gate and reports are free for the first month of the INSTALL (no sync needed),
# refused by the server after it; sync needs a subscription from day one; a code opens everything again.
import json, urllib.request
from playwright.sync_api import sync_playwright
errs=[]; INIT="window.__DROGRES_CLOUD__={url:'http://localhost:8766',key:'anon'}"
def clock(days): return json.load(urllib.request.urlopen(f'http://localhost:8766/__clock?days={days}'))
def wa(pg): return pg.evaluate("window.__links.filter(x=>x.includes('wa.me'))")
with sync_playwright() as p:
    b=p.chromium.launch(); ctx=b.new_context(viewport={'width':390,'height':850}, locale='ar', service_workers='block'); ctx.add_init_script(INIT); pg=ctx.new_page()
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type=='error' and 'status of 4' not in m.text else None)
    pg.goto('http://localhost:8765/index.html'); pg.wait_for_selector('#go')
    pg.fill('#name','المالك'); pg.fill('#c1','1234'); pg.fill('#c2','1234'); pg.click('#go'); pg.wait_for_selector('.tile.sell')
    pg.evaluate("window.__app.engine.products.update('dict-11',{salePrice:'20',purchasePrice:'10'})")
    pg.evaluate("window.__app.engine.sale({lines:[{productId:'dict-11',qty:5}],paid:'100',customer:{name:'عمر',phone:'0612345678'}})")
    print('install state:', pg.evaluate("window.__app.install.status(true).then(s=>JSON.stringify({entitled:s.entitled}))"))
    # free month, NO sync: reports (local) and WhatsApp (server text) both work
    pg.click('.tile[data-id=admin]'); pg.wait_for_selector('#cRep'); pg.click('#cRep'); pg.wait_for_selector('#main .kv', timeout=8000); print('reports in free month:', pg.inner_text('#main').replace('\n',' | ')[:90])
    pg.evaluate('''window.__links=[]; window.open=(u)=>{window.__links.push(String(u)); return {}}''')
    pg.click('#hdrBack'); pg.wait_for_selector('#cRep'); pg.click('#hdrBack'); pg.wait_for_selector('.tile[data-id=invoices]'); pg.click('.tile[data-id=invoices]'); pg.wait_for_selector('.inv-row'); pg.click('.inv-row'); pg.wait_for_selector('#wa'); pg.click('#wa'); pg.wait_for_timeout(1200)
    w=wa(pg); print('WhatsApp in free month:', len(w), '|', w[0][:40] if w else 'NONE')
    # sync is NOT free: linking works, but the subscription card says so and nothing is pushed until a code is redeemed
    pg.click('#hdrBack'); pg.click('#hdrBack'); pg.wait_for_selector('.tile[data-id=admin]'); pg.click('.tile[data-id=admin]'); pg.wait_for_selector('#syMain')
    print('subscription card (unlinked):', pg.inner_text('#cSub').replace('\n',' | ')[:110])
    pg.click('#syMain'); pg.fill('#pl','متجر'); pg.fill('#pc','مدينة'); pg.fill('#pt','0611111111'); pg.click('.mbtns .gold'); pg.wait_for_selector('#syCode', timeout=8000); pg.wait_for_timeout(900)
    print('sync card after link:', pg.inner_text('#cSync').replace('\n',' | ')[:150])
    print('subscription card:', pg.inner_text('#cSub').replace('\n',' | ')[:150])
    # free month over (server clock +31 days)
    clock(31); pg.evaluate("window.__app.install.forget()")
    pg.evaluate("window.__app.go('home')"); pg.wait_for_selector('.tile[data-id=invoices]'); pg.click('.tile[data-id=invoices]'); pg.wait_for_selector('.inv-row'); pg.click('.inv-row'); pg.wait_for_selector('#wa'); pg.evaluate("window.__links=[]"); pg.click('#wa'); pg.wait_for_timeout(1200)
    print('WhatsApp after the month:', len(wa(pg)), '|', pg.inner_text('.toast'))
    pg.evaluate("window.__app.go('home')"); pg.wait_for_selector('.tile[data-id=admin]'); pg.click('.tile[data-id=admin]'); pg.click('#cRep'); pg.wait_for_selector('#main .banner', timeout=8000); print('reports after the month:', pg.inner_text('#main').strip()[:90])
    pg.click('#tabs [data-k=check]'); pg.wait_for_timeout(500); print('integrity check (local, free):', pg.inner_text('#main').strip()[:40])
    b.close()
print('errors:', errs)
