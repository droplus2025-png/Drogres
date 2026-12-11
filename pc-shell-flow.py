# Computer shell: a side rail on wide screens (one click or Alt+number to any section, Esc to go back), and NO rail on a phone.
from playwright.sync_api import sync_playwright
errs=[]
with sync_playwright() as p:
    b=p.chromium.launch()
    def login(w,h):
        ctx=b.new_context(viewport={'width':w,'height':h}, locale='ar', service_workers='block'); pg=ctx.new_page()
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.goto('http://localhost:8765/index.html'); pg.wait_for_selector('#go')
        pg.fill('#name','المالك'); pg.fill('#c1','1234'); pg.fill('#c2','1234'); pg.click('#go'); pg.wait_for_selector('.tile.sell'); return pg
    pg=login(1280,800)
    print('rail visible:', pg.locator('#rail').is_visible(), '| items:', pg.locator('#rail .ritem[data-id]').count(), '| exit visible in viewport:', pg.locator('#rout').bounding_box()['y']+pg.locator('#rout').bounding_box()['height']<=800)
    pg.keyboard.press('Alt+1'); pg.wait_for_selector('#list .res'); print('Alt+1 ->', pg.evaluate('window.__app.screen'), '| lit:', pg.locator('#rail .ritem.on').get_attribute('data-id'))
    pg.click('#rail [data-id=stock]'); pg.wait_for_timeout(400); print('click stock ->', pg.evaluate('window.__app.screen'))
    pg.keyboard.press('Alt+6'); pg.wait_for_timeout(400); print('Alt+6 ->', pg.evaluate('window.__app.screen'), pg.inner_text('.hdr .title'))
    pg.keyboard.press('Escape'); pg.wait_for_timeout(300); print('Esc ->', pg.evaluate('window.__app.screen'))
    pg.click('#rail [data-id=returns]'); pg.wait_for_selector('.sheet'); pg.keyboard.press('Alt+2'); pg.wait_for_timeout(300); print('shortcut blocked while a dialog is open:', pg.evaluate('window.__app.screen')=='home')
    pg.click('.sheet .btn >> text=إلغاء')
    pg.click('#rail [data-id=admin]'); pg.wait_for_selector('#cRep'); print('admin from rail:', pg.evaluate('window.__app.screen'))
    pg.click('#rout'); pg.wait_for_selector('#go'); print('after exit: login shown, rail gone:', pg.locator('#rail').count()==0)
    ph=login(390,850)
    print('phone: rail hidden:', not ph.locator('#rail').is_visible(), '| home tiles visible:', ph.locator('.tile.sell').is_visible())
    b.close()
print('errors:', errs)
