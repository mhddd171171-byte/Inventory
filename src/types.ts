export type AssistantStatus = {
  provider?: "local" | "openai";
  configured: boolean; running: boolean; ready: boolean;
  state: 'unconfigured' | 'stopped' | 'starting' | 'ready' | 'recovering' | 'failed' | 'disabled' | 'timed_out';
  enabled?: boolean; macos_controls?: boolean; retry_available?: boolean; startup_timeout_seconds?:number;
  message: string; voice_configured: boolean; voice_ready: boolean; voice_message?: string;
  voice_interrupted?: boolean;
};
export type VoiceStatus = { configured: boolean; ready: boolean; active: boolean; message: string };
export type OnlineState={revision:number;epoch:string};
export type Product = {
  _online_state?:OnlineState;
  data_issues?: string[];
  id: string; item_code: string; name: string; model_description: string; quantity: number;
  inventory_value_baisa: number | null; unknown_cost_units: number;
  stock_status: 'normal' | 'low' | 'critical' | 'out'; created_at: string; updated_at: string;
};
export type StockEntry = {
  _online_state?:OnlineState;
  data_issues?: string[];
  id: string; product_id: string; item_code: string; product_name: string;
  quantity: number; remaining_quantity: number; unit_cost_baisa: number | null; created_at: string;
};
export type Sale = {
  id: string; cr_number: string | null; created_at: string; total_quantity: number;
  revenue_baisa: number | null; cost_baisa: number | null; profit_baisa: number | null;
  legacy?: boolean; legacy_reference?: string;
};
export type DamagedReturn = {id:string;line_id:string;quantity:number;resolution:'pending'|'refund'|'replacement';refund_baisa:number;extra_baisa:number;replacement_line_id:string|null;note:string;created_at:string;resolved_at:string|null};
export type SaleLine = {
  _online_state?:OnlineState;warranty?:{original_cr:string;new_cr:string;original_line_id?:string;external?:boolean};warranties?:{original_cr:string;new_cr:string}[];warranty_cost_baisa?:number|null;adjusted_profit_baisa?:number|null;
  recipient?:string;test_status?:'under_test'|'finished';test_completion?:{note:string;created_at:string};
  purpose?: 'sale'|'personal'|'damage'|'test'|'replacement'|'return_settlement'; returned_quantity?:number;returns?:DamagedReturn[];
  data_issues?: string[];
  id: string; sale_id: string; product_id: string; item_code: string; product_name: string;
  model_description: string; cr_number: string | null; quantity: number;
  unit_price_baisa: number | null; revenue_baisa: number | null; cost_baisa: number | null;
  profit_baisa: number | null; created_at: string; legacy?: boolean; legacy_reference?: string;
};
export type MonthlyProduct = {
  product_id: string; item_code: string; product_name: string; quantity_sold: number;
  quantity_remaining: number; cost_baisa: number | null; revenue_baisa: number | null; profit_baisa: number | null;
};
export type Snapshot = {
  online_state?:OnlineState;
  donor_devices?:DonorDevice[];
  data_quality?: {products:number;stock_entries:number;sale_lines:number;generated_item_codes:number};
  month: string; products: Product[]; entries: StockEntry[]; sales: Sale[]; sale_lines: SaleLine[];
  monthly_other_lines?:SaleLine[]; monthly_sales_lines: SaleLine[]; monthly_summary: MonthlyProduct[]; low_stock: Product[];
  summary: {
    monthly_test_cost_baisa?:number|null;monthly_personal_cost_baisa?:number|null;monthly_damage_cost_baisa?:number|null;total_products: number; total_units: number; inventory_value_baisa: number | null;
    known_inventory_value_baisa: number; unknown_cost_units: number; monthly_units_sold: number;
    monthly_sales_baisa: number | null; known_monthly_sales_baisa: number;
    monthly_cost_baisa: number | null; monthly_profit_baisa: number | null; unknown_sales_lines: number;
  };
  migration?: { legacy_products: number; unknown_cost_units: number; message: string;
    code_changes: {old_code: string; item_code: string; product_name: string}[] };
};
export type Page = 'Dashboard' | 'Products' | 'Out of Stock' | 'Stock Entry' | 'Stock Out' | 'Search' | 'Reports' | 'AI Assistant' | 'Donor Devices';

export type DonorEvent={id:string;kind:'sold'|'used'|'test'|'test_passed'|'test_failed'|'available'|'unavailable';cr_number:string|null;recipient:string|null;amount_baisa:number;created_at:string;note:string;test_id:string|null};
export type DonorTransaction={device_id:string;component_id:string;status:'sold'|'used'|'test';cr_number:string;recipient:string;selling_price_baisa:number;created_at:string};
export type DonorComponent={id:string;kind:string;name:string;status:'available'|'sold'|'used'|'under_test'|'damaged'|'unavailable';transaction:DonorTransaction|null;history?:DonorEvent[];pending_test_id?:string|null};
export type DonorDevice={id:string;device_code?:string;device_code_shared?:boolean;record_version?:number;device_type:'mobile'|'laptop'|'desktop'|'all_in_one'|'tablet'|'other';custom_type?:string|null;brand:string;model:string;purchase_cost_baisa:number;purchase_date:string;serial_number:string;created_at:string;status:'active'|'completed';completed_at:string|null;components:DonorComponent[];summary:{revenue_baisa:number;unrecovered_cost_baisa:number;profit_loss_baisa:number;sold_components:number;used_components:number;remaining_components:number;available_components?:number;under_test_components?:number;unavailable_components?:number}};
