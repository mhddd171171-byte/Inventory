//! Complete donor component catalog, serial-derived display identity and test history.
//! A new ledger kind keeps older clients from issuing components whose state they cannot understand.
use super::*;
const KIND:&str="donor_device_v2";
#[derive(Clone,Serialize,Deserialize)] #[serde(deny_unknown_fields)]
struct Event{id:String,kind:String,cr_number:Option<String>,recipient:Option<String>,amount_baisa:i64,created_at:String,note:String,test_id:Option<String>}
#[derive(Clone,Serialize,Deserialize)] #[serde(deny_unknown_fields)]
struct Part{id:String,kind:String,name:String,initial_available:bool,events:Vec<Event>}
#[derive(Clone,Serialize,Deserialize)] #[serde(deny_unknown_fields)]
struct Record{id:String,#[serde(default,skip_serializing_if="Option::is_none")] custom_type:Option<String>,device_type:String,brand:String,model:String,purchase_cost_baisa:i64,purchase_date:String,serial_number:String,created_at:String,components:Vec<Part>}
struct Replay<'a>{state:&'static str,revenue:i64,last_issue:Option<&'a Event>,pending:Option<&'a Event>}
pub(super) fn code(serial:&str)->String{let chars:Vec<char>=serial.trim().chars().collect();if chars.len()<4{return String::new();}chars[chars.len()-4..].iter().collect::<String>().to_uppercase()}
fn replay(c:&Part)->Result<Replay<'_>,String>{
 let mut r=Replay{state:if c.initial_available{"available"}else{"unavailable"},revenue:0,last_issue:None,pending:None};let mut previous=None;
 for e in &c.events{
  if Uuid::parse_str(&e.id).is_err(){return Err("Invalid donor activity identifier.".into());}
  let time=chrono::DateTime::parse_from_rfc3339(&e.created_at).map_err(|_|"Invalid donor activity date.")?;
  if !(1..=9999).contains(&chrono::Datelike::year(&time))||previous.is_some_and(|p|time<p){return Err("Donor activities must follow their actual date order.".into());}previous=Some(time);
  if e.note.chars().count()>2000{return Err("Donor note is too long.".into());}
  if ["sold","used","test"].contains(&e.kind.as_str()){
   if r.state!="available"||e.test_id.is_some(){return Err("This component is not available. Refresh its device.".into());}
   numeric_reference(&json!({"cr":e.cr_number}),"cr")?;required_text(&json!({"recipient":e.recipient}),"recipient",200)?;integer(&json!({"amount":e.amount_baisa}),"amount",0,MAX_PRICE)?;
   if e.kind=="test"{if e.amount_baisa!=0{return Err("A test cannot have a selling price.".into());}r.state="under_test";r.pending=Some(e);}else{r.state=if e.kind=="sold"{"sold"}else{"used"};r.revenue=checked_add(r.revenue,e.amount_baisa)?;}r.last_issue=Some(e);
  }else{
   if e.cr_number.is_some()||e.recipient.is_some()||e.amount_baisa!=0||e.note.trim().is_empty(){return Err("Invalid donor condition change.".into());}
   match e.kind.as_str(){
    "test_passed"|"test_failed"=>{if r.state!="under_test"||r.pending.map(|t|t.id.as_str())!=e.test_id.as_deref(){return Err("Invalid donor test resolution.".into());}r.state=if e.kind=="test_passed"{"available"}else{"damaged"};r.pending=None;},
    "unavailable"=>{if r.state!="available"||e.test_id.is_some(){return Err("An issued component cannot be marked unavailable through Edit.".into());}r.state="unavailable";},
    "available"=>{if !["unavailable","damaged"].contains(&r.state)||e.test_id.is_some(){return Err("Only an unavailable component can be restored to Available.".into());}r.state="available";},
    _=>return Err("Unknown donor component activity.".into())
   }
  }
 }Ok(r)
}
fn condition_event(kind:&str,note:&str,test:Option<String>)->Event{Event{id:Uuid::new_v4().to_string(),kind:kind.into(),cr_number:None,recipient:None,amount_baisa:0,created_at:now(),note:note.into(),test_id:test}}
fn read(conn:&Connection,id:&str)->Result<Record,String>{
 if let Some(d)=records(conn)?.into_iter().find(|d|d.id==id){return Ok(d);}
 let d=load::<Device>(conn,DEVICE)?.into_iter().find(|d|d.id==id).ok_or("Donor device not found.")?;let transactions:Vec<Dispense>=load(conn,DISPENSE)?;
 let parts=d.components.iter().map(|c|Part{id:c.id.clone(),kind:c.kind.clone(),name:c.name.clone(),initial_available:true,events:transactions.iter().find(|t|t.component_id==c.id).map(|t|vec![Event{id:c.id.clone(),kind:t.status.clone(),cr_number:Some(t.cr_number.clone()),recipient:Some(t.recipient.clone()),amount_baisa:t.selling_price_baisa,created_at:t.created_at.clone(),note:String::new(),test_id:None}]).unwrap_or_default()}).collect();
 Ok(Record{id:d.id,custom_type:None,device_type:d.device_type,brand:d.brand,model:d.model,purchase_cost_baisa:d.purchase_cost_baisa,purchase_date:d.purchase_date,serial_number:d.serial_number,created_at:d.created_at,components:parts})
}
fn save(conn:&Connection,d:&Record)->Result<(),String>{
 if let Some(old)=load::<Device>(conn,DEVICE)?.into_iter().find(|x|x.id==d.id){
  let transactions:Vec<Dispense>=load::<Dispense>(conn,DISPENSE)?.into_iter().filter(|t|t.device_id==d.id).collect();
  put(conn,"donor_device_upgrade_v1",&Uuid::new_v4().to_string(),&json!({"device":old,"transactions":transactions,"created_at":now()}))?;
  for t in transactions{conn.execute("DELETE FROM legacy_archive WHERE kind=?1 AND record_id=?2",params![DISPENSE,t.component_id]).map_err(db_error)?;}
  conn.execute("DELETE FROM legacy_archive WHERE kind=?1 AND record_id=?2",params![DEVICE,d.id]).map_err(db_error)?;
 }
 conn.execute("INSERT INTO legacy_archive(kind,record_id,record_json) VALUES(?1,?2,?3) ON CONFLICT(kind,record_id) DO UPDATE SET record_json=excluded.record_json",params![ledger(&d.device_type),d.id,serde_json::to_string(d).map_err(|_|"Invalid donor device.")?]).map_err(db_error)?;Ok(())
}
pub(super) fn exists(conn:&Connection,id:&str)->Result<bool,String>{conn.query_row("SELECT EXISTS(SELECT 1 FROM legacy_archive WHERE kind IN (?1,?3) AND record_id=?2)",params![KIND,id,EXTENDED],|r|r.get(0)).map_err(db_error)}
fn serial(conn:&Connection,value:String,old:Option<&Record>)->Result<String,String>{
 if value.is_empty()&&old.is_some_and(|d|d.serial_number.is_empty()){return Ok(value);}
 if code(&value).chars().count()!=4||!code(&value).chars().all(char::is_alphanumeric){return Err("Enter the actual serial / IMEI, including at least its last four letters or digits. A device ID is not generated.".into());}
 let normalized=value.to_uppercase();let unchanged=old.is_some_and(|d|d.serial_number.to_uppercase()==normalized);
 if !unchanged{
  let all=snapshot(conn)?;let legacy=load::<Device>(conn,DEVICE)?;
  if all.iter().any(|d|d["serial_number"].as_str().is_some_and(|s|s.to_uppercase()==normalized))||legacy.iter().any(|d|d.serial_number.to_uppercase()==normalized){return Err("This serial / IMEI already belongs to a donor device. Open that device instead.".into());}
 }Ok(value)
}
fn parts(p:&Value,device_type:&str,old:Option<&Record>,note:&str)->Result<Vec<Part>,String>{
 let input=p["components"].as_array().filter(|a|!a.is_empty()&&a.len()<=100).ok_or("Record between 1 and 100 device components.")?;let mut result=Vec::new();let mut seen=HashSet::new();
 for item in input{
  let available=item["available"].as_bool().ok_or("Confirm whether each component is available.")?;let kind=required_text(item,"kind",30)?;let name=required_text(item,"name",200)?;
  if !component_kinds(device_type).contains(&kind.as_str()){return Err("That component does not belong to this device type.".into());}
  let mut c=if let Some(id)=item["id"].as_str(){old.and_then(|d|d.components.iter().find(|c|c.id==id)).cloned().ok_or("Unknown component in device edit.")?}else{Part{id:Uuid::new_v4().to_string(),kind:kind.clone(),name:name.clone(),initial_available:available,events:Vec::new()}};
  if !seen.insert(c.id.clone()){return Err("A component may only appear once in the device.".into());}
  let current=replay(&c)?;
  if ["sold","used"].contains(&current.state){if !available||c.name!=name||c.kind!=kind{return Err("Sold or used components and their financial history are protected.".into());}}
  else if item["id"].is_string(){
   let event=if !available&&current.state=="under_test"{Some(condition_event("test_failed",note,current.pending.map(|t|t.id.clone())))}else if !available&&current.state=="available"{Some(condition_event("unavailable",note,None))}else if available&&["unavailable","damaged"].contains(&current.state){Some(condition_event("available",note,None))}else{None};
   if let Some(e)=event{c.events.push(e);}c.kind=kind;c.name=name;
  }
  result.push(c);
 }
 if old.is_some_and(|d|d.components.iter().any(|c|!seen.contains(&c.id))){return Err("Keep existing components in the device; uncheck an unavailable part instead of deleting its history.".into());}Ok(result)
}
pub(super) fn create(store:&mut Store,p:&Value)->Result<Value,String>{
 let device_type=required_text(p,"device_type",20)?;if component_kinds(&device_type).is_empty(){return Err("Choose a device type.".into());}
 let tx=store.conn.transaction_with_behavior(TransactionBehavior::Immediate).map_err(db_error)?;
 let d=Record{custom_type:custom_name(p,&device_type)?,id:Uuid::new_v4().to_string(),device_type:device_type.clone(),brand:required_text(p,"brand",100)?,model:required_text(p,"model",200)?,purchase_cost_baisa:integer(p,"purchase_cost_baisa",0,MAX_PRICE)?,purchase_date:required_text(p,"purchase_date",10)?,serial_number:serial(&tx,required_text(p,"serial_number",200)?,None)?,created_at:now(),components:parts(p,&device_type,None,"")?};
 save(&tx,&d)?;super::validate(&tx)?;tx.commit().map_err(db_error)?;Ok(json!({"id":d.id,"device_code":code(&d.serial_number),"saved":true}))
}
pub(super) fn edit(store:&mut Store,p:&Value)->Result<Value,String>{
 corrections::authorize(p)?;let id=required_text(p,"device_id",100)?;let note=required_text(p,"note",2000)?;
 let tx=store.conn.transaction_with_behavior(TransactionBehavior::Immediate).map_err(db_error)?;let before=read(&tx,&id)?;let mut d=before.clone();
 if d.device_type=="other" {d.custom_type=custom_name(p,&d.device_type)?;}
 d.brand=required_text(p,"brand",100)?;d.model=required_text(p,"model",200)?;d.purchase_cost_baisa=integer(p,"purchase_cost_baisa",0,MAX_PRICE)?;d.purchase_date=required_text(p,"purchase_date",10)?;d.serial_number=serial(&tx,optional_text(p,"serial_number",200)?,Some(&before))?;d.components=parts(p,&d.device_type,Some(&before),&note)?;
 save(&tx,&d)?;put(&tx,"donor_device_edit_v1",&Uuid::new_v4().to_string(),&json!({"device_id":d.id,"before":before,"after":d,"note":note,"created_at":now()}))?;super::validate(&tx)?;tx.commit().map_err(db_error)?;Ok(json!({"saved":true,"id":d.id}))
}
pub(super) fn dispense(store:&mut Store,p:&Value)->Result<Value,String>{
 let id=required_text(p,"device_id",100)?;let component=required_text(p,"component_id",100)?;let kind=required_text(p,"status",20)?;if !["sold","used","test"].contains(&kind.as_str()){return Err("Choose Sold, Used or Test.".into());}
 let amount=integer(p,"selling_price_baisa",0,MAX_PRICE)?;if kind=="test"&&amount!=0{return Err("A test cannot have a selling price.".into());}
 let e=Event{id:Uuid::new_v4().to_string(),kind,cr_number:Some(numeric_reference(p,"cr_number")?),recipient:Some(required_text(p,"recipient",200)?),amount_baisa:amount,created_at:corrections::date(p)?,note:String::new(),test_id:None};
 let tx=store.conn.transaction_with_behavior(TransactionBehavior::Immediate).map_err(db_error)?;let mut d=read(&tx,&id)?;let c=d.components.iter_mut().find(|c|c.id==component).ok_or("Component does not belong to this device.")?;
 if replay(c)?.state!="available"{return Err("This component is not available. Refresh its device.".into());}c.events.push(e);save(&tx,&d)?;super::validate(&tx)?;tx.commit().map_err(db_error)?;Ok(json!({"saved":true,"component_id":component}))
}
pub(super) fn finish(store:&mut Store,p:&Value)->Result<Value,String>{
 corrections::authorize(p)?;let id=required_text(p,"device_id",100)?;let component=required_text(p,"component_id",100)?;let test=required_text(p,"test_id",100)?;let resolution=required_text(p,"resolution",20)?;let note=required_text(p,"note",2000)?;
 if !["available","damaged"].contains(&resolution.as_str()){return Err("Choose Passed / available or Failed / damaged.".into());}
 let tx=store.conn.transaction_with_behavior(TransactionBehavior::Immediate).map_err(db_error)?;let mut d=read(&tx,&id)?;let c=d.components.iter_mut().find(|c|c.id==component).ok_or("Component does not belong to this device.")?;let current=replay(c)?;
 if current.state!="under_test"||current.pending.map(|t|t.id.as_str())!=Some(test.as_str()){return Err("This test is no longer open. Refresh the device.".into());}
 c.events.push(condition_event(if resolution=="available"{"test_passed"}else{"test_failed"},&note,Some(test)));save(&tx,&d)?;super::validate(&tx)?;tx.commit().map_err(db_error)?;Ok(json!({"saved":true}))
}
pub(super) fn snapshot(conn:&Connection)->Result<Vec<Value>,String>{
 let mut output=Vec::new();
 for d in records(conn)?{
  let(mut revenue,mut sold,mut used,mut available,mut testing,mut unavailable)=(0,0,0,0,0,0);let mut components=Vec::new();
  for c in &d.components{let r=replay(c)?;revenue=checked_add(revenue,r.revenue)?;match r.state{"sold"=>sold+=1,"used"=>used+=1,"available"=>available+=1,"under_test"=>testing+=1,_=>unavailable+=1};
   let transaction=r.last_issue.map(|e|json!({"device_id":d.id,"component_id":c.id,"status":e.kind,"cr_number":e.cr_number,"recipient":e.recipient,"selling_price_baisa":e.amount_baisa,"created_at":e.created_at}));
   components.push(json!({"id":c.id,"kind":c.kind,"name":c.name,"status":r.state,"transaction":transaction,"history":c.events,"pending_test_id":r.pending.map(|t|&t.id)}));
  }
  let completed=available+testing==0;let completed_at=if completed{d.components.iter().flat_map(|c|c.events.iter()).map(|e|e.created_at.as_str()).max().unwrap_or(&d.created_at)}else{""};
  output.push(json!({"id":d.id,"device_code":code(&d.serial_number),"record_version":2,"device_type":d.device_type,"custom_type":d.custom_type,"brand":d.brand,"model":d.model,"purchase_cost_baisa":d.purchase_cost_baisa,"purchase_date":d.purchase_date,"serial_number":d.serial_number,"created_at":d.created_at,"components":components,"status":if completed{"completed"}else{"active"},"completed_at":if completed{Some(completed_at)}else{None},"summary":{"revenue_baisa":revenue,"unrecovered_cost_baisa":(d.purchase_cost_baisa-revenue).max(0),"profit_loss_baisa":revenue-d.purchase_cost_baisa,"sold_components":sold,"used_components":used,"remaining_components":available+testing,"available_components":available,"under_test_components":testing,"unavailable_components":unavailable}}));
 }Ok(output)
}
pub(super) fn validate(conn:&Connection)->Result<(),String>{
 if invalid(conn,"SELECT EXISTS(SELECT 1 FROM legacy_archive WHERE kind IN ('donor_device_v2','donor_extended_v1') AND record_id IS NOT json_extract(record_json,'$.id'))")?{return Err("Invalid donor device identifier.".into());}
 let legacy=load::<Device>(conn,DEVICE)?;let mut ids:HashSet<String>=legacy.iter().map(|d|d.id.clone()).collect();let mut part_ids:HashSet<String>=legacy.iter().flat_map(|d|d.components.iter().map(|c|c.id.clone())).collect();let mut event_ids=HashSet::new();
 for d in records(conn)?{
  if !ids.insert(d.id.clone())||Uuid::parse_str(&d.id).is_err()||component_kinds(&d.device_type).is_empty()||d.components.is_empty()||d.components.len()>100{return Err("Invalid donor device catalog.".into());}day(&d.purchase_date)?;chrono::DateTime::parse_from_rfc3339(&d.created_at).map_err(|_|"Invalid donor registration date.")?;
  let value=json!(d);required_text(&value,"brand",100)?;required_text(&value,"model",200)?;optional_text(&value,"serial_number",200)?;integer(&value,"purchase_cost_baisa",0,MAX_PRICE)?;
  for c in &d.components{
   if !part_ids.insert(c.id.clone())||Uuid::parse_str(&c.id).is_err()||!component_kinds(&d.device_type).contains(&c.kind.as_str()){return Err("Invalid linked donor component.".into());}required_text(&json!(c),"name",200)?;replay(c)?;
   for e in &c.events{if !event_ids.insert(e.id.clone()){return Err("Duplicate donor activity.".into());}let time=chrono::DateTime::parse_from_rfc3339(&e.created_at).map_err(|_|"Invalid donor activity date.")?;if time.with_timezone(&chrono::FixedOffset::east_opt(4*3600).unwrap()).date_naive().to_string()<d.purchase_date{return Err("A component activity cannot precede purchase.".into());}}
  }
 }snapshot(conn)?;Ok(())
}

// Keep the strict 2.1.3 reader compatible with the original phone/laptop records.
const EXTENDED: &str = "donor_extended_v1";
fn ledger(t: &str) -> &'static str {
    if matches!(t, "mobile" | "laptop") { KIND } else { EXTENDED }
}
fn custom_name(p: &Value, t: &str) -> Result<Option<String>, String> {
    if t == "other" { Ok(Some(required_text(p, "custom_type", 100)?)) } else { Ok(None) }
}
fn records(conn: &Connection) -> Result<Vec<Record>, String> {
    let mut result = Vec::new();
    for kind in [KIND, EXTENDED] {
        for d in load::<Record>(conn, kind)? {
            if ledger(&d.device_type) != kind || custom_name(&json!({"custom_type":d.custom_type}), &d.device_type)? != d.custom_type {
                return Err("Invalid donor device type or custom name.".into());
            }
            result.push(d);
        }
    }
    Ok(result)
}
