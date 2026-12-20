// UI integration over a test-only IPC fixture. Rust tests cover real SQLite.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { mkdirSync,writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const port=Number(process.env.UI_TEST_PORT||1433),base=`http://127.0.0.1:${port}`;
const server=spawn(process.execPath,[resolve('node_modules/vite/bin/vite.js'),'--config',resolve('tests/ui-vite.config.ts'),'--host','127.0.0.1','--port',String(port)],{cwd:process.cwd(),windowsHide:true,stdio:'pipe'});
let log='';server.stdout.on('data',b=>log+=b);server.stderr.on('data',b=>log+=b);
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const results=[],errors=[],external=[];const pendingRequests=new Set();let browser,page;
async function check(name,fn){if(process.env.AI_PROVIDER_ONLY&&!name.startsWith('AI provider selection'))return;if(process.env.UI_CHECK_PREFIX&&!name.startsWith(process.env.UI_CHECK_PREFIX))return;try{await fn();results.push({name,passed:true});console.log(`PASS ${name}`);}catch(e){results.push({name,passed:false,error:e.message});throw e;}}
const nav=name=>page.locator('nav').getByRole('button',{name,exact:true}).click();
const count=action=>page.evaluate(action=>window.__uiTest.calls.filter(c=>c.action===action).length,action);
const last=action=>page.evaluate(action=>window.__uiTest.calls.filter(c=>c.action===action).at(-1),action);
const idle=()=>page.waitForFunction(()=>!Array.from(document.querySelectorAll('button')).some(b=>/^(Saving|Creating report)/.test(b.textContent||'')));
async function entry(code,qty,cost,name,model){await nav('Stock Entry');await page.getByLabel('Item Code *',{exact:true}).fill(code);if(name){await page.getByLabel('Product Name *',{exact:true}).fill(name);await page.getByLabel('Model / Description *',{exact:true}).fill(model);}await page.getByLabel('Incoming Quantity *',{exact:true}).fill(String(qty));await page.getByLabel('Buying Price per Unit (OMR) *',{exact:true}).fill(cost);await page.getByRole('button',{name:'Save Stock Entry',exact:true}).click();await idle();}
async function outLine(index,code,qty,price){await page.getByLabel(`Item Code — line ${index} *`,{exact:true}).fill(code);await page.getByLabel(`Quantity — line ${index} *`,{exact:true}).fill(qty);await page.getByLabel(`Selling Price per Unit (OMR) — line ${index} *`,{exact:true}).fill(price);}
try{
  for(let i=0;i<100;i++){if(server.exitCode!==null)throw new Error(log);try{if((await fetch(`${base}/tests/ui-fixture.html`)).ok)break;}catch{}if(i===99)throw new Error('Vite startup timed out');await delay(200);}
  // Resolve the bundled font endpoints before the first dynamic report import on a cold Windows Vite server.
  for(const name of ['Regular','Bold']){const font=await fetch(`${base}/src/assets/NotoSansArabic-${name}.ttf`,{signal:AbortSignal.timeout(15000)});assert.equal(font.status,200);assert.ok((await font.arrayBuffer()).byteLength>100000);}
  browser=await chromium.launch({headless:true,channel:process.env.UI_BROWSER_CHANNEL||'msedge'});
  page=await browser.newPage({viewport:{width:1380,height:950}});page.on('dialog',dialog=>dialog.accept());page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>pendingRequests.add(r.url()));page.on('requestfinished',r=>pendingRequests.delete(r.url()));page.on('requestfailed',r=>pendingRequests.delete(r.url()));
  await page.route('**/*',route=>{const url=route.request().url();if(!url.startsWith(base)&&!url.startsWith('data:')){external.push(url);return route.abort();}return route.continue();});
  await page.goto(`${base}/tests/ui-fixture.html${process.env.MAC_UI_TEST?'?mac=1':''}`);
  await check('dashboard opens immediately with nine pages and inventory usable during AI startup',async()=>{
    await page.getByRole('heading',{name:'Dashboard',exact:true}).waitFor();await page.getByText('Your inventory is empty',{exact:true}).waitFor();assert.equal(await page.locator('nav button').count(),9);assert.equal(await page.getByLabel('Password',{exact:true}).count(),0);assert.equal(await count('login'),0);assert.ok(await page.getByText('Starting AI…',{exact:true}).count());
    await nav('Out of Stock');await page.getByText('No out-of-stock items',{exact:true}).waitFor();assert.equal(await page.getByTestId('out-of-stock-count').count(),0);
  });
  await check('manual numeric product creation and duplicate error preserve input',async()=>{
    await nav('Products');await page.getByRole('button',{name:'Add product',exact:true}).click();await page.getByLabel('Item Code *',{exact:true}).fill('0011234');await page.getByLabel('Product Name *',{exact:true}).fill('Samsung S3 screen');await page.getByLabel('Model / Description *',{exact:true}).fill('Galaxy S3 GT-I9300');await page.getByRole('button',{name:'Save product',exact:true}).click();await page.locator('dialog').waitFor({state:'hidden'});assert.equal((await last('save_product')).payload.product.item_code,'11234');
    await page.getByRole('button',{name:'Add product',exact:true}).click();await page.getByLabel('Item Code *',{exact:true}).fill('11234');await page.getByLabel('Product Name *',{exact:true}).fill('Duplicate');await page.getByLabel('Model / Description *',{exact:true}).fill('Same code');await page.getByRole('button',{name:'Save product',exact:true}).click();await page.getByText('This Item Code already belongs to another product.',{exact:true}).waitFor();assert.equal(await page.getByLabel('Product Name *',{exact:true}).inputValue(),'Duplicate');await page.getByRole('button',{name:'Cancel',exact:true}).click();
  });
  await check('new zero-stock products show in workspace with a persistent count and independent search',async()=>{
    await nav('Products');await page.getByLabel('Search by Item Code, name or model').fill('unmatched');await nav('Out of Stock');assert.equal(await page.locator('tbody tr').count(),1);assert.equal(await page.getByTestId('out-of-stock-count').innerText(),'1');await page.getByLabel('Search by Item Code, name or model').fill('missing');await page.getByText('No matching out-of-stock products',{exact:true}).waitFor();assert.equal(await page.getByTestId('out-of-stock-count').innerText(),'1');await nav('Dashboard');await nav('Out of Stock');assert.equal(await page.locator('tbody tr').count(),1);await nav('Products');await page.getByRole('button',{name:'Clear search'}).click();
  });
  await check('stock entry autofills existing codes and preserves separate purchase batches',async()=>{
    await entry('11234',5,'10.000');assert.equal((await last('stock_entry')).payload.unit_cost_baisa,10000);assert.equal(await page.getByLabel('Product Name *',{exact:true}).inputValue(),'Samsung S3 screen');assert.equal(await page.getByLabel('Product Name *',{exact:true}).getAttribute('readonly'),'');await entry('11234',3,'12.000');assert.equal(await page.evaluate(()=>window.__uiTest.products.length),1);assert.equal(await page.evaluate(()=>window.__uiTest.products[0].quantity),8);
    await entry('11235',4,'5.000','بطارية آيفون 14','iPhone 14 battery');assert.equal(await page.evaluate(()=>window.__uiTest.products.length),2);
  });
  await check('partial model and Arabic name searches need no item code',async()=>{
    await nav('Products');await page.getByLabel('Search by Item Code, name or model').fill('GT-I9300');assert.equal(await page.locator('tbody tr').count(),1);await page.getByLabel('Search by Item Code, name or model').fill('بطارية');assert.equal(await page.locator('tbody tr').count(),1);await page.getByRole('button',{name:'Clear search'}).click();
  });
  await check('Stock Out searches partial names, models, Arabic and codes per line without saving',async()=>{
    await nav('Stock Out');const before=await count('stock_out');const picker=page.getByRole('region',{name:'Find item for line 1',exact:true});const query=page.getByLabel('Search item — line 1',{exact:true});
    await page.getByLabel('Quantity — line 1 *',{exact:true}).fill('2');await page.getByLabel('Selling Price per Unit (OMR) — line 1 *',{exact:true}).fill('7.000');
    for(const term of ['screen','GT-I9300','١١٢٣٤']){await query.fill(term);await picker.getByRole('button',{name:'Select 11234 Samsung S3 screen',exact:true}).click();assert.equal(await page.getByLabel('Item Code — line 1 *',{exact:true}).inputValue(),'11234');}
    await query.fill('iPhone');assert.equal(await page.getByLabel('Item Code — line 1 *',{exact:true}).inputValue(),'');await query.press('Enter');assert.equal(await count('stock_out'),before);await picker.getByRole('button',{name:'Select 11235 بطارية آيفون 14',exact:true}).click();assert.equal(await page.getByLabel('Item Code — line 1 *',{exact:true}).inputValue(),'11235');
    await page.getByRole('button',{name:'Add product line',exact:true}).click();await page.getByLabel('Search item — line 2',{exact:true}).fill('بطارية');await page.getByRole('region',{name:'Find item for line 2',exact:true}).getByRole('button',{name:'Select 11235 بطارية آيفون 14',exact:true}).click();assert.equal(await page.getByLabel('Item Code — line 1 *',{exact:true}).inputValue(),'11235');await page.getByRole('button',{name:'Remove product line 2',exact:true}).click();
    assert.equal(await page.getByLabel('Quantity — line 1 *',{exact:true}).inputValue(),'2');assert.equal(await page.getByLabel('Selling Price per Unit (OMR) — line 1 *',{exact:true}).inputValue(),'7.000');await query.fill('not-a-real-model');await picker.getByText('No matching items. Try a partial name, model or Item Code.',{exact:true}).waitFor();assert.equal(await count('stock_out'),before);
    await query.fill('screen');await page.evaluate(()=>document.documentElement.dataset.theme='dark');const colors=await page.locator('.sale-line').evaluate(el=>({background:getComputedStyle(el).backgroundColor,text:getComputedStyle(el.querySelector('.sale-line-heading strong')).color}));assert.equal(colors.background,'rgb(38, 55, 44)');assert.equal(colors.text,'rgb(238, 245, 238)');mkdirSync('tmp/ui',{recursive:true});await page.screenshot({path:'tmp/ui/stock-out-search-dark.png',fullPage:true});await page.evaluate(()=>document.documentElement.dataset.theme='light');await page.screenshot({path:'tmp/ui/stock-out-search-light.png',fullPage:true});await picker.getByRole('button',{name:'Select 11234 Samsung S3 screen',exact:true}).click();
  });
  await check('Stock Out CR, quantity and price validation save no invalid lines',async()=>{
    await nav('Stock Out');await outLine(1,'11234','6','50.000');await page.getByRole('button',{name:'Save Stock Out',exact:true}).click();assert.equal(await count('stock_out'),0);await page.getByLabel('Customer CR Number *',{exact:true}).fill('0');await page.getByRole('button',{name:'Save Stock Out',exact:true}).click();await page.getByRole('alert').waitFor();assert.equal(await count('stock_out'),0);
    await page.getByLabel('Customer CR Number *',{exact:true}).fill('99876');await page.getByRole('button',{name:'Add product line',exact:true}).click();await outLine(2,'11235','9','15.000');await page.getByRole('button',{name:'Save Stock Out',exact:true}).click();await page.getByText(/Insufficient stock for/).waitFor();assert.equal(await count('stock_out'),0);assert.equal(await page.getByLabel('Quantity — line 1 *',{exact:true}).inputValue(),'6');
    await outLine(2,'11235','1','');await page.getByRole('button',{name:'Save Stock Out',exact:true}).click();assert.equal(await count('stock_out'),0);
  });
  await check('backend rejection preserves all CR form inputs and succeeds atomically on correction',async()=>{
    await outLine(2,'11235','1','15.000');await page.evaluate(()=>window.__uiTest.failNext='stock_out');await page.getByRole('button',{name:'Save Stock Out',exact:true}).click();await page.getByText('Deliberate test backend rejection',{exact:true}).waitFor();assert.equal(await page.getByLabel('Customer CR Number *',{exact:true}).inputValue(),'99876');assert.equal(await page.evaluate(()=>window.__uiTest.products[0].quantity),8);await page.getByRole('button',{name:'Save Stock Out',exact:true}).click();await idle();await page.getByText(/Revenue OMR 315.000/).waitFor();assert.equal((await last('stock_out')).payload.lines.length,2);assert.equal(await page.evaluate(()=>window.__uiTest.sales[0].profit_baisa),248000);
  });
  await check('low, critical and out-of-stock alerts update and same CR can repeat with zero selling price',async()=>{
    await nav('Dashboard');await page.getByText('Low Stock',{exact:true}).waitFor();await nav('Stock Out');await page.getByLabel('Customer CR Number *',{exact:true}).fill('99876');await outLine(1,'11234','1','0');await page.getByRole('button',{name:'Save Stock Out',exact:true}).click();await idle();await nav('Dashboard');await page.getByText('Critical Stock',{exact:true}).waitFor();await nav('Stock Out');await page.getByLabel('Customer CR Number *',{exact:true}).fill('99876');await outLine(1,'11234','1','1.000');await page.getByRole('button',{name:'Save Stock Out',exact:true}).click();await idle();await nav('Dashboard');await page.locator('.page-content').getByText('Out of Stock',{exact:true}).waitFor();assert.equal(await page.evaluate(()=>window.__uiTest.sales.length),3);
  });
  await check('selling the last unit raises the workspace badge; receiving stock clears the list and badge',async()=>{
    await nav('Out of Stock');assert.equal(await page.getByTestId('out-of-stock-count').innerText(),'1');assert.equal(await page.locator('tbody tr').count(),1);await page.locator('tbody tr').getByText('Samsung S3 screen',{exact:true}).waitFor();assert.equal(await page.locator('tbody tr').getByText('بطارية آيفون 14',{exact:true}).count(),0);mkdirSync('tmp/ui',{recursive:true});await page.screenshot({path:'tmp/ui/out-of-stock-v204.png',fullPage:true});await nav('Stock Out');await page.getByLabel('Search item — line 1',{exact:true}).fill('Samsung');assert.equal(await page.getByRole('region',{name:'Find item for line 1',exact:true}).getByRole('button',{name:'Select 11234 Samsung S3 screen',exact:true}).isDisabled(),true);await entry('11234',3,'10.000');await nav('Out of Stock');await page.getByText('No out-of-stock items',{exact:true}).waitFor();assert.equal(await page.getByTestId('out-of-stock-count').count(),0);
  });
  await check('all three PDF and Excel report exports use actual selected month and correct file types',async()=>{
    await nav('Reports');await page.getByLabel('Reporting Month',{exact:true}).fill('2026-10');
    for(const title of ['Monthly Sales Report','Current Inventory Report','Monthly Inventory Summary']){await page.getByText(title,{exact:true}).click();await page.getByRole('button',{name:'Export PDF',exact:true}).click();await page.getByText('Report saved to C:/TestOnly/report.pdf',{exact:true}).waitFor();await page.getByRole('button',{name:'Export Excel (.xlsx)',exact:true}).click();await page.getByText('Report saved to C:/TestOnly/report.xlsx',{exact:true}).waitFor();}
    const files=await page.evaluate(()=>({pdf:window.__uiTest.savedPdfs,xlsx:window.__uiTest.savedExcels}));assert.equal(files.pdf.length,3);assert.equal(files.xlsx.length,3);for(const bytes of files.pdf)assert.equal(Buffer.from(bytes).subarray(0,5).toString(),'%PDF-');for(const bytes of files.xlsx)assert.equal(Buffer.from(bytes).subarray(0,2).toString(),'PK');
  });
  await check('workspace CR and item search combines filters and exports only matching records',async()=>{
    await nav('Search');await page.getByLabel('Exact CR number',{exact:true}).fill('99876');await page.getByLabel('Exact Item Code',{exact:true}).fill('11234');
    const sales=page.locator('.panel').filter({has:page.getByRole('heading',{name:/^Items sold/})});const rows=await sales.locator('tbody tr').all();assert.ok(rows.length);for(const row of rows){const text=await row.innerText();assert.ok(text.includes('99876'));assert.ok(text.includes('Item Code 11234'));assert.ok(!text.includes('11235'));}
    await page.getByRole('button',{name:'Export search PDF',exact:true}).click();await page.getByText(/Search results saved to/).waitFor();await page.getByRole('button',{name:'Export search Excel',exact:true}).click();await page.getByText(/Search results saved to/).waitFor();
    const bytes=await page.evaluate(()=>({pdf:window.__uiTest.savedPdfs.at(-1),excel:window.__uiTest.savedExcels.at(-1)}));assert.equal(Buffer.from(bytes.pdf).subarray(0,5).toString(),'%PDF-');assert.equal(Buffer.from(bytes.excel).subarray(0,2).toString(),'PK');
    await page.getByLabel('Exact CR number',{exact:true}).fill('99999999');await sales.getByText('No matching sales',{exact:true}).waitFor();
  });
  await check('automatic AI readiness enables chat; Arabic and followups share session across navigation',async()=>{
    await page.evaluate(()=>window.__uiTest.ready=true);await nav('AI Assistant');await page.getByRole('button',{name:'Start Conversation',exact:true}).waitFor();await page.waitForFunction(()=>!Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Start Conversation')?.disabled);
    const ask=async q=>{await page.getByLabel('Ask the inventory assistant').fill(q);await page.getByRole('button',{name:'Send question',exact:true}).click();await page.getByText(`Fixture reply to: ${q}`,{exact:true}).waitFor();};await ask('كم عدد الشاشات؟');const id=(await last('assistant_ask')).payload.session_id;await ask('How many did we sell this month?');assert.equal((await last('assistant_ask')).payload.session_id,id);await nav('Products');await nav('AI Assistant');await page.getByText('Fixture reply to: كم عدد الشاشات؟',{exact:true}).waitFor();
  });
  await check('continuous voice sequences two listen/AI/speak turns with ordered request sequencing; End cancels pending listen',async()=>{
    const before=await count('voice_listen');await page.getByRole('button',{name:'Start Conversation',exact:true}).click();await page.waitForFunction(()=>window.__uiTest.calls.filter(c=>c.action==='voice_speak').length>=2);await page.getByRole('button',{name:'End Conversation',exact:true}).click();await page.getByText('Conversation ended',{exact:true}).waitFor();const calls=await page.evaluate(()=>window.__uiTest.calls.map(c=>c.action));const first=calls.indexOf('voice_start');const ordered=calls.slice(first).filter(a=>['voice_listen','assistant_ask','voice_speak'].includes(a));assert.deepEqual(ordered.slice(0,6),['voice_listen','assistant_ask','voice_speak','voice_listen','assistant_ask','voice_speak']);const endCount=await count('voice_listen');await delay(700);assert.equal(await count('voice_listen'),endCount);assert.ok(endCount>=before+2);
  });
  await check('voice interruption feeds its captured question directly into the next chat turn',async()=>{
    const before=await page.evaluate(()=>window.__uiTest.calls.length);await page.evaluate(()=>{window.__uiTest.voiceQueue=['Hi'];window.__uiTest.interruptNext={text:'How many 11234?',language:'en'};});await page.getByRole('button',{name:'Start Conversation',exact:true}).click();
    await page.getByText('Interrupted — listening to you',{exact:true}).waitFor();await page.getByText('Fixture reply to: How many 11234?',{exact:true}).waitFor();
    const actions=await page.evaluate(n=>window.__uiTest.calls.slice(n).map(c=>c.action).filter(a=>['voice_listen','assistant_ask','voice_speak'].includes(a)),before);assert.deepEqual(actions.slice(0,5),['voice_listen','assistant_ask','voice_speak','assistant_ask','voice_speak']);
    await page.getByRole('button',{name:'End Conversation',exact:true}).click();await page.getByText('Conversation ended',{exact:true}).waitFor();
  });
  await check('spoken farewell ends voice mode cleanly',async()=>{
    await page.evaluate(()=>window.__uiTest.voiceQueue=['Bye']);await page.getByRole('button',{name:'Start Conversation',exact:true}).click();await page.getByText('Bye! Talk to you soon.',{exact:true}).waitFor();await page.getByRole('button',{name:'Start Conversation',exact:true}).waitFor();assert.equal(await page.evaluate(()=>window.__uiTest.voiceActive),false);
  });
  await check('chat reset clears conversation; local backup has no credentials or settings page',async()=>{
    await page.getByRole('button',{name:'New conversation',exact:true}).click();await page.getByRole('heading',{name:'Your inventory assistant',exact:true}).waitFor();assert.ok(await count('assistant_new_conversation'));await page.getByRole('button',{name:'Backup & restore',exact:true}).click();await page.getByRole('button',{name:'Create backup',exact:true}).click();await page.getByText('Backup saved to C:/TestOnly/backup.db.',{exact:true}).waitFor();await page.getByRole('button',{name:'Close',exact:true}).click();
  });
  if(process.env.MAC_UI_TEST) {
    await check('Settings import opens a safe database restore screen; cancel and invalid files preserve records',async()=>{
      const original=await page.evaluate(()=>JSON.stringify(window.__uiTest.products));
      const before=await count('restore');
      await page.getByRole('button',{name:'Settings',exact:true}).click();
      await page.getByRole('button',{name:'Import database (.db)',exact:true}).click();
      await page.getByRole('heading',{name:'Import / restore database',exact:true}).waitFor();
      await page.getByText(/it does not merge records/).waitFor();
      await page.getByText(/Excel and CSV files are not supported/).waitFor();
      assert.equal(await count('restore'),before);
      await page.getByRole('button',{name:'Choose database (.db) to restore',exact:true}).click();
      await page.waitForFunction(n=>window.__uiTest.calls.filter(c=>c.action==='restore').length>n,before);
      assert.equal(await page.evaluate(()=>JSON.stringify(window.__uiTest.products)),original);
      assert.equal(await page.getByText(/Backup restored/).count(),0);
      await page.evaluate(()=>window.__uiTest.failNext='restore');
      await page.getByRole('button',{name:'Choose database (.db) to restore',exact:true}).click();
      await page.getByRole('dialog').getByRole('alert').filter({hasText:'Deliberate test backend rejection'}).waitFor();
      assert.equal(await page.evaluate(()=>JSON.stringify(window.__uiTest.products)),original);
      await page.getByRole('button',{name:'Close',exact:true}).click();
    });
    await check('successful Settings import shows recovery backup and refreshes products and stock alerts',async()=>{
      await page.evaluate(()=>window.__uiTest.restoreOutcome='success');
      await page.getByRole('button',{name:'Settings',exact:true}).click();
      await page.getByRole('button',{name:'Import database (.db)',exact:true}).click();
      assert.equal(await page.getByRole('alert').count(),0);
      await page.getByRole('button',{name:'Choose database (.db) to restore',exact:true}).click();
      await page.getByText('Backup restored. A server recovery backup of the previous database was preserved.',{exact:true}).waitFor();
      await page.getByRole('button',{name:'Close',exact:true}).click();
      await nav('Products');await page.getByText('Restored screen',{exact:true}).waitFor();
      assert.equal(await page.locator('tbody tr').count(),1);
      assert.equal(await page.getByText('Samsung S3 screen',{exact:true}).count(),0);
      await nav('Out of Stock');await page.getByText('Restored screen',{exact:true}).waitFor();
      assert.equal(await page.getByTestId('out-of-stock-count').innerText(),'1');
      await page.evaluate(()=>window.__uiTest.restoreOutcome='cancelled');
    });
    await check('imported missing Item Code warning opens a password-protected editor; wrong password and cancel preserve data',async()=>{
      await nav('Products');await page.getByText('Needs review',{exact:false}).waitFor();mkdirSync('tmp/ui',{recursive:true});await page.screenshot({path:'tmp/ui/import-review-warning.png',fullPage:true,animations:'disabled'});
      await page.getByRole('button',{name:'Edit product 900001',exact:true}).click();
      const dialog=page.getByRole('dialog');await dialog.getByRole('heading',{name:'Edit product',exact:true}).waitFor();
      assert.equal(await dialog.getByLabel('Edit password *',{exact:true}).getAttribute('type'),'password');
      await dialog.getByLabel('Product Name *',{exact:true}).fill('Reviewed screen');
      await dialog.getByLabel('Edit password *',{exact:true}).fill('wrong');await dialog.getByRole('button',{name:'Save correction',exact:true}).click();
      await dialog.getByText('Incorrect edit password. No records were changed.',{exact:true}).waitFor();
      assert.equal(await page.evaluate(()=>window.__uiTest.products[0].name),'Restored screen');
      await dialog.getByLabel('Edit password *',{exact:true}).fill('1234');
      await dialog.getByRole('button',{name:'Save correction',exact:true}).click();
      await dialog.getByText('Correction saved. Recovery backup preserved: C:/TestOnly/before-edit.db',{exact:true}).waitFor();
      await dialog.getByRole('button',{name:'Close',exact:true}).click();
      await page.getByText('Reviewed screen',{exact:true}).waitFor();assert.equal(await page.getByText('Needs review',{exact:false}).count(),0);
      await page.getByRole('button',{name:'Edit product 900001',exact:true}).click();
      await page.getByLabel('Product Name *',{exact:true}).fill('Cancelled name');
      await page.getByRole('button',{name:'Cancel',exact:true}).click();assert.equal(await page.evaluate(()=>window.__uiTest.products[0].name),'Reviewed screen');
    });
    await check('stock entry and Stock Out history can be corrected and report source actions remain available',async()=>{
      await entry('900001',5,'1.000');
      await page.getByRole('button',{name:'Edit stock entry 900001',exact:true}).click();
      await page.getByRole('dialog').getByLabel('Quantity *',{exact:true}).fill('6');await page.getByRole('dialog').getByLabel('Buying Price per Unit (OMR) *',{exact:true}).fill('2.000');
      await page.getByLabel('Edit password *',{exact:true}).fill('1234');await page.screenshot({path:'tmp/ui/edit-stock-password.png',fullPage:true,animations:'disabled'});await page.getByRole('button',{name:'Save correction',exact:true}).click();
      await page.getByText('Correction saved. Recovery backup preserved: C:/TestOnly/before-edit.db',{exact:true}).waitFor();await page.getByRole('button',{name:'Close',exact:true}).click();
      assert.equal(await page.evaluate(()=>window.__uiTest.products[0].quantity),6);
      await nav('Stock Out');await page.getByLabel('Customer CR Number *',{exact:true}).fill('77');await outLine(1,'900001','2','4.000');
      await page.getByRole('button',{name:'Save Stock Out',exact:true}).click();await idle();
      await page.getByRole('button',{name:'Edit Stock Out 77 item 900001',exact:true}).click();
      const dialog=page.getByRole('dialog');await dialog.getByLabel('Quantity *',{exact:true}).fill('1');
      await dialog.getByLabel('Selling Price per Unit (OMR) *',{exact:true}).fill('5.000');await dialog.getByLabel('Customer CR Number *',{exact:true}).fill('88');
      await dialog.getByLabel('Edit password *',{exact:true}).fill('1234');await page.screenshot({path:'tmp/ui/edit-stock-out-password.png',fullPage:true,animations:'disabled'});await dialog.getByRole('button',{name:'Save correction',exact:true}).click();
      await dialog.getByText('Correction saved. Recovery backup preserved: C:/TestOnly/before-edit.db',{exact:true}).waitFor();await dialog.getByRole('button',{name:'Close',exact:true}).click();
      assert.equal(await page.evaluate(()=>window.__uiTest.products[0].quantity),5);
      await page.getByRole('button',{name:'Edit Stock Out 88 item 900001',exact:true}).waitFor();
      await nav('Search');await page.getByRole('button',{name:'Edit Stock Out 88 item 900001',exact:true}).waitFor();await page.getByRole('button',{name:'Edit stock entry 900001',exact:true}).waitFor();
      await nav('Reports');await page.getByRole('button',{name:'Edit sales history',exact:true}).click();await page.getByRole('heading',{name:'Stock Out',exact:true}).waitFor();
    });
    await check('editor search supports codes, partial models and Arabic; selecting and switching never writes without saving',async()=>{
      await entry('900002',2,'3.000','شاشة سامسونج','Galaxy S3 GT-I9300');
      await nav('Stock Out');await page.getByRole('button',{name:'Edit Stock Out 88 item 900001',exact:true}).click();
      let dialog=page.getByRole('dialog');const before=await count('edit_record');
      await dialog.getByLabel('Search item by code, name or model',{exact:true}).fill('شاشة');
      await dialog.getByText('1 matching items',{exact:true}).waitFor();
      await page.screenshot({path:'tmp/ui/edit-search-arabic.png',fullPage:true,animations:'disabled'});
      await dialog.getByRole('button',{name:/Use this item/}).click();
      assert.equal(await dialog.getByLabel('Item Code *',{exact:true}).inputValue(),'900002');
      assert.equal(await dialog.getByLabel('Quantity *',{exact:true}).inputValue(),'1');
      assert.equal(await dialog.getByLabel('Selling Price per Unit (OMR) *',{exact:true}).inputValue(),'5.000');
      await dialog.getByLabel('Edit password *',{exact:true}).fill('1234');
      await dialog.getByLabel('Search item by code, name or model',{exact:true}).fill('unknown-device');
      await dialog.getByLabel('Search item by code, name or model',{exact:true}).press('Enter');
      await dialog.getByText('No matching item. Try a partial name or model.',{exact:true}).waitFor();assert.equal(await count('edit_record'),before);
      await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
      assert.equal(await page.evaluate(()=>window.__uiTest.lines[0].item_code),'900001');
      await nav('Products');await page.getByRole('button',{name:'Edit product 900001',exact:true}).click();
      dialog=page.getByRole('dialog');await dialog.getByLabel('Product Name *',{exact:true}).fill('Unsaved name');
      await dialog.getByLabel('Search item by code, name or model',{exact:true}).fill('GT-I9300');
      await dialog.getByRole('button',{name:/Edit this product/}).click();
      await dialog.getByRole('button',{name:'Keep editing this record',exact:true}).click();
      assert.equal(await dialog.getByLabel('Item Code *',{exact:true}).inputValue(),'900001');
      await dialog.getByLabel('Search item by code, name or model',{exact:true}).fill('٩٠٠٠٠٢');
      await dialog.getByRole('button',{name:/Edit this product/}).click();
      await dialog.getByRole('button',{name:'Open selected product',exact:true}).click();
      assert.equal(await dialog.getByLabel('Item Code *',{exact:true}).inputValue(),'900002');
      assert.equal(await dialog.getByLabel('Product Name *',{exact:true}).inputValue(),'شاشة سامسونج');
      assert.equal(await dialog.getByLabel('Edit password *',{exact:true}).inputValue(),'');
      assert.equal(await count('edit_record'),before);
      await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
      assert.equal(await page.evaluate(()=>window.__uiTest.products[0].name),'Reviewed screen');
    });
    await check('Mac automatic backup controls and committed-save warnings remain visible without blocking inventory',async()=>{
      await page.getByRole('button',{name:'Settings',exact:true}).click();await page.getByRole('heading',{name:'Automatic backups',exact:true}).waitFor();await page.getByRole('button',{name:'Back up now',exact:true}).click();await page.getByText('latest.db',{exact:false}).waitFor();await page.getByRole('button',{name:'Export copy to folder',exact:true}).click();await page.getByText('/Volumes/USB',{exact:false}).waitFor();await page.getByRole('button',{name:'Close',exact:true}).click();
      await page.evaluate(()=>{window.__uiTest.backupWarning='Inventory is saved, but its automatic backup could not be created.';window.dispatchEvent(new Event('inventory-data-safety'));});await page.getByText('Inventory is saved, but its automatic backup could not be created.',{exact:true}).waitFor();await nav('Stock Entry');await page.getByRole('button',{name:'Save Stock Entry',exact:true}).waitFor();await page.evaluate(()=>{window.__uiTest.backupWarning='';window.__uiTest.recoveryPending=true;window.dispatchEvent(new Event('inventory-data-safety'));});await page.getByText('Earlier backups were found, but the live database was missing.',{exact:false}).waitFor();await page.evaluate(()=>{window.__uiTest.recoveryPending=false;window.dispatchEvent(new Event('inventory-data-safety'));});
    });

    await check('Mac Settings turns AI off while inventory and reports stay usable; dark appearance persists',async()=>{
      await page.getByRole('button',{name:'Settings',exact:true}).click();const toggle=page.getByRole('switch',{name:'Enable AI and voice'});await toggle.uncheck();await page.locator('.topbar').getByText('AI Off',{exact:true}).waitFor();await page.getByLabel('Theme',{exact:true}).selectOption('dark');await page.waitForFunction(()=>document.documentElement.dataset.theme==='dark');await page.getByRole('button',{name:'Close',exact:true}).click();await nav('Products');await page.getByRole('heading',{name:'Products',exact:true}).waitFor();await nav('Reports');await page.getByRole('button',{name:'Export PDF',exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'Export PDF',exact:true}).isEnabled(),true);await page.reload();await page.locator('.topbar').getByText('AI Off',{exact:true}).waitFor();await page.waitForFunction(()=>document.documentElement.dataset.theme==='dark');mkdirSync('tmp/ui',{recursive:true});await page.getByRole('button',{name:'Settings',exact:true}).click();assert.equal(await page.getByRole('switch',{name:'Enable AI and voice'}).isChecked(),false);await page.screenshot({path:'tmp/ui/mac-settings-dark.png',fullPage:true,animations:'disabled'});await page.getByRole('button',{name:'Close',exact:true}).click();
    });
    await check('Mac timeout exposes a corner Retry AI button with no repeated start calls',async()=>{
      await page.evaluate(()=>{window.__uiTest.preferences.ai_enabled=false;window.__uiTest.preferences.ai_pause_reason='timed_out';});const retry=page.locator('.topbar').getByRole('button',{name:'Retry AI',exact:true});await retry.waitFor();assert.equal(await count('assistant_set_enabled'),0);await delay(1500);assert.equal(await count('assistant_set_enabled'),0);await retry.click();await page.locator('.topbar').getByText('Starting AI…',{exact:true}).waitFor();assert.equal(await count('assistant_set_enabled'),1);await page.evaluate(()=>window.__uiTest.ready=true);await page.locator('.topbar').getByText('AI Ready',{exact:true}).waitFor();assert.equal(await retry.count(),0);await page.getByRole('button',{name:'Settings',exact:true}).click();await page.getByLabel('Theme',{exact:true}).selectOption('light');await page.waitForFunction(()=>document.documentElement.dataset.theme==='light');await page.screenshot({path:'tmp/ui/mac-settings-light.png',fullPage:true,animations:'disabled'});await page.getByRole('button',{name:'Close',exact:true}).click();
    });
  }
  await check('delete lives inside Edit; confirmation, password, rejection and successful removal',async()=>{
    await nav('Products');await page.getByRole('button',{name:'Add product',exact:true}).click();await page.getByLabel('Item Code *',{exact:true}).fill('777777');await page.getByLabel('Product Name *',{exact:true}).fill('Delete test');await page.getByLabel('Model / Description *',{exact:true}).fill('Disposable test product');await page.getByRole('button',{name:'Save product',exact:true}).click();await idle();
    await page.getByRole('button',{name:'Edit product 777777',exact:true}).click();let dialog=page.getByRole('dialog');const before=await count('delete_record');await dialog.getByRole('button',{name:'Delete record',exact:true}).click();assert.equal(await dialog.getByRole('button',{name:'Confirm delete',exact:true}).isDisabled(),true);await dialog.getByRole('button',{name:'Keep record',exact:true}).click();assert.equal(await count('delete_record'),before);
    await dialog.getByLabel('Product Name *',{exact:true}).fill('');await dialog.getByRole('button',{name:'Delete record',exact:true}).click();await dialog.getByLabel('Edit password *',{exact:true}).fill('wrong');await dialog.getByRole('button',{name:'Confirm delete',exact:true}).click();await dialog.getByText('Incorrect edit password. No records were changed.',{exact:true}).waitFor();assert.equal(await page.evaluate(()=>window.__uiTest.products.some(p=>p.item_code==='777777')),true);
    await dialog.getByLabel('Edit password *',{exact:true}).fill('1234');mkdirSync('tmp/ui',{recursive:true});await page.screenshot({path:'tmp/ui/delete-record-confirmation.png',fullPage:true});await dialog.getByRole('button',{name:'Confirm delete',exact:true}).click();await dialog.getByText('Record deleted. Recovery backup preserved: C:/TestOnly/before-delete.db',{exact:true}).waitFor();assert.equal((await last('delete_record')).payload.confirmed,true);await dialog.getByRole('button',{name:'Close',exact:true}).click();assert.equal(await page.getByRole('button',{name:'Edit product 777777',exact:true}).count(),0);
    await entry('777778',2,'1.000','History protection','Test stock');await nav('Products');await page.getByRole('button',{name:'Edit product 777778',exact:true}).click();dialog=page.getByRole('dialog');await dialog.getByLabel('Edit password *',{exact:true}).fill('1234');await dialog.getByRole('button',{name:'Delete record',exact:true}).click();await dialog.getByRole('button',{name:'Confirm delete',exact:true}).click();await dialog.getByText('This product has stock or sales history.',{exact:true}).waitFor();await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
  });
  await check('per-line personal use and damage disable prices and CR only when all lines are non-sales',async()=>{
    await entry('888881',10,'5.000','Return screen','iPhone test');await nav('Stock Out');
    await page.getByLabel('Item Code — line 1 *',{exact:true}).fill('888881');await page.getByLabel('Quantity — line 1 *',{exact:true}).fill('1');
    const personal=page.getByRole('checkbox',{name:'Personal use — line 1',exact:true}),damage=page.getByRole('checkbox',{name:'Damage — line 1',exact:true});
    assert.equal(await personal.locator('xpath=ancestor::*[contains(@class,"sale-line")]').count()>0,true);
    await personal.check();assert.equal(await damage.isChecked(),false);assert.equal(await page.getByLabel('Customer CR Number *',{exact:true}).isDisabled(),true);assert.equal(await page.getByLabel('Selling Price per Unit (OMR) — line 1 *',{exact:true}).isDisabled(),true);
    await damage.check();assert.equal(await personal.isChecked(),false);await page.evaluate(()=>document.documentElement.dataset.theme='dark');await page.screenshot({path:'tmp/ui/stock-out-damage-dark.png',fullPage:true});
    await page.getByRole('button',{name:'Save Stock Out',exact:true}).click();await idle();assert.equal((await last('stock_out')).payload.cr_number,null);assert.equal((await last('stock_out')).payload.lines[0].purpose,'damage');
    await outLine(1,'888881','2','15.000');await page.getByLabel('Customer CR Number *',{exact:true}).fill('888123');await page.getByRole('button',{name:'Save Stock Out',exact:true}).click();await idle();
  });
  await check('damaged return inside history Edit preserves CR, validates password, saves pending and resolves refund',async()=>{
    await page.getByRole('button',{name:'Edit Stock Out 888123 item 888881',exact:true}).click();await page.getByRole('button',{name:'Record damaged return',exact:true}).click();let dialog=page.getByRole('dialog');
    await dialog.getByLabel('Returned quantity *',{exact:true}).fill('1');await dialog.getByLabel('Resolution *',{exact:true}).selectOption('pending');await dialog.getByLabel('Reason / fault *',{exact:true}).fill('Factory display issue');await dialog.getByLabel('Edit password *',{exact:true}).fill('wrong');await dialog.getByRole('button',{name:'Save damaged return',exact:true}).click();await dialog.getByText('Incorrect edit password. No records were changed.',{exact:true}).waitFor();
    await dialog.getByLabel('Edit password *',{exact:true}).fill('1234');await dialog.getByRole('button',{name:'Save damaged return',exact:true}).click();await dialog.getByText('Damaged return saved.',{exact:false}).waitFor();await dialog.getByRole('button',{name:'Close',exact:true}).click();
    await page.getByRole('button',{name:'Edit Stock Out 888123 item 888881',exact:true}).click();await page.getByRole('button',{name:'Resolve pending return',exact:true}).click();dialog=page.getByRole('dialog');assert.equal(await dialog.getByLabel('Returned quantity *',{exact:true}).getAttribute('readonly')!==null,true);
    await dialog.getByLabel('Resolution *',{exact:true}).selectOption('replacement');await dialog.getByLabel('Search replacement by code, name or model',{exact:true}).fill('Return screen');await dialog.getByRole('button',{name:'888881 · Return screen',exact:false}).click();assert.equal(await dialog.getByLabel('Additional payment (OMR) *',{exact:true}).inputValue(),'0.000');await page.screenshot({path:'tmp/ui/damaged-return-replacement-dark.png',fullPage:true});
    await dialog.getByLabel('Resolution *',{exact:true}).selectOption('refund');await dialog.getByLabel('Edit password *',{exact:true}).fill('1234');await page.screenshot({path:'tmp/ui/damaged-return-refund-dark.png',fullPage:true});await dialog.getByRole('button',{name:'Save damaged return',exact:true}).click();await dialog.getByText('Damaged return saved.',{exact:false}).waitFor();assert.equal((await last('damaged_return')).payload.refund_baisa,15000);assert.ok((await last('damaged_return')).payload.return_id);await dialog.getByRole('button',{name:'Close',exact:true}).click();
    assert.equal(await page.evaluate(()=>window.__uiTest.lines.find(l=>l.cr_number==='888123').revenue_baisa),30000);
  });
  await check('Test and Personal Use keep manual recipients; Search locates open tests and completion preserves stock',async()=>{
    await entry('777001',6,'5.000','Test screen','Test tracking example');await nav('Stock Out');
    await page.getByLabel('Item Code — line 1 *',{exact:true}).fill('777001');await page.getByLabel('Quantity — line 1 *',{exact:true}).fill('1');await page.getByRole('checkbox',{name:'Test — line 1',exact:true}).check();
    assert.equal(await page.getByLabel('Customer CR Number *',{exact:true}).isDisabled(),true);assert.equal(await page.getByLabel('Selling Price per Unit (OMR) — line 1 *',{exact:true}).isDisabled(),true);
    const before=await count('stock_out');await page.getByRole('button',{name:'Save Stock Out',exact:true}).click();assert.equal(await count('stock_out'),before);
    await page.getByLabel('Received by — line 1 *',{exact:true}).fill('فني أحمد');await page.getByLabel('Test CR number — line 1 *',{exact:true}).fill('77123');
    await page.screenshot({path:'tmp/ui/test-stock-out-dark.png',fullPage:true});await page.getByRole('button',{name:'Save Stock Out',exact:true}).click();await idle();
    const payload=(await last('stock_out')).payload;assert.equal(payload.lines[0].recipient,'فني أحمد');assert.equal(payload.lines[0].test_cr_number,'77123');assert.equal(payload.lines[0].unit_price_baisa,0);
    await nav('Search');await page.getByRole('button',{name:'Clear filters',exact:true}).click();await page.getByLabel('Movement type',{exact:true}).selectOption('under_test');
    const row=page.locator('tbody tr').filter({hasText:'فني أحمد'});await row.waitFor();assert.ok((await row.innerText()).includes('77123'));await page.screenshot({path:'tmp/ui/under-test-search-dark.png',fullPage:true});
    const quantity=await page.evaluate(()=>window.__uiTest.products.find(p=>p.item_code==='777001').quantity);await page.getByRole('button',{name:'Finish test 777001',exact:true}).click();await page.getByLabel('Test outcome / handover note *',{exact:true}).fill('Test complete; retained by technician');await page.getByLabel('Confirmation password *',{exact:true}).fill('1234');await page.getByRole('button',{name:'Mark test finished',exact:true}).click();await page.getByRole('dialog').waitFor({state:'hidden'});
    assert.equal(await page.getByRole('button',{name:'Finish test 777001',exact:true}).count(),0);assert.equal(await page.evaluate(()=>window.__uiTest.products.find(p=>p.item_code==='777001').quantity),quantity);
    await page.getByLabel('Movement type',{exact:true}).selectOption('test');await page.getByText('Test finished',{exact:true}).waitFor();
    await nav('Stock Out');await page.getByLabel('Item Code — line 1 *',{exact:true}).fill('777001');await page.getByLabel('Quantity — line 1 *',{exact:true}).fill('1');await page.getByRole('checkbox',{name:'Personal use — line 1',exact:true}).check();await page.getByLabel('Received by — line 1 *',{exact:true}).fill('Company owner');await page.getByRole('button',{name:'Save Stock Out',exact:true}).click();await idle();assert.equal((await last('stock_out')).payload.lines[0].recipient,'Company owner');
  });
  await check('external warranty accepts an old unregistered CR and keeps the new CR',async()=>{
    await nav('Stock Out');await page.getByRole('button',{name:'Warranty — line 1',exact:true}).click();const d=page.getByRole('dialog');await d.getByLabel('Original CR number',{exact:true}).fill('77888');await d.getByRole('checkbox',{name:'Old CR predates this system',exact:true}).check();await d.getByLabel('New warranty CR number',{exact:true}).fill('77999');
    await d.getByLabel('Search replacement by name, model or Item Code',{exact:true}).fill('777001');await d.getByRole('button',{name:'777001 · Test screen',exact:false}).click();await d.getByLabel('Reason / fault',{exact:true}).fill('Factory fault on pre-system repair');await d.getByLabel('Confirmation password',{exact:true}).fill('1234');await page.screenshot({path:'tmp/ui/external-warranty-dark.png',fullPage:true});await d.getByRole('button',{name:'Save warranty replacement',exact:true}).click();await d.getByText('Warranty saved under the new CR.',{exact:false}).waitFor();assert.equal((await last('warranty')).payload.original_cr_number,'77888');await d.getByRole('button',{name:'Close',exact:true}).click();
  });
  await check('donor device tracks 100 cost, 90 recovery, 10 unrecovered, then profit and automatic archive',async()=>{
    await nav('Donor Devices');await page.getByRole('button',{name:'Add donor device',exact:true}).click();let d=page.getByRole('dialog');
    const typePicker=d.getByLabel('Device type *',{exact:true});
    for(const [type,part] of [['desktop','Power supply'],['all_in_one','Webcam'],['tablet','Rear Camera']]){
      await typePicker.selectOption(type);
      assert.ok(await d.getByRole('checkbox',{name:part,exact:true}).isChecked());
    }
    await typePicker.selectOption('other');
    assert.equal(await d.getByRole('checkbox').count(),0);
    const custom=d.getByLabel('Custom device type *',{exact:true});
    assert.ok(await custom.evaluate(e=>e.required));
    await custom.fill('طابعة');
    await page.screenshot({path:'tmp/ui/donor-custom-type.png',fullPage:true});
    await d.getByLabel('Device type *',{exact:true}).selectOption('laptop');assert.equal(await d.getByRole('checkbox',{name:'SSD',exact:true}).count(),1);assert.equal(await d.getByRole('checkbox',{name:'Front Camera',exact:true}).count(),0);await d.getByLabel('Device type *',{exact:true}).selectOption('mobile');assert.equal(await d.getByRole('checkbox',{name:'Front Camera',exact:true}).count(),1);assert.equal(await d.getByRole('checkbox',{name:'SSD',exact:true}).count(),0);
    await d.getByLabel('Brand *',{exact:true}).fill('Apple');await d.getByLabel('Model *',{exact:true}).fill('iPhone 12');await d.getByLabel('Total purchase cost (OMR) *',{exact:true}).fill('100.000');await d.getByLabel('Purchase date *',{exact:true}).fill('2026-11-01');await d.getByLabel('Serial / IMEI *',{exact:true}).fill('APPLE-1234');for(const name of ['Front Camera','Rear Camera','Charging Port','Housing','Speakers'])await d.getByRole('checkbox',{name,exact:true}).uncheck();await page.screenshot({path:'tmp/ui/donor-register-dark.png',fullPage:true});await d.getByRole('button',{name:'Save donor device',exact:true}).click();await d.waitFor({state:'hidden'});
    for(const [name,price,status] of [['Screen','70.000','sold'],['Battery','20.000','used'],['Motherboard','30.000','sold']]){
      await page.getByRole('button',{name:`Issue component ${name}`,exact:true}).click();d=page.getByRole('dialog');await d.getByLabel('Component outcome *',{exact:true}).selectOption(status);await d.getByLabel('Associated CR number *',{exact:true}).fill('99001');await d.getByLabel('Selling price / amount collected (OMR) *',{exact:true}).fill(price);await d.getByLabel('Technician / recipient name *',{exact:true}).fill('Technician Ali');await d.getByRole('button',{name:'Confirm component issue',exact:true}).click();await d.waitFor({state:'hidden'});assert.equal(await page.getByRole('button',{name:`Issue component ${name}`,exact:true}).count(),0);
      if(name==='Battery'){for(const [label,value] of [['Total component revenue','OMR 90.000'],['Remaining unrecovered cost','OMR 10.000'],['Profit / loss to date','-10.000']])assert.ok((await page.locator('.stat-card').filter({hasText:label}).innerText()).includes(value));await page.screenshot({path:'tmp/ui/donor-finances-dark.png',fullPage:true});}
    }
    await page.getByText('Completed · Archived',{exact:true}).waitFor();assert.ok((await page.locator('.stat-card').filter({hasText:'Profit / loss to date'}).innerText()).includes('20.000'));await page.screenshot({path:'tmp/ui/donor-completed-dark.png',fullPage:true});await page.getByRole('button',{name:'← Back to donor devices',exact:true}).click();await page.getByRole('button',{name:'Archive · 1',exact:true}).click();await page.getByRole('button',{name:'Open donor Apple iPhone 12',exact:true}).waitFor();
  });
  await check('donor components default checked, serial identity is distinct from CR, and Edit records failed tests',async()=>{
    await nav('Donor Devices');await page.getByRole('button',{name:'Add donor device',exact:true}).click();let d=page.getByRole('dialog');
    for(const name of ['Screen','Battery','Motherboard','Front Camera','Rear Camera','Charging Port','Housing','Speakers'])assert.equal(await d.getByRole('checkbox',{name,exact:true}).isChecked(),true);
    await d.getByLabel('Brand *',{exact:true}).fill('Samsung');await d.getByLabel('Model *',{exact:true}).fill('Galaxy donor');await d.getByLabel('Total purchase cost (OMR) *',{exact:true}).fill('100.000');await d.getByLabel('Purchase date *',{exact:true}).fill('2026-01-01');await d.getByLabel('Serial / IMEI *',{exact:true}).fill('SAMSUNG-9876');assert.equal(await d.getByLabel('Device ID — last 4 serial / IMEI characters',{exact:true}).inputValue(),'9876');assert.equal(await d.getByLabel('Device ID — last 4 serial / IMEI characters',{exact:true}).getAttribute('readonly')!==null,true);
    await d.getByRole('checkbox',{name:'Screen',exact:true}).uncheck();await d.getByRole('button',{name:'+ Add component',exact:true}).click();await d.getByLabel('Additional component name 1 *',{exact:true}).fill('Extra camera module');const saveBox=await d.getByRole('button',{name:'Save donor device',exact:true}).boundingBox();assert.ok(saveBox&&saveBox.y+saveBox.height<=page.viewportSize().height);await page.screenshot({path:'tmp/ui/donor-register-serial-components-dark.png',fullPage:true});await d.getByRole('button',{name:'Save donor device',exact:true}).click();await d.waitFor({state:'hidden'});
    assert.equal(await page.getByRole('button',{name:'Issue component Screen',exact:true}).count(),0);await page.getByRole('button',{name:'Issue component Battery',exact:true}).click();d=page.getByRole('dialog');await d.getByLabel('Component outcome *',{exact:true}).selectOption('test');assert.equal(await d.getByLabel('Selling price / amount collected (OMR) *',{exact:true}).isDisabled(),true);await d.getByLabel('Associated CR number *',{exact:true}).fill('111');await d.getByLabel('Technician / recipient name *',{exact:true}).fill('Technician Omar');await d.getByRole('button',{name:'Confirm component issue',exact:true}).click();await d.waitFor({state:'hidden'});assert.equal(await page.getByRole('button',{name:'Issue component Battery',exact:true}).count(),0);await page.getByRole('button',{name:'Record test result Battery',exact:true}).waitFor();await page.screenshot({path:'tmp/ui/donor-under-test-dark.png',fullPage:true});
    await page.getByRole('button',{name:'Edit device / components',exact:true}).click();d=page.getByRole('dialog');await d.getByRole('checkbox',{name:'Battery Under test',exact:true}).uncheck();await d.getByLabel('Reason for device / component changes *',{exact:true}).fill('Battery failed bench test');await d.getByLabel('Edit password *',{exact:true}).fill('wrong');await d.getByRole('button',{name:'Save device changes',exact:true}).click();await d.getByText('Incorrect edit password. No records were changed.',{exact:true}).waitFor();await d.getByLabel('Edit password *',{exact:true}).fill('1234');await d.getByRole('button',{name:'Save device changes',exact:true}).click();await d.waitFor({state:'hidden'});await page.getByText('Damaged',{exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'Issue component Battery',exact:true}).count(),0);assert.ok((await page.locator('.stat-card').filter({hasText:'Total component revenue'}).innerText()).includes('0.000'));await page.screenshot({path:'tmp/ui/donor-test-failed-history-dark.png',fullPage:true});
    await page.getByRole('button',{name:'Issue component Extra camera module',exact:true}).click();d=page.getByRole('dialog');await d.getByLabel('Component outcome *',{exact:true}).selectOption('test');await d.getByLabel('Associated CR number *',{exact:true}).fill('112');await d.getByLabel('Technician / recipient name *',{exact:true}).fill('Technician Ali');await d.getByRole('button',{name:'Confirm component issue',exact:true}).click();await d.waitFor({state:'hidden'});
    await page.getByRole('button',{name:'Record test result Extra camera module',exact:true}).click();d=page.getByRole('dialog');await d.getByLabel('Test result *',{exact:true}).selectOption('available');await d.getByLabel('Test result note *',{exact:true}).fill('Passed and returned to device stock');await d.getByLabel('Edit password *',{exact:true}).fill('1234');await d.getByRole('button',{name:'Save test result',exact:true}).click();await d.waitFor({state:'hidden'});
    await page.getByRole('button',{name:'Issue component Extra camera module',exact:true}).click();d=page.getByRole('dialog');await d.getByLabel('Associated CR number *',{exact:true}).fill('113');await d.getByLabel('Technician / recipient name *',{exact:true}).fill('Technician Ali');await d.getByLabel('Selling price / amount collected (OMR) *',{exact:true}).fill('70.000');await d.getByRole('button',{name:'Confirm component issue',exact:true}).click();await d.waitFor({state:'hidden'});assert.ok((await page.locator('.stat-card').filter({hasText:'Total component revenue'}).innerText()).includes('70.000'));assert.ok((await page.locator('.stat-card').filter({hasText:'Remaining unrecovered cost'}).innerText()).includes('30.000'));await page.getByRole('heading',{name:'Complete device history',exact:true}).waitFor();await page.screenshot({path:'tmp/ui/donor-device-linked-history-dark.png',fullPage:true});
    await page.getByRole('button',{name:'Edit device / components',exact:true}).click();d=page.getByRole('dialog');assert.equal(await d.getByRole('checkbox',{name:'Additional component 1 available',exact:true}).isDisabled(),true);await d.getByRole('button',{name:'Cancel',exact:true}).click();
    await page.getByRole('button',{name:'← Back to donor devices',exact:true}).click();await page.getByRole('button',{name:'Active devices · 1',exact:true}).click();await page.getByLabel('Find donor device',{exact:true}).fill('9876');await page.getByRole('button',{name:'Open donor Samsung Galaxy donor',exact:true}).waitFor();
  });
  await check('AI provider selection saves securely and survives restart; local option remains available',async()=>{
    await page.getByRole('button',{name:'Settings',exact:true}).click();
    await page.getByLabel('AI provider',{exact:true}).selectOption('openai');
    const key=page.getByLabel('OpenAI API key',{exact:true});assert.equal(await key.getAttribute('type'),'password');
    await key.fill('sk-test-ui-fixture-not-a-real-customer-key');await page.getByRole('button',{name:'Save AI provider',exact:true}).click();
    await page.getByText('OpenAI connection checked and saved.',{exact:true}).waitFor();assert.equal(await key.inputValue(),'');
    await page.screenshot({path:'tmp/ui/openai-provider-settings.png',fullPage:true});
    await page.reload();await page.getByRole('button',{name:'Settings',exact:true}).click();assert.equal(await page.getByLabel('AI provider',{exact:true}).inputValue(),'openai');
    await page.getByLabel('AI provider',{exact:true}).selectOption('local');await page.getByRole('button',{name:'Save AI provider',exact:true}).click();await page.getByText('Local AI selected. The bundled model will start in the background.',{exact:true}).waitFor();
    await page.getByRole('button',{name:'Close',exact:true}).click();
  });
  await check('all workspace pages and Settings have dark surfaces and readable table headers',async()=>{
    await page.setViewportSize({width:1440,height:1000});await page.evaluate(()=>{window.__uiTest.preferences.theme='dark';sessionStorage.setItem('mac-preferences',JSON.stringify(window.__uiTest.preferences));window.dispatchEvent(new CustomEvent('inventory-theme',{detail:'dark'}));document.documentElement.dataset.theme='dark';});
    for(const name of ['Dashboard','Products','Out of Stock','Stock Entry','Stock Out','Search','Donor Devices','Reports','AI Assistant']){await nav(name);const headers=await page.locator('th:visible').evaluateAll(els=>els.map(el=>({bg:getComputedStyle(el).backgroundColor,fg:getComputedStyle(el).color})));for(const c of headers){assert.equal(c.bg,'rgb(38, 55, 44)');assert.equal(c.fg,'rgb(226, 235, 229)');}await page.screenshot({path:`tmp/ui/dark-${name.toLowerCase().replaceAll(' ','-')}.png`,fullPage:true});}
    if(process.env.MAC_UI_TEST){await page.getByRole('button',{name:'Settings',exact:true}).click();assert.equal(await page.getByRole('dialog').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(30, 41, 35)');await page.screenshot({path:'tmp/ui/dark-settings.png',fullPage:true});await page.getByRole('button',{name:'Close',exact:true}).click();}
  });
  await check('screens render at desktop sizes with no external requests or frontend exceptions',async()=>{
    await nav('Dashboard');mkdirSync('tmp/ui',{recursive:true});await page.screenshot({path:'tmp/ui/dashboard-v2.png',fullPage:true});await page.setViewportSize({width:960,height:680});await nav('Stock Out');await page.screenshot({path:'tmp/ui/stock-out-v2-small.png',fullPage:true});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
  });
}catch(e){console.error(e.stack);console.error('Pending browser requests:',JSON.stringify([...pendingRequests]));console.error('Server log tail:',log.slice(-1500));process.exitCode=1;if(page){mkdirSync('tmp/ui',{recursive:true});writeFileSync('tmp/ui/failure-page.txt',await page.locator('body').innerText().catch(()=>''));await page.screenshot({path:'tmp/ui/failure.png',fullPage:true}).catch(()=>{});}}finally{mkdirSync('tmp/ui',{recursive:true});writeFileSync('tmp/ui/results-v2.json',JSON.stringify({results,errors,external},null,2));if(browser)await browser.close();server.kill();}
