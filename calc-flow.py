# Quick sale calculator in a real browser: 14+3x5+5x2+18 "=", choose the quantity of each product term, edit a line, pay.
from playwright.sync_api import sync_playwright
errs=[]
with sync_playwright() as p:
    b=p.chromium.launch(); ctx=b.new_context(viewport={'width':390,'height':850}, locale='ar', service_workers='block'); pg=ctx.new_page()
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type=='error' else None)
    pg.goto('http://localhost:8765/index.html'); pg.wait_for_selector('#go')
    pg.fill('#name','المالك'); pg.fill('#c1','1234'); pg.fill('#c2','1234'); pg.click('#go'); pg.wait_for_selector('.tile.sell')
    pg.click('.tile.quick'); pg.wait_for_selector('#kpad')
    for k in '14+3×5+5×2+18':
        pg.click(f'.ck[data-k="{k}"]')
    print('expr:', pg.inner_text('#expr'), '| live:', pg.inner_text('#prev'))
    pg.screenshot(path='/tmp/shots/calc_1_typed.png')
    pg.click('#eq'); pg.wait_for_selector('.qa'); print('quantity questions:', pg.locator('.qa').count())
    pg.click('.qa[data-i="0"] .qb[data-s="a"]')                        # 3×5 : the quantity is 3
    pg.click('.mbtns .gold'); pg.wait_for_selector('.cl')
    lines=pg.evaluate("[...document.querySelectorAll('.cl')].map(r=>r.innerText.replace(/\\s+/g,' ').trim())"); print('lines (newest first):', lines)
    print('total:', pg.inner_text('#tot'))
    pg.screenshot(path='/tmp/shots/calc_2_lines.png')
    pg.click('.cl >> nth=0'); pg.fill('#en','مسمار'); pg.click('.mbtns .gold'); pg.wait_for_timeout(300)
    pg.click('#pay'); pg.wait_for_selector('#pwpaid'); print('pay window due:', pg.inner_text('.pw-c b'))
    pg.click('.mbtns2 .gold'); pg.wait_for_timeout(900)
    inv=pg.evaluate("window.__app.store.export().invoices.map(i=>[i.type,i.total])"); print('invoice saved:', inv)
    print('lines after pay:', pg.locator('.cl').count())
    b.close()
print('errors:', errs)
