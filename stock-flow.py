# Stock screen in a real browser: groups, red rows, add product (smart form), duplicate -> adds quantity, edit with synonyms, search by number/name, hide empty.
from playwright.sync_api import sync_playwright
errs=[]
with sync_playwright() as p:
    b=p.chromium.launch(); ctx=b.new_context(viewport={'width':390,'height':850}, locale='ar', service_workers='block'); pg=ctx.new_page()
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type=='error' else None)
    pg.goto('http://localhost:8765/index.html'); pg.wait_for_selector('#go')
    pg.fill('#name','المالك'); pg.fill('#c1','1234'); pg.fill('#c2','1234'); pg.click('#go'); pg.wait_for_selector('.tile.sell')
    pg.click('.tile[data-id=stock]'); pg.wait_for_selector('.cat-h'); pg.wait_for_timeout(300)
    print('count line:', pg.inner_text('#count')[:70]); print('groups:', pg.locator('.cat-h').count(), '| rows:', pg.locator('.trow:not(.h)').count(), '| red rows:', pg.locator('.trow.bad').count())
    pg.screenshot(path='/tmp/shots/stock_1_list.png')
    # search by number and by name
    pg.fill('#q','11'); pg.wait_for_timeout(400); print('search "11" ->', pg.locator('.trow:not(.h)').count(), 'rows; first:', pg.inner_text('.trow:not(.h) .n').strip()[:30])
    pg.fill('#q','tube oval'); pg.wait_for_timeout(400); print('search "tube oval" ->', pg.locator('.trow:not(.h)').count(), 'rows')
    pg.fill('#q',''); pg.wait_for_timeout(300)
    # add a product with the smart form: category 5, name, purchase 10 -> sale suggested after a first margin is learned
    pg.click('#add'); pg.wait_for_selector('#nm'); pg.click('.catrow button[data-d="5"]'); pg.wait_for_timeout(300)
    print('suggested code in cat 5:', pg.input_value('.code'))
    pg.fill('#nm','منتج جديد للاختبار'); pg.fill('#pa','10'); pg.fill('#pv','14'); pg.fill('#qt','7'); pg.click('.mbtns .gold'); pg.wait_for_timeout(500)
    pg.fill('#q','منتج جديد'); pg.wait_for_timeout(400); print('new product row:', pg.inner_text('.trow:not(.h)').replace('\n',' | ')[:60])
    # adding the same name again must add the quantity, not duplicate
    pg.fill('#q',''); pg.click('#add'); pg.wait_for_selector('#nm'); pg.fill('#nm','منتج جديد للاختبار'); pg.wait_for_timeout(500); print('duplicate notice:', pg.inner_text('#dupe')[:50])
    pg.fill('#qt','3'); pg.click('.mbtns .gold'); pg.wait_for_timeout(500)
    pg.fill('#q','منتج جديد'); pg.wait_for_timeout(400); print('after duplicate add:', pg.inner_text('.trow:not(.h)').replace('\n',' | ')[:60], '| rows:', pg.locator('.trow:not(.h)').count())
    # edit: add a synonym and change the sale price
    pg.click('.trow:not(.h)'); pg.wait_for_selector('#syn'); pg.fill('#pv','15'); pg.fill('#syn','منتج جديد للاختبار - بروديت'); pg.click('.mbtns .gold'); pg.wait_for_timeout(500)
    print('after edit:', pg.inner_text('.trow:not(.h)').replace('\n',' | ')[:70])
    v=pg.evaluate("window.__app.engine.products.voice([{t:'بروديت',c:0.8}]).then(r=>r.items[0]?.product.name)"); print('voice finds it by the new synonym:', v)
    # hide products that do not exist in this shop
    pg.fill('#q',''); pg.click('#clean'); pg.wait_for_selector('#hideE'); pg.click('#hideE'); pg.wait_for_timeout(400); pg.click('.mbtns button'); pg.wait_for_timeout(400)
    print('after hiding empty:', pg.inner_text('#count')[:60])
    pg.screenshot(path='/tmp/shots/stock_2_after.png')
    b.close()
print('errors:', errs)
