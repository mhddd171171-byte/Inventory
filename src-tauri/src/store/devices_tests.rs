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

fn catalog(s:&mut Store,serial:&str)->String{s.execute("donor_create",json!({"format_version":2,"device_type":"mobile","brand":"Apple","model":"iPhone 12","purchase_cost_baisa":100000,"purchase_date":"2026-01-01","serial_number":serial,"components":[{"kind":"screen","name":"Screen","available":false},{"kind":"battery","name":"Battery","available":true},{"kind":"other","name":"Extra camera","available":true}]})).unwrap()["id"].as_str().unwrap().into()}
fn device(s:&Store,id:&str)->Value{s.snapshot(&json!({})).unwrap()["donor_devices"].as_array().unwrap().iter().find(|d|d["id"]==id).unwrap().clone()}
fn issue_v2(s:&mut Store,id:&str,index:usize,status:&str,cr:&str,amount:i64)->Result<Value,String>{let d=device(s,id);s.execute("donor_dispense",json!({"format_version":2,"device_id":id,"component_id":d["components"][index]["id"],"status":status,"cr_number":cr,"recipient":"Technician Ali","selling_price_baisa":amount,"created_at":now()}))}
fn edit_device(d:&Value)->Value{let parts:Vec<Value>=d["components"].as_array().unwrap().iter().map(|c|json!({"id":c["id"],"kind":c["kind"],"name":c["name"],"available":!["damaged","unavailable"].contains(&c["status"].as_str().unwrap())})).collect();json!({"device_id":d["id"],"brand":d["brand"],"model":d["model"],"purchase_cost_baisa":d["purchase_cost_baisa"],"purchase_date":d["purchase_date"],"serial_number":d["serial_number"],"components":parts,"password":"1234","note":"Actual physical component inspection"})}
#[test]fn catalog_identity_comes_from_serial_and_unavailable_parts_cannot_be_issued(){
 let(_d,mut s)=setup();let id=catalog(&mut s,"APPLE-1234");let d=device(&s,&id);assert_eq!(d["device_code"],"1234");assert_eq!(d["components"].as_array().unwrap().len(),3);assert_eq!(d["components"][0]["status"],"unavailable");
 assert!(issue_v2(&mut s,&id,0,"sold","900",70000).is_err());assert!(issue_v2(&mut s,&id,0,"test","901",0).is_err());
 let mut duplicate=edit_device(&d);duplicate["device_id"]=Value::Null;duplicate["format_version"]=json!(2);duplicate["device_type"]=json!("mobile");for c in duplicate["components"].as_array_mut().unwrap(){c.as_object_mut().unwrap().remove("id");}
 assert!(s.execute("donor_create",duplicate.clone()).is_err());duplicate["serial_number"]=json!("");assert!(s.execute("donor_create",duplicate).is_err());
 let other=catalog(&mut s,"OTHER-1234");let snap=s.snapshot(&json!({})).unwrap();assert!(snap["donor_devices"].as_array().unwrap().iter().all(|d|d["device_code_shared"]==true));assert_ne!(id,other);
 let c=device(&s,&other)["components"][1]["id"].clone();assert!(s.execute("donor_dispense",json!({"format_version":2,"device_id":id,"component_id":c,"status":"sold","cr_number":"900","recipient":"Ali","selling_price_baisa":1000,"created_at":now()})).is_err());
 assert_eq!(s.snapshot(&json!({})).unwrap()["products"][0]["quantity"],10);
}
#[test]fn donor_test_holds_part_then_return_and_sale_keep_separate_cr_history(){
 let(_d,mut s)=setup();let id=catalog(&mut s,"IMEI-5678");issue_v2(&mut s,&id,1,"test","101",0).unwrap();let d=device(&s,&id);assert_eq!(d["components"][1]["status"],"under_test");assert_eq!(d["summary"]["revenue_baisa"],0);assert_eq!(d["status"],"active");assert!(issue_v2(&mut s,&id,1,"sold","102",70000).is_err());
 let mut result=json!({"device_id":id,"component_id":d["components"][1]["id"],"test_id":d["components"][1]["pending_test_id"],"resolution":"available","note":"Passed; physically returned to donor stock","password":"wrong"});assert!(s.execute("donor_test_finish",result.clone()).is_err());result["password"]=json!("1234");s.execute("donor_test_finish",result.clone()).unwrap();assert!(s.execute("donor_test_finish",result).is_err());
 issue_v2(&mut s,&id,1,"sold","202",70000).unwrap();issue_v2(&mut s,&id,2,"used","303",30000).unwrap();let d=device(&s,&id);assert_eq!(d["status"],"completed");assert_eq!(d["summary"]["revenue_baisa"],100000);assert_eq!(d["summary"]["profit_loss_baisa"],0);assert_eq!(d["summary"]["unavailable_components"],1);
 let history=&d["components"][1]["history"];assert_eq!(history.as_array().unwrap().len(),3);assert_eq!(history[0]["cr_number"],"101");assert_eq!(history[1]["kind"],"test_passed");assert_eq!(history[2]["cr_number"],"202");assert_eq!(d["components"][2]["transaction"]["cr_number"],"303");assert!(issue_v2(&mut s,&id,1,"sold","404",10000).is_err());
}
#[test]fn donor_edit_can_fail_a_test_and_restore_a_repaired_part_without_erasing_history(){
 let(_d,mut s)=setup();let id=catalog(&mut s,"SERIAL-4567");issue_v2(&mut s,&id,1,"test","111",0).unwrap();let before=device(&s,&id);let mut p=edit_device(&before);p["components"][1]["available"]=json!(false);p["password"]=json!("bad");assert!(s.execute("donor_edit",p.clone()).is_err());assert_eq!(device(&s,&id),before);p["password"]=json!("1234");s.execute("donor_edit",p).unwrap();let failed=device(&s,&id);assert_eq!(failed["components"][1]["status"],"damaged");assert_eq!(failed["components"][1]["history"][1]["kind"],"test_failed");assert_eq!(failed["components"][1]["transaction"]["cr_number"],"111");assert!(issue_v2(&mut s,&id,1,"sold","222",10000).is_err());
 let mut repaired=edit_device(&failed);repaired["components"][1]["available"]=json!(true);s.execute("donor_edit",repaired).unwrap();issue_v2(&mut s,&id,1,"test","333",0).unwrap();let d=device(&s,&id);assert_eq!(d["components"][1]["history"].as_array().unwrap().len(),4);assert_eq!(d["summary"]["revenue_baisa"],0);
}
#[test]fn donor_legacy_upgrade_preserves_actual_sales_and_protects_sold_parts(){
 let(_d,mut s)=setup();let id=donor(&mut s);dispense(&mut s,&id,0,70000).unwrap();let before=device(&s,&id);let mut p=edit_device(&before);p["serial_number"]=json!("ORIGINAL-9090");p["components"][1]["available"]=json!(false);s.execute("donor_edit",p).unwrap();let d=device(&s,&id);assert_eq!(d["device_code"],"9090");assert_eq!(d["record_version"],2);assert_eq!(d["summary"]["revenue_baisa"],70000);assert_eq!(d["components"][0]["transaction"],before["components"][0]["transaction"]);assert_eq!(d["components"][1]["status"],"unavailable");
 assert_eq!(s.conn.query_row("SELECT COUNT(*) FROM legacy_archive WHERE kind IN ('donor_device_v1','donor_component_transaction_v1')",[],|r|r.get::<_,i64>(0)).unwrap(),0);validate_database(&s.conn).unwrap();
 let mut bad=edit_device(&d);bad["components"][0]["available"]=json!(false);assert!(s.execute("donor_edit",bad).is_err());let mut missing=edit_device(&d);missing["components"].as_array_mut().unwrap().pop();assert!(s.execute("donor_edit",missing).is_err());assert_eq!(device(&s,&id),d);
}
#[test]fn donor_all_unavailable_is_archived_and_component_catalog_survives_backups(){
 let(dir,mut s)=setup();let schema=s.online_schema().unwrap();let id=catalog(&mut s,"ALLBAD-0001");let mut p=edit_device(&device(&s,&id));for c in p["components"].as_array_mut().unwrap(){c["available"]=json!(false);}s.execute("donor_edit",p).unwrap();let d=device(&s,&id);assert_eq!(d["status"],"completed");assert_eq!(d["summary"]["profit_loss_baisa"],-100000);assert_eq!(d["components"].as_array().unwrap().len(),3);assert_eq!(s.online_schema().unwrap(),schema);
 let backup=dir.path().join("v2-donors.db");s.backup(&backup).unwrap();let mut restored=Store::open(&dir.path().join("restore-v2.db")).unwrap();restored.restore(&backup).unwrap();assert_eq!(device(&restored,&id),d);
 let mut online=Store::open(&dir.path().join("online-v2.db")).unwrap();online.online_import(&s.online_dump().unwrap()).unwrap();assert_eq!(device(&online,&id),d);
}
#[test]fn donor_v2_concurrent_issue_only_succeeds_once(){
 let(dir,mut s)=setup();let id=catalog(&mut s,"CONCURRENT-1000");let c=device(&s,&id)["components"][1]["id"].clone();let path=dir.path().join("inventory.db");let barrier=std::sync::Arc::new(std::sync::Barrier::new(2));
 let handles:Vec<_>=(0..2).map(|_|{let path=path.clone();let barrier=barrier.clone();let id=id.clone();let c=c.clone();std::thread::spawn(move||{let mut s=Store::open(&path).unwrap();barrier.wait();s.execute("donor_dispense",json!({"format_version":2,"device_id":id,"component_id":c,"status":"test","cr_number":"777","recipient":"Technician","selling_price_baisa":0,"created_at":now()}))})}).collect();let results:Vec<_>=handles.into_iter().map(|h|h.join().unwrap()).collect();assert_eq!(results.iter().filter(|r|r.is_ok()).count(),1);
}

#[test]
fn extended_donor_types_preserve_custom_names_and_component_rules() {
    let (_dir, mut s) = setup();
    catalog(&mut s, "PHONE-0011");
    for (t, part) in [("desktop","cpu"), ("all_in_one","webcam"), ("tablet","rear_camera"), ("other","other")] {
        let mut data = json!({"format_version":2,"device_type":t,"brand":"Example","model":"X",
            "purchase_cost_baisa":1000,"purchase_date":"2026-01-01","serial_number":format!("{t}-1234"),
            "components":[{"kind":part,"name":"Part","available":true}]});
        if t == "other" {
            assert!(s.execute("donor_create",data.clone()).is_err());
            data["custom_type"]=json!("طابعة");
        }
        let id=s.execute("donor_create",data).unwrap()["id"].as_str().unwrap().to_owned();
        let d=device(&s,&id);
        assert_eq!(d["device_type"],t);
        if t=="other" {
            assert_eq!(d["custom_type"],"طابعة");
            let mut edit=edit_device(&d);
            edit["custom_type"]=json!("Laser printer");
            s.execute("donor_edit",edit).unwrap();
            assert_eq!(device(&s,&id)["custom_type"],"Laser printer");
        }
        issue_v2(&mut s,&id,0,"sold","456",1200).unwrap();
        assert_eq!(device(&s,&id)["summary"]["profit_loss_baisa"],200);
    }
    assert_eq!(devices::snapshot(&s.conn).unwrap().as_array().unwrap().len(),5);
}
