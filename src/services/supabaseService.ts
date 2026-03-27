import { supabase, isConfigured } from '../supabase';

// --- Types ---

export interface SupabaseCategory {
  id: string;
  name: string;
  margin: number;
}

export interface SupabaseProduct {
  id: string;
  name: string;
  pack_quantity: number;
  pack_cost_usd: number;
  pack_cost_bs: number;
  margin: number;
  has_iva: boolean;
  unit_price_usd: number;
  unit_price_bs: number;
  stock: number;
  category_id?: string;
  original_unit_price_usd: number;
  original_exchange_rate: number;
  is_weighted: boolean;
  updated_at: string;
}

export interface SupabaseClient {
  id: string;
  name: string;
  phone?: string;
  email?: string;
  address?: string;
}

export interface SupabaseSale {
  id: string;
  client_id?: string;
  total_usd: number;
  total_bs: number;
  note?: string;
  created_at: string;
}

export interface SupabaseSaleItem {
  id: string;
  sale_id: string;
  product_id?: string;
  product_name: string;
  quantity: number;
  unit_price_usd: number;
  unit_price_bs: number;
  is_weighted: boolean;
}

export interface SupabaseDebt {
  id: string;
  client_id: string;
  product_id?: string;
  product_name: string;
  quantity: number;
  unit_price_usd_at_time: number;
  unit_price_bs_at_time: number;
  is_weighted: boolean;
  status: 'pending' | 'paid';
  sale_id?: string;
  surcharge: number;
  paid_at?: string;
  created_at: string;
}

export interface SupabaseReminder {
  id: string;
  client_id: string;
  message?: string;
  next_run: string;
  frequency: 'once' | 'daily' | 'weekly' | 'monthly';
  status: 'active' | 'completed' | 'paused';
}

// --- Service ---

export const supabaseService = {
  // Products
  async getProducts() {
    const { data, error } = await supabase
      .from('products')
      .select('*')
      .order('name');
    if (error) throw error;
    return data;
  },

  async saveProduct(product: any) {
    const { error } = await supabase
      .from('products')
      .upsert({
        id: product.id,
        name: product.name,
        pack_quantity: product.packQuantity,
        pack_cost_usd: product.packCostUsd,
        pack_cost_bs: product.packCostBs,
        margin: product.margin,
        has_iva: product.hasIva,
        unit_price_usd: product.unitPriceUsd,
        unit_price_bs: product.unitPriceBs,
        stock: product.stock,
        category_id: product.category || null,
        original_unit_price_usd: product.originalUnitPriceUsd,
        original_exchange_rate: product.originalExchangeRate,
        is_weighted: product.isWeighted || false,
        updated_at: new Date().toISOString()
      });
    if (error) throw error;
  },

  // Clients
  async getClients() {
    const { data, error } = await supabase
      .from('clients')
      .select('*')
      .order('name');
    if (error) throw error;
    return data;
  },

  async saveClient(client: any) {
    const { error } = await supabase
      .from('clients')
      .upsert({
        id: client.id,
        name: client.name,
        phone: client.phone,
        email: client.email,
        address: client.address
      });
    if (error) throw error;
  },

  // Sales
  async getSales() {
    const { data, error } = await supabase
      .from('sales')
      .select('*, sale_items(*)')
      .order('created_at', { ascending: false });
    if (error) throw error;
    return data;
  },

  async saveSale(sale: any, items: any[]) {
    // 1. Insert Sale
    const { data: saleData, error: saleError } = await supabase
      .from('sales')
      .insert({
        id: sale.id,
        client_id: sale.clientId || null,
        total_usd: sale.totalUsd,
        total_bs: sale.totalBs,
        note: sale.note,
        created_at: typeof sale.timestamp === 'string' 
          ? sale.timestamp 
          : (sale.timestamp?.toDate?.()?.toISOString() || new Date().toISOString())
      })
      .select()
      .single();
    
    if (saleError) throw saleError;

    // 2. Insert Items
    const saleItems = items.map(item => ({
      id: crypto.randomUUID(),
      sale_id: saleData.id,
      product_id: item.id || null,
      product_name: item.name,
      quantity: item.quantity,
      unit_price_usd: item.unitPriceUsd,
      unit_price_bs: item.unitPriceBs,
      is_weighted: item.isWeighted || false
    }));

    const { error: itemsError } = await supabase
      .from('sale_items')
      .insert(saleItems);
    
    if (itemsError) throw itemsError;
    return saleData;
  },

  // Debts
  async getDebts() {
    const { data, error } = await supabase
      .from('debts')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) throw error;
    return data;
  },

  async saveDebt(debt: any) {
    const { error } = await supabase
      .from('debts')
      .upsert({
        id: debt.id,
        client_id: debt.clientId,
        product_id: debt.productId || null,
        product_name: debt.productName,
        quantity: debt.quantity,
        unit_price_usd_at_time: debt.unitPriceUsdAtTime,
        unit_price_bs_at_time: debt.unitPriceBsAtTime,
        is_weighted: debt.isWeighted || false,
        status: debt.status,
        sale_id: debt.saleId || null,
        surcharge: debt.surcharge || 0,
        paid_at: typeof debt.paidAt === 'string' 
          ? debt.paidAt 
          : (debt.paidAt?.toDate?.()?.toISOString() || debt.paidAt),
        created_at: typeof debt.timestamp === 'string' 
          ? debt.timestamp 
          : (debt.timestamp?.toDate?.()?.toISOString() || new Date().toISOString())
      });
    if (error) throw error;
  },

  // Reminders
  async getReminders() {
    const { data, error } = await supabase
      .from('reminders')
      .select('*')
      .order('next_run');
    if (error) throw error;
    return data;
  },

  async saveReminder(reminder: any) {
    const { error } = await supabase
      .from('reminders')
      .upsert({
        id: reminder.id,
        client_id: reminder.clientId,
        message: reminder.message,
        next_run: typeof reminder.nextRun === 'string' 
          ? reminder.nextRun 
          : (reminder.nextRun?.toDate?.()?.toISOString() || reminder.nextRun),
        frequency: reminder.frequency,
        status: reminder.status
      });
    if (error) throw error;
  },

  // Categories
  async getCategories() {
    const { data, error } = await supabase
      .from('categories')
      .select('*')
      .order('name');
    if (error) throw error;
    return data;
  },

  async saveCategory(category: any) {
    const { error } = await supabase
      .from('categories')
      .upsert({
        id: category.id,
        name: category.name,
        margin: category.margin
      });
    if (error) throw error;
  },

  // Settings (Global)
  async getSettings() {
    const { data, error } = await supabase
      .from('settings')
      .select('*')
      .single();
    if (error && error.code !== 'PGRST116') throw error; // PGRST116 is "no rows returned"
    return data;
  },

  async saveSettings(settings: any) {
    const { error } = await supabase
      .from('settings')
      .upsert({
        id: '00000000-0000-0000-0000-000000000000', // Use a fixed UUID for global settings
        exchange_rate: settings.exchangeRate,
        rate_source: settings.rateSource,
        last_sync: settings.lastSync ? new Date(settings.lastSync).toISOString() : null,
        theme: settings.theme,
        wallpaper: settings.wallpaper,
        updated_at: new Date().toISOString()
      });
    if (error) throw error;
  }
};
