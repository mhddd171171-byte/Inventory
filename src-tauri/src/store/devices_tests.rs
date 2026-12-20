use super::*;
fn setup()->(tempfile::TempDir,Store){let d=tempfile::tempdir().unwrap();let mut s=Store::open(&d.path().join("inventory.db")).unwrap();s.execute("stock_entry",json!({"item_code":"1","name":"Screen","model_description":"Samsung S3","quantity":10,"unit_cost_baisa":5000})).unwrap();(d,s)}
fn donor(s:&mut Store)->String{s.execute("donor_create",json!({"device_type":"mobile","brand":"Apple","model":"iPhone 12","purchase_cost_baisa":100000,"purchase_date":"2026-11-01","serial_number":"","components":[{"kind":"screen","name":"Screen"},{"kind":"battery","name":"Battery"},{"kind":"motherboard","name":"Motherboard"}]})).unwrap()["id"].as_str().unwrap().into()}
fn dispense(s:&mut Store,id:&str,index:usize,amount:i64)->Result<Value,String>{let d=devices::snapshot(&s.conn).unwrap();let c=d.as_array().unwrap().iter().find(|d|d["id"]==id).unwrap()["components"][index]["id"].clone();s.execute("donor_dispense",json!({"device_id":id,"component_id":c,"status":"sold","cr_number":"123","recipient":"فني أحمد","selling_price_baisa":amount,"created_at":"2026-11-02T10:00:00+04:00"}))}
#[test]fn personal_receiver_and_test_reference_are_required_and_test_is_not_a_sale(){
 let(_d,mut s)=setup();for p in [json!({"purpose":"personal"}),json!({"purpose":"test","recipient":"Ali"})]{let mut line=p;line["item_code"]=json!("1");line["quantity"]=json!(1);assert!(s.execute("stock_out",json!({"lines":[line]})).is_err());}
 s.execute("stock_out",json!({"lines":[{"item_code":"1","quantity":2,"purpose":"test","recipient":"Ali","test_cr_number":"0099","unit_price_baisa":0}]})).unwrap();
 let snap=s.snapshot(&json!({})).unwrap();assert_eq!(snap["products"][0]["quantity"],8);assert_eq!(snap["sale_lines"][0]["purpose"],"test");assert_eq!(snap["sale_lines"][0]["cr_number"],"99");assert_eq!(snap["sale_lines"][0]["recipient"],"Ali");assert_eq!(snap["sale_lines"][0]["test_status"],"under_test");assert_eq!(snap["summary"]["monthly_units_sold"],0);assert_eq!(snap["monthly_sales_lines"],json!([]));
 let id=snap["sale_lines"][0]["id"].clone();assert!(s.execute("test_finish",json!({"line_id":id,"password":"bad","note":"done"})).is_err());
 s.execute("test_finish",json!({"line_id":id,"password":"1234","note":"Finished; retained by technician"})).unwrap();assert!(s.execute("test_finish",json!({"line_id":id,"password":"1234","note":"again"})).is_err());
 let after=s.snapshot(&json!({})).unwrap();assert_eq!(after["sale_lines"][0]["test_status"],"finished");assert_eq!(after["products"][0]["quantity"],8);
}
#[test]fn external_warranty_keeps_manual_old_cr_without_fabricating_old_sale(){
 let(_d,mut s)=setup();let p=json!({"external_original":true,"original_cr_number":"8800","new_cr_number":"9900","replacement_item_code":"1","quantity":1,"resolution":"replacement","refund_baisa":0,"extra_baisa":0,"note":"Pre-system repair","password":"1234"});
 s.execute("warranty",p).unwrap();let snap=s.snapshot(&json!({})).unwrap();assert_eq!(snap["products"][0]["quantity"],9);assert_eq!(snap["sale_lines"][0]["warranty"]["original_cr"],"8800");assert_eq!(snap["sale_lines"][0]["cr_number"],"9900");assert_eq!(snap["sale_lines"][0]["unit_price_baisa"],0);assert_eq!(snap["monthly_sales_lines"][0]["cost_baisa"],5000);assert_eq!(snap["summary"]["monthly_profit_baisa"],-5000);
 assert_eq!(s.conn.query_row("SELECT COUNT(*) FROM sales WHERE cr_number='8800'",[],|r|r.get::<_,i64>(0)).unwrap(),0);validate_database(&s.conn).unwrap();
}
#[test]fn donor_recovery_profit_archive_and_backup_are_exact(){
 let(d,mut s)=setup();let schema=s.online_schema().unwrap();let id=donor(&mut s);dispense(&mut s,&id,0,70000).unwrap();dispense(&mut s,&id,1,20000).unwrap();let snap=s.snapshot(&json!({})).unwrap();let device=&snap["donor_devices"][0];assert_eq!(device["summary"]["revenue_baisa"],90000);assert_eq!(device["summary"]["unrecovered_cost_baisa"],10000);assert_eq!(device["summary"]["profit_loss_baisa"],-10000);assert_eq!(device["status"],"active");assert!(dispense(&mut s,&id,0,70000).is_err());
 dispense(&mut s,&id,2,30000).unwrap();let snap=s.snapshot(&json!({})).unwrap();assert_eq!(snap["donor_devices"][0]["status"],"completed");assert_eq!(snap["donor_devices"][0]["summary"]["profit_loss_baisa"],20000);assert_eq!(snap["donor_devices"][0]["summary"]["unrecovered_cost_baisa"],0);assert_eq!(snap["products"][0]["quantity"],10);assert_eq!(s.online_schema().unwrap(),schema);
 let backup=d.path().join("donors.db");s.backup(&backup).unwrap();let mut other=Store::open(&d.path().join("restored.db")).unwrap();other.restore(&backup).unwrap();assert_eq!(other.snapshot(&json!({})).unwrap()["donor_devices"],snap["donor_devices"]);
 let dump=s.online_dump().unwrap();let mut mirror=Store::open(&d.path().join("mirror.db")).unwrap();mirror.online_import(&dump).unwrap();assert_eq!(mirror.snapshot(&json!({})).unwrap()["donor_devices"],snap["donor_devices"]);
}
#[test]fn donor_component_cannot_be_spent_twice_across_connections(){
 let(d,mut s)=setup();let id=donor(&mut s);let component=devices::snapshot(&s.conn).unwrap()[0]["components"][0]["id"].clone();let path=d.path().join("inventory.db");let barrier=std::sync::Arc::new(std::sync::Barrier::new(2));
 let handles:Vec<_>=(0..2).map(|_|{let path=path.clone();let barrier=barrier.clone();let id=id.clone();let component=component.clone();std::thread::spawn(move||{let mut s=Store::open(&path).unwrap();barrier.wait();s.execute("donor_dispense",json!({"device_id":id,"component_id":component,"status":"used","cr_number":"4","recipient":"Technician","selling_price_baisa":0,"created_at":"2026-11-02T10:00:00+04:00"}))})}).collect();let results:Vec<_>=handles.into_iter().map(|h|h.join().unwrap()).collect();assert_eq!(results.iter().filter(|r|r.is_ok()).count(),1);
}
#[test]fn mixed_sale_and_test_roll_back_together_on_missing_recipient(){
 let(_d,mut s)=setup();s.execute("stock_entry",json!({"item_code":"2","name":"Battery","model_description":"Mobile","quantity":3,"unit_cost_baisa":2000})).unwrap();
 let payload=json!({"cr_number":"500","lines":[{"item_code":"1","quantity":1,"purpose":"sale","unit_price_baisa":10000},{"item_code":"2","quantity":1,"purpose":"test","test_cr_number":"600","unit_price_baisa":0}]});
 let before=s.snapshot(&json!({})).unwrap();assert!(s.execute("stock_out",payload.clone()).is_err());assert_eq!(s.snapshot(&json!({})).unwrap(),before);
 let mut valid=payload;valid["lines"][1]["recipient"]=json!("Technician");s.execute("stock_out",valid).unwrap();let snap=s.snapshot(&json!({})).unwrap();
 assert_eq!(snap["sale_lines"].as_array().unwrap().iter().find(|l|l["purpose"]=="test").unwrap()["cr_number"],"600");assert_eq!(snap["summary"]["monthly_units_sold"],1);assert_eq!(snap["summary"]["monthly_test_cost_baisa"],2000);assert_eq!(snap["summary"]["monthly_sales_baisa"],10000);
}
#[test]fn donor_validation_rejects_wrong_components_dates_and_unknown_identifiers(){
 let(_d,mut s)=setup();let base=json!({"device_type":"mobile","brand":"Apple","model":"iPhone","purchase_cost_baisa":100000,"purchase_date":"2026-11-01","components":[{"kind":"ssd","name":"SSD"}]});assert!(s.execute("donor_create",base.clone()).is_err());
 let mut bad=base;bad["components"][0]["kind"]=json!("screen");bad["purchase_date"]=json!("2026-02-30");assert!(s.execute("donor_create",bad).is_err());assert_eq!(s.snapshot(&json!({})).unwrap()["donor_devices"],json!([]));
 let id=donor(&mut s);let component=devices::snapshot(&s.conn).unwrap()[0]["components"][0]["id"].clone();let p=json!({"device_id":id,"component_id":component,"status":"sold","cr_number":"100","recipient":"Ali","selling_price_baisa":1000,"created_at":"2026-10-31T12:00:00+04:00"});assert!(s.execute("donor_dispense",p.clone()).is_err());let mut unknown=p;unknown["device_id"]=json!("unknown");assert!(s.execute("donor_dispense",unknown).is_err());
 assert_eq!(s.snapshot(&json!({})).unwrap()["donor_devices"][0]["summary"]["remaining_components"],3);
}
