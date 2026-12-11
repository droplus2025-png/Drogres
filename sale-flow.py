# The invoice sale screen in a real browser: sku, name, voice (a whole Darija sentence), edit, pay, hold/recall.
from playwright.sync_api import sync_playwright
errs=[]
with sync_playwright() as p:
    b=p.chromium.launch(); ctx=b.new_context(viewport={'width':390,'height':850}, locale='ar', service_workers='block'); pg=ctx.new_page()
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type=='error' else None)
    pg.goto('http://localhost:8765/index.html'); pg.wait_for_selector('#go')
    pg.fill('#name','المالك'); pg.fill('#c1','1234'); pg.fill('#c2','1234'); pg.click('#go'); pg.wait_for_selector('.tile.sell')
    # prices for the example (the dictionary brings names and synonyms, never prices) + stock
    pg.evaluate("""async()=>{const e=window.__app.engine; for (const [id,pr,cost] of [['dict-11','2','1'],['dict-123','15','10'],['dict-16','20','12'],['dict-13','30','20']]) await e.products.update(id,{salePrice:pr,purchasePrice:cost,qty:'100'}); }""")
    pg.click('.tile.sell'); pg.wait_for_selector('#list .res'); pg.wait_for_timeout(300)
    print('rows listed:', pg.locator('#list .res').count())
    pg.screenshot(path='/tmp/shots/sale_1_empty.png')
    # 1) by number (sku), Enter adds the exact match
    pg.fill('#q','13'); pg.press('#q','Enter'); pg.wait_for_selector('.sline'); print('by sku ->', pg.inner_text('.sline .nm').strip()[:40])
    # 2) by name
    pg.fill('#q','tube oval noir'); pg.press('#q','Enter'); pg.wait_for_timeout(300); print('lines after name:', pg.locator('.sline').count())
    # 3) voice: the whole sentence of the vision
    pg.evaluate("window.__app.__onVoice([{t:'كيلو سيما 4 مترو جعبة اوفال كحلة 10 دراهم مسمار 4',c:0.8}])"); pg.wait_for_timeout(800)
    lines=pg.evaluate("[...document.querySelectorAll('.sline')].map(r=>r.querySelector('.nm').innerText.trim().slice(0,28)+' | p='+r.querySelector('.p').value+' | Q='+r.querySelector('.n').value)")
    for l in lines: print('  cart:', l)
    print('strip:', pg.inner_text('.strip .sm').replace('\n',' ')); print('total:', pg.inner_text('#tot'))
    pg.screenshot(path='/tmp/shots/sale_2_voice.png')
    # undo the sentence
    pg.click('.strip button:has-text("تراجع")'); pg.wait_for_timeout(400); print('after undo, lines:', pg.locator('.sline').count(), '| pending voice items shown:', pg.locator('.s-heard').count())
    # 4) edit a quantity, hold, recall
    pg.fill('.sline .n','3'); pg.press('.sline .n','Enter'); print('total after qty edit:', pg.inner_text('#tot'))
    pg.click('#holdb'); pg.wait_for_timeout(500); print('cart after hold:', pg.locator('.sline').count(), '| recall button:', pg.inner_text('#recallb'))
    pg.click('#recallb'); pg.wait_for_selector('[data-a=recall]'); pg.click('[data-a=recall]'); pg.wait_for_selector('.sline'); print('after recall lines:', pg.locator('.sline').count())
    # 5) pay: paid defaults to the total; confirm
    pg.click('#pay'); pg.wait_for_selector('#pwpaid'); pg.screenshot(path='/tmp/shots/sale_3_pay.png'); print('pay window total:', pg.inner_text('.pw-c b'))
    pg.click('.mbtns2 .gold'); pg.wait_for_timeout(900); print('strip after sale:', pg.inner_text('.strip .sm').replace('\n',' ')[:60]); print('cart after sale:', pg.locator('.sline').count())
    n=pg.evaluate("window.__app.store.export().invoices.length"); print('invoices saved:', n)
    b.close()
print('errors:', errs)
