# Administration: settings save by themselves, bad values are refused, reports tabs, backup file, restore from it, reset operations.
import json, os
from playwright.sync_api import sync_playwright
errs=[]
with sync_playwright() as p:
    b=p.chromium.launch(); ctx=b.new_context(viewport={'width':390,'height':850}, locale='ar', service_workers='block', accept_downloads=True); pg=ctx.new_page()
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type=='error' else None)
    pg.goto('http://localhost:8765/index.html'); pg.wait_for_selector('#go')
    pg.fill('#name','المالك'); pg.fill('#c1','1234'); pg.fill('#c2','1234'); pg.click('#go'); pg.wait_for_selector('.tile.sell')
    pg.evaluate("window.__app.engine.products.update('dict-11',{salePrice:'20',purchasePrice:'10'})")
    pg.click('.tile.sell'); pg.wait_for_selector('#list .res'); pg.fill('#q','11'); pg.press('#q','Enter'); pg.wait_for_selector('.sline'); pg.fill('.sline .n','5'); pg.press('.sline .n','Enter')
    pg.click('#pay'); pg.wait_for_selector('#pwpaid'); pg.fill('#pwpaid','100'); pg.click('.mbtns2 .gold'); pg.wait_for_timeout(900)
    pg.click('#hdrBack'); pg.wait_for_selector('.tile[data-id=admin]'); pg.click('.tile[data-id=admin]'); pg.wait_for_selector('#cSet [data-t]')
    # settings
    pg.fill('[data-t=store_name]','متجر الأمل'); pg.press('[data-t=store_name]','Tab'); pg.wait_for_timeout(300); print('saved name:', pg.evaluate("window.__app.cfg.store_name"))
    pg.fill('[data-n=timezone]','Mars/Nowhere'); pg.press('[data-n=timezone]','Tab'); pg.wait_for_timeout(300); print('bad timezone ->', pg.inner_text('.toast'), '| field back to:', pg.input_value('[data-n=timezone]'))
    pg.fill('[data-n=quick_sale_profit_pct]','35'); pg.press('[data-n=quick_sale_profit_pct]','Tab'); pg.wait_for_timeout(300); print('pct:', pg.evaluate("window.__app.cfg.quick_sale_profit_pct"))
    pg.fill('[data-n=quick_sale_profit_pct]','300'); pg.press('[data-n=quick_sale_profit_pct]','Tab'); pg.wait_for_timeout(300); print('pct 300 ->', pg.inner_text('.toast'))
    pg.uncheck('[data-c=sale_beep]'); pg.wait_for_timeout(300); print('beep off:', pg.evaluate("window.__app.cfg.sale_beep"))
    pg.fill('[data-cat="1"]','حديد'); pg.press('[data-cat="1"]','Tab'); pg.wait_for_timeout(300); print('cat1:', pg.evaluate("window.__app.cfg.categories['1']"))
    pg.uncheck('[data-tpl=show_phone]'); pg.wait_for_timeout(300); print('tpl show_phone:', pg.evaluate("window.__app.cfg.invoice_template.show_phone"))
    pg.screenshot(path='/tmp/shots/adm_1.png')
    # backup file
    with pg.expect_download() as d: pg.click('#bkSave')
    path='/tmp/shots/backup.json'; d.value.save_as(path); f=json.load(open(path)); print('backup:', f['format'], 'invoices', len(f['state']['invoices']))
    # reports
    pg.click('#cRep'); pg.wait_for_selector('#tabs')
    print('summary:', pg.inner_text('#main').replace('\n',' | '))
    for k in ['trend','days','cats','check']:
        pg.click(f'#tabs [data-k={k}]'); pg.wait_for_timeout(400); print(k, '->', pg.inner_text('#main').replace('\n',' | ')[:150])
    pg.screenshot(path='/tmp/shots/adm_2.png')
    pg.click('#hdrBack'); pg.wait_for_selector('#cBack')
    # reset operations (needs the word), then restore from the saved file
    pg.click('#rsOps'); pg.wait_for_selector('#w'); pg.fill('#w','خطأ'); pg.click('.mbtns .red'); pg.wait_for_timeout(200); print('wrong word ->', pg.inner_text('#e'))
    pg.fill('#w','تصفير'); pg.click('.mbtns .red'); pg.wait_for_timeout(600); print('invoices after reset:', pg.evaluate("window.__app.engine.reports.invoices().then(r=>r.length)"))
    pg.set_input_files('#bkFile', path); pg.wait_for_selector('.sheet'); print('confirm:', pg.inner_text('.sheet').replace('\n',' | ')[:160]); pg.click('.mbtns .gold'); pg.wait_for_selector('#code', timeout=8000)
    pg.fill('#code','1234'); pg.click('#go'); pg.wait_for_selector('.tile.sell'); print('invoices after restore:', pg.evaluate("window.__app.engine.reports.invoices().then(r=>r.length)"), '| name:', pg.evaluate("window.__app.cfg.store_name"))
    pg.set_input_files('#bkFile', files=[]) if False else None
    b.close()
print('errors:', errs)
