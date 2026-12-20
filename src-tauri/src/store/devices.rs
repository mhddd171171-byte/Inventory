//! Typed extension records in the existing online/backup ledger. No schema change.
use super::*;
mod v2;
pub(super) fn edit(store:&mut Store,p:&Value)->Result<Value,String>{v2::edit(store,p)}
pub(super) fn finish_test(store:&mut Store,p:&Value)->Result<Value,String>{v2::finish(store,p)}
use serde::{Deserialize,Serialize};
const DEVICE:&str="donor_device_v1";
const DISPENSE:&str="donor_component_transaction_v1";
const ISSUE:&str="stock_issue_v1";
const FINISH:&str="stock_test_finish_v1";
const WARRANTY:&str="external_warranty_v1";
#[derive(Clone,Serialize,Deserialize)] #[serde(deny_unknown_fields)]
struct Component{id:String,kind:String,name:String}
#[derive(Clone,Serialize,Deserialize)] #[serde(deny_unknown_fields)]
struct Device{id:String,device_type:String,brand:String,model:String,purchase_cost_baisa:i64,purchase_date:String,serial_number:String,components:Vec<Component>,created_at:String}
#[derive(Clone,Serialize,Deserialize)] #[serde(deny_unknown_fields)]
struct Dispense{device_id:String,component_id:String,status:String,cr_number:String,recipient:String,selling_price_baisa:i64,created_at:String}
#[derive(Clone,Serialize,Deserialize)] #[serde(deny_unknown_fields)]
struct Issue{line_id:String,purpose:String,recipient:String,test_cr:Option<String>}
#[derive(Clone,Serialize,Deserialize)] #[serde(deny_unknown_fields)]
struct Finish{line_id:String,note:String,created_at:String}
#[derive(Clone,Serialize,Deserialize)] #[serde(deny_unknown_fields)]
struct ExternalWarranty{line_id:String,original_cr:String,new_cr:String,note:String}
pub(super) fn put(conn:&Connection,kind:&str,id:&str,value:&impl Serialize)->Result<(),String>{
 conn.execute("INSERT INTO legacy_archive(kind,record_id,record_json) VALUES(?1,?2,?3)",params![kind,id,serde_json::to_string(value).map_err(|_|"Invalid extension record.")?]).map_err(db_error)?;Ok(())
}
fn load<T:serde::de::DeserializeOwned>(conn:&Connection,kind:&str)->Result<Vec<T>,String>{
 let mut stmt=conn.prepare("SELECT record_id,record_json FROM legacy_archive WHERE kind=?1 ORDER BY rowid").map_err(db_error)?;
 let values=stmt.query_map([kind],|r|r.get::<_,String>(1)).map_err(db_error)?.collect::<rusqlite::Result<Vec<_>>>().map_err(db_error)?;
 values.iter().map(|s|serde_json::from_str(s).map_err(|_|format!("Invalid saved {kind} record. Restore a verified backup."))).collect()
}
fn day(value:&str)->Result<(),String>{
 let parsed=chrono::NaiveDate::parse_from_str(value,"%Y-%m-%d").map_err(|_|"Choose a valid purchase date.")?;
 if parsed.format("%Y-%m-%d").to_string()!=value||!(1..=9999).contains(&chrono::Datelike::year(&parsed)){return Err("Choose a valid purchase date.".into());}Ok(())
}
pub(super) fn component_kinds(device_type:&str)->&'static[&'static str]{
 match device_type {
  "mobile"|"tablet"=>&["screen","battery","motherboard","front_camera","rear_camera","charging_port","housing","speakers","other"],
  "laptop"=>&["screen","battery","motherboard","charging_port","housing","speakers","keyboard","ram","ssd","other"],
  "desktop"=>&["motherboard","cpu","ram","ssd","power_supply","cooling_fan","housing","other"],
  "all_in_one"=>&["screen","motherboard","cpu","ram","ssd","speakers","webcam","cooling_fan","housing","other"],
  "other"=>&["other"],
  _=>&[],
 }
}
pub(super) fn annotate(conn:&Connection,lines:&mut [Value])->Result<(),String>{
 let issues:Vec<Issue>=load(conn,ISSUE)?;let finishes:Vec<Finish>=load(conn,FINISH)?;let warranties:Vec<ExternalWarranty>=load(conn,WARRANTY)?;
 for l in lines {
  if let Some(i)=issues.iter().find(|i|l["id"]==i.line_id){l["purpose"]=json!(i.purpose);l["recipient"]=json!(i.recipient);if i.purpose=="test"{l["cr_number"]=json!(i.test_cr);l["test_status"]=json!(if finishes.iter().any(|f|f.line_id==i.line_id){"finished"}else{"under_test"});if let Some(f)=finishes.iter().find(|f|f.line_id==i.line_id){l["test_completion"]=json!(f);}}}
  if let Some(w)=warranties.iter().find(|w|l["id"]==w.line_id){l["purpose"]=json!("replacement");l["cr_number"]=json!(w.new_cr);l["warranty"]=json!({"original_cr":w.original_cr,"new_cr":w.new_cr,"external":true,"note":w.note});}
 }
 Ok(())
}
pub(super) fn record_issues(conn:&Connection,lines:&[Value],ids:&[Value])->Result<(),String>{
 for (l,id) in lines.iter().zip(ids){let p=l["purpose"].as_str().unwrap_or("sale");if !["personal","test"].contains(&p){continue;}
  let issue=Issue{line_id:id.as_str().ok_or("Missing issue identifier.")?.into(),purpose:p.into(),recipient:required_text(l,"recipient",200)?,test_cr:if p=="test"{Some(numeric_reference(l,"test_cr_number")?)}else{None}};
  put(conn,ISSUE,&issue.line_id,&issue)?;
 }Ok(())
}
pub(super) fn correct_issue(conn:&Connection,id:&str,changes:&Value)->Result<(),String>{
 let issues:Vec<Issue>=load(conn,ISSUE)?;
 if let Some(mut issue)=issues.into_iter().find(|i|i.line_id==id){
  if changes.get("recipient").is_some(){issue.recipient=required_text(changes,"recipient",200)?;}
  if issue.purpose=="test"&&changes.get("test_cr_number").is_some(){issue.test_cr=Some(numeric_reference(changes,"test_cr_number")?);}
  conn.execute("UPDATE legacy_archive SET record_json=?2 WHERE kind='stock_issue_v1' AND record_id=?1",params![id,serde_json::to_string(&issue).unwrap()]).map_err(db_error)?;
 }else if changes.get("recipient").is_some(){
  let personal:bool=conn.query_row("SELECT purpose='personal' FROM stock_out_details WHERE line_id=?1",[id],|r|r.get(0)).optional().map_err(db_error)?.unwrap_or(false);
  if personal{let i=Issue{line_id:id.into(),purpose:"personal".into(),recipient:required_text(changes,"recipient",200)?,test_cr:None};put(conn,ISSUE,id,&i)?;}
 }Ok(())
}
pub(super) fn protected_issue(conn:&Connection,id:&str)->Result<bool,String>{
 let w:Vec<ExternalWarranty>=load(conn,WARRANTY)?;let f:Vec<Finish>=load(conn,FINISH)?;
 Ok(w.iter().any(|w|w.line_id==id)||f.iter().any(|f|f.line_id==id))
}
pub(super) fn snapshot(conn:&Connection)->Result<Value,String>{
 let devices:Vec<Device>=load(conn,DEVICE)?;let transactions:Vec<Dispense>=load(conn,DISPENSE)?;let mut result=Vec::new();
 for d in devices {
  let mut remaining=0;let mut sold=0;let mut used=0;let mut revenue=0;let mut components=Vec::new();
  for c in &d.components {let transaction=transactions.iter().find(|t|t.component_id==c.id);if let Some(t)=transaction{revenue=checked_add(revenue,t.selling_price_baisa)?;if t.status=="sold"{sold+=1;}else{used+=1;}}else{remaining+=1;}
   components.push(json!({"id":c.id,"kind":c.kind,"name":c.name,"status":transaction.map(|t|t.status.as_str()).unwrap_or("available"),"transaction":transaction}));
  }
  let completed=remaining==0;
  let completed_at=if completed{transactions.iter().filter(|t|t.device_id==d.id).map(|t|t.created_at.as_str()).max()}else{None};
  result.push(json!({"id":d.id,"device_type":d.device_type,"brand":d.brand,"model":d.model,"purchase_cost_baisa":d.purchase_cost_baisa,"purchase_date":d.purchase_date,"serial_number":d.serial_number,"created_at":d.created_at,"components":components,"status":if completed{"completed"}else{"active"},"completed_at":completed_at,"summary":{"revenue_baisa":revenue,"unrecovered_cost_baisa":(d.purchase_cost_baisa-revenue).max(0),"profit_loss_baisa":revenue-d.purchase_cost_baisa,"sold_components":sold,"used_components":used,"remaining_components":remaining}}));
 }
 result.extend(v2::snapshot(conn)?);
 for d in &mut result{if d["device_code"].is_null(){d["device_code"]=json!(v2::code(d["serial_number"].as_str().unwrap_or("")));d["record_version"]=json!(1);}}
 let mut counts=HashMap::new();for d in &result{if let Some(code)=d["device_code"].as_str().filter(|s|!s.is_empty()){*counts.entry(code.to_string()).or_insert(0)+=1;}}
 for d in &mut result{d["device_code_shared"]=json!(counts.get(d["device_code"].as_str().unwrap_or("")).copied().unwrap_or(0)>1);}
 Ok(json!(result))
}
impl Store{
 pub(super) fn donor_create(&mut self,p:&Value)->Result<Value,String>{
  if p["format_version"]==2{return v2::create(self,p);}
  let device_type=required_text(p,"device_type",20)?;if !["mobile","laptop"].contains(&device_type.as_str()){return Err("Choose Mobile phone or Laptop.".into());}
  let purchase_date=required_text(p,"purchase_date",10)?;day(&purchase_date)?;
  let items=p["components"].as_array().filter(|a|!a.is_empty()&&a.len()<=100).ok_or("Select between 1 and 100 usable components.")?;
  let mut components=Vec::new();
  for c in items{let kind=required_text(c,"kind",30)?;if !component_kinds(&device_type).contains(&kind.as_str()){return Err("That component does not belong to this device type.".into());}let name=required_text(c,"name",200)?;components.push(Component{id:Uuid::new_v4().to_string(),kind,name});}
  let d=Device{id:Uuid::new_v4().to_string(),device_type,brand:required_text(p,"brand",100)?,model:required_text(p,"model",200)?,purchase_cost_baisa:integer(p,"purchase_cost_baisa",0,MAX_PRICE)?,purchase_date,serial_number:optional_text(p,"serial_number",200)?,components,created_at:now()};
  let tx=self.conn.transaction_with_behavior(TransactionBehavior::Immediate).map_err(db_error)?;put(&tx,DEVICE,&d.id,&d)?;validate(&tx)?;tx.commit().map_err(db_error)?;Ok(json!({"id":d.id,"saved":true}))
 }
 pub(super) fn donor_dispense(&mut self,p:&Value)->Result<Value,String>{
  if p["format_version"]==2||p["status"]=="test"||v2::exists(&self.conn,p["device_id"].as_str().unwrap_or(""))?{return v2::dispense(self,p);}
  let device_id=required_text(p,"device_id",100)?;let component_id=required_text(p,"component_id",100)?;
  let status=required_text(p,"status",20)?;if !["sold","used"].contains(&status.as_str()){return Err("Choose Sold or Used.".into());}
  let created_at=corrections::date(p)?;
  let t=Dispense{device_id:device_id.clone(),component_id:component_id.clone(),status,cr_number:numeric_reference(p,"cr_number")?,recipient:required_text(p,"recipient",200)?,selling_price_baisa:integer(p,"selling_price_baisa",0,MAX_PRICE)?,created_at};
  let tx=self.conn.transaction_with_behavior(TransactionBehavior::Immediate).map_err(db_error)?;
  let devices:Vec<Device>=load(&tx,DEVICE)?;let d=devices.iter().find(|d|d.id==device_id).ok_or("Donor device not found.")?;
  if !d.components.iter().any(|c|c.id==component_id){return Err("Component does not belong to this device.".into());}
  let ts:Vec<Dispense>=load(&tx,DISPENSE)?;if ts.iter().any(|x|x.component_id==component_id){return Err("This component is already sold or used. Refresh the device.".into());}
  put(&tx,DISPENSE,&component_id,&t)?;validate(&tx)?;tx.commit().map_err(db_error)?;Ok(json!({"saved":true,"component_id":component_id}))
 }
 pub(super) fn test_finish(&mut self,p:&Value)->Result<Value,String>{
  corrections::authorize(p)?;let id=required_text(p,"line_id",100)?;let note=required_text(p,"note",2000)?;
  let tx=self.conn.transaction_with_behavior(TransactionBehavior::Immediate).map_err(db_error)?;
  let issues:Vec<Issue>=load(&tx,ISSUE)?;if !issues.iter().any(|i|i.line_id==id&&i.purpose=="test"){return Err("Choose an item currently under test.".into());}
  let exists:bool=tx.query_row("SELECT EXISTS(SELECT 1 FROM sale_lines WHERE id=?1)",[&id],|r|r.get(0)).map_err(db_error)?;if !exists{return Err("Test issue no longer exists.".into());}
  let f=Finish{line_id:id.clone(),note,created_at:now()};put(&tx,FINISH,&id,&f)?;validate(&tx)?;tx.commit().map_err(db_error)?;Ok(json!({"saved":true,"message":"Test marked finished. The part remains issued; this does not return stock or record a sale."}))
 }
}
pub(super) fn external_warranty(conn:&Connection,id:&str,old:&str,new:&str,note:&str)->Result<(),String>{put(conn,WARRANTY,id,&ExternalWarranty{line_id:id.into(),original_cr:old.into(),new_cr:new.into(),note:note.into()})}
pub(super) fn validate(conn:&Connection)->Result<(),String>{
 if invalid(conn,"SELECT EXISTS(SELECT 1 FROM legacy_archive WHERE (kind='donor_device_v1' AND record_id IS NOT json_extract(record_json,'$.id')) OR (kind='donor_component_transaction_v1' AND record_id IS NOT json_extract(record_json,'$.component_id')) OR (kind IN ('stock_issue_v1','stock_test_finish_v1','external_warranty_v1') AND record_id IS NOT json_extract(record_json,'$.line_id')))")?{return Err("Invalid extension record identifier.".into());}
 let devices:Vec<Device>=load(conn,DEVICE)?;let ts:Vec<Dispense>=load(conn,DISPENSE)?;let issues:Vec<Issue>=load(conn,ISSUE)?;let finishes:Vec<Finish>=load(conn,FINISH)?;let ws:Vec<ExternalWarranty>=load(conn,WARRANTY)?;
 let mut ids=HashSet::new();let mut components=HashMap::new();
 for d in &devices{if !ids.insert(&d.id)||Uuid::parse_str(&d.id).is_err()||!["mobile","laptop"].contains(&d.device_type.as_str())||d.components.is_empty()||d.components.len()>100{return Err("Invalid donor device record.".into());}day(&d.purchase_date)?;chrono::DateTime::parse_from_rfc3339(&d.created_at).map_err(|_|"Invalid donor registration date.")?;let v=json!(d);required_text(&v,"brand",100)?;required_text(&v,"model",200)?;optional_text(&v,"serial_number",200)?;integer(&v,"purchase_cost_baisa",0,MAX_PRICE)?;
  for c in &d.components{if !component_kinds(&d.device_type).contains(&c.kind.as_str())||Uuid::parse_str(&c.id).is_err()||components.insert(&c.id,d).is_some(){return Err("Invalid donor component.".into());}required_text(&json!(c),"name",200)?;}
 }
 let mut consumed=HashSet::new();for t in &ts{let d=components.get(&t.component_id).ok_or("Unknown donor component transaction.")?;if d.id!=t.device_id||!consumed.insert(&t.component_id)||!["sold","used"].contains(&t.status.as_str()){return Err("A donor component cannot be used twice.".into());}let v=json!(t);numeric_reference(&v,"cr_number")?;required_text(&v,"recipient",200)?;integer(&v,"selling_price_baisa",0,MAX_PRICE)?;let stamp=chrono::DateTime::parse_from_rfc3339(&t.created_at).map_err(|_|"Invalid component transaction date.")?;if stamp.with_timezone(&chrono::FixedOffset::east_opt(4*3600).unwrap()).date_naive().to_string()<d.purchase_date{return Err("A component transaction cannot precede purchase.".into());}}
 let mut issue_ids=HashSet::new();for i in &issues{if !issue_ids.insert(&i.line_id)||!["personal","test"].contains(&i.purpose.as_str()){return Err("Invalid stock issue record.".into());}required_text(&json!(i),"recipient",200)?;if i.purpose=="test"{numeric_reference(&json!({"cr":i.test_cr}),"cr")?;}let p:Option<String>=conn.query_row("SELECT purpose FROM stock_out_details WHERE line_id=?1",[&i.line_id],|r|r.get(0)).optional().map_err(db_error)?;if p.is_some_and(|p|p!="personal"){return Err("Stock issue metadata conflicts with the original movement.".into());}}
 let mut finished=HashSet::new();for f in finishes{if !finished.insert(f.line_id.clone())||!issues.iter().any(|i|i.line_id==f.line_id&&i.purpose=="test"){return Err("Invalid test completion.".into());}required_text(&json!(f),"note",2000)?;chrono::DateTime::parse_from_rfc3339(&f.created_at).map_err(|_|"Invalid test completion date.")?;}
 for w in ws{numeric_reference(&json!({"cr":w.original_cr}),"cr")?;numeric_reference(&json!({"cr":w.new_cr}),"cr")?;if w.original_cr==w.new_cr{return Err("Old and new warranty CR must differ.".into());}required_text(&json!(w),"note",2000)?;let p:Option<String>=conn.query_row("SELECT purpose FROM stock_out_details WHERE line_id=?1",[&w.line_id],|r|r.get(0)).optional().map_err(db_error)?;if p.is_some_and(|p|p!="damage"){return Err("Invalid external warranty stock issue.".into());}}
 v2::validate(conn)?;snapshot(conn)?;Ok(())
}
