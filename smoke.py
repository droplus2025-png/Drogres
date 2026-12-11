from playwright.sync_api import sync_playwright
errs=[]
with sync_playwright() as p:
    b=p.chromium.launch()
    for name,vp in [('phone',{'width':390,'height':800}),('pc',{'width':1280,'height':800})]:
        ctx=b.new_context(viewport=vp, locale='ar', service_workers='block'); pg=ctx.new_page()
        pg.on('console', lambda m, n=name: errs.append((n,m.type,m.text)) if m.type in('error','warning') else None)
        pg.on('pageerror', lambda e, n=name: errs.append((n,'pageerror',str(e))))
        pg.goto('http://localhost:8765/index.html'); pg.wait_for_selector('#go', timeout=8000)
        pg.screenshot(path=f'/tmp/{name}_1_setup.png')
        pg.fill('#name','مولاي'); pg.fill('#c1','1234'); pg.fill('#c2','1234'); pg.click('#go')
        pg.wait_for_selector('.tile.sell', timeout=8000); pg.wait_for_timeout(500)
        pg.screenshot(path=f'/tmp/{name}_2_home.png')
        pg.click('.tile[data-id=stock]'); pg.wait_for_selector('.hdr'); pg.screenshot(path=f'/tmp/{name}_3_soon.png')
        pg.click('#hdrBack'); pg.wait_for_selector('.tile.sell')
        pg.click('#out'); pg.wait_for_selector('#code'); 
        pg.fill('#code','xxxx'); pg.click('#go'); pg.wait_for_timeout(400)
        print(name,'bad-login message:', pg.inner_text('#err'))
        pg.fill('#code','1234'); pg.click('#go'); pg.wait_for_selector('.tile.sell', timeout=8000)
        print(name,'login ok; tiles:', pg.locator('.tile').count(), 'disabled:', pg.locator('.tile:disabled').count())
        ctx.close()
    b.close()
print('console issues:', errs)
