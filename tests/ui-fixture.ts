import { financialLines } from '../src/movements';
// Test-only IPC fixture; never imported by the production entry point.
import { mockIPC } from '@tauri-apps/api/mocks';
import type { Product, Snapshot, StockEntry, Sale, SaleLine, DonorDevice } from '../src/types';
import { currentMonth } from '../src/utils';
const state={restoreOutcome:'cancelled',calls:[] as {action:string;payload:any}[],products:[] as Product[],entries:[] as StockEntry[],sales:[] as Sale[],lines:[] as SaleLine[],failNext:'',ready:false,voiceActive:false,voiceQueue:['How many screens do we have?','How many did we sell this month?'],interruptNext:null as {text:string;language:string}|null,savedPdfs:[] as number[][],savedExcels:[] as number[][]};
const macosControls=new URLSearchParams(location.search).has('mac');
const preferences=JSON.parse(sessionStorage.getItem('mac-preferences')||'{"ai_enabled":true,"theme":"system","ai_pause_reason":""}');
Object.assign(state,{preferences,macosControls});
Object.assign(window,{isTauri:true,__uiTest:state});
const backupState={latest_backup:null as string|null,additional_directory:null as string|null};
const now=()=>new Date().toISOString();
const donors:DonorDevice[]=[];
const sum=(rows:any[],key:string)=>rows.reduce((n,r)=>n+(r[key]??0),0);
function snapshot(month=currentMonth()):Snapshot {
  for(const d of donors){const revenue=d.components.reduce((sum,c)=>sum+(c.history??[]).filter(e=>['sold','used'].includes(e.kind)).reduce((n,e)=>n+e.amount_baisa,0),0);const available=d.components.filter(c=>c.status==='available').length,testing=d.components.filter(c=>c.status==='under_test').length;d.summary={revenue_baisa:revenue,unrecovered_cost_baisa:Math.max(d.purchase_cost_baisa-revenue,0),profit_loss_baisa:revenue-d.purchase_cost_baisa,sold_components:d.components.filter(c=>c.status==='sold').length,used_components:d.components.filter(c=>c.status==='used').length,remaining_components:available+testing,available_components:available,under_test_components:testing,unavailable_components:d.components.filter(c=>['unavailable','damaged'].includes(c.status)).length};d.status=d.summary.remaining_components?'active':'completed';d.device_code=d.serial_number.trim().slice(-4).toUpperCase();d.device_code_shared=donors.some(other=>other.id!==d.id&&other.serial_number.trim().slice(-4).toUpperCase()===d.device_code);}

  for(const p of state.products){const entries=state.entries.filter(e=>e.product_id===p.id);p.quantity=sum(entries,'remaining_quantity');p.inventory_value_baisa=entries.reduce((n,e)=>n+e.remaining_quantity*(e.unit_cost_baisa??0),0);p.stock_status=p.quantity===0?'out':p.quantity===1?'critical':p.quantity===2?'low':'normal';}
  const monthly=financialLines(state.lines).filter(l=>l.created_at.startsWith(month));
  return structuredClone({month,products:state.products,entries:state.entries,sales:state.sales,sale_lines:state.lines,monthly_sales_lines:monthly,monthly_summary:state.products.map(p=>{const lines=monthly.filter(l=>l.product_id===p.id);return {product_id:p.id,item_code:p.item_code,product_name:p.name,quantity_sold:sum(lines,'quantity'),quantity_remaining:p.quantity,cost_baisa:sum(lines,'cost_baisa'),revenue_baisa:sum(lines,'revenue_baisa'),profit_baisa:sum(lines,'profit_baisa')};}),low_stock:state.products.filter(p=>p.quantity<=2),summary:{total_products:state.products.length,total_units:sum(state.products,'quantity'),inventory_value_baisa:sum(state.products,'inventory_value_baisa'),known_inventory_value_baisa:sum(state.products,'inventory_value_baisa'),unknown_cost_units:0,monthly_units_sold:sum(monthly.filter(l=>(l.purpose??'sale')==='sale'),'quantity'),monthly_sales_baisa:sum(monthly,'revenue_baisa'),known_monthly_sales_baisa:sum(monthly,'revenue_baisa'),monthly_cost_baisa:sum(monthly,'cost_baisa'),monthly_profit_baisa:sum(monthly,'profit_baisa'),unknown_sales_lines:0}});
}
let cancelListen:(value:any)=>void=()=>{};
mockIPC(async(command,args)=>{
  if(command!=='api')throw new Error(`Unexpected command ${command}`);
  const {action,payload}=args as {action:string;payload:any};state.calls.push({action,payload:structuredClone(payload)});
  if(state.failNext===action){state.failNext='';throw new Error('Deliberate test backend rejection');}
  if(action==='snapshot')return {...snapshot(payload.month),donor_devices:structuredClone(donors)};
  if(action==='donor_create'){
    if(!payload.serial_number||payload.serial_number.length<4)throw new Error('Enter the actual serial / IMEI.');if(donors.some(d=>d.serial_number.toUpperCase()===payload.serial_number.toUpperCase()))throw new Error('This serial / IMEI already belongs to a donor device. Open that device instead.');
    const id=crypto.randomUUID();donors.push({...payload,id,record_version:2,created_at:now(),status:'active',components:payload.components.map((c:any)=>({...c,id:crypto.randomUUID(),status:c.available?'available':'unavailable',transaction:null,history:[]})),summary:{revenue_baisa:0,unrecovered_cost_baisa:payload.purchase_cost_baisa,profit_loss_baisa:-payload.purchase_cost_baisa,sold_components:0,used_components:0,remaining_components:payload.components.filter((c:any)=>c.available).length}});snapshot();return {id,saved:true};
  }
  if(action==='donor_dispense'){
    const d=donors.find(d=>d.id===payload.device_id),c=d?.components.find(c=>c.id===payload.component_id);if(!c||c.status!=='available')throw new Error('Already issued or unavailable.');const event={id:crypto.randomUUID(),kind:payload.status,cr_number:payload.cr_number,recipient:payload.recipient,amount_baisa:payload.selling_price_baisa,created_at:payload.created_at,note:'',test_id:null};c.history??=[];c.history.push(event);c.status=payload.status==='test'?'under_test':payload.status;c.pending_test_id=payload.status==='test'?event.id:null;c.transaction=structuredClone(payload);snapshot();return {saved:true};
  }
  if(action==='donor_edit'){
    if(payload.password!=='1234')throw new Error('Incorrect edit password. No records were changed.');const d=donors.find(d=>d.id===payload.device_id)!;for(const value of payload.components){let c=d.components.find(c=>c.id===value.id);if(!c){c={...value,id:crypto.randomUUID(),status:value.available?'available':'unavailable',transaction:null,history:[]};d.components.push(c!);continue;}if(['sold','used'].includes(c.status)&&!value.available)throw new Error('Sold or used components are protected.');const kind=!value.available&&c.status==='under_test'?'test_failed':!value.available&&c.status==='available'?'unavailable':value.available&&['unavailable','damaged'].includes(c.status)?'available':null;if(kind){c.history??=[];c.history.push({id:crypto.randomUUID(),kind,cr_number:null,recipient:null,amount_baisa:0,created_at:now(),note:payload.note,test_id:kind==='test_failed'?c.pending_test_id??null:null});c.status=kind==='test_failed'?'damaged':kind==='available'?'available':'unavailable';if(kind==='test_failed')c.pending_test_id=null;}c.name=value.name;}
    Object.assign(d,{brand:payload.brand,model:payload.model,purchase_cost_baisa:payload.purchase_cost_baisa,purchase_date:payload.purchase_date,serial_number:payload.serial_number});snapshot();return {saved:true,id:d.id};
  }
  if(action==='donor_test_finish'){
    if(payload.password!=='1234')throw new Error('Incorrect edit password. No records were changed.');const c=donors.find(d=>d.id===payload.device_id)!.components.find(c=>c.id===payload.component_id)!;if(c.status!=='under_test'||c.pending_test_id!==payload.test_id)throw new Error('Test no longer open.');c.history??=[];c.history.push({id:crypto.randomUUID(),kind:payload.resolution==='available'?'test_passed':'test_failed',cr_number:null,recipient:null,amount_baisa:0,created_at:now(),note:payload.note,test_id:payload.test_id});c.status=payload.resolution==='available'?'available':'damaged';c.pending_test_id=null;snapshot();return {saved:true};
  }
  if(action==='test_finish'){
    if(payload.password!=='1234')throw new Error('Incorrect edit password.');const l=state.lines.find(l=>l.id===payload.line_id)!;l.test_status='finished';l.test_completion={note:payload.note,created_at:now()};return {saved:true};
  }
  if(action==='warranty'&&payload.external_original){
    if(payload.password!=='1234')throw new Error('Incorrect edit password.');const p=state.products.find(p=>p.item_code===payload.replacement_item_code)!;let left=payload.quantity,cost=0;for(const e of state.entries.filter(e=>e.product_id===p.id)){const take=Math.min(left,e.remaining_quantity);left-=take;e.remaining_quantity-=take;cost+=take*(e.unit_cost_baisa??0);if(!left)break;}
    state.lines.push({id:crypto.randomUUID(),sale_id:crypto.randomUUID(),product_id:p.id,item_code:p.item_code,product_name:p.name,model_description:p.model_description,purpose:'replacement',cr_number:payload.new_cr_number,quantity:payload.quantity,unit_price_baisa:0,revenue_baisa:0,cost_baisa:cost,profit_baisa:-cost,created_at:now(),warranty:{original_cr:payload.original_cr_number,new_cr:payload.new_cr_number,external:true}});snapshot();return {saved:true};
  }
  if(action==='status')return {ready:true,schema_version:2};
  if(action==='assistant_status')return {provider:preferences.ai_provider||'local',configured:true,enabled:preferences.ai_enabled,macos_controls:macosControls,retry_available:!preferences.ai_enabled&&['failed','timed_out'].includes(preferences.ai_pause_reason),startup_timeout_seconds:1200,running:preferences.ai_enabled,ready:state.ready&&preferences.ai_enabled,state:preferences.ai_enabled?(state.ready?'ready':'starting'):(preferences.ai_pause_reason==='manual'?'disabled':preferences.ai_pause_reason),message:preferences.ai_enabled?'Starting local AI':'AI is off. Inventory remains available.',voice_configured:true,voice_ready:state.voiceActive,voice:{configured:true,ready:state.voiceActive,active:state.voiceActive,message:'Voice ready'}};
  if(action==='data_safety_status'||action==='backup_now'||action==='backup_choose_folder'){if(action==='backup_now')backupState.latest_backup='/Users/customer/Inventory Manager Backups/latest.db';if(action==='backup_choose_folder')backupState.additional_directory='/Volumes/USB';return {enabled:true,version:'2.0.8',directory:'/Users/customer/Inventory Manager Backups',...backupState,backup_count:0,warning:(state as any).backupWarning||'',recovery_pending:(state as any).recoveryPending||false,database_was_missing:false};}
  if(action==='backup_open_folder')return {opened:true};
  if(action==='assistant_provider_get')return {provider:preferences.ai_provider||'local',key_saved:!!preferences.apiKeySaved};
  if(action==='assistant_provider_save'){preferences.ai_provider=payload.provider;preferences.apiKeySaved=!!payload.api_key||preferences.apiKeySaved;preferences.ai_enabled=true;state.ready=true;sessionStorage.setItem('mac-preferences',JSON.stringify(preferences));return {provider:payload.provider,macos_controls:macosControls,configured:true,ready:true,enabled:true,voice_configured:true,state:'ready',message:'Provider saved'};}
  if(action==='settings_get')return structuredClone(preferences);
  if(action==='settings_theme'){preferences.theme=payload.theme;sessionStorage.setItem('mac-preferences',JSON.stringify(preferences));return {theme:preferences.theme};}
  if(action==='assistant_set_enabled'){preferences.ai_enabled=payload.enabled;preferences.ai_pause_reason=payload.enabled?'':'manual';state.ready=false;state.voiceActive=false;sessionStorage.setItem('mac-preferences',JSON.stringify(preferences));return {configured:true,enabled:preferences.ai_enabled,macos_controls:macosControls,retry_available:false,running:preferences.ai_enabled,ready:false,state:payload.enabled?'starting':'disabled',message:payload.enabled?'Starting AI':'AI is off',voice_configured:true,voice_ready:false};}
  if(action==='save_product'){
    const old=state.products.find(p=>p.id===payload.product.id);
    if(state.products.some(p=>p.item_code===payload.product.item_code&&p!==old))throw new Error('This Item Code already belongs to another product.');
    const product={...payload.product,id:old?.id??crypto.randomUUID(),quantity:old?.quantity??0,inventory_value_baisa:old?.inventory_value_baisa??0,unknown_cost_units:0,stock_status:'out',created_at:old?.created_at??now(),updated_at:now()} as Product;
    if(old)Object.assign(old,product);else state.products.push(product);return product;
  }
  if(action==='stock_entry'){
    let product=state.products.find(p=>p.item_code===payload.item_code);
    if(!product){product={id:crypto.randomUUID(),item_code:payload.item_code,name:payload.name,model_description:payload.model_description,quantity:0,inventory_value_baisa:0,unknown_cost_units:0,stock_status:'out',created_at:now(),updated_at:now()};state.products.push(product);}
    const entry={id:crypto.randomUUID(),product_id:product.id,item_code:product.item_code,product_name:product.name,quantity:payload.quantity,remaining_quantity:payload.quantity,unit_cost_baisa:payload.unit_cost_baisa,created_at:now()};state.entries.push(entry);snapshot();return entry;
  }
  if(action==='stock_out'){
    const saleId=crypto.randomUUID(),saleLines:SaleLine[]=[];
    for(const line of payload.lines){const p=state.products.find(p=>p.item_code===line.item_code);if(!p||p.quantity<line.quantity)throw new Error('Insufficient stock.');let remaining=line.quantity,cost=0;for(const e of state.entries.filter(e=>e.product_id===p.id)){const take=Math.min(remaining,e.remaining_quantity);e.remaining_quantity-=take;remaining-=take;cost+=take*(e.unit_cost_baisa??0);if(!remaining)break;}const revenue=line.quantity*line.unit_price_baisa;saleLines.push({...line,id:crypto.randomUUID(),sale_id:saleId,product_id:p.id,product_name:p.name,model_description:p.model_description,cr_number:payload.cr_number,cost_baisa:cost,revenue_baisa:revenue,profit_baisa:revenue-cost,created_at:now()});}
    for(let i=0;i<saleLines.length;i++){const l=saleLines[i],source=payload.lines[i];if(l.purpose==='test'){l.cr_number=source.test_cr_number;l.test_status='under_test';}else if(['personal','damage'].includes(l.purpose??'')){l.cr_number=null;}}
    const sale={id:saleId,cr_number:payload.cr_number,created_at:now(),total_quantity:sum(saleLines,'quantity'),revenue_baisa:sum(saleLines,'revenue_baisa'),cost_baisa:sum(saleLines,'cost_baisa'),profit_baisa:sum(saleLines,'profit_baisa')};state.sales.unshift(sale);state.lines.unshift(...saleLines);snapshot();return sale;
  }
  if(action==='damaged_return'){
    if(payload.password!=='1234')throw new Error('Incorrect edit password. No records were changed.');
    const l=state.lines.find(l=>l.id===payload.line_id)!;
    const old=payload.return_id?l.returns?.find(r=>r.id===payload.return_id):undefined;
    if(old&&old.resolution!=='pending')throw new Error('Return already resolved.');
    if(!old&&payload.quantity>l.quantity-(l.returned_quantity??0))throw new Error('Returned quantity exceeds available units.');
    const r={id:old?.id??crypto.randomUUID(),line_id:l.id,quantity:payload.quantity,resolution:payload.resolution,refund_baisa:payload.refund_baisa,extra_baisa:payload.extra_baisa,replacement_line_id:null,note:payload.note,created_at:old?.created_at??now(),resolved_at:payload.resolution==='pending'?null:now()};
    if(old)Object.assign(old,r);else{l.returns??=[];l.returns.push(r);l.returned_quantity=(l.returned_quantity??0)+payload.quantity;}
    snapshot();return {saved:true,id:r.id,pre_edit_backup:'C:/TestOnly/before-return.db'};
  }
  if(action==='delete_record'){
    if(payload.password!=='1234')throw new Error('Incorrect edit password. No records were changed.');
    if(payload.confirmed!==true)throw new Error('Confirm deletion.');
    if(payload.kind==='product'){
      if(state.entries.some(e=>e.product_id===payload.id)||state.lines.some(l=>l.product_id===payload.id))throw new Error('This product has stock or sales history.');
      state.products=state.products.filter(p=>p.id!==payload.id);
    }else if(payload.kind==='entry'){
      const e=state.entries.find(e=>e.id===payload.id);if(e.remaining_quantity!==e.quantity)throw new Error('Insufficient stock.');state.entries=state.entries.filter(e=>e.id!==payload.id);
    }else{
      const l=state.lines.find(l=>l.id===payload.id);const batch=state.entries.find(e=>e.product_id===l.product_id);batch.remaining_quantity+=l.quantity;state.lines=state.lines.filter(v=>v.id!==l.id);state.sales=state.sales.filter(s=>state.lines.some(l=>l.sale_id===s.id));
    }
    snapshot();return {deleted:true,pre_delete_backup:'C:/TestOnly/before-delete.db'};
  }
  if(action==='edit_record'){
    if(payload.password!=='1234')throw new Error('Incorrect edit password. No records were changed.');
    const c=payload.changes;
    if(payload.kind==='product'){
      const p=state.products.find(p=>p.id===payload.id);if(!p)throw new Error('Product not found.');
      if(state.products.some(other=>other.id!==p.id&&other.item_code===c.item_code))throw new Error('This Item Code already belongs to another product.');
      Object.assign(p,{item_code:c.item_code,name:c.name,model_description:c.model_description,data_issues:[]});
    }else if(payload.kind==='entry'){
      const e=state.entries.find(e=>e.id===payload.id);if(!e)throw new Error('Entry not found.');
      const used=e.quantity-e.remaining_quantity;if(c.quantity<used)throw new Error('Insufficient stock.');
      Object.assign(e,{quantity:c.quantity,remaining_quantity:c.quantity-used,unit_cost_baisa:c.unit_cost_baisa,created_at:c.created_at,data_issues:[]});
    }else{
      const l=state.lines.find(l=>l.id===payload.id);if(!l)throw new Error('Sale not found.');
      const p=state.products.find(p=>p.item_code===c.item_code);if(!p)throw new Error('Product not found.');
      const batch=state.entries.find(e=>e.product_id===p.id);if(!batch||batch.remaining_quantity+l.quantity<c.quantity)throw new Error('Insufficient stock.');
      batch.remaining_quantity+=l.quantity-c.quantity;
      Object.assign(l,{quantity:c.quantity,unit_price_baisa:c.unit_price_baisa,revenue_baisa:c.quantity*c.unit_price_baisa,cost_baisa:c.quantity*(batch.unit_cost_baisa??0),profit_baisa:c.quantity*(c.unit_price_baisa-(batch.unit_cost_baisa??0)),cr_number:c.cr_number,created_at:c.created_at,data_issues:[]});
    }
    snapshot();return {saved:true,pre_edit_backup:'C:/TestOnly/before-edit.db'};
  }
  if(action==='save_pdf'){state.savedPdfs.push(payload.bytes);return {path:'C:/TestOnly/report.pdf'};}
  if(action==='save_excel'){state.savedExcels.push(payload.bytes);return {path:'C:/TestOnly/report.xlsx'};}
  if(action==='assistant_new_conversation')return {ok:true};
  if(action==='assistant_ask'){if(payload.question==='Hi')return {text:'Long greeting details',brief_text:'Hi! How can I help with your inventory?',intent:'greeting'};if(payload.question==='Bye')return {text:'Bye! Talk to you soon.',intent:'farewell'};return {text:`Fixture reply to: ${payload.question}`};}
  if(action==='voice_start'){state.voiceActive=true;return {configured:true,ready:true,active:true,message:'Voice ready'};}
  if(action==='voice_status')return {configured:true,ready:state.voiceActive,active:state.voiceActive,message:'Voice ready'};
  if(action==='voice_listen'){const text=state.voiceQueue.shift();if(text){await new Promise(r=>setTimeout(r,100));return {text,language:'en'};}return new Promise(resolve=>{cancelListen=resolve;});}
  if(action==='voice_speak'){await new Promise(r=>setTimeout(r,100));if(state.interruptNext){const transcript=state.interruptNext;state.interruptNext=null;return {spoken:false,interrupted:true,transcript};}return {spoken:true};}
  if(action==='voice_stop'){state.voiceActive=false;cancelListen({no_speech:true,text:''});return {ok:true};}
  if(action==='backup')return {path:'C:/TestOnly/backup.db'};
  if(action==='restore'){
    if(state.restoreOutcome==='success'){
      state.products=[{id:'500',item_code:'900001',name:'Restored screen',model_description:'Imported backup',created_at:new Date().toISOString(),data_issues:['Item Code was not supplied in the import; an automatic code was assigned.'],quantity:0,inventory_value_baisa:0,stock_status:'out'} as Product];
      state.entries=[];state.sales=[];state.lines=[];
      return {restored:true,pre_restore_backup:'C:/TestOnly/before-restore.db'};
    }
    return {cancelled:true};
  }
  throw new Error(`Unimplemented fixture action ${action}`);
});
await import('../src/main');
