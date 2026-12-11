# Credit sale -> customer debt -> collect -> expense -> cash register (owner sees expected balance; employee counts blind).
from playwright.sync_api import sync_playwright
errs=[]
with sync_playwright() as p:
    b=p.chromium.launch(); ctx=b.new_context(viewport={'width':390,'height':850}, locale='ar', service_workers='block'); pg=ctx.new_page()
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type=='error' else None)
    pg.goto('http://localhost:8765/index.html'); pg.wait_for_selector('#go')
    pg.fill('#name','المالك'); pg.fill('#c1','1234'); pg.fill('#c2','1234'); pg.click('#go'); pg.wait_for_selector('.tile.sell')
    pg.evaluate("window.__app.engine.products.update('dict-11',{salePrice:'20',purchasePrice:'10'})")
    # 1) a credit sale: 5 x ciment = 100, paid 40, the customer owes 60
    pg.click('.tile.sell'); pg.wait_for_selector('#list .res'); pg.fill('#q','11'); pg.press('#q','Enter'); pg.wait_for_selector('.sline'); pg.fill('.sline .n','5'); pg.press('.sline .n','Enter')
    pg.click('#pay'); pg.wait_for_selector('#pwpaid'); pg.fill('#pwpaid','40'); pg.fill('#pwn','عمر'); pg.fill('#pwp','0612345678'); pg.click('.mbtns2 .gold'); pg.wait_for_timeout(900)
    pg.click('#hdrBack'); pg.wait_for_selector('.tile[data-id=customers]')
    # 2) customer debts
    pg.click('.tile[data-id=customers]'); pg.wait_for_selector('.party'); print('customers owing:', pg.locator('.party').count(), '| total debts:', pg.inner_text('#sum'))
    pg.click('.phead'); pg.wait_for_selector('#pay'); print('statement rows:', pg.locator('.pbody .inv').count()); pg.screenshot(path='/tmp/shots/fin_1_debts.png')
    pg.click('#pay'); pg.wait_for_selector('#amt'); pg.fill('#amt','25'); pg.click('.mbtns .gold'); pg.wait_for_timeout(700)
    print('after collecting 25 -> total debts:', pg.inner_text('#sum'))
    pg.click('.dbt-tab.add'); pg.fill('#n','سعيد'); pg.fill('#ph','0698765432'); pg.fill('#a','150'); pg.click('.mbtns .gold'); pg.wait_for_timeout(600); print('after previous debt 150 -> total debts:', pg.inner_text('#sum'))
    pg.click('#hdrBack'); pg.wait_for_selector('.tile[data-id=expenses]')
    # 3) expense
    pg.click('.tile[data-id=expenses]'); pg.wait_for_selector('#amt'); pg.fill('#amt','12'); pg.fill('#desc','كهرباء'); pg.click('#go'); pg.wait_for_timeout(700)
    print('expenses today:', pg.inner_text('#today'), '| list rows:', pg.locator('#list .res').count())
    pg.click('#hdrBack'); pg.wait_for_selector('.tile[data-id=cash]')
    # 4) cash (owner): expected balance, open a session, close with a counted amount
    pg.click('.tile[data-id=cash]'); pg.wait_for_selector('#open'); print('owner sees expected balance:', pg.inner_text('.kv b').strip())
    pg.click('#open'); pg.wait_for_selector('#counted'); pg.fill('#counted','999'); pg.click('#close'); pg.wait_for_timeout(700)
    print('closings listed:', pg.locator('.grp:has-text("آخر الإغلاقات") ~ .kv').count())
    pg.screenshot(path='/tmp/shots/fin_2_cash.png')
    # 5) an employee: no expected balance, blind count
    pg.click('#hdrBack'); pg.wait_for_selector('#out')
    pg.evaluate("""async()=>{const a=window.__app; await a.auth.addEmployee(a.session,{name:'سعيد',code:'5678'});}""")
    pg.click('#out'); pg.wait_for_selector('#code'); pg.fill('#code','5678'); pg.click('#go'); pg.wait_for_selector('.tile.sell')
    pg.click('.tile[data-id=cash]'); pg.wait_for_selector('#open'); print('employee sees expected balance:', 'الرصيد الآن' in pg.inner_text('#b'))
    pg.click('#open'); pg.wait_for_selector('#counted'); pg.fill('#counted','5'); pg.click('#close'); pg.wait_for_timeout(600); print('employee toast:', pg.inner_text('.toast'))
    b.close()
print('errors:', errs)
