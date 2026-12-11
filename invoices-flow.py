# Quick sale -> invoice without details (badge + home reminder) -> complete its details with real products -> invoice text -> filters/search.
from playwright.sync_api import sync_playwright
errs=[]
with sync_playwright() as p:
    b=p.chromium.launch(); ctx=b.new_context(viewport={'width':390,'height':850}, locale='ar', service_workers='block'); pg=ctx.new_page()
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type=='error' else None)
    pg.goto('http://localhost:8765/index.html'); pg.wait_for_selector('#go')
    pg.fill('#name','المالك'); pg.fill('#c1','1234'); pg.fill('#c2','1234'); pg.click('#go'); pg.wait_for_selector('.tile.sell')
    pg.evaluate("""async()=>{const e=window.__app.engine; for (const [id,pr,cost] of [['dict-11','2','1'],['dict-123','15','10']]) await e.products.update(id,{salePrice:pr,purchasePrice:cost}); }""")
    # 1) a quick sale on the calculator: 2 lines (3 x 5 = 15, and 20), total 35
    pg.click('.tile.quick'); pg.wait_for_selector('#kpad')
    for k in '3×5+20': pg.click(f'.ck[data-k="{k}"]')
    pg.click('#eq'); pg.wait_for_selector('.qa'); pg.click('.qa[data-i="0"] .qb[data-s="a"]'); pg.click('.mbtns .gold'); pg.wait_for_selector('.cl')
    pg.click('#pay'); pg.wait_for_selector('#pwpaid'); pg.click('.mbtns2 .gold'); pg.wait_for_timeout(800)
    pg.click('#hdrBack'); pg.wait_for_selector('.tile.sell'); pg.wait_for_timeout(500)
    print('home badge on invoices tile:', pg.inner_text('.tile[data-id=invoices] .badge') if pg.locator('.tile[data-id=invoices] .badge').count() else 'none')
    # 2) invoices: the tile opens the pending filter directly; tapping the pending invoice goes straight to its details
    pg.click('.tile[data-id=invoices]'); pg.wait_for_selector('.inv-row'); print('rows:', pg.locator('.inv-row').count(), '| badge:', pg.locator('.pill.amber').count(), '| filter on:', pg.inner_text('.chip.on'))
    pg.screenshot(path='/tmp/shots/inv_1_list.png')
    pg.click('.inv-row'); pg.wait_for_selector('.det2'); print('details screen; placeholder lines:', pg.locator('.sline.ph').count(), '| diff:', pg.inner_text('#diff'))
    pg.screenshot(path='/tmp/shots/inv_2_details.png')
    # first placeholder (3 x 5 => qty 3 price 5): choose sku 11 ; the second (20 x 1): choose sku 123 with its qty/price changed so the total is distributed
    pg.fill('#ps','11'); pg.press('#ps','Enter'); pg.wait_for_timeout(400)
    pg.fill('#ps','123'); pg.press('#ps','Enter'); pg.wait_for_timeout(600)
    print('lines now:', pg.evaluate("[...document.querySelectorAll('.sline')].map(r=>r.querySelector('.nm').innerText.trim().replace(/\\s+/g,' ').slice(0,26)+' p='+r.querySelector('.p').value+' Q='+r.querySelector('.n').value)"))
    print('diff:', pg.inner_text('#diff'), '| save enabled:', not pg.locator('#save').is_disabled())
    pg.click('#save'); pg.wait_for_timeout(900)
    print('after save, back to list; pending badges:', pg.locator('.pill.amber').count())
    # 3) the invoice text, filters, search
    pg.click('.chip[data-k=all]'); pg.wait_for_timeout(300); pg.click('.inv-row'); pg.wait_for_selector('.inv-paper'); print('invoice text lines:', pg.locator('.inv-paper div').count(), '| first:', pg.inner_text('.inv-paper div').strip()[:40])
    pg.screenshot(path='/tmp/shots/inv_3_paper.png')
    pg.click('#hdrBack'); pg.wait_for_selector('#q'); pg.fill('#q','zzzz'); pg.wait_for_timeout(400); print('search no match ->', pg.inner_text('#main').strip())
    b.close()
print('errors:', errs)
