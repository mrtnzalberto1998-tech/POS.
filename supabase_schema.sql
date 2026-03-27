-- Esquema de Base de Datos para Supabase (PostgreSQL)

-- 1. Tabla de Categorías
CREATE TABLE categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  margin NUMERIC(5, 2) DEFAULT 30,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 2. Tabla de Clientes
CREATE TABLE clients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  address TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 3. Tabla de Productos
CREATE TABLE products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  pack_quantity NUMERIC(10, 2) DEFAULT 1,
  pack_cost_usd NUMERIC(10, 2) DEFAULT 0,
  pack_cost_bs NUMERIC(10, 2) DEFAULT 0,
  margin NUMERIC(5, 2) DEFAULT 30,
  has_iva BOOLEAN DEFAULT false,
  unit_price_usd NUMERIC(10, 2) NOT NULL,
  unit_price_bs NUMERIC(10, 2) NOT NULL,
  stock NUMERIC(10, 2) DEFAULT 0,
  category_id UUID REFERENCES categories(id) ON DELETE SET NULL,
  original_unit_price_usd NUMERIC(10, 2),
  original_exchange_rate NUMERIC(10, 2),
  is_weighted BOOLEAN DEFAULT false,
  updated_at TIMESTAMPTZ DEFAULT now(),
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 4. Tabla de Ventas (Cabecera)
CREATE TABLE sales (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id UUID REFERENCES clients(id) ON DELETE SET NULL,
  total_usd NUMERIC(10, 2) NOT NULL,
  total_bs NUMERIC(10, 2) NOT NULL,
  note TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 4.1 Tabla de Items de Venta (Detalle)
CREATE TABLE sale_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id UUID REFERENCES sales(id) ON DELETE CASCADE,
  product_id UUID REFERENCES products(id) ON DELETE SET NULL,
  product_name TEXT NOT NULL,
  quantity NUMERIC(10, 3) NOT NULL,
  unit_price_usd NUMERIC(10, 2) NOT NULL,
  unit_price_bs NUMERIC(10, 2) NOT NULL,
  is_weighted BOOLEAN DEFAULT false
);

-- 5. Tabla de Deudas
CREATE TABLE debts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  product_id UUID REFERENCES products(id) ON DELETE SET NULL,
  product_name TEXT NOT NULL,
  quantity NUMERIC(10, 3) NOT NULL,
  unit_price_usd_at_time NUMERIC(10, 2) NOT NULL,
  unit_price_bs_at_time NUMERIC(10, 2) NOT NULL,
  is_weighted BOOLEAN DEFAULT false,
  status TEXT DEFAULT 'pending' CHECK (status IN ('pending', 'paid')),
  sale_id UUID REFERENCES sales(id) ON DELETE SET NULL,
  surcharge NUMERIC(5, 2) DEFAULT 0,
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 6. Tabla de Recordatorios
CREATE TABLE reminders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  message TEXT,
  next_run TIMESTAMPTZ NOT NULL,
  frequency TEXT DEFAULT 'once' CHECK (frequency IN ('once', 'daily', 'weekly', 'monthly')),
  status TEXT DEFAULT 'active' CHECK (status IN ('active', 'completed', 'cancelled')),
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 8. Tabla de Historial de Precios
CREATE TABLE price_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID REFERENCES products(id) ON DELETE CASCADE,
  unit_price_usd NUMERIC(10, 2) NOT NULL,
  unit_price_bs NUMERIC(10, 2) NOT NULL,
  reason TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 9. Tabla de Ajustes Globales
CREATE TABLE settings (
  id TEXT PRIMARY KEY DEFAULT 'global',
  exchange_rate NUMERIC(10, 2) DEFAULT 36.5,
  rate_source TEXT DEFAULT 'BCV',
  last_sync TIMESTAMPTZ,
  theme TEXT DEFAULT 'vibrant',
  wallpaper TEXT DEFAULT 'default',
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- Habilitar RLS (Row Level Security)
ALTER TABLE categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE sale_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE debts ENABLE ROW LEVEL SECURITY;
ALTER TABLE reminders ENABLE ROW LEVEL SECURITY;
ALTER TABLE price_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE settings ENABLE ROW LEVEL SECURITY;

-- Políticas de Acceso (Permitir todo a usuarios autenticados por ahora)
CREATE POLICY "Allow all for authenticated users" ON categories FOR ALL TO authenticated USING (true);
CREATE POLICY "Allow all for authenticated users" ON clients FOR ALL TO authenticated USING (true);
CREATE POLICY "Allow all for authenticated users" ON products FOR ALL TO authenticated USING (true);
CREATE POLICY "Allow all for authenticated users" ON sales FOR ALL TO authenticated USING (true);
CREATE POLICY "Allow all for authenticated users" ON sale_items FOR ALL TO authenticated USING (true);
CREATE POLICY "Allow all for authenticated users" ON debts FOR ALL TO authenticated USING (true);
CREATE POLICY "Allow all for authenticated users" ON reminders FOR ALL TO authenticated USING (true);
CREATE POLICY "Allow all for authenticated users" ON price_history FOR ALL TO authenticated USING (true);
CREATE POLICY "Allow all for authenticated users" ON settings FOR ALL TO authenticated USING (true);
