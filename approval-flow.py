# Owner sets the approval code and makes "sell below cost" need approval; the employee tries, the manager approves on his screen.
from playwright.sync_api import sync_playwright
errs=[]
with sync_playwright() as p:
    b=p.chromium.launch(); ctx=b.new_context(viewport={'width':390,'height':850}, locale='ar', service_workers='block'); pg=ctx.new_page()
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type=='error' else None)
    pg.goto('http://localhost:8765/index.html'); pg.wait_for_selector('#go')
    pg.fill('#name','المالك'); pg.fill('#c1','1234'); pg.fill('#c2','1234'); pg.click('#go'); pg.wait_for_selector('.tile.sell')
    pg.click('.tile[data-id=admin]'); pg.wait_for_selector('#apSet')
    pg.click('#apSet'); pg.fill('#a1','9999'); pg.fill('#a2','9999'); pg.click('.mbtns .gold'); pg.wait_for_timeout(400)
    pg.click('#tmAdd'); pg.fill('#n','سعيد'); pg.fill('#c','5678'); pg.click('.mbtns .gold'); pg.wait_for_selector('[data-p]')
    pg.click('[data-p]'); pg.wait_for_selector('select[data-k=sell_below_cost]')
    pg.select_option('select[data-k=sell_below_cost]','approval'); pg.wait_for_timeout(300)
    pg.screenshot(path='/tmp/shots/appr_1_permissions.png'); pg.click('.mbtns .gold')
    pid=pg.evaluate("window.__app.engine.products.create({name:'مسامير',purchasePrice:'5',salePrice:'8',qty:100}).then(p=>p.id)")
    pg.click('#hdrBack'); pg.wait_for_selector('#out'); pg.click('#out'); pg.wait_for_selector('#code')
    pg.fill('#code','5678'); pg.click('#go'); pg.wait_for_selector('.tile.sell')
    print('employee approval keys:', pg.evaluate("window.__app.session.approvalKeys"))
    # the employee sells below cost -> the modal appears -> wrong code -> right code -> the sale goes through
    pg.evaluate("""(pid)=>{ window.__res=null; window.__app.withApproval(()=>window.__app.engine.sale({lines:[{productId:pid,qty:1,price:'2'}],allowBelowCost:true}))
        .then(r=>{window.__res='ok:'+r.invoice.id.slice(0,4)}).catch(e=>{window.__res='err:'+e.code}) }""", pid)
    pg.wait_for_selector('#ap'); pg.screenshot(path='/tmp/shots/appr_2_modal.png')
    pg.fill('#ap','0000'); pg.click('.mbtns .gold'); pg.wait_for_timeout(500); print('wrong code ->', pg.inner_text('#e'))
    pg.fill('#ap','9999'); pg.click('.mbtns .gold'); pg.wait_for_function("window.__res!==null"); print('after right code ->', pg.evaluate("window.__res")[:3])
    # a second below-cost sale asks again; cancelling keeps it refused
    pg.evaluate("""(pid)=>{ window.__res=null; window.__app.withApproval(()=>window.__app.engine.sale({lines:[{productId:pid,qty:1,price:'2'}],allowBelowCost:true}))
        .then(r=>{window.__res='ok'}).catch(e=>{window.__res='err:'+e.code}) }""", pid)
    pg.wait_for_selector('#ap'); pg.click('.mbtns >> text=إلغاء'); pg.wait_for_function("window.__res!==null"); print('second sale, cancelled ->', pg.evaluate("window.__res"))
    # an employee cannot reach the owner's cards or change permissions
    print('employee tile is settings (not admin):', pg.locator('.tile[data-id=settings]').count()==1)
    b.close()
print('errors:', errs)
