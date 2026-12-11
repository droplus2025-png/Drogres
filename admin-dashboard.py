from playwright.sync_api import sync_playwright
errs=[]
with sync_playwright() as p:
    b=p.chromium.launch(); ctx=b.new_context(viewport={'width':1100,'height':800}, locale='ar', service_workers='block')
    ctx.add_init_script("window.__DROGRES_CLOUD__={url:'http://localhost:8766',key:'anon'}")
    pg=ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type=='error' else None)
    pg.goto('http://localhost:8765/admin/index.html'); pg.wait_for_selector('#go')
    pg.fill('#em','me@example.com'); pg.fill('#pw','bad'); pg.click('#go'); pg.wait_for_timeout(300); print('bad password ->', pg.inner_text('#err'))
    pg.fill('#pw','pw'); pg.click('#go'); pg.wait_for_selector('#code')
    pg.fill('#code','000000'); pg.click('#go'); pg.wait_for_timeout(300); print('bad totp ->', pg.inner_text('#err'))
    pg.fill('#code','123456'); pg.click('#go'); pg.wait_for_selector('.cards')
    pg.screenshot(path='/tmp/admin_1_overview.png')
    print('stats:', [x.replace('\n',' ') for x in pg.locator('.stat').all_inner_texts()])
    pg.click('[data-t=shops]'); pg.wait_for_selector('table'); pg.screenshot(path='/tmp/admin_2_shops.png'); print('shops rows:', pg.locator('tbody tr').count())
    pg.click('[data-g]:first-of-type'); pg.fill('#d','60'); pg.click('.mbtns .gold'); pg.wait_for_timeout(500)
    pg.click('[data-t=codes]'); pg.wait_for_selector('#mk'); pg.fill('#cnt','2'); pg.fill('#note','اختبار'); pg.click('#mk'); pg.wait_for_selector('#txt'); print('codes:', pg.input_value('#txt').split('\n')); pg.screenshot(path='/tmp/admin_3_codes.png')
    pg.click('[data-t=suggestions]'); pg.wait_for_selector('.sug'); print('suggestions:', pg.locator('.sug').count())
    pg.click('[data-r]:first-of-type'); pg.fill('#rp','شكراً، مخطط له'); pg.select_option('#st','planned'); pg.click('.mbtns .gold'); pg.wait_for_timeout(500)
    pg.screenshot(path='/tmp/admin_4_suggestions.png')
    pg.click('[data-t=overview]'); pg.wait_for_selector('.cards'); print('after:', [x.replace('\n',' ') for x in pg.locator('.stat').all_inner_texts()][:4])
    # a non-admin token must be refused by the server
    r=pg.evaluate("fetch('http://localhost:8766/rest/v1/rpc/drg_admin_overview',{method:'POST',headers:{Authorization:'Bearer aal1','Content-Type':'application/json'},body:'{}'}).then(async r=>[r.status,await r.text()])"); print('aal1 token on admin rpc ->', r)
    b.close()
print('errors:', errs)
