import {useState} from 'react';
import type {FormEvent} from 'react';
import type {DonorComponent,DonorDevice,DonorEvent,Snapshot} from './types';
import {call} from './api';
import {Dialog,Empty,Field,Notice,errorMessage} from './ui';
import {dateTime,money,normalize,numericReference,toBaisa} from './utils';
const originalKinds={mobile:[['screen','Screen'],['battery','Battery'],['motherboard','Motherboard'],['front_camera','Front Camera'],['rear_camera','Rear Camera'],['charging_port','Charging Port'],['housing','Housing'],['speakers','Speakers']],laptop:[['screen','Screen'],['battery','Battery'],['motherboard','Motherboard'],['charging_port','Charging Port'],['housing','Housing'],['speakers','Speakers'],['keyboard','Keyboard'],['ram','RAM'],['ssd','SSD']]} as const;
type DeviceType=DonorDevice['device_type'];
const deviceLabels:Record<DeviceType,string>={mobile:'Mobile phone',laptop:'Laptop',desktop:'Desktop',all_in_one:'All-in-One',tablet:'Tablet',other:'Other'};
const typeName=(d:DonorDevice)=>d.custom_type||deviceLabels[d.device_type];
const pcParts=[['motherboard','Motherboard'],['cpu','CPU'],['ram','RAM'],['ssd','SSD'],['cooling_fan','Cooling fan'],['housing','Housing']] as const;
export const donorKinds={
 ...originalKinds,
 desktop:[...pcParts,['power_supply','Power supply']],
 all_in_one:[['screen','Screen'],...pcParts,['speakers','Speakers'],['webcam','Webcam']],
 tablet:originalKinds.mobile,
 other:[],
} as const;

const localInput=(d:Date)=>new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);
const serialCode=(serial:string)=>Array.from(serial.trim()).slice(-4).join('').toUpperCase();
const deviceCode=(d:DonorDevice)=>d.device_code??(Array.from(d.serial_number.trim()).length>=4?serialCode(d.serial_number):'');
const unavailable=(c:DonorComponent)=>['damaged','unavailable'].includes(c.status);
const issued=(c:DonorComponent)=>['sold','used'].includes(c.status);
const labels:Record<string,string>={available:'Available',unavailable:'Unavailable',damaged:'Damaged',under_test:'Under test',sold:'Sold',used:'Used for repair',test:'Sent for test',test_passed:'Test passed / returned',test_failed:'Test failed / damaged'};
type Draft={key:string;id?:string;kind:string;name:string;available:boolean;status?:DonorComponent['status']};
function initialParts(type:DeviceType,device?:DonorDevice):Draft[]{
 const existing=(device?.components??[]).map(c=>({key:c.id,id:c.id,kind:c.kind,name:c.name,available:!unavailable(c),status:c.status}));
 return [...donorKinds[type].filter(([kind])=>!existing.some(c=>c.kind===kind)).map(([kind,name])=>({key:crypto.randomUUID(),kind,name,available:!device})),...existing];
}
function DeviceForm({snapshot,device,saved,close}:{snapshot:Snapshot;device?:DonorDevice;saved:(id:string)=>Promise<void>;close:()=>void}){
 const [customType,setCustomType]=useState(device?.custom_type??'');
 const [type,setType]=useState<DeviceType>(device?.device_type??'mobile'),[brand,setBrand]=useState(device?.brand??''),[model,setModel]=useState(device?.model??''),[cost,setCost]=useState(device?(device.purchase_cost_baisa/1000).toFixed(3):''),[date,setDate]=useState(device?.purchase_date??new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Muscat'}).format(new Date())),[serial,setSerial]=useState(device?.serial_number??''),[parts,setParts]=useState<Draft[]>(()=>initialParts(device?.device_type??'mobile',device)),[note,setNote]=useState(''),[password,setPassword]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const code=Array.from(serial.trim()).length>=4?serialCode(serial):'',shared=code&&(snapshot.donor_devices??[]).some(d=>d.id!==device?.id&&deviceCode(d)===code);
 const setPart=(key:string,change:Partial<Draft>)=>setParts(rows=>rows.map(c=>c.key===key?{...c,...change}:c));
 async function submit(e:FormEvent){e.preventDefault();setBusy(true);setError('');try{
  const components=parts.map(c=>({...(c.id?{id:c.id}:{}),kind:c.kind,name:c.name.trim(),available:c.available}));
  if(type==='other'&&!customType.trim())throw new Error('Enter the device type.');
  if(!components.length)throw new Error('Add at least one component.');
  if(components.some(c=>!c.name))throw new Error('Name each additional component or remove its empty row.');
  const result=await call<{id:string}>(device?'donor_edit':'donor_create',{_online_state:snapshot.online_state,format_version:2,device_id:device?.id,device_type:type,custom_type:type==='other'?customType.trim():undefined,brand:brand.trim(),model:model.trim(),purchase_cost_baisa:toBaisa(cost),purchase_date:date,serial_number:serial.trim(),components,...(device?{note:note.trim(),password}:{})});setPassword('');await saved(result.id);close();
 }catch(e){setError(errorMessage(e));}finally{setBusy(false);}}
 const standard=parts.filter(c=>c.kind!=='other'),extra=parts.filter(c=>c.kind==='other');
 return <Dialog title={device?'Edit donor device':'Add donor device'} close={()=>{if(!busy)close();}}><form className="donor-device-form" onSubmit={submit}><div className="dialog-body settings-stack donor-form-scroll">
  <Notice text={error}/><div className="form-grid">
   <Field label="Device type *"><select aria-label="Device type *" disabled={busy||!!device} value={type} onChange={e=>{const t=e.target.value as typeof type;setType(t);setParts([...initialParts(t),...extra]);}}>{Object.entries(deviceLabels).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></Field>
   {type==='other'&&<Field label="Custom device type *"><input required dir="auto" maxLength={100} disabled={busy} value={customType} onChange={e=>setCustomType(e.target.value)} placeholder="e.g. Printer or game console"/></Field>}
   <Field label="Brand *"><input required maxLength={100} disabled={busy} value={brand} onChange={e=>setBrand(e.target.value)}/></Field>
   <Field label="Model *"><input required maxLength={200} disabled={busy} value={model} onChange={e=>setModel(e.target.value)}/></Field>
   <Field label="Total purchase cost (OMR) *"><input required inputMode="decimal" disabled={busy} value={cost} onChange={e=>setCost(e.target.value)}/></Field>
   <Field label="Purchase date *"><input required type="date" disabled={busy} value={date} onChange={e=>setDate(e.target.value)}/></Field>
   <Field label="Serial / IMEI *"><input required={!device||!!device.serial_number} maxLength={200} disabled={busy} value={serial} onChange={e=>setSerial(e.target.value)} placeholder="Actual serial / IMEI, including its last four characters"/></Field>
   <Field label="Device ID — last 4 serial / IMEI characters"><input readOnly value={code} placeholder="Enter the actual serial / IMEI above"/></Field>
  </div>
  <p className="help-note">Device ID comes from the serial / IMEI, never from a generated number. CR is a separate reference recorded for each component transaction.</p>
  {shared&&<Notice kind="warning" text={`Another device also ends in ${code}. The full serial / IMEI stays visible so the two devices can be distinguished.`}/>}
  {device&&!code&&<Notice kind="warning" text="This older record has no serial-derived Device ID. Enter the actual serial when known; no serial or ID is invented."/>}
  {type!=='other'&&<section><h3>Device components</h3><p>All standard parts start checked. Keep a part checked when it is present and usable; uncheck a broken or missing part. Unchecked parts stay listed and cannot be sold or used.</p>
   <div className="donor-components-options">{standard.map(c=><label key={c.key} className={!c.available?'component-unavailable':''}><input type="checkbox" disabled={busy||['sold','used'].includes(c.status??'')} checked={c.available} onChange={e=>setPart(c.key,{available:e.target.checked})}/><span>{c.name}{c.status&&c.status!=='available'&&<small>{labels[c.status]}</small>}</span></label>)}</div>
   {device&&<p className="help-note">Sold / used parts are protected. Unchecking a part currently under test records a failed test and marks it damaged. Parts not recorded in an older device start unchecked; confirm them only if physically present.</p>}
  </section>}
  <section className="donor-additional-components"><div className="panel-title flush"><div><h3>{type==='other'?'Device components':'Additional components'}</h3><p>{type==='other'?'Add each component present in this device.':'Add a real part that is not in the standard list.'}</p></div><button type="button" className="btn small" disabled={busy||parts.length>=100} onClick={()=>setParts(rows=>[...rows,{key:crypto.randomUUID(),kind:'other',name:'',available:true}])}>+ Add component</button></div>
   {extra.map((c,index)=><div className="donor-extra-row" key={c.key}><label className="ai-toggle"><input type="checkbox" aria-label={`Additional component ${index+1} available`} checked={c.available} disabled={busy||['sold','used'].includes(c.status??'')} onChange={e=>setPart(c.key,{available:e.target.checked})}/>Available</label><Field label={`Additional component name ${index+1} *`}><input required maxLength={200} value={c.name} disabled={busy||['sold','used'].includes(c.status??'')} onChange={e=>setPart(c.key,{name:e.target.value})} placeholder="e.g. Camera module, touchpad, RAM stick 2"/></Field>{!c.id&&<button type="button" className="btn small" disabled={busy} aria-label={`Remove additional component ${index+1}`} onClick={()=>setParts(rows=>rows.filter(p=>p.key!==c.key))}>Remove</button>}</div>)}
  </section>
  {device&&<><Field label="Reason for device / component changes *"><textarea required maxLength={2000} disabled={busy} value={note} onChange={e=>setNote(e.target.value)}/></Field><Field label="Edit password *"><input required type="password" autoComplete="off" disabled={busy} value={password} onChange={e=>setPassword(e.target.value)}/></Field></>}
  <p className="help-note">The device keeps its purchase cost and every component's history, including after sale or archive. Individual part purchase costs are not estimated.</p>
  </div><div className="dialog-actions donor-form-actions"><button type="button" className="btn" disabled={busy} onClick={close}>Cancel</button><button className="btn primary" disabled={busy}>{busy?'Saving…':device?'Save device changes':'Save donor device'}</button></div>
 </form></Dialog>;
}
function IssueForm({device,component,snapshot,saved,close}:{device:DonorDevice;component:DonorComponent;snapshot:Snapshot;saved:()=>Promise<void>;close:()=>void}){
 const [status,setStatus]=useState('sold'),[cr,setCR]=useState(''),[price,setPrice]=useState(''),[recipient,setRecipient]=useState(''),[date,setDate]=useState(localInput(new Date())),[busy,setBusy]=useState(false),[error,setError]=useState('');
 async function submit(e:FormEvent){e.preventDefault();setBusy(true);setError('');try{await call('donor_dispense',{_online_state:snapshot.online_state,format_version:2,device_id:device.id,component_id:component.id,status,cr_number:numericReference(cr),recipient:recipient.trim(),selling_price_baisa:status==='test'?0:toBaisa(price),created_at:new Date(date).toISOString()});await saved();close();}catch(e){setError(errorMessage(e));}finally{setBusy(false);}}
 return <Dialog title={`Issue donor component: ${component.name}`} close={()=>{if(!busy)close();}}><form className="dialog-body settings-stack" onSubmit={submit}>
  <Notice text={error}/><p><strong>Device ID {deviceCode(device)||'not recorded'}</strong> · {device.brand} {device.model} · {component.name}</p>
  <Field label="Component outcome *"><select aria-label="Component outcome *" disabled={busy} value={status} onChange={e=>setStatus(e.target.value)}><option value="sold">Sold</option><option value="used">Used for repair</option><option value="test">Test</option></select></Field>
  <Field label="Associated CR number *"><input required inputMode="numeric" maxLength={30} disabled={busy} value={cr} onChange={e=>setCR(e.target.value)}/></Field>
  <Field label="Selling price / amount collected (OMR) *"><input required={status!=='test'} inputMode="decimal" disabled={busy||status==='test'} value={status==='test'?'0.000':price} onChange={e=>setPrice(e.target.value)}/></Field>
  <p className="help-note">{status==='test'?'Test holds this component for the named recipient and CR. It is not a sale and cannot be issued again while under test.':'Enter the actual amount collected, or 0.000 when used without payment. Each component keeps its own CR.'}</p>
  <Field label="Technician / recipient name *"><input required maxLength={200} disabled={busy} value={recipient} onChange={e=>setRecipient(e.target.value)}/></Field>
  <Field label="Transaction date and time *"><input required type="datetime-local" disabled={busy} value={date} onChange={e=>setDate(e.target.value)}/></Field>
  <div className="dialog-actions"><button type="button" className="btn" disabled={busy} onClick={close}>Cancel</button><button className="btn primary" disabled={busy}>{busy?'Saving…':'Confirm component issue'}</button></div>
 </form></Dialog>;
}
function TestResultForm({device,component,snapshot,saved,close}:{device:DonorDevice;component:DonorComponent;snapshot:Snapshot;saved:()=>Promise<void>;close:()=>void}){
 const [resolution,setResolution]=useState(''),[note,setNote]=useState(''),[password,setPassword]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 async function submit(e:FormEvent){e.preventDefault();setBusy(true);setError('');try{await call('donor_test_finish',{_online_state:snapshot.online_state,device_id:device.id,component_id:component.id,test_id:component.pending_test_id,resolution,note:note.trim(),password});setPassword('');await saved();close();}catch(e){setError(errorMessage(e));}finally{setBusy(false);}}
 return <Dialog title={`Record test result: ${component.name}`} close={()=>{if(!busy)close();}}><form className="dialog-body settings-stack" onSubmit={submit}><Notice text={error}/><p>Device ID {deviceCode(device)||'not recorded'} · CR {component.transaction?.cr_number} · {component.transaction?.recipient}</p>
  <Field label="Test result *"><select aria-label="Test result *" required value={resolution} disabled={busy} onChange={e=>setResolution(e.target.value)}><option value="" disabled>Choose the actual result</option><option value="available">Passed — returned and available</option><option value="damaged">Failed — damaged / unavailable</option></select></Field>
  <p className="help-note">Confirm Available only after the usable part is returned to the device's stock. A failed part stays blocked. Both outcomes keep the original test, CR and recipient; neither records a sale.</p>
  <Field label="Test result note *"><textarea required maxLength={2000} disabled={busy} value={note} onChange={e=>setNote(e.target.value)}/></Field><Field label="Edit password *"><input required type="password" autoComplete="off" disabled={busy} value={password} onChange={e=>setPassword(e.target.value)}/></Field>
  <div className="dialog-actions"><button type="button" className="btn" disabled={busy} onClick={close}>Cancel</button><button className="btn primary" disabled={busy}>{busy?'Saving…':'Save test result'}</button></div>
 </form></Dialog>;
}
function activities(device:DonorDevice){return device.components.flatMap(c=>{const history:DonorEvent[]=c.history??(c.transaction?[{id:c.id,kind:c.transaction.status,cr_number:c.transaction.cr_number,recipient:c.transaction.recipient,amount_baisa:c.transaction.selling_price_baisa,created_at:c.transaction.created_at,note:'',test_id:null}]:[]);return history.map(e=>({part:c.name,event:e,origin:e.test_id?history.find(t=>t.id===e.test_id):e}));}).sort((a,b)=>b.event.created_at.localeCompare(a.event.created_at));}
export default function DonorDevices({snapshot,saved}:{snapshot:Snapshot;saved:()=>Promise<void>}){
 const [archive,setArchive]=useState(false),[query,setQuery]=useState(''),[selected,setSelected]=useState<string|null>(null),[form,setForm]=useState<'add'|'edit'|null>(null),[issue,setIssue]=useState<DonorComponent|null>(null),[test,setTest]=useState<DonorComponent|null>(null),[filter,setFilter]=useState('all');
 const devices=snapshot.donor_devices??[],device=devices.find(d=>d.id===selected),terms=normalize(query).split(/\s+/).filter(Boolean);
 const shown=devices.filter(d=>(d.status==='completed')===archive&&terms.every(t=>normalize([deviceCode(d),d.brand,d.model,d.serial_number,d.device_type,typeName(d),typeName(d).replaceAll('-',' ')].join(' ')).includes(t)));
 const parts=device?.components.filter(c=>filter==='all'||filter==='unavailable'?filter==='all'||unavailable(c):c.status===filter)??[];
 return <div className="settings-stack">
  {form&&(form==='add'||device)&&<DeviceForm snapshot={snapshot} device={form==='edit'?device:undefined} saved={async id=>{await saved();setSelected(id);}} close={()=>setForm(null)}/>}
  {device&&issue&&<IssueForm device={device} component={issue} snapshot={snapshot} saved={saved} close={()=>setIssue(null)}/>}
  {device&&test&&<TestResultForm device={device} component={test} snapshot={snapshot} saved={saved} close={()=>setTest(null)}/>}
  {device?<>
   <section className="panel padded"><div className="panel-title flush"><div><button className="text-link" onClick={()=>{setSelected(null);setFilter('all');}}>← Back to donor devices</button><h2>{device.brand} {device.model}</h2><p><strong className="device-code">Device ID {deviceCode(device)||'not recorded'}</strong> · Serial / IMEI: {device.serial_number||'Not recorded'}</p><p>{typeName(device)} · Purchased {device.purchase_date}</p><span className="tag donor-status">{device.status==='completed'?'Completed · Archived':'Active donor device'}</span></div><button className="btn" onClick={()=>setForm('edit')}>Edit device / components</button></div>
    {device.device_code_shared&&<Notice kind="warning" text="Another device has the same last four serial characters. Use the full serial / IMEI shown above to identify this device."/>}
    <div className="stat-grid donor-financials">{[['Original purchase cost',money(device.purchase_cost_baisa)],['Total component revenue',money(device.summary.revenue_baisa)],['Remaining unrecovered cost',money(device.summary.unrecovered_cost_baisa)],['Profit / loss to date',money(device.summary.profit_loss_baisa)],['Sold / used components',`${device.summary.sold_components} sold · ${device.summary.used_components} used`],['Remaining usable / under test',String(device.summary.remaining_components)]].map(([label,value])=><div className="stat-card" key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>
    <p className="help-note">All parts and their CR transactions remain linked to this device after sale and archive. Profit / loss is the total actual component revenue minus the one purchase cost. Tests and unavailable parts add no sale revenue; unsold part values are not estimated.</p>
   </section>
   <section className="panel"><div className="panel-title"><div><h2>Device components · {device.components.length}</h2><p>Device ID {deviceCode(device)||'not recorded'} · CR is recorded separately for each issued part.</p></div></div><div className="button-row donor-part-filters">{[['all','All parts'],['available','Available'],['under_test','Under test'],['unavailable','Unavailable'],['sold','Sold'],['used','Used']].map(([key,title])=><button key={key} className={`btn small ${filter===key?'primary':''}`} onClick={()=>setFilter(key)}>{title} · {device.components.filter(c=>key==='all'||key==='unavailable'?key==='all'||unavailable(c):c.status===key).length}</button>)}</div>
    <div className="table-scroll"><table><thead><tr><th>COMPONENT</th><th>STATUS</th><th>LAST CR</th><th>LAST RECEIVED BY</th><th>LAST ISSUE AMOUNT</th><th>LAST ISSUE DATE</th><th>ACTION</th></tr></thead><tbody>{parts.map(c=><tr key={c.id}><td>{c.name}</td><td><span className={`tag donor-status status-${c.status}`}>{labels[c.status]}</span></td><td>{c.transaction?.cr_number??'—'}</td><td dir="auto">{c.transaction?.recipient??'—'}</td><td>{c.transaction?(c.transaction.status==='test'?'Test — no sale':money(c.transaction.selling_price_baisa)):'—'}</td><td>{c.transaction?dateTime(c.transaction.created_at):'—'}</td><td>{c.status==='available'?<button className="btn small" aria-label={`Issue component ${c.name}`} onClick={()=>setIssue(c)}>Sell / use / test</button>:c.status==='under_test'?<button className="btn small" aria-label={`Record test result ${c.name}`} onClick={()=>setTest(c)}>Test result</button>:<span className="muted">{unavailable(c)?'Blocked':'Already issued'}</span>}</td></tr>)}</tbody><tfoot><tr><td colSpan={4}>Total actual component revenue — entire device</td><td colSpan={3}><strong>{money(device.summary.revenue_baisa)}</strong></td></tr></tfoot></table></div>
   </section>
   <section className="panel"><div className="panel-title"><h2>Complete device history</h2></div><div className="table-scroll"><table><thead><tr><th>DATE / TIME</th><th>COMPONENT</th><th>ACTIVITY</th><th>CR</th><th>RECEIVED BY</th><th>REVENUE</th><th>NOTE</th></tr></thead><tbody>{activities(device).map(({part,event,origin})=><tr key={event.id}><td>{dateTime(event.created_at)}</td><td>{part}</td><td>{labels[event.kind]}</td><td>{origin?.cr_number??'—'}</td><td dir="auto">{origin?.recipient??'—'}</td><td>{['sold','used'].includes(event.kind)?money(event.amount_baisa):'—'}</td><td dir="auto">{event.note||'—'}</td></tr>)}</tbody></table></div>{device.status==='completed'&&<div className="padded"><Notice text="No usable or open-test components remain. The device is archived automatically; its purchase cost, components, CR history and final profit / loss stay available." kind="success"/></div>}</section>
  </>:<>
   <section className="panel padded"><div className="panel-title flush"><div><h2>Donor devices</h2><p>Find each source device by its serial-derived ID and follow all of its parts and revenue.</p></div><button className="btn primary" onClick={()=>setForm('add')}>Add donor device</button></div><div className="button-row"><button className={`btn ${!archive?'primary':''}`} onClick={()=>setArchive(false)}>Active devices · {devices.filter(d=>d.status==='active').length}</button><button className={`btn ${archive?'primary':''}`} onClick={()=>setArchive(true)}>Archive · {devices.filter(d=>d.status==='completed').length}</button></div><Field label="Find donor device"><input type="search" dir="auto" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Device ID, type, brand, model or full serial / IMEI"/></Field></section>
   <section className="panel"><div className="table-scroll"><table><thead><tr><th>DEVICE ID</th><th>DEVICE / SERIAL</th><th>PURCHASE DATE</th><th>PURCHASE COST</th><th>COMPONENT REVENUE</th><th>PROFIT / LOSS</th><th>PARTS LEFT</th><th>ACTION</th></tr></thead><tbody>{shown.map(d=><tr key={d.id}><td className="device-code">{deviceCode(d)||'Not recorded'}{d.device_code_shared&&<small>Check full serial</small>}</td><td><strong>{d.brand} {d.model}</strong><small>{typeName(d)} · Serial / IMEI: {d.serial_number||'Not recorded'}</small></td><td>{d.purchase_date}</td><td>{money(d.purchase_cost_baisa)}</td><td>{money(d.summary.revenue_baisa)}</td><td>{money(d.summary.profit_loss_baisa)}</td><td>{d.summary.remaining_components}</td><td><button className="btn small" aria-label={`Open donor ${d.brand} ${d.model}`} onClick={()=>{setSelected(d.id);setFilter('all');}}>Open device</button></td></tr>)}</tbody></table></div>{!shown.length&&<Empty title={archive?'No completed donor devices':'No active donor devices'} text={archive?'Completed devices and their full histories remain here.':'Add a purchased device, keep usable parts checked, and uncheck broken or missing parts.'}/>}</section>
  </>}
 </div>;
}
