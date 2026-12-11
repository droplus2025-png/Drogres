# Purchase screen in a real browser: the microphone is at the LEFT of the search field; a spoken product fills its name and shows both prices.
from playwright.sync_api import sync_playwright
errs=[]
with sync_playwright() as p:
    b=p.chromium.launch(); ctx=b.new_context(viewport={'width':390,'height':850}, locale='ar', service_workers='block'); ctx.add_init_script("""
      window.SpeechRecognition = function(){ this.start=()=>{}; this.stop=()=>{}; };""")   # the browser offers speech recognition, so the 🎤 button exists
    pg=ctx.new_page()
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type=='error' else None)
    pg.goto('http://localhost:8765/index.html'); pg.wait_for_selector('#go')
    pg.fill('#name','المالك'); pg.fill('#c1','1234'); pg.fill('#c2','1234'); pg.click('#go'); pg.wait_for_selector('.tile.sell')
    pg.evaluate("""async()=>{const e=window.__app.engine; for (const [id,pr,cost] of [['dict-11','2','1'],['dict-123','15','10'],['dict-16','20','12']]) await e.products.update(id,{salePrice:pr,purchasePrice:cost}); }""")
    pg.click('.tile[data-id=purchase]'); pg.wait_for_selector('#pk')
    a=pg.locator('#pk').bounding_box(); m=pg.locator('#pmic').bounding_box()
    print('mic is left of the search field:', m['x'] + m['width'] <= a['x'] + 2, '| mic x:', round(m['x']), 'field x:', round(a['x']))
    pg.screenshot(path='/tmp/shots/purchase_1_form.png')
    # 1) a known product said clearly -> name in the field, both prices shown and filled
    pg.evaluate("window.__app.__onVoice([{t:'جعبة اوفال كحلة',c:0.9}])"); pg.wait_for_timeout(600)
    print('field:', pg.input_value('#pk'), '| prices shown:', pg.inner_text('.pk-prices').replace('\n',' '), '| inputs pa/pv:', pg.input_value('#pa'), pg.input_value('#pv'))
    pg.screenshot(path='/tmp/shots/purchase_2_voice.png')
    # with a spoken quantity: "5 سيما"
    pg.evaluate("window.__app.__onVoice([{t:'5 سيما',c:0.9}])"); pg.wait_for_timeout(600)
    print('5 سيما -> field:', pg.input_value('#pk'), '| qty:', pg.input_value('#qt'), '| prices:', pg.inner_text('.pk-prices').replace('\n',' '))
    pg.fill('#pa','1.5'); pg.click('#addl'); pg.wait_for_timeout(300); print('lines:', pg.locator('#list .line').count(), '| total:', pg.inner_text('#tot'))
    # 2) an unknown product said -> its name goes into the field and "new product" is offered (the product list stays free of guesses)
    pg.evaluate("window.__app.__onVoice([{t:'منتج غريب جدا',c:0.8}])"); pg.wait_for_timeout(600)
    print('unknown -> field:', pg.input_value('#pk'), '| offers new product:', pg.locator('#sug [data-new]').count()==1)
    # 3) several possibilities -> listed with both prices
    pg.evaluate("window.__app.__onVoice([{t:'جعبة',c:0.8}])"); pg.wait_for_timeout(600)
    print('ambiguous ->', pg.locator('#sug .res').count(), 'suggestions; field:', pg.input_value('#pk'), '| picked:', pg.inner_text('#picked')[:50].replace('\n',' '))
    # 4) confirm: pay the supplier, stock goes up
    before=pg.evaluate("window.__app.store.export().products.find(p=>p.sku==='11').qty")
    pg.fill('#pk',''); pg.click('#pay'); pg.wait_for_selector('#paid'); pg.click('.mbtns .gold'); pg.wait_for_timeout(900)
    after=pg.evaluate("window.__app.store.export().products.find(p=>p.sku==='11').qty")
    print('stock of sku 11: before', before, 'after', after, '| invoices:', pg.evaluate("window.__app.store.export().invoices.map(i=>i.type)"))
    b.close()
print('errors:', errs)
