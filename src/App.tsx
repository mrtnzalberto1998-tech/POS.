import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  Plus, 
  ShoppingCart, 
  Package, 
  History, 
  Calculator, 
  LogOut, 
  Search, 
  Trash2, 
  Save, 
  PlusCircle, 
  MinusCircle,
  DollarSign,
  ArrowRightLeft,
  Check,
  X,
  AlertCircle,
  Monitor,
  TrendingUp,
  AlertTriangle,
  Settings as SettingsIcon,
  User as UserIcon,
  RefreshCw,
  FileText,
  Users,
  FileDown,
  CreditCard,
  CalendarDays,
  Calendar,
  ChevronDown,
  UserPlus,
  Bell,
  Clock,
  Mail,
  Share2
} from 'lucide-react';
import { 
  User
} from '@supabase/supabase-js';
import { supabase, isConfigured } from './supabase';
import { supabaseService } from './services/supabaseService';
import { motion, AnimatePresence, useDragControls } from 'motion/react';
import { Toaster, toast } from 'sonner';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';

import { 
  GoogleGenAI,
  Type
} from '@google/genai';

// --- Types ---

const parseDate = (date: any): Date => {
  if (!date) return new Date();
  if (typeof date === 'string') return new Date(date);
  if (date.toDate) return date.toDate();
  return new Date(date);
};

interface Category {
  id: string;
  name: string;
  margin: number;
}

interface Product {
  id: string;
  name: string;
  packQuantity: number;
  packCostUsd: number;
  packCostBs: number;
  margin: number;
  hasIva: boolean;
  unitPriceUsd: number;
  unitPriceBs: number;
  stock: number;
  category?: string; // Category ID
  originalUnitPriceUsd: number;
  originalExchangeRate: number;
  updatedAt: any;
  isWeighted?: boolean;
}

interface CartItem extends Product {
  quantity: number;
}

interface Sale {
  id: string;
  timestamp: any;
  items: {
    productId: string;
    name: string;
    quantity: number;
    unitPriceUsd: number;
    unitPriceBs: number;
  }[];
  totalUsd: number;
  totalBs: number;
  payments: {
    method: string;
    amount: number;
    currency: 'USD' | 'BS';
  }[];
}

interface Settings {
  exchangeRate: number;
  categories: Category[];
  rateSource?: string;
  lastSync?: number | null;
  theme?: string;
  wallpaper?: string;
}

interface Client {
  id: string;
  name: string;
  phone: string;
  email: string;
  address: string;
  createdAt: any;
}

interface Debt {
  id: string;
  clientId: string;
  productId: string;
  productName: string;
  quantity: number;
  unitPriceUsdAtTime: number;
  unitPriceBsAtTime: number;
  isWeighted?: boolean;
  timestamp: any;
  status: 'pending' | 'paid';
  paidAt?: any;
  surcharge?: number;
  totalPaidUsd?: number;
  totalPaidBs?: number;
  saleId?: string;
}

interface PriceHistory {
  id: string;
  unitPriceUsd: number;
  unitPriceBs: number;
  timestamp: any;
  reason?: string;
}

interface Reminder {
  id: string;
  clientId: string;
  frequency: 'once' | 'daily' | 'weekly' | 'monthly';
  method: 'app' | 'email';
  nextRun: any;
  status: 'active' | 'paused' | 'completed';
  message?: string;
  createdAt: any;
}

type AppId = 'pos' | 'inventory' | 'history' | 'calculator' | 'settings' | 'inflation' | 'notepad' | 'clients' | 'simulator';

interface WindowState {
  id: AppId;
  isOpen: boolean;
  isMinimized: boolean;
  zIndex: number;
}

// --- Error Handling ---

// --- AI Utility ---

async function classifyProductWithAI(productName: string, categories: Category[]) {
  if (!productName || !categories || categories.length === 0) return null;
  
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  const categoryNames = categories.map(c => c.name).join(', ');
  
  try {
    const response = await ai.models.generateContent({
      model: 'gemini-3-flash-preview',
      contents: `Clasifica el siguiente producto: "${productName}" en una de estas categorías: [${categoryNames}]. Responde únicamente con el nombre exacto de la categoría. Si no estás seguro, elige la que más se parezca o "Viveres" si existe.`,
    });
    
    const result = response.text?.trim();
    const found = categories.find(c => c.name.toLowerCase() === result?.toLowerCase());
    return found ? found.id : null;
  } catch (error) {
    console.error('AI Classification error:', error);
    return null;
  }
}

// --- Components ---

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [supabaseStatus, setSupabaseStatus] = useState<'connected' | 'error' | 'pending' | 'no-config'>('pending');

  useEffect(() => {
    const checkSupabase = async () => {
      if (!isConfigured) {
        setSupabaseStatus('no-config');
        return;
      }
      try {
        const { error } = await supabase.from('products').select('count', { count: 'exact', head: true });
        if (error) throw error;
        setSupabaseStatus('connected');
      } catch (err) {
        console.error('Supabase connection error:', err);
        setSupabaseStatus('error');
      }
    };
    checkSupabase();
  }, []);
  const [products, setProducts] = useState<Product[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [debts, setDebts] = useState<Debt[]>([]);
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [settings, setSettings] = useState<Settings>({ 
    exchangeRate: 36.5,
    lastSync: null,
    categories: [
      { id: '00000000-0000-0000-0000-000000000001', name: 'Viveres', margin: 30 },
      { id: '00000000-0000-0000-0000-000000000002', name: 'Productos Frios Bebibles', margin: 50 },
      { id: '00000000-0000-0000-0000-000000000003', name: 'Limpieza', margin: 40 }
    ]
  });
  const [cart, setCart] = useState<CartItem[]>([]);
  
  // Fetch BCV rate on load and periodically
  useEffect(() => {
    const fetchInitialBcvRate = async (isManual = false) => {
      try {
        const response = await fetch('/api/bcv-rate');
        const data = await response.json();
          if (data.rate) {
            const now = Date.now();
            await supabaseService.saveSettings({ ...settings, exchangeRate: data.rate, lastSync: now });
            setSettings(prev => ({ ...prev, exchangeRate: data.rate, lastSync: now }));
            if (isManual) toast.success(`Tasa sincronizada con BCV: ${data.rate} BS/$`);
          }
      } catch (error) {
        console.error('BCV fetch failed:', error);
        if (isManual) toast.error('No se pudo sincronizar con el BCV');
      }
    };

    if (user) {
      fetchInitialBcvRate();
      // Check for updates every 30 minutes
      const interval = setInterval(() => fetchInitialBcvRate(false), 30 * 60 * 1000);
      return () => clearInterval(interval);
    }
  }, [user, settings.exchangeRate]);

  // Desktop State
  const [windows, setWindows] = useState<Record<AppId, WindowState>>({
    pos: { id: 'pos', isOpen: false, isMinimized: false, zIndex: 1 },
    inventory: { id: 'inventory', isOpen: false, isMinimized: false, zIndex: 1 },
    history: { id: 'history', isOpen: false, isMinimized: false, zIndex: 1 },
    calculator: { id: 'calculator', isOpen: false, isMinimized: false, zIndex: 1 },
    settings: { id: 'settings', isOpen: false, isMinimized: false, zIndex: 1 },
    inflation: { id: 'inflation', isOpen: false, isMinimized: false, zIndex: 1 },
    notepad: { id: 'notepad', isOpen: false, isMinimized: false, zIndex: 1 },
    clients: { id: 'clients', isOpen: false, isMinimized: false, zIndex: 1 },
    simulator: { id: 'simulator', isOpen: false, isMinimized: false, zIndex: 1 },
  });
  const [maxZIndex, setMaxZIndex] = useState(10);
  const [currentTime, setCurrentTime] = useState(new Date());
  const [wallpaper, setWallpaper] = useState('default');
  const [theme, setTheme] = useState<keyof typeof themes>('vibrant');
  const [confirmModal, setConfirmModal] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    onConfirm: () => void;
  }>({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: () => {},
  });

  const showConfirm = (title: string, message: string, onConfirm: () => void) => {
    setConfirmModal({ isOpen: true, title, message, onConfirm });
  };

  const themes = {
    vibrant: {
      isDark: false,
      pos: { main: 'bg-gradient-to-br from-blue-500 to-blue-700', window: 'bg-slate-50/95', accent: 'from-blue-500/20', card: 'bg-white/90 border-slate-200/60 shadow-sm', input: 'bg-slate-100/50 border-slate-200', button: 'bg-blue-600 hover:bg-blue-700', border: 'border-blue-200/50' },
      inventory: { main: 'bg-gradient-to-br from-emerald-500 to-emerald-700', window: 'bg-slate-50/95', accent: 'from-emerald-500/20', card: 'bg-white/90 border-slate-200/60 shadow-sm', input: 'bg-slate-100/50 border-slate-200', button: 'bg-emerald-600 hover:bg-emerald-700', border: 'border-emerald-200/50' },
      history: { main: 'bg-gradient-to-br from-amber-500 to-amber-700', window: 'bg-slate-50/95', accent: 'from-amber-500/20', card: 'bg-white/90 border-slate-200/60 shadow-sm', input: 'bg-slate-100/50 border-slate-200', button: 'bg-amber-600 hover:bg-amber-700', border: 'border-amber-200/50' },
      calculator: { main: 'bg-gradient-to-br from-purple-500 to-purple-700', window: 'bg-slate-50/95', accent: 'from-purple-500/20', card: 'bg-white/90 border-slate-200/60 shadow-sm', input: 'bg-slate-100/50 border-slate-200', button: 'bg-purple-600 hover:bg-purple-700', border: 'border-purple-200/50' },
      settings: { main: 'bg-gradient-to-br from-slate-500 to-slate-700', window: 'bg-slate-50/95', accent: 'from-slate-500/20', card: 'bg-white/90 border-slate-200/60 shadow-sm', input: 'bg-slate-100/50 border-slate-200', button: 'bg-slate-600 hover:bg-slate-700', border: 'border-slate-200/50' },
      inflation: { main: 'bg-gradient-to-br from-orange-500 to-orange-700', window: 'bg-slate-50/95', accent: 'from-orange-500/20', card: 'bg-white/90 border-slate-200/60 shadow-sm', input: 'bg-slate-100/50 border-slate-200', button: 'bg-orange-600 hover:bg-orange-700', border: 'border-orange-200/50' },
      notepad: { main: 'bg-gradient-to-br from-slate-700 to-slate-900', window: 'bg-slate-50/95', accent: 'from-slate-500/20', card: 'bg-white/90 border-slate-200/60 shadow-sm', input: 'bg-slate-100/50 border-slate-200', button: 'bg-slate-700 hover:bg-slate-800', border: 'border-slate-200/50' },
      clients: { main: 'bg-gradient-to-br from-indigo-500 to-indigo-700', window: 'bg-slate-50/95', accent: 'from-indigo-500/20', card: 'bg-white/90 border-slate-200/60 shadow-sm', input: 'bg-slate-100/50 border-slate-200', button: 'bg-indigo-600 hover:bg-indigo-700', border: 'border-indigo-200/50' },
      simulator: { main: 'bg-gradient-to-br from-teal-500 to-teal-700', window: 'bg-slate-50/95', accent: 'from-teal-500/20', card: 'bg-white/90 border-slate-200/60 shadow-sm', input: 'bg-slate-100/50 border-slate-200', button: 'bg-teal-600 hover:bg-teal-700', border: 'border-teal-200/50' }
    },
    neon: {
      isDark: true,
      pos: { main: 'bg-cyan-400 shadow-[0_0_15px_rgba(34,211,238,0.5)]', window: 'bg-slate-950/90', accent: 'from-cyan-400/30', card: 'bg-slate-900/60 border-cyan-400/20 shadow-inner', input: 'bg-slate-800/80 border-cyan-400/30', button: 'bg-cyan-400 text-slate-950 hover:bg-cyan-300', border: 'border-cyan-400/30' },
      inventory: { main: 'bg-lime-400 shadow-[0_0_15px_rgba(163,230,53,0.5)]', window: 'bg-slate-950/90', accent: 'from-lime-400/30', card: 'bg-slate-900/60 border-lime-400/20 shadow-inner', input: 'bg-slate-800/80 border-lime-400/30', button: 'bg-lime-400 text-slate-950 hover:bg-lime-300', border: 'border-lime-400/30' },
      history: { main: 'bg-fuchsia-400 shadow-[0_0_15px_rgba(232,121,249,0.5)]', window: 'bg-slate-950/90', accent: 'from-fuchsia-400/30', card: 'bg-slate-900/60 border-fuchsia-400/20 shadow-inner', input: 'bg-slate-800/80 border-fuchsia-400/30', button: 'bg-fuchsia-400 text-slate-950 hover:bg-fuchsia-300', border: 'border-fuchsia-400/30' },
      calculator: { main: 'bg-yellow-400 shadow-[0_0_15px_rgba(250,204,21,0.5)]', window: 'bg-slate-950/90', accent: 'from-yellow-400/30', card: 'bg-slate-900/60 border-yellow-400/20 shadow-inner', input: 'bg-slate-800/80 border-yellow-400/30', button: 'bg-yellow-400 text-slate-950 hover:bg-yellow-300', border: 'border-yellow-400/30' },
      settings: { main: 'bg-rose-400 shadow-[0_0_15px_rgba(251,113,133,0.5)]', window: 'bg-slate-950/90', accent: 'from-rose-400/30', card: 'bg-slate-900/60 border-rose-400/20 shadow-inner', input: 'bg-slate-800/80 border-rose-400/30', button: 'bg-rose-400 text-slate-950 hover:bg-rose-300', border: 'border-rose-400/30' },
      inflation: { main: 'bg-red-500 shadow-[0_0_15px_rgba(239,68,68,0.5)]', window: 'bg-slate-950/90', accent: 'from-red-500/30', card: 'bg-slate-900/60 border-red-500/20 shadow-inner', input: 'bg-slate-800/80 border-red-500/30', button: 'bg-red-500 text-white hover:bg-red-400', border: 'border-red-500/30' },
      notepad: { main: 'bg-slate-400 shadow-[0_0_15px_rgba(148,163,184,0.5)]', window: 'bg-slate-950/90', accent: 'from-slate-400/30', card: 'bg-slate-900/60 border-slate-400/20 shadow-inner', input: 'bg-slate-800/80 border-slate-400/30', button: 'bg-slate-400 text-slate-950 hover:bg-slate-300', border: 'border-slate-400/30' },
      clients: { main: 'bg-indigo-400 shadow-[0_0_15px_rgba(129,140,248,0.5)]', window: 'bg-slate-950/90', accent: 'from-indigo-400/30', card: 'bg-slate-900/60 border-indigo-400/20 shadow-inner', input: 'bg-slate-800/80 border-indigo-400/30', button: 'bg-indigo-400 text-slate-950 hover:bg-indigo-300', border: 'border-indigo-400/30' },
      simulator: { main: 'bg-teal-400 shadow-[0_0_15px_rgba(45,212,191,0.5)]', window: 'bg-slate-950/90', accent: 'from-teal-400/30', card: 'bg-slate-900/60 border-teal-400/20 shadow-inner', input: 'bg-slate-800/80 border-teal-400/30', button: 'bg-teal-400 text-slate-950 hover:bg-teal-300', border: 'border-teal-400/30' }
    },
    ocean: {
      isDark: false,
      pos: { main: 'bg-gradient-to-br from-blue-400 to-blue-600', window: 'bg-sky-50/95', accent: 'from-blue-500/20', card: 'bg-white/90 border-sky-200/60 shadow-sm', input: 'bg-sky-100/50 border-sky-200', button: 'bg-blue-500 hover:bg-blue-600', border: 'border-blue-200/50' },
      inventory: { main: 'bg-gradient-to-br from-cyan-400 to-cyan-600', window: 'bg-sky-50/95', accent: 'from-cyan-500/20', card: 'bg-white/90 border-sky-200/60 shadow-sm', input: 'bg-sky-100/50 border-sky-200', button: 'bg-cyan-500 hover:bg-cyan-600', border: 'border-cyan-200/50' },
      history: { main: 'bg-gradient-to-br from-indigo-400 to-indigo-600', window: 'bg-sky-50/95', accent: 'from-indigo-500/20', card: 'bg-white/90 border-sky-200/60 shadow-sm', input: 'bg-sky-100/50 border-sky-200', button: 'bg-indigo-500 hover:bg-indigo-600', border: 'border-indigo-200/50' },
      calculator: { main: 'bg-gradient-to-br from-sky-400 to-sky-600', window: 'bg-sky-50/95', accent: 'from-sky-500/20', card: 'bg-white/90 border-sky-200/60 shadow-sm', input: 'bg-sky-100/50 border-sky-200', button: 'bg-sky-500 hover:bg-sky-600', border: 'border-sky-200/50' },
      settings: { main: 'bg-gradient-to-br from-slate-600 to-slate-800', window: 'bg-sky-50/95', accent: 'from-slate-700/20', card: 'bg-white/90 border-sky-200/60 shadow-sm', input: 'bg-sky-100/50 border-sky-200', button: 'bg-slate-700 hover:bg-slate-800', border: 'border-slate-200/50' },
      inflation: { main: 'bg-gradient-to-br from-red-500 to-red-700', window: 'bg-sky-50/95', accent: 'from-red-600/20', card: 'bg-white/90 border-sky-200/60 shadow-sm', input: 'bg-sky-100/50 border-sky-200', button: 'bg-red-600 hover:bg-red-700', border: 'border-red-200/50' },
      notepad: { main: 'bg-gradient-to-br from-slate-400 to-slate-600', window: 'bg-sky-50/95', accent: 'from-slate-500/20', card: 'bg-white/90 border-sky-200/60 shadow-sm', input: 'bg-sky-100/50 border-sky-200', button: 'bg-slate-500 hover:bg-slate-600', border: 'border-slate-200/50' },
      clients: { main: 'bg-gradient-to-br from-indigo-400 to-indigo-600', window: 'bg-sky-50/95', accent: 'from-indigo-500/20', card: 'bg-white/90 border-sky-200/60 shadow-sm', input: 'bg-sky-100/50 border-sky-200', button: 'bg-indigo-500 hover:bg-indigo-600', border: 'border-indigo-200/50' },
      simulator: { main: 'bg-gradient-to-br from-teal-400 to-teal-600', window: 'bg-sky-50/95', accent: 'from-teal-500/20', card: 'bg-white/90 border-sky-200/60 shadow-sm', input: 'bg-sky-100/50 border-sky-200', button: 'bg-teal-500 hover:bg-teal-600', border: 'border-teal-200/50' }
    },
    sunset: {
      isDark: false,
      pos: { main: 'bg-gradient-to-br from-orange-400 to-orange-600', window: 'bg-orange-50/95', accent: 'from-orange-500/20', card: 'bg-white/90 border-orange-200/60 shadow-sm', input: 'bg-orange-100/50 border-orange-200', button: 'bg-orange-500 hover:bg-orange-600', border: 'border-orange-200/50' },
      inventory: { main: 'bg-gradient-to-br from-rose-400 to-rose-600', window: 'bg-orange-50/95', accent: 'from-rose-500/20', card: 'bg-white/90 border-orange-200/60 shadow-sm', input: 'bg-orange-100/50 border-orange-200', button: 'bg-rose-500 hover:bg-rose-600', border: 'border-orange-200/50' },
      history: { main: 'bg-gradient-to-br from-purple-500 to-purple-700', window: 'bg-orange-50/95', accent: 'from-purple-600/20', card: 'bg-white/90 border-orange-200/60 shadow-sm', input: 'bg-orange-100/50 border-orange-200', button: 'bg-purple-600 hover:bg-purple-700', border: 'border-purple-200/50' },
      calculator: { main: 'bg-gradient-to-br from-amber-400 to-amber-600', window: 'bg-orange-50/95', accent: 'from-amber-500/20', card: 'bg-white/90 border-orange-200/60 shadow-sm', input: 'bg-orange-100/50 border-orange-200', button: 'bg-amber-500 hover:bg-amber-600', border: 'border-orange-200/50' },
      settings: { main: 'bg-gradient-to-br from-pink-500 to-pink-700', window: 'bg-orange-50/95', accent: 'from-pink-600/20', card: 'bg-white/90 border-orange-200/60 shadow-sm', input: 'bg-orange-100/50 border-orange-200', button: 'bg-pink-600 hover:bg-pink-700', border: 'border-pink-200/50' },
      inflation: { main: 'bg-gradient-to-br from-red-400 to-red-600', window: 'bg-orange-50/95', accent: 'from-red-500/20', card: 'bg-white/90 border-orange-200/60 shadow-sm', input: 'bg-orange-100/50 border-orange-200', button: 'bg-red-500 hover:bg-red-600', border: 'border-red-200/50' },
      notepad: { main: 'bg-gradient-to-br from-slate-500 to-slate-700', window: 'bg-orange-50/95', accent: 'from-slate-600/20', card: 'bg-white/90 border-orange-200/60 shadow-sm', input: 'bg-orange-100/50 border-orange-200', button: 'bg-slate-600 hover:bg-slate-700', border: 'border-slate-200/50' },
      clients: { main: 'bg-gradient-to-br from-indigo-500 to-indigo-700', window: 'bg-orange-50/95', accent: 'from-indigo-600/20', card: 'bg-white/90 border-orange-200/60 shadow-sm', input: 'bg-orange-100/50 border-orange-200', button: 'bg-indigo-600 hover:bg-indigo-700', border: 'border-indigo-200/50' },
      simulator: { main: 'bg-gradient-to-br from-teal-500 to-teal-700', window: 'bg-orange-50/95', accent: 'from-teal-600/20', card: 'bg-white/90 border-orange-200/60 shadow-sm', input: 'bg-orange-100/50 border-orange-200', button: 'bg-teal-600 hover:bg-teal-700', border: 'border-teal-200/50' }
    },
    forest: {
      isDark: true,
      pos: { main: 'bg-gradient-to-br from-emerald-700 to-emerald-900', window: 'bg-stone-950/90', accent: 'from-emerald-500/20', card: 'bg-emerald-900/30 border-emerald-700/30 shadow-inner', input: 'bg-emerald-900/50 border-emerald-700/40', button: 'bg-emerald-700 hover:bg-emerald-600', border: 'border-emerald-700/20' },
      inventory: { main: 'bg-gradient-to-br from-green-600 to-green-800', window: 'bg-stone-950/90', accent: 'from-green-500/20', card: 'bg-green-900/30 border-green-700/30 shadow-inner', input: 'bg-green-900/50 border-green-700/40', button: 'bg-green-600 hover:bg-green-500', border: 'border-green-700/20' },
      history: { main: 'bg-gradient-to-br from-teal-800 to-teal-950', window: 'bg-stone-950/90', accent: 'from-teal-500/20', card: 'bg-teal-950/30 border-teal-700/30 shadow-inner', input: 'bg-teal-950/50 border-teal-700/40', button: 'bg-teal-800 hover:bg-teal-700', border: 'border-teal-700/20' },
      calculator: { main: 'bg-gradient-to-br from-lime-700 to-lime-900', window: 'bg-stone-950/90', accent: 'from-lime-500/20', card: 'bg-lime-900/30 border-lime-700/30 shadow-inner', input: 'bg-lime-900/50 border-lime-700/40', button: 'bg-lime-700 hover:bg-lime-600', border: 'border-lime-700/20' },
      settings: { main: 'bg-gradient-to-br from-stone-700 to-stone-900', window: 'bg-stone-950/90', accent: 'from-stone-500/20', card: 'bg-stone-800/30 border-stone-700/30 shadow-inner', input: 'bg-stone-800/50 border-stone-700/40', button: 'bg-stone-700 hover:bg-stone-600', border: 'border-stone-700/20' },
      inflation: { main: 'bg-gradient-to-br from-orange-800 to-orange-950', window: 'bg-stone-950/90', accent: 'from-orange-500/20', card: 'bg-orange-900/30 border-orange-700/30 shadow-inner', input: 'bg-orange-900/50 border-orange-700/40', button: 'bg-orange-700 hover:bg-orange-600', border: 'border-orange-700/20' },
      notepad: { main: 'bg-gradient-to-br from-stone-600 to-stone-800', window: 'bg-stone-950/90', accent: 'from-stone-400/20', card: 'bg-stone-800/30 border-stone-700/30 shadow-inner', input: 'bg-stone-800/50 border-stone-700/40', button: 'bg-stone-600 hover:bg-stone-500', border: 'border-stone-700/20' },
      clients: { main: 'bg-gradient-to-br from-indigo-700 to-indigo-900', window: 'bg-stone-950/90', accent: 'from-indigo-500/20', card: 'bg-indigo-900/30 border-indigo-700/30 shadow-inner', input: 'bg-indigo-900/50 border-indigo-700/40', button: 'bg-indigo-700 hover:bg-indigo-600', border: 'border-indigo-700/20' },
      simulator: { main: 'bg-gradient-to-br from-teal-700 to-teal-900', window: 'bg-stone-950/90', accent: 'from-teal-500/20', card: 'bg-teal-900/30 border-teal-700/30 shadow-inner', input: 'bg-teal-900/50 border-teal-700/40', button: 'bg-teal-700 hover:bg-teal-600', border: 'border-teal-700/20' }
    },
    dark: {
      isDark: true,
      pos: { main: 'bg-gradient-to-br from-indigo-900 to-black', window: 'bg-black/90', accent: 'from-indigo-500/20', card: 'bg-indigo-900/10 border-indigo-900/40 shadow-inner', input: 'bg-indigo-900/30 border-indigo-900/50', button: 'bg-indigo-900 hover:bg-indigo-800', border: 'border-indigo-900/30' },
      inventory: { main: 'bg-gradient-to-br from-emerald-900 to-black', window: 'bg-black/90', accent: 'from-emerald-500/20', card: 'bg-emerald-900/10 border-emerald-900/40 shadow-inner', input: 'bg-emerald-900/30 border-emerald-900/50', button: 'bg-emerald-900 hover:bg-emerald-800', border: 'border-emerald-900/30' },
      history: { main: 'bg-gradient-to-br from-amber-900 to-black', window: 'bg-black/90', accent: 'from-amber-500/20', card: 'bg-amber-900/10 border-amber-900/40 shadow-inner', input: 'bg-amber-900/30 border-amber-900/50', button: 'bg-amber-900 hover:bg-amber-800', border: 'border-amber-900/30' },
      calculator: { main: 'bg-gradient-to-br from-purple-900 to-black', window: 'bg-black/90', accent: 'from-purple-500/20', card: 'bg-purple-900/10 border-purple-900/40 shadow-inner', input: 'bg-purple-900/30 border-purple-900/50', button: 'bg-purple-900 hover:bg-purple-800', border: 'border-purple-900/30' },
      settings: { main: 'bg-gradient-to-br from-zinc-900 to-black', window: 'bg-black/90', accent: 'from-zinc-500/20', card: 'bg-zinc-900/10 border-zinc-900/40 shadow-inner', input: 'bg-zinc-900/30 border-zinc-900/50', button: 'bg-zinc-900 hover:bg-zinc-800', border: 'border-zinc-900/30' },
      inflation: { main: 'bg-gradient-to-br from-red-900 to-black', window: 'bg-black/90', accent: 'from-red-500/20', card: 'bg-red-900/10 border-red-900/40 shadow-inner', input: 'bg-red-900/30 border-red-900/50', button: 'bg-red-900 hover:bg-red-800', border: 'border-red-900/30' },
      notepad: { main: 'bg-gradient-to-br from-slate-800 to-black', window: 'bg-black/90', accent: 'from-slate-500/20', card: 'bg-slate-900/10 border-slate-900/40 shadow-inner', input: 'bg-slate-900/30 border-slate-900/50', button: 'bg-slate-900 hover:bg-slate-800', border: 'border-slate-900/30' },
      clients: { main: 'bg-gradient-to-br from-blue-900 to-black', window: 'bg-black/90', accent: 'from-blue-500/20', card: 'bg-blue-900/10 border-blue-900/40 shadow-inner', input: 'bg-blue-900/30 border-blue-900/50', button: 'bg-blue-900 hover:bg-blue-800', border: 'border-blue-900/30' },
      simulator: { main: 'bg-gradient-to-br from-teal-900 to-black', window: 'bg-black/90', accent: 'from-teal-500/20', card: 'bg-teal-900/10 border-teal-900/40 shadow-inner', input: 'bg-teal-900/30 border-teal-900/50', button: 'bg-teal-900 hover:bg-teal-800', border: 'border-teal-900/30' }
    }
  };

  const wallpapers = {
    default: 'bg-gradient-to-tr from-[#0f172a] via-[#1e293b] to-[#0f172a]',
    sunset: 'bg-gradient-to-br from-orange-500 via-rose-500 to-purple-600',
    ocean: 'bg-gradient-to-br from-cyan-500 via-blue-500 to-indigo-600',
    minimal: 'bg-zinc-900',
    nature: 'bg-gradient-to-br from-emerald-500 via-teal-500 to-cyan-600',
    soft: 'bg-gradient-to-br from-slate-200 via-slate-300 to-slate-400',
    midnight: 'bg-gradient-to-br from-black via-slate-900 to-slate-800',
    lavender: 'bg-gradient-to-br from-indigo-400 via-purple-400 to-pink-400',
    nebula: 'bg-gradient-to-br from-purple-900 via-blue-900 to-black',
    forest: 'bg-gradient-to-br from-green-900 via-emerald-900 to-black',
    crimson: 'bg-gradient-to-br from-red-900 via-rose-900 to-black',
    mountain: 'bg-[url("https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?auto=format&fit=crop&w=1920&q=80")] bg-cover bg-center',
    desert: 'bg-[url("https://images.unsplash.com/photo-1473580044384-7ba9967e16a0?auto=format&fit=crop&w=1920&q=80")] bg-cover bg-center',
    space: 'bg-[url("https://images.unsplash.com/photo-1446776811953-b23d57bd21aa?auto=format&fit=crop&w=1920&q=80")] bg-cover bg-center',
    abstract: 'bg-[url("https://images.unsplash.com/photo-1550684848-fac1c5b4e853?auto=format&fit=crop&w=1920&q=80")] bg-cover bg-center',
    city: 'bg-[url("https://images.unsplash.com/photo-1477959858617-67f85cf4f1df?auto=format&fit=crop&w=1920&q=80")] bg-cover bg-center',
    lake: 'bg-[url("https://images.unsplash.com/photo-1439853949127-fa647821eba0?auto=format&fit=crop&w=1920&q=80")] bg-cover bg-center',
    minimalist: 'bg-[url("https://images.unsplash.com/photo-1494438639946-1ebd1d20bf85?auto=format&fit=crop&w=1920&q=80")] bg-cover bg-center'
  };

  // Auth Listener
  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUser(session?.user ?? null);
      setLoading(false);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
      setLoading(false);
    });

    return () => subscription.unsubscribe();
  }, []);

  // Clock
  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Supabase Data Fetcher
  useEffect(() => {
    if (!user || !isConfigured) return;

    const fetchData = async () => {
      try {
        const [p, s, c, d, r, cat, set] = await Promise.all([
          supabaseService.getProducts(),
          supabaseService.getSales(),
          supabaseService.getClients(),
          supabaseService.getDebts(),
          supabaseService.getReminders(),
          supabaseService.getCategories(),
          supabaseService.getSettings()
        ]);

        // Seed default categories if none exist
        let finalCategories = cat;
        if (cat.length === 0) {
          const defaults = [
            { id: '00000000-0000-0000-0000-000000000001', name: 'Viveres', margin: 30 },
            { id: '00000000-0000-0000-0000-000000000002', name: 'Productos Frios Bebibles', margin: 50 },
            { id: '00000000-0000-0000-0000-000000000003', name: 'Limpieza', margin: 40 }
          ];
          for (const def of defaults) {
            await supabaseService.saveCategory(def);
          }
          finalCategories = defaults;
        }

        if (set) {
          const newSettings: Settings = {
            exchangeRate: set.exchange_rate || 36.5,
            rateSource: set.rate_source || 'BCV',
            lastSync: set.last_sync ? new Date(set.last_sync).getTime() : null,
            categories: finalCategories.map((item: any) => ({
              id: item.id,
              name: item.name,
              margin: item.margin
            })),
            theme: set.theme || 'vibrant',
            wallpaper: set.wallpaper || 'default'
          };
          setSettings(newSettings);
          
          if (set.theme && themes[set.theme as keyof typeof themes]) {
            setTheme(set.theme as keyof typeof themes);
          }
          if (set.wallpaper && wallpapers[set.wallpaper as keyof typeof wallpapers]) {
            setWallpaper(set.wallpaper);
          }
        }

        setProducts(p.map((item: any) => ({
          id: item.id,
          name: item.name,
          packQuantity: item.pack_quantity,
          packCostUsd: item.pack_cost_usd,
          packCostBs: item.pack_cost_bs,
          margin: item.margin,
          hasIva: item.has_iva,
          unitPriceUsd: item.unit_price_usd,
          unitPriceBs: item.unit_price_bs,
          stock: item.stock,
          category: item.category_id,
          originalUnitPriceUsd: item.original_unit_price_usd,
          originalExchangeRate: item.original_exchange_rate,
          isWeighted: item.is_weighted,
          updatedAt: item.updated_at
        } as any)));

        setClients(c.map((item: any) => ({
          id: item.id,
          name: item.name,
          phone: item.phone,
          email: item.email,
          address: item.address
        })));

        setSales(s.map((item: any) => ({
          id: item.id,
          clientId: item.client_id,
          totalUsd: item.total_usd,
          totalBs: item.total_bs,
          note: item.note,
          timestamp: item.created_at,
          items: item.sale_items?.map((si: any) => ({
            productId: si.product_id,
            name: si.product_name,
            quantity: si.quantity,
            unitPriceUsd: si.unit_price_usd,
            unitPriceBs: si.unit_price_bs,
            isWeighted: si.is_weighted
          })) || []
        } as any)));

        setDebts(d.map((item: any) => ({
          id: item.id,
          clientId: item.client_id,
          productId: item.product_id,
          productName: item.product_name,
          quantity: item.quantity,
          unitPriceUsdAtTime: item.unit_price_usd_at_time,
          unitPriceBsAtTime: item.unit_price_bs_at_time,
          isWeighted: item.is_weighted,
          status: item.status,
          saleId: item.sale_id,
          surcharge: item.surcharge,
          paidAt: item.paid_at,
          timestamp: item.created_at
        } as any)));

        setReminders(r.map((item: any) => ({
          id: item.id,
          clientId: item.client_id,
          message: item.message,
          nextRun: item.next_run,
          frequency: item.frequency,
          status: item.status
        } as any)));

      } catch (err) {
        console.error('Error fetching Supabase data:', err);
        toast.error('Error al cargar datos de Supabase');
      }
    };

    fetchData();
    // In a real app, you'd set up real-time subscriptions here with supabase.channel()
  }, [user]);

  // Reminder Notifications
  useEffect(() => {
    if (!user || reminders.length === 0) return;

    const checkReminders = async () => {
      const now = new Date();
      for (const reminder of reminders) {
        if (reminder.status === 'active' && reminder.nextRun) {
          // Handle both Firestore Timestamp and ISO string from Supabase
          const nextRunDate = parseDate(reminder.nextRun);
          
          if (nextRunDate <= now) {
            const client = clients.find(c => c.id === reminder.clientId);
            
            // Show notification
            toast.info(`Recordatorio: ${client?.name || 'Cliente'}`, {
              description: reminder.message || 'Tiene un pago pendiente programado para hoy.',
              duration: 10000,
            });

            // Update reminder to avoid duplicate notifications
            try {
              if (reminder.frequency === 'once') {
                await supabase.from('reminders').update({ status: 'completed' }).eq('id', reminder.id);
              } else {
                // Calculate next run date
                const nextDate = new Date(nextRunDate);
                if (reminder.frequency === 'daily') nextDate.setDate(nextDate.getDate() + 1);
                else if (reminder.frequency === 'weekly') nextDate.setDate(nextDate.getDate() + 7);
                else if (reminder.frequency === 'monthly') nextDate.setMonth(nextDate.getMonth() + 1);
                
                await supabase.from('reminders').update({ next_run: nextDate.toISOString() }).eq('id', reminder.id);
              }
            } catch (error) {
              console.error('Error updating reminder:', error);
            }
          }
        }
      }
    };

    const interval = setInterval(checkReminders, 60000); // Check every minute
    checkReminders(); // Initial check
    return () => clearInterval(interval);
  }, [reminders, clients, user]);

  const openApp = (id: AppId) => {
    const nextZ = maxZIndex + 1;
    setMaxZIndex(nextZ);
    setWindows(prev => ({
      ...prev,
      [id]: { ...prev[id], isOpen: true, isMinimized: false, zIndex: nextZ }
    }));
  };

  const closeApp = (id: AppId) => {
    setWindows(prev => ({
      ...prev,
      [id]: { ...prev[id], isOpen: false }
    }));
  };

  const minimizeApp = (id: AppId) => {
    setWindows(prev => ({
      ...prev,
      [id]: { ...prev[id], isMinimized: true }
    }));
  };

  const focusApp = (id: AppId) => {
    const nextZ = maxZIndex + 1;
    setMaxZIndex(nextZ);
    setWindows(prev => ({
      ...prev,
      [id]: { ...prev[id], isMinimized: false, zIndex: nextZ }
    }));
  };

  const handleTaskbarClick = (id: AppId) => {
    const win = windows[id];
    if (win.isMinimized) {
      focusApp(id);
    } else if (win.zIndex === maxZIndex) {
      minimizeApp(id);
    } else {
      focusApp(id);
    }
  };

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isRegistering, setIsRegistering] = useState(false);

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const { error } = isRegistering 
        ? await supabase.auth.signUp({ email, password })
        : await supabase.auth.signInWithPassword({ email, password });
      
      if (error) throw error;
      if (isRegistering) toast.success('Registro exitoso. Revisa tu correo.');
    } catch (error: any) {
      toast.error(error.message || 'Error al iniciar sesión');
    }
  };

  const login = async () => {
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: window.location.origin
        }
      });
      if (error) throw error;
    } catch (error) {
      toast.error('Error al iniciar sesión');
    }
  };

  const logout = () => supabase.auth.signOut();

  if (loading) {
    return (
      <div className="min-h-screen bg-neutral-900 flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-white"></div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-neutral-900 flex flex-col items-center justify-center p-4 relative overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-br from-neutral-900 via-neutral-800 to-neutral-900 opacity-50" />
        <motion.div 
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          className="bg-white/10 backdrop-blur-xl p-12 rounded-[2.5rem] border border-white/10 shadow-2xl max-w-md w-full text-center relative z-10"
        >
          <div className="bg-white w-20 h-20 rounded-3xl flex items-center justify-center mx-auto mb-8 shadow-inner">
            <Monitor className="text-neutral-900 w-10 h-10" />
          </div>
          <h1 className="text-4xl font-bold text-white mb-3">POS Rápido OS</h1>
          <p className="text-neutral-400 mb-8 text-lg">Tu negocio, simplificado en un escritorio.</p>
          
          <form onSubmit={handleEmailLogin} className="space-y-4 mb-6">
            <div className="relative">
              <Mail className="absolute left-4 top-1/2 -translate-y-1/2 text-neutral-500 w-5 h-5" />
              <input
                type="email"
                placeholder="Correo electrónico"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full bg-white/5 border border-white/10 rounded-2xl py-4 pl-12 pr-4 text-white placeholder:text-neutral-600 focus:outline-none focus:ring-2 focus:ring-white/20 transition-all"
                required
              />
            </div>
            <div className="relative">
              <AlertCircle className="absolute left-4 top-1/2 -translate-y-1/2 text-neutral-500 w-5 h-5" />
              <input
                type="password"
                placeholder="Contraseña"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full bg-white/5 border border-white/10 rounded-2xl py-4 pl-12 pr-4 text-white placeholder:text-neutral-600 focus:outline-none focus:ring-2 focus:ring-white/20 transition-all"
                required
              />
            </div>
            <button 
              type="submit"
              className="w-full bg-white text-neutral-900 py-4 rounded-2xl font-bold hover:bg-neutral-100 transition-all shadow-lg"
            >
              {isRegistering ? 'Registrarse' : 'Ingresar'}
            </button>
          </form>

          <div className="flex items-center gap-4 mb-6">
            <div className="flex-1 h-px bg-white/10" />
            <span className="text-neutral-500 text-sm">O continuar con</span>
            <div className="flex-1 h-px bg-white/10" />
          </div>

          <button 
            onClick={login}
            className="w-full bg-white/5 text-white border border-white/10 py-4 rounded-2xl font-bold hover:bg-white/10 transition-all flex items-center justify-center gap-3"
          >
            <img src="https://www.gstatic.com/firebasejs/ui/2.0.0/images/auth/google.svg" className="w-6 h-6" alt="Google" />
            Google
          </button>

          <button 
            onClick={() => setIsRegistering(!isRegistering)}
            className="mt-8 text-neutral-400 hover:text-white transition-all text-sm"
          >
            {isRegistering ? '¿Ya tienes cuenta? Inicia sesión' : '¿No tienes cuenta? Regístrate'}
          </button>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="h-screen w-screen bg-[#1a1a1a] overflow-hidden flex flex-col relative select-none font-sans">
      <Toaster position="top-right" richColors />
      
      {/* Desktop Area */}
      <div className="flex-1 relative p-6 overflow-hidden">
        {/* Wallpaper / Background Effect */}
        <div className={`absolute inset-0 transition-all duration-1000 ${wallpapers[wallpaper as keyof typeof wallpapers] || wallpapers.default}`} />
        <div className="absolute inset-0 opacity-10 pointer-events-none" style={{ backgroundImage: 'radial-gradient(circle at 2px 2px, white 1px, transparent 0)', backgroundSize: '40px 40px' }} />

        {/* Desktop Icons */}
        <div className="grid grid-flow-col grid-rows-6 gap-6 w-fit relative z-10">
          <DesktopIcon icon={<ShoppingCart />} label="Ventas" onClick={() => openApp('pos')} color={themes[theme].pos.main} />
          <DesktopIcon icon={<Package />} label="Inventario" onClick={() => openApp('inventory')} color={themes[theme].inventory.main} />
          <DesktopIcon icon={<History />} label="Historial" onClick={() => openApp('history')} color={themes[theme].history.main} />
          <DesktopIcon icon={<Calculator />} label="Calculadora" onClick={() => openApp('calculator')} color={themes[theme].calculator.main} />
          <DesktopIcon icon={<TrendingUp />} label="Inflación" onClick={() => openApp('inflation')} color={themes[theme].inflation.main} />
          <DesktopIcon icon={<Users />} label="Clientes" onClick={() => openApp('clients')} color={themes[theme].clients.main} />
          <DesktopIcon icon={<Share2 />} label="Simulador" onClick={() => openApp('simulator')} color={themes[theme].simulator.main} />
          <DesktopIcon icon={<FileText />} label="Bloc Notas" onClick={() => openApp('notepad')} color={themes[theme].notepad.main} />
          <DesktopIcon icon={<SettingsIcon />} label="Ajustes" onClick={() => openApp('settings')} color={themes[theme].settings.main} />
        </div>

        {/* Windows Container */}
        <AnimatePresence>
          {(Object.values(windows) as WindowState[]).map(win => win.isOpen && !win.isMinimized && (
            <Window 
              key={win.id}
              id={win.id}
              title={win.id === 'pos' ? 'Punto de Venta' : win.id === 'inventory' ? 'Gestión de Inventario' : win.id === 'history' ? 'Historial de Ventas' : win.id === 'calculator' ? 'Conversor de Divisas' : win.id === 'inflation' ? 'Monitor de Inflación' : win.id === 'notepad' ? 'Bloc de Notas de Precios' : win.id === 'clients' ? 'Gestión de Clientes' : win.id === 'simulator' ? 'Simulador de Ventas' : 'Configuración'}
              zIndex={win.zIndex}
              headerColor={themes[theme][win.id].main}
              windowBg={themes[theme][win.id].window}
              accentColor={themes[theme][win.id].accent}
              isDark={themes[theme].isDark}
              onClose={() => closeApp(win.id)}
              onMinimize={() => minimizeApp(win.id)}
              onFocus={() => focusApp(win.id)}
            >
              {win.id === 'pos' && <POSView products={products} cart={cart} setCart={setCart} clients={clients} settings={settings} themeData={themes[theme].pos} isDark={themes[theme].isDark} showConfirm={showConfirm} setSales={setSales} setDebts={setDebts} />}
              {win.id === 'inventory' && <InventoryView products={products} setProducts={setProducts} settings={settings} themeData={themes[theme].inventory} isDark={themes[theme].isDark} showConfirm={showConfirm} />}
              {win.id === 'history' && <HistoryView sales={sales} themeData={themes[theme].history} isDark={themes[theme].isDark} />}
              {win.id === 'calculator' && <CalculatorView settings={settings} themeData={themes[theme].calculator} isDark={themes[theme].isDark} />}
              {win.id === 'inflation' && <InflationMonitor products={products} settings={settings} themeData={themes[theme].inflation} isDark={themes[theme].isDark} />}
              {win.id === 'notepad' && <NotepadView products={products} settings={settings} themeData={themes[theme].notepad} isDark={themes[theme].isDark} />}
              {win.id === 'clients' && <ClientsView products={products} clients={clients} setClients={setClients} debts={debts} setDebts={setDebts} reminders={reminders} setReminders={setReminders} settings={settings} themeData={themes[theme].clients} isDark={themes[theme].isDark} showConfirm={showConfirm} />}
              {win.id === 'simulator' && <SimulatorView products={products} settings={settings} themeData={themes[theme].simulator} isDark={themes[theme].isDark} />}
              {win.id === 'settings' && <SettingsApp user={user} settings={settings} setSettings={setSettings} logout={logout} wallpaper={wallpaper} setWallpaper={setWallpaper} wallpapers={wallpapers} theme={theme} setTheme={setTheme} themes={themes} themeData={themes[theme].settings} isDark={themes[theme].isDark} showConfirm={showConfirm} />}
            </Window>
          ))}
        </AnimatePresence>
        <AnimatePresence>
          {confirmModal.isOpen && (
            <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
              <motion.div 
                initial={{ scale: 0.9, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.9, opacity: 0 }}
                className={`w-full max-w-md p-6 rounded-[2rem] border shadow-2xl ${themes[theme].isDark ? 'bg-slate-900 border-white/10 text-white' : 'bg-white border-slate-200 text-slate-900'}`}
              >
                <div className="flex items-center gap-3 mb-4">
                  <div className="p-2 rounded-xl bg-red-500/10 text-red-500">
                    <AlertTriangle className="w-6 h-6" />
                  </div>
                  <h3 className="text-xl font-black">{confirmModal.title}</h3>
                </div>
                <p className={`text-sm font-medium mb-8 ${themes[theme].isDark ? 'text-white/60' : 'text-slate-500'}`}>
                  {confirmModal.message}
                </p>
                <div className="flex gap-3">
                  <button 
                    onClick={() => setConfirmModal(prev => ({ ...prev, isOpen: false }))}
                    className={`flex-1 py-3 rounded-xl font-bold transition-all ${themes[theme].isDark ? 'bg-white/5 hover:bg-white/10 text-white' : 'bg-slate-100 hover:bg-slate-200 text-slate-600'}`}
                  >
                    Cancelar
                  </button>
                  <button 
                    onClick={() => { confirmModal.onConfirm(); setConfirmModal(prev => ({ ...prev, isOpen: false })); }}
                    className="flex-1 py-3 rounded-xl bg-red-500 hover:bg-red-600 text-white font-bold shadow-lg shadow-red-500/20 transition-all active:scale-95"
                  >
                    Confirmar
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </div>

      {/* Taskbar */}
      <div className="h-12 bg-black/60 backdrop-blur-2xl border-t border-white/5 flex items-center px-4 relative z-[9999] justify-center">
        <div className="flex items-center gap-1">
          <button className="p-2 hover:bg-white/10 rounded-lg transition-all group active:scale-90">
            <div className="p-1 rounded-md transition-all">
              <svg viewBox="0 0 24 24" className="w-6 h-6 fill-sky-400">
                <path d="M3 3h8.5v8.5H3V3zm10.5 0H22v8.5h-8.5V3zM3 13.5h8.5V22H3v-8.5zm10.5 0H22V22h-8.5v-8.5z" />
              </svg>
            </div>
          </button>
          
          <div className="flex gap-1 items-center py-1">
            {(Object.values(windows) as WindowState[]).map(win => {
              if (!win.isOpen) return null;
              const isActive = win.zIndex === maxZIndex && !win.isMinimized;
              
              return (
                <motion.button 
                  key={win.id}
                  layout
                  onClick={() => handleTaskbarClick(win.id)}
                  whileHover={{ scale: 1.05, backgroundColor: 'rgba(255,255,255,0.1)' }}
                  whileTap={{ scale: 0.95 }}
                  className={`h-10 w-10 rounded-lg flex items-center justify-center transition-all relative group ${
                    isActive 
                      ? 'bg-white/10' 
                      : 'bg-transparent'
                  }`}
                >
                  <div className={`p-1.5 rounded-lg transition-all duration-300 ${win.isMinimized ? 'opacity-40 grayscale-[0.8] scale-90' : 'opacity-100 grayscale-0 scale-100'}`}>
                    <AppIcon id={win.id} className="w-5 h-5 text-white" />
                  </div>
                  
                  {/* Active Indicator Dot */}
                  <div className="absolute bottom-0 left-1/2 -translate-x-1/2">
                    {isActive ? (
                      <motion.div 
                        layoutId="active-dot"
                        className="w-1.5 h-0.5 bg-sky-400 rounded-full shadow-[0_0_8px_rgba(56,189,248,0.5)]" 
                      />
                    ) : !win.isMinimized ? (
                      <div className="w-1 h-0.5 bg-white/40 rounded-full" />
                    ) : null}
                  </div>
                </motion.button>
              );
            })}
          </div>
        </div>

        <div className="absolute right-4 flex items-center gap-4 text-white/80">
          <div className="flex flex-col items-end">
            <span className="text-[11px] font-medium leading-none">{currentTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
            <span className="text-[11px] opacity-60 leading-none mt-1">{currentTime.toLocaleDateString([], { day: '2-digit', month: '2-digit', year: 'numeric' })}</span>
          </div>
          <div className="h-6 w-[1px] bg-white/10" />
          <div className="flex items-center gap-2 bg-white/5 px-3 py-1.5 rounded-md border border-white/5">
            <DollarSign className="w-3 h-3 text-emerald-400" />
            <span className="text-xs font-mono font-bold">{settings.exchangeRate.toFixed(2)}</span>
          </div>
          <div className={`flex items-center gap-2 px-3 py-1.5 rounded-md border transition-all ${
            supabaseStatus === 'connected' ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400' :
            supabaseStatus === 'error' ? 'bg-red-500/10 border-red-500/20 text-red-400' :
            supabaseStatus === 'no-config' ? 'bg-amber-500/10 border-amber-500/20 text-amber-400' :
            'bg-white/5 border-white/5 text-white/40'
          }`}>
            <div className={`w-1.5 h-1.5 rounded-full ${
              supabaseStatus === 'connected' ? 'bg-emerald-400 animate-pulse' :
              supabaseStatus === 'error' ? 'bg-red-400' :
              supabaseStatus === 'no-config' ? 'bg-amber-400' :
              'bg-white/20'
            }`} />
            <span className="text-[10px] font-bold uppercase tracking-widest">
              {supabaseStatus === 'no-config' ? 'Supabase (Sin Config)' : 'Supabase'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

function DesktopIcon({ icon, label, onClick, color }: { icon: React.ReactNode, label: string, onClick: () => void, color: string }) {
  return (
    <motion.button 
      whileHover={{ scale: 1.05, backgroundColor: 'rgba(255,255,255,0.1)' }}
      whileTap={{ scale: 0.95 }}
      onClick={onClick}
      className="flex flex-col items-center gap-2 p-2 rounded-lg transition-all group w-24"
    >
      <div className={`p-4 rounded-xl text-white transition-all duration-300 relative overflow-hidden`}>
        <div className={`absolute inset-0 ${color} opacity-80 group-hover:opacity-100 transition-opacity`} />
        <div className="absolute inset-0 bg-gradient-to-br from-white/20 to-transparent opacity-50" />
        {React.cloneElement(icon as React.ReactElement, { className: 'w-8 h-8 relative z-10 drop-shadow-md' })}
      </div>
      <span className="text-white text-[11px] font-medium tracking-wide text-shadow-sm text-center leading-tight">{label}</span>
    </motion.button>
  );
}

function AppIcon({ id, className }: { id: AppId, className?: string }) {
  switch (id) {
    case 'pos': return <ShoppingCart className={className} />;
    case 'inventory': return <Package className={className} />;
    case 'history': return <History className={className} />;
    case 'calculator': return <Calculator className={className} />;
    case 'inflation': return <TrendingUp className={className} />;
    case 'notepad': return <FileText className={className} />;
    case 'clients': return <Users className={className} />;
    case 'simulator': return <Share2 className={className} />;
    case 'settings': return <SettingsIcon className={className} />;
    default: return null;
  }
}

interface WindowProps {
  key?: React.Key;
  id: AppId;
  title: string;
  children: React.ReactNode;
  onClose: () => void;
  onMinimize: () => void;
  onFocus: () => void;
  zIndex: number;
  headerColor: string;
  windowBg: string;
  accentColor: string;
  isDark: boolean;
}

function Window({ id, title, children, onClose, onMinimize, onFocus, zIndex, headerColor, windowBg, accentColor, isDark }: WindowProps) {
  const dragControls = useDragControls();

  return (
    <motion.div 
      initial={{ opacity: 0, scale: 0.95, y: 20 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.95, y: 20 }}
      transition={{ type: 'spring', damping: 25, stiffness: 200 }}
      drag
      dragControls={dragControls}
      dragListener={false}
      dragMomentum={false}
      onPointerDown={onFocus}
      className={`absolute ${windowBg} ${isDark ? 'bg-gradient-to-b from-slate-900/40 to-black/60' : 'bg-gradient-to-b from-white/95 to-slate-50/95'} backdrop-blur-3xl rounded-2xl shadow-[0_30px_100px_rgba(0,0,0,0.4)] border-2 ${isDark ? 'border-white/10' : 'border-slate-300/50'} flex flex-col overflow-hidden transition-all duration-500`}
      style={{ 
        zIndex, 
        width: id === 'pos' ? '96%' : '88%', 
        height: '92%',
        left: id === 'pos' ? '2%' : '6%',
        top: '2%',
        boxShadow: isDark 
          ? '0 0 0 1px rgba(255,255,255,0.05), 0 20px 50px rgba(0,0,0,0.5)' 
          : '0 0 0 1px rgba(255,255,255,0.8), 0 20px 50px rgba(0,0,0,0.1)'
      }}
    >
      {/* Window Header */}
      <div 
        onPointerDown={(e) => dragControls.start(e)}
        className={`h-12 ${isDark ? 'bg-white/5' : 'bg-slate-100/80'} backdrop-blur-xl border-b ${isDark ? 'border-white/10' : 'border-slate-300/40'} flex items-center px-5 cursor-default shrink-0 justify-between relative select-none`}
      >
        <div className="flex items-center gap-3">
          <div className={`p-1.5 rounded-lg ${headerColor} shadow-lg`}>
            <AppIcon id={id} className="w-4 h-4 text-white" />
          </div>
          <span className={`text-sm font-bold tracking-tight ${isDark ? 'text-white/90' : 'text-slate-800'}`}>{title}</span>
        </div>

        <div className="flex items-center gap-1">
          <button 
            onClick={(e) => { e.stopPropagation(); onMinimize(); }} 
            className={`w-8 h-8 rounded-full flex items-center justify-center transition-all ${isDark ? 'hover:bg-white/10' : 'hover:bg-slate-200'}`}
            title="Minimizar"
          >
            <div className={`w-3 h-[2px] rounded-full ${isDark ? 'bg-white/60' : 'bg-slate-600'}`} />
          </button>
          <button 
            onClick={(e) => { e.stopPropagation(); onClose(); }} 
            className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-red-500 transition-all group"
            title="Cerrar"
          >
            <X className={`w-4 h-4 transition-colors ${isDark ? 'text-white/60 group-hover:text-white' : 'text-slate-600 group-hover:text-white'}`} />
          </button>
        </div>
      </div>

      {/* Window Content */}
      <div className={`flex-1 overflow-y-auto p-8 ${isDark ? 'bg-black/20' : 'bg-white/10'} relative z-10 custom-scrollbar`}>
        {children}
      </div>
    </motion.div>
  );
}

function ClientsView({ products, clients, setClients, debts, setDebts, reminders, setReminders, settings, themeData, isDark, showConfirm }: { products: Product[], clients: Client[], setClients: any, debts: Debt[], setDebts: any, reminders: Reminder[], setReminders: any, settings: Settings, themeData: any, isDark: boolean, showConfirm: (title: string, message: string, onConfirm: () => void) => void }) {
  const [search, setSearch] = useState('');
  const [isAdding, setIsAdding] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [selectedClient, setSelectedClient] = useState<Client | null>(null);
  const [selectedDebtIds, setSelectedDebtIds] = useState<string[]>([]);
  const [surchargePercent, setSurchargePercent] = useState(0);
  const [showOnlyWithDebt, setShowOnlyWithDebt] = useState(false);

  // Reminder states
  const [isScheduling, setIsScheduling] = useState(false);
  const [reminderFreq, setReminderFreq] = useState<'once' | 'daily' | 'weekly' | 'monthly'>('once');
  const [reminderMethod, setReminderMethod] = useState<'app' | 'email'>('app');
  const [reminderDate, setReminderDate] = useState('');
  const [reminderMsg, setReminderMsg] = useState('');
  const [expandedDates, setExpandedDates] = useState<string[]>([]);

  const clientsWithDebtsMap = useMemo(() => {
    const map = new Map<string, number>();
    debts.forEach(d => {
      if (d.status === 'pending') {
        const current = map.get(d.clientId) || 0;
        map.set(d.clientId, current + (d.unitPriceUsdAtTime * d.quantity));
      }
    });
    return map;
  }, [debts]);

  const filteredClients = useMemo(() => {
    return clients.filter(c => {
      const matchesSearch = c.name.toLowerCase().includes(search.toLowerCase()) || c.phone.includes(search);
      const hasDebt = clientsWithDebtsMap.has(c.id);
      return matchesSearch && (!showOnlyWithDebt || hasDebt);
    });
  }, [clients, search, showOnlyWithDebt, clientsWithDebtsMap]);

  const clientDebts = useMemo(() => {
    if (!selectedClient) return [];
    return debts.filter(d => d.clientId === selectedClient.id && d.status === 'pending');
  }, [debts, selectedClient]);

  const debtsByDate = useMemo(() => {
    const groups: { [date: string]: { [saleId: string]: Debt[] } } = {};
    clientDebts.forEach(debt => {
      const date = parseDate(debt.timestamp).toLocaleDateString();
      const saleId = debt.saleId || 'otros';
      if (!groups[date]) groups[date] = {};
      if (!groups[date][saleId]) groups[date][saleId] = [];
      groups[date][saleId].push(debt);
    });
    // Sort dates descending
    const sortedEntries = (Object.entries(groups) as [string, { [saleId: string]: Debt[] }][]).sort((a, b) => {
      const firstDebtA = a[1][Object.keys(a[1])[0]][0];
      const firstDebtB = b[1][Object.keys(b[1])[0]][0];
      return parseDate(firstDebtB.timestamp).getTime() - parseDate(firstDebtA.timestamp).getTime();
    });
    return sortedEntries;
  }, [clientDebts]);

  const clientReminders = useMemo(() => {
    if (!selectedClient) return [];
    return reminders.filter(r => r.clientId === selectedClient.id);
  }, [reminders, selectedClient]);

  const saveClient = async () => {
    if (!name) return toast.error('Nombre es obligatorio');
    try {
      const clientId = crypto.randomUUID();
      const newClient = { id: clientId, name, phone, email, address, createdAt: new Date().toISOString() };
      await supabaseService.saveClient(newClient);
      setClients((prev: Client[]) => [...prev, newClient]);
      toast.success('Cliente registrado');
      setIsAdding(false);
      setName(''); setPhone(''); setEmail(''); setAddress('');
    } catch (error) {
      console.error('Error saving client:', error);
      toast.error('Error al registrar cliente');
    }
  };

  const scheduleReminder = async () => {
    if (!selectedClient) return;
    if (!reminderDate) return toast.error('Selecciona una fecha');
    
    try {
      const reminderId = crypto.randomUUID();
      const newReminder = {
        id: reminderId,
        clientId: selectedClient.id,
        frequency: reminderFreq,
        nextRun: new Date(reminderDate).toISOString(),
        status: 'active' as const,
        message: reminderMsg || `Recordatorio de pago para ${selectedClient.name}`,
        createdAt: new Date().toISOString()
      };
      await supabaseService.saveReminder(newReminder);
      setReminders((prev: Reminder[]) => [...prev, newReminder]);
      toast.success('Recordatorio programado');
      setIsScheduling(false);
      setReminderMsg('');
      setReminderDate('');
    } catch (error) {
      console.error('Error scheduling reminder:', error);
      toast.error('Error al programar recordatorio');
    }
  };

  const deleteReminder = async (id: string) => {
    showConfirm(
      'Eliminar Recordatorio',
      '¿Estás seguro de que deseas eliminar este recordatorio?',
      async () => {
        try {
          await supabase.from('reminders').delete().eq('id', id);
          setReminders((prev: Reminder[]) => prev.filter(r => r.id !== id));
          toast.success('Recordatorio eliminado');
        } catch (error) {
          console.error('Error deleting reminder:', error);
          toast.error('Error al eliminar recordatorio');
        }
      }
    );
  };

  const deleteClient = async (id: string) => {
    showConfirm(
      'Eliminar Cliente',
      '¿Estás seguro de que deseas eliminar este cliente? Esta acción no se puede deshacer.',
      async () => {
        try {
          await supabase.from('clients').delete().eq('id', id);
          setClients((prev: Client[]) => prev.filter(c => c.id !== id));
          toast.success('Cliente eliminado');
          setSelectedClient(null);
        } catch (error) {
          console.error('Error deleting client:', error);
          toast.error('Error al eliminar cliente');
        }
      }
    );
  };

  const selectedTotalUsd = useMemo(() => {
    return clientDebts
      .filter(d => selectedDebtIds.includes(d.id))
      .reduce((acc, d) => acc + (d.unitPriceUsdAtTime * d.quantity), 0);
  }, [clientDebts, selectedDebtIds]);

  const selectedTotalUsdCurrent = useMemo(() => {
    return clientDebts
      .filter(d => selectedDebtIds.includes(d.id))
      .reduce((acc, d) => {
        const product = products.find(p => p.id === d.productId);
        const currentPrice = product ? product.unitPriceUsd : d.unitPriceUsdAtTime;
        return acc + (currentPrice * d.quantity);
      }, 0);
  }, [clientDebts, selectedDebtIds, products]);

  const selectedTotalBsCurrent = useMemo(() => {
    return clientDebts
      .filter(d => selectedDebtIds.includes(d.id))
      .reduce((acc, d) => {
        const product = products.find(p => p.id === d.productId);
        const currentPriceBs = product ? product.unitPriceBs : d.unitPriceBsAtTime;
        const itemTotalBs = currentPriceBs * d.quantity;
        // Round to nearest 10 if weighted to avoid decimals and small change
        const roundedItemTotalBs = (d.isWeighted || product?.isWeighted) ? Math.round(itemTotalBs / 10) * 10 : itemTotalBs;
        return acc + roundedItemTotalBs;
      }, 0);
  }, [clientDebts, selectedDebtIds, products]);

  const surchargeAmountUsd = selectedTotalUsdCurrent * (surchargePercent / 100);
  const finalTotalUsd = selectedTotalUsdCurrent + surchargeAmountUsd;
  
  // Final total in BS also rounded to nearest 10 for consistency
  const finalTotalBs = Math.round((selectedTotalBsCurrent + (selectedTotalBsCurrent * (surchargePercent / 100))) / 10) * 10;

  const generateReceipt = () => {
    const doc = new jsPDF();
    doc.setFontSize(18);
    doc.text('RECIBO DE PAGO', 105, 20, { align: 'center' });
    doc.setFontSize(10);
    doc.text(`Cliente: ${selectedClient?.name}`, 20, 35);
    doc.text(`Teléfono: ${selectedClient?.phone}`, 20, 40);
    doc.text(`Fecha: ${new Date().toLocaleString()}`, 20, 45);

    const tableData = clientDebts
      .filter(d => selectedDebtIds.includes(d.id))
      .map(d => {
        const product = products.find(p => p.id === d.productId);
        const currentPriceUsd = product ? product.unitPriceUsd : d.unitPriceUsdAtTime;
        return [
          parseDate(d.timestamp).toLocaleDateString(),
          d.productName,
          d.quantity,
          `$${currentPriceUsd.toFixed(2)}`,
          `$${(currentPriceUsd * d.quantity).toFixed(2)}`
        ];
      });

    autoTable(doc, {
      startY: 55,
      head: [['Fecha', 'Producto', 'Cant', 'Precio Unit', 'Subtotal']],
      body: tableData,
      theme: 'grid',
      headStyles: { fillColor: [79, 70, 229] }
    });

    const finalY = (doc as any).lastAutoTable.finalY + 10;
    doc.setFontSize(10);
    doc.text(`Subtotal: $${selectedTotalUsdCurrent.toFixed(2)}`, 140, finalY);
    doc.text(`Recargo (${surchargePercent}%): $${surchargeAmountUsd.toFixed(2)}`, 140, finalY + 7);
    doc.setFontSize(12);
    doc.setFont('helvetica', 'bold');
    doc.text(`TOTAL A PAGAR: $${finalTotalUsd.toFixed(2)}`, 140, finalY + 17);
    doc.text(`TOTAL EN BS: ${finalTotalBs.toFixed(0)} BS`, 140, finalY + 25);

    doc.save(`Recibo_${selectedClient?.name}_${Date.now()}.pdf`);
    toast.success('Recibo generado');
  };

  const finalizePayment = async () => {
    if (selectedDebtIds.length === 0) return toast.error('Selecciona deudas a pagar');
    
    showConfirm(
      'Liquidar Deudas',
      `¿Estás seguro de que deseas liquidar ${selectedDebtIds.length} deudas seleccionadas?`,
      async () => {
        try {
          const updatedDebts = [...debts];
          for (const id of selectedDebtIds) {
            const debtIndex = updatedDebts.findIndex(d => d.id === id);
            if (debtIndex === -1) continue;
            
            const debt = updatedDebts[debtIndex];
            const updatedDebt = {
              ...debt,
              status: 'paid' as const,
              paidAt: new Date().toISOString(),
              surcharge: surchargePercent
            };
            
            await supabaseService.saveDebt(updatedDebt);
            updatedDebts[debtIndex] = updatedDebt;
          }
          setDebts(updatedDebts);
          toast.success('Pago registrado con éxito');
          setSelectedDebtIds([]);
        } catch (error) {
          console.error('Error finalizing payment:', error);
          toast.error('Error al liquidar deudas');
        }
      }
    );
  };

  const toggleDebtSelection = (id: string) => {
    setSelectedDebtIds(prev => prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]);
  };

  const selectAllDebts = () => {
    setSelectedDebtIds(clientDebts.map(d => d.id));
  };

  const selectDebtsByDate = (dateStr: string) => {
    const ids = clientDebts
      .filter(d => parseDate(d.timestamp).toLocaleDateString() === dateStr)
      .map(d => d.id);
    setSelectedDebtIds(prev => Array.from(new Set([...prev, ...ids])));
  };

  return (
    <div className="flex flex-col gap-6 h-full">
      <div className="flex flex-col lg:flex-row gap-6 flex-1 overflow-hidden">
        {/* Clients List */}
        <div className="w-full lg:w-80 flex flex-col gap-4 overflow-hidden">
          <div className="flex items-center justify-between">
            <h3 className={`text-xl font-black ${isDark ? 'text-white' : 'text-slate-800'}`}>Clientes</h3>
            <button 
              onClick={() => setIsAdding(!isAdding)}
              className={`p-2 rounded-xl ${themeData.button} text-white shadow-lg active:scale-95 transition-all`}
            >
              {isAdding ? <X className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
            </button>
          </div>

          <div className="flex flex-col gap-2">
            <div className="relative">
              <Search className={`absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 ${isDark ? 'text-white/40' : 'text-slate-500'}`} />
              <input 
                type="text" 
                placeholder="Buscar cliente..." 
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className={`w-full pl-10 pr-4 py-2.5 ${themeData.input} border ${themeData.border} rounded-xl outline-none text-sm font-medium ${isDark ? 'text-white' : 'text-slate-800'}`}
              />
            </div>
            <button 
              onClick={() => setShowOnlyWithDebt(!showOnlyWithDebt)}
              className={`flex items-center justify-center gap-2 py-2 rounded-xl border transition-all text-[10px] font-black uppercase tracking-widest ${showOnlyWithDebt ? 'bg-red-500 border-red-500 text-white shadow-lg' : `${themeData.card} ${themeData.border} ${isDark ? 'text-white/60' : 'text-slate-500'} hover:border-red-400`}`}
            >
              <AlertCircle className="w-3 h-3" />
              {showOnlyWithDebt ? "Viendo solo deudores" : "Filtrar por deudores"}
            </button>
          </div>

          <div className="flex-1 overflow-y-auto pr-2 custom-scrollbar space-y-2">
            {isAdding && (
              <motion.div 
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                className={`${themeData.card} p-4 rounded-2xl border ${themeData.border} space-y-3 shadow-xl`}
              >
                <input placeholder="Nombre Completo" value={name} onChange={e => setName(e.target.value)} className={`w-full p-2 text-xs rounded-lg ${themeData.input} border ${themeData.border} outline-none ${isDark ? 'text-white' : 'text-slate-800'}`} />
                <input placeholder="Teléfono" value={phone} onChange={e => setPhone(e.target.value)} className={`w-full p-2 text-xs rounded-lg ${themeData.input} border ${themeData.border} outline-none ${isDark ? 'text-white' : 'text-slate-800'}`} />
                <input placeholder="Email (Opcional)" value={email} onChange={e => setEmail(e.target.value)} className={`w-full p-2 text-xs rounded-lg ${themeData.input} border ${themeData.border} outline-none ${isDark ? 'text-white' : 'text-slate-800'}`} />
                <textarea placeholder="Dirección" value={address} onChange={e => setAddress(e.target.value)} className={`w-full p-2 text-xs rounded-lg ${themeData.input} border ${themeData.border} outline-none h-16 ${isDark ? 'text-white' : 'text-slate-800'}`} />
                <button onClick={saveClient} className={`w-full py-2 rounded-lg ${themeData.button} text-white text-xs font-bold shadow-md`}>Guardar Cliente</button>
              </motion.div>
            )}

            {filteredClients.map(client => {
              const debtAmount = clientsWithDebtsMap.get(client.id);
              return (
                <button 
                  key={client.id}
                  onClick={() => setSelectedClient(client)}
                  className={`w-full p-4 rounded-2xl border transition-all text-left flex flex-col gap-1 relative overflow-hidden ${selectedClient?.id === client.id ? `${themeData.button} text-white shadow-lg` : `${themeData.card} ${themeData.border} ${isDark ? 'text-white' : 'text-slate-800'} hover:border-indigo-400`}`}
                >
                  <div className="flex justify-between items-start">
                    <span className="font-bold text-sm">{client.name}</span>
                    {debtAmount !== undefined && (
                      <div className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-tighter ${selectedClient?.id === client.id ? 'bg-white/20 text-white' : 'bg-red-500 text-white'}`}>
                        {(debtAmount * settings.exchangeRate).toFixed(0)} BS
                      </div>
                    )}
                  </div>
                  <span className={`text-[10px] font-medium ${selectedClient?.id === client.id ? 'text-white/70' : isDark ? 'text-slate-400' : 'text-slate-600'}`}>{client.phone}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Client Details & Debts */}
        <div className="flex-1 flex flex-col gap-6 overflow-hidden">
          {selectedClient ? (
            <>
              <div className={`${themeData.card} p-6 rounded-[2rem] border ${themeData.border} shadow-xl flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4`}>
                <div>
                  <h2 className={`text-2xl font-black ${isDark ? 'text-white' : 'text-slate-800'}`}>{selectedClient.name}</h2>
                  <div className="flex gap-4 mt-1">
                    <span className={`text-xs font-bold ${isDark ? 'text-white/40' : 'text-slate-400'}`}>{selectedClient.phone}</span>
                    <span className={`text-xs font-bold ${isDark ? 'text-white/40' : 'text-slate-400'}`}>{selectedClient.email || 'Sin email'}</span>
                  </div>
                  <button 
                    onClick={() => deleteClient(selectedClient.id)}
                    className="mt-4 flex items-center gap-2 text-red-500 hover:text-red-600 text-[10px] font-black uppercase tracking-widest transition-colors"
                  >
                    <Trash2 className="w-3 h-3" /> Eliminar Cliente
                  </button>
                </div>
                <div className="text-right">
                  <p className={`text-[10px] font-bold uppercase tracking-widest ${isDark ? 'text-white/30' : 'text-slate-300'}`}>Deuda Total Pendiente</p>
                  <p className={`text-2xl font-mono font-black ${isDark ? 'text-white' : 'text-slate-900'}`}>
                    {clientDebts.reduce((acc, d) => acc + (d.unitPriceBsAtTime * d.quantity), 0).toFixed(0)} BS
                  </p>
                  <p className={`text-xs font-bold ${isDark ? 'text-white/40' : 'text-slate-400'}`}>
                    ${clientDebts.reduce((acc, d) => acc + (d.unitPriceUsdAtTime * d.quantity), 0).toFixed(2)} USD
                  </p>
                </div>
              </div>

              <div className="flex-1 flex flex-col lg:flex-row gap-6 overflow-hidden">
                {/* Debt Items & Reminders */}
                <div className="flex-1 flex flex-col gap-6 overflow-hidden">
                  {/* Debt Items */}
                  <div className="flex-1 flex flex-col gap-4 overflow-hidden">
                    <div className="flex items-center justify-between">
                      <h4 className={`text-sm font-black uppercase tracking-widest ${isDark ? 'text-white/60' : 'text-slate-500'}`}>Artículos Pendientes</h4>
                      <button onClick={selectAllDebts} className={`text-[10px] font-bold underline ${isDark ? 'text-white/40' : 'text-slate-400'}`}>Seleccionar Todo</button>
                    </div>

                    <div className="flex-1 overflow-y-auto pr-2 custom-scrollbar space-y-4">
                      {clientDebts.length === 0 ? (
                        <div className="flex flex-col items-center justify-center h-full opacity-30">
                          <Check className="w-12 h-12 mb-2" />
                          <p className="text-sm font-bold">Sin deudas pendientes</p>
                        </div>
                      ) : (
                        (debtsByDate as [string, { [saleId: string]: Debt[] }][]).map(([date, sales]) => {
                          const isExpanded = expandedDates.includes(date);
                          const allDebtsInDate = (Object.values(sales) as Debt[][]).flat();
                          const allSelected = allDebtsInDate.every(d => selectedDebtIds.includes(d.id));
                          const totalDateUsd = allDebtsInDate.reduce((acc, d) => acc + (d.unitPriceUsdAtTime * d.quantity), 0);
                          const totalDateBs = allDebtsInDate.reduce((acc, d) => acc + (d.unitPriceBsAtTime * d.quantity), 0);

                          return (
                            <div key={date} className={`rounded-3xl border transition-all overflow-hidden ${isExpanded ? `${themeData.card} ${themeData.border} shadow-lg` : 'border-transparent hover:bg-white/5'}`}>
                              <div 
                                onClick={() => setExpandedDates(prev => prev.includes(date) ? prev.filter(d => d !== date) : [...prev, date])}
                                className="p-4 flex items-center justify-between cursor-pointer"
                              >
                                <div className="flex items-center gap-4">
                                  <div className={`w-10 h-10 rounded-2xl flex items-center justify-center ${isDark ? 'bg-white/5' : 'bg-slate-100'}`}>
                                    <Calendar className={`w-5 h-5 ${isDark ? 'text-white/40' : 'text-slate-400'}`} />
                                  </div>
                                  <div>
                                    <h5 className={`font-black text-sm ${isDark ? 'text-white' : 'text-slate-800'}`}>{date}</h5>
                                    <p className={`text-[10px] font-bold ${isDark ? 'text-white/40' : 'text-slate-400'}`}>
                                      {allDebtsInDate.length} {allDebtsInDate.length === 1 ? 'artículo' : 'artículos'}
                                    </p>
                                  </div>
                                </div>

                                <div className="flex items-center gap-4">
                                  <div className="text-right">
                                    <p className={`text-[10px] font-bold uppercase tracking-widest ${isDark ? 'text-white/30' : 'text-slate-400'}`}>Total Día</p>
                                    <p className={`font-mono font-black text-sm ${isDark ? 'text-white' : 'text-slate-900'}`}>{totalDateBs.toFixed(0)} BS</p>
                                    <p className={`text-[10px] font-mono font-bold ${isDark ? 'text-white/40' : 'text-slate-400'}`}>${totalDateUsd.toFixed(2)} USD</p>
                                  </div>
                                  <div className={`p-2 rounded-xl transition-transform ${isExpanded ? 'rotate-180' : ''} ${isDark ? 'bg-white/5' : 'bg-slate-100'}`}>
                                    <ChevronDown className={`w-4 h-4 ${isDark ? 'text-white/40' : 'text-slate-400'}`} />
                                  </div>
                                </div>
                              </div>

                              <AnimatePresence>
                                {isExpanded && (
                                  <motion.div 
                                    initial={{ height: 0, opacity: 0 }}
                                    animate={{ height: 'auto', opacity: 1 }}
                                    exit={{ height: 0, opacity: 0 }}
                                    className="px-4 pb-4 space-y-6"
                                  >
                                    {(Object.entries(sales) as [string, Debt[]][]).map(([saleId, debtsInGroup]) => (
                                      <div key={saleId} className="space-y-3">
                                        <div className="flex items-center gap-3 px-2">
                                          <div className={`h-px flex-1 ${isDark ? 'bg-white/10' : 'bg-slate-200'}`} />
                                          <div className="flex flex-col items-center gap-1">
                                            <span className={`text-[9px] font-black uppercase tracking-widest ${isDark ? 'text-white/30' : 'text-slate-400'}`}>
                                              {saleId === 'otros' ? 'Otros Cargos' : `Compra #${saleId.slice(-6).toUpperCase()}`}
                                            </span>
                                            <button 
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                const allInGroupSelected = debtsInGroup.every(d => selectedDebtIds.includes(d.id));
                                                if (allInGroupSelected) {
                                                  setSelectedDebtIds(prev => prev.filter(id => !debtsInGroup.some(d => d.id === id)));
                                                } else {
                                                  const newIds = debtsInGroup.map(d => d.id);
                                                  setSelectedDebtIds(prev => Array.from(new Set([...prev, ...newIds])));
                                                }
                                              }}
                                              className={`text-[8px] font-bold uppercase px-2 py-0.5 rounded-full border transition-all ${
                                                debtsInGroup.every(d => selectedDebtIds.includes(d.id))
                                                  ? 'bg-indigo-500 border-indigo-500 text-white'
                                                  : `${isDark ? 'border-white/10 text-white/40 hover:text-white/60' : 'border-slate-200 text-slate-400 hover:text-slate-600'}`
                                              }`}
                                            >
                                              {debtsInGroup.every(d => selectedDebtIds.includes(d.id)) ? 'Deseleccionar Compra' : 'Seleccionar Compra'}
                                            </button>
                                          </div>
                                          <div className={`h-px flex-1 ${isDark ? 'bg-white/10' : 'bg-slate-200'}`} />
                                        </div>
                                        
                                        <div className="space-y-2">
                                          {debtsInGroup.map(debt => (
                                            <div 
                                              key={debt.id}
                                              onClick={() => toggleDebtSelection(debt.id)}
                                              className={`p-4 rounded-2xl border cursor-pointer transition-all flex items-center gap-4 ${selectedDebtIds.includes(debt.id) ? 'bg-indigo-500/10 border-indigo-500' : `${themeData.card} ${themeData.border}`}`}
                                            >
                                              <div className={`w-5 h-5 rounded-md border-2 flex items-center justify-center transition-all ${selectedDebtIds.includes(debt.id) ? 'bg-indigo-500 border-indigo-500' : 'border-slate-300'}`}>
                                                {selectedDebtIds.includes(debt.id) && <Check className="w-3 h-3 text-white" />}
                                              </div>
                                              <div className="flex-1">
                                                <div className="flex justify-between items-start">
                                                  <h5 className={`font-bold text-sm ${isDark ? 'text-white' : 'text-slate-800'}`}>{debt.productName}</h5>
                                                  <span className={`text-[10px] font-mono ${isDark ? 'text-white/40' : 'text-slate-400'}`}>{parseDate(debt.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                                                </div>
                                                <div className="flex justify-between items-end mt-1">
                                                  <span className={`text-xs ${isDark ? 'text-white/60' : 'text-slate-500'}`}>{debt.quantity} unidades x {debt.unitPriceBsAtTime.toFixed(0)} BS (${debt.unitPriceUsdAtTime.toFixed(2)})</span>
                                                  <div className="text-right">
                                                    <span className={`font-mono font-black text-sm block ${isDark ? 'text-white' : 'text-slate-900'}`}>{(debt.unitPriceBsAtTime * debt.quantity).toFixed(0)} BS</span>
                                                    <span className={`text-[10px] font-mono font-bold ${isDark ? 'text-white/40' : 'text-slate-400'}`}>${(debt.unitPriceUsdAtTime * debt.quantity).toFixed(2)} USD</span>
                                                  </div>
                                                </div>
                                              </div>
                                            </div>
                                          ))}
                                        </div>
                                      </div>
                                    ))}
                                  </motion.div>
                                )}
                              </AnimatePresence>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>

                  {/* Reminders Section */}
                  <div className="h-64 flex flex-col gap-4 overflow-hidden">
                    <div className="flex items-center justify-between">
                      <h4 className={`text-sm font-black uppercase tracking-widest ${isDark ? 'text-white/60' : 'text-slate-500'}`}>Recordatorios de Pago</h4>
                      <button 
                        onClick={() => setIsScheduling(!isScheduling)}
                        className={`p-2 rounded-xl ${themeData.button} text-white shadow-lg active:scale-95 transition-all flex items-center gap-2 text-[10px] font-bold`}
                      >
                        <Bell className="w-3 h-3" /> {isScheduling ? 'Cancelar' : 'Programar'}
                      </button>
                    </div>

                    <div className="flex-1 overflow-y-auto pr-2 custom-scrollbar space-y-3">
                      {isScheduling && (
                        <motion.div 
                          initial={{ opacity: 0, y: -10 }}
                          animate={{ opacity: 1, y: 0 }}
                          className={`${themeData.card} p-4 rounded-2xl border ${themeData.border} space-y-3 shadow-xl`}
                        >
                          <div className="grid grid-cols-2 gap-3">
                            <div className="space-y-1">
                              <label className="text-[10px] font-bold text-slate-400 uppercase">Frecuencia</label>
                              <select 
                                value={reminderFreq} 
                                onChange={e => setReminderFreq(e.target.value as any)}
                                className={`w-full p-2 text-xs rounded-lg ${themeData.input} border ${themeData.border} outline-none ${isDark ? 'text-white' : 'text-slate-800'}`}
                              >
                                <option value="once">Una vez</option>
                                <option value="daily">Diario</option>
                                <option value="weekly">Semanal</option>
                                <option value="monthly">Mensual</option>
                              </select>
                            </div>
                            <div className="space-y-1">
                              <label className="text-[10px] font-bold text-slate-400 uppercase">Método</label>
                              <select 
                                value={reminderMethod} 
                                onChange={e => setReminderMethod(e.target.value as any)}
                                className={`w-full p-2 text-xs rounded-lg ${themeData.input} border ${themeData.border} outline-none ${isDark ? 'text-white' : 'text-slate-800'}`}
                              >
                                <option value="app">Notificación App</option>
                                <option value="email">Email</option>
                              </select>
                            </div>
                          </div>
                          <div className="space-y-1">
                            <label className="text-[10px] font-bold text-slate-400 uppercase">Fecha y Hora</label>
                            <input 
                              type="datetime-local" 
                              value={reminderDate} 
                              onChange={e => setReminderDate(e.target.value)}
                              className={`w-full p-2 text-xs rounded-lg ${themeData.input} border ${themeData.border} outline-none ${isDark ? 'text-white' : 'text-slate-800'}`} 
                            />
                          </div>
                          <input 
                            placeholder="Mensaje personalizado (opcional)" 
                            value={reminderMsg} 
                            onChange={e => setReminderMsg(e.target.value)} 
                            className={`w-full p-2 text-xs rounded-lg ${themeData.input} border ${themeData.border} outline-none ${isDark ? 'text-white' : 'text-slate-800'}`} 
                          />
                          <button onClick={scheduleReminder} className={`w-full py-2 rounded-lg ${themeData.button} text-white text-xs font-bold shadow-md`}>Programar Recordatorio</button>
                        </motion.div>
                      )}

                      {clientReminders.length === 0 && !isScheduling ? (
                        <p className="text-[10px] font-bold text-slate-400 italic">No hay recordatorios programados.</p>
                      ) : (
                        clientReminders.map(reminder => (
                          <div key={reminder.id} className={`p-3 rounded-xl border ${themeData.border} ${isDark ? 'bg-white/5' : 'bg-slate-50/50'} flex justify-between items-center`}>
                            <div className="flex items-center gap-3">
                              <div className={`p-2 rounded-lg ${reminder.status === 'active' ? 'bg-green-500/10 text-green-500' : 'bg-slate-500/10 text-slate-500'}`}>
                                {reminder.method === 'app' ? <Bell className="w-3 h-3" /> : <Mail className="w-3 h-3" />}
                              </div>
                              <div>
                                <p className={`text-[10px] font-bold ${isDark ? 'text-white' : 'text-slate-800'}`}>{reminder.message}</p>
                                <div className="flex gap-2 items-center mt-0.5">
                                  <span className="text-[9px] text-slate-400 flex items-center gap-1"><Clock className="w-2 h-2" /> {reminder.nextRun ? parseDate(reminder.nextRun).toLocaleString() : 'Pendiente...'}</span>
                                  <span className={`text-[8px] px-1.5 py-0.5 rounded-full font-black uppercase ${reminder.frequency === 'once' ? 'bg-blue-500/10 text-blue-500' : 'bg-purple-500/10 text-purple-500'}`}>{reminder.frequency}</span>
                                </div>
                              </div>
                            </div>
                            <button onClick={() => deleteReminder(reminder.id)} className="p-1.5 text-slate-400 hover:text-red-500 transition-colors">
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>

                {/* Payment Summary */}
                <div className={`w-full lg:w-80 ${themeData.card} rounded-[2rem] border ${themeData.border} shadow-2xl flex flex-col overflow-hidden`}>
                  <div className="p-6 border-b border-slate-100 bg-slate-50/50">
                    <h4 className="text-xs font-black uppercase tracking-widest text-slate-500">Resumen de Pago</h4>
                  </div>
                  
                  <div className="p-6 flex-1 space-y-6 overflow-y-auto custom-scrollbar">
                    <div className="space-y-3">
                      <div className="flex justify-between text-xs">
                        <span className="text-slate-400">Items Seleccionados:</span>
                        <span className="font-bold">{selectedDebtIds.length}</span>
                      </div>
                      <div className="flex justify-between text-xs">
                        <span className="text-slate-400">Subtotal (Original):</span>
                        <span className="font-mono font-bold">${selectedTotalUsd.toFixed(2)}</span>
                      </div>
                      <div className="flex justify-between text-xs text-indigo-600 font-bold">
                        <span className="flex items-center gap-1"><TrendingUp className="w-3 h-3" /> Ajuste Inflación:</span>
                        <span className="font-mono">${selectedTotalUsdCurrent.toFixed(2)}</span>
                      </div>
                    </div>

                    <div className="space-y-3 pt-4 border-t border-slate-100">
                      <label className="text-[10px] font-bold text-slate-400 uppercase block">Recargo por Tiempo</label>
                      <div className="grid grid-cols-3 gap-2">
                        {[0, 5, 10, 15, 20, 50, 100].map(p => (
                          <button 
                            key={p}
                            onClick={() => setSurchargePercent(p)}
                            className={`py-2 rounded-lg text-[10px] font-bold border transition-all ${surchargePercent === p ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-600 border-slate-200 hover:border-indigo-300'}`}
                          >
                            {p}%
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="pt-6 border-t border-slate-100 space-y-4">
                      <div className="flex justify-between items-end">
                        <span className="text-xs font-black uppercase text-slate-400">Total a Pagar</span>
                        <div className="text-right">
                          <p className="text-3xl font-mono font-black text-indigo-600">{finalTotalBs.toFixed(0)} BS</p>
                          <p className="text-xs font-mono font-bold text-slate-400">${finalTotalUsd.toFixed(2)} USD</p>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-3">
                        <button 
                          onClick={generateReceipt}
                          disabled={selectedDebtIds.length === 0}
                          className="w-full flex items-center justify-center gap-2 py-4 rounded-2xl bg-slate-800 text-white text-xs font-bold hover:bg-slate-900 transition-all disabled:opacity-30"
                        >
                          <FileDown className="w-4 h-4" /> Generar Recibo PDF
                        </button>
                        <button 
                          onClick={finalizePayment}
                          disabled={selectedDebtIds.length === 0}
                          className="w-full flex items-center justify-center gap-2 py-4 rounded-2xl bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 shadow-lg shadow-indigo-200 transition-all disabled:opacity-30 active:scale-95"
                        >
                          <Check className="w-4 h-4" /> Marcar como Pagado
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center opacity-20">
              <Users className="w-24 h-24 mb-4" />
              <p className="text-xl font-black uppercase tracking-widest">Selecciona un cliente</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// --- Views ---

function POSView({ products, cart, setCart, clients, settings, themeData, isDark, showConfirm, setSales, setDebts }: { products: Product[], cart: CartItem[], setCart: any, clients: Client[], settings: Settings, themeData: any, isDark: boolean, showConfirm: (title: string, message: string, onConfirm: () => void) => void, setSales: any, setDebts: any }) {
  const [search, setSearch] = useState('');
  const [paymentModal, setPaymentModal] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState('Efectivo');
  const [currencyPaid, setCurrencyPaid] = useState<'USD' | 'BS'>('BS');
  const [amountPaid, setAmountPaid] = useState<string>('');
  const [payments, setPayments] = useState<{ method: string, amount: number, currency: 'USD' | 'BS' }[]>([]);
  const [selectedClientId, setSelectedClientId] = useState<string>('');
  const [saleNote, setSaleNote] = useState('');
  const [editingPriceId, setEditingPriceId] = useState<string | null>(null);
  const [tempPrice, setTempPrice] = useState<string>('');
  const [weightModal, setWeightModal] = useState<{ isOpen: boolean, product: Product | null }>({ isOpen: false, product: null });
  const [tempWeight, setTempWeight] = useState('');

  const filteredProducts = products.filter(p => p.name.toLowerCase().includes(search.toLowerCase()));

  const totals = useMemo(() => {
    const bs = cart.reduce((acc, item) => {
      const itemTotalBs = item.unitPriceBs * item.quantity;
      // Round to nearest 10 if weighted to avoid decimals and small change
      const roundedItemTotalBs = item.isWeighted ? Math.round(itemTotalBs / 10) * 10 : itemTotalBs;
      return acc + roundedItemTotalBs;
    }, 0);
    const usd = bs / settings.exchangeRate;
    return { usd, bs };
  }, [cart, settings.exchangeRate]);

  const updateCartItemPrice = (id: string, newPriceBs: number) => {
    setCart((prev: CartItem[]) => prev.map(item => {
      if (item.id === id) {
        return { 
          ...item, 
          unitPriceBs: newPriceBs, 
          unitPriceUsd: newPriceBs / settings.exchangeRate 
        };
      }
      return item;
    }));
    setEditingPriceId(null);
  };

  const addToCart = (product: Product) => {
    if (product.isWeighted) {
      setWeightModal({ isOpen: true, product });
      setTempWeight('');
      return;
    }
    setCart((prev: CartItem[]) => {
      const existing = prev.find(item => item.id === product.id);
      if (existing) {
        return prev.map(item => item.id === product.id ? { ...item, quantity: item.quantity + 1 } : item);
      }
      return [...prev, { ...product, quantity: 1 }];
    });
  };

  const confirmWeight = () => {
    const weight = parseFloat(tempWeight) || 0;
    if (weight <= 0) return toast.error('Ingrese un peso válido');
    if (!weightModal.product) return;

    setCart((prev: CartItem[]) => {
      const product = weightModal.product!;
      const existing = prev.find(item => item.id === product.id);
      if (existing) {
        return prev.map(item => item.id === product.id ? { ...item, quantity: item.quantity + weight } : item);
      }
      return [...prev, { ...product, quantity: weight }];
    });
    setWeightModal({ isOpen: false, product: null });
  };

  const removeFromCart = (id: string) => {
    setCart((prev: CartItem[]) => prev.filter(item => item.id !== id));
  };

  const updateQuantity = (id: string, delta: number) => {
    setCart((prev: CartItem[]) => prev.map(item => {
      if (item.id === id) {
        const step = item.isWeighted ? 0.05 : 1;
        const newQty = Math.max(step, item.quantity + (delta * step));
        return { ...item, quantity: newQty };
      }
      return item;
    }));
  };

  const addPayment = () => {
    const amount = parseFloat(amountPaid) || 0;
    if (amount <= 0) return;
    setPayments([...payments, { method: paymentMethod, amount, currency: currencyPaid }]);
    setAmountPaid('');
  };

  const removePayment = (index: number) => {
    setPayments(payments.filter((_, i) => i !== index));
  };

  const totalPaidUsd = useMemo(() => {
    return payments.reduce((acc, p) => {
      return acc + (p.currency === 'USD' ? p.amount : p.amount / settings.exchangeRate);
    }, 0);
  }, [payments, settings.exchangeRate]);

  const totalPaidBs = useMemo(() => {
    return payments.reduce((acc, p) => {
      return acc + (p.currency === 'BS' ? p.amount : p.amount * settings.exchangeRate);
    }, 0);
  }, [payments, settings.exchangeRate]);

  const remainingUsd = totals.usd - totalPaidUsd;
  const remainingBs = totals.bs - totalPaidBs;

  const finalizeSale = async () => {
    if (cart.length === 0) return;
    
    showConfirm(
      'Completar Venta',
      '¿Estás seguro de que deseas completar esta venta?',
      async () => {
        let finalPayments = [...payments];
        const currentAmount = parseFloat(amountPaid) || 0;
        if (currentAmount > 0) {
          finalPayments.push({ method: paymentMethod, amount: currentAmount, currency: currencyPaid });
        }

        const totalPaidInUsd = finalPayments.reduce((acc, p) => {
          return acc + (p.currency === 'USD' ? p.amount : p.amount / settings.exchangeRate);
        }, 0);

        const differenceUsd = totalPaidInUsd - totals.usd;

        // Validation: If there's a debt, a client must be selected
        if (differenceUsd < -0.01 && !selectedClientId) {
          toast.error('Monto insuficiente. Seleccione un cliente para registrar la deuda o complete el pago.');
          return;
        }

        if (finalPayments.length === 0 && !selectedClientId) {
          toast.error('Debe ingresar al menos un pago o seleccionar un cliente para crédito');
          return;
        }

        const saleData = {
          timestamp: new Date().toISOString(),
          clientId: selectedClientId || null,
          items: cart.map(item => ({
            productId: item.id,
            name: item.name,
            quantity: item.quantity,
            unitPriceUsd: item.unitPriceUsd,
            unitPriceBs: item.unitPriceBs
          })),
          totalUsd: totals.usd,
          totalBs: totals.bs,
          payments: finalPayments,
          note: saleNote || null
        };

        try {
          const saleId = crypto.randomUUID();
          const finalSaleData = { ...saleData, id: saleId };
          await supabaseService.saveSale(finalSaleData, cart);
          
          setSales((prev: Sale[]) => [
            {
              id: saleId,
              timestamp: saleData.timestamp,
              clientId: saleData.clientId,
              items: saleData.items,
              totalUsd: saleData.totalUsd,
              totalBs: saleData.totalBs,
              payments: saleData.payments
            },
            ...prev
          ]);

          // If it's a credit sale (or partial credit), register debts
          if (selectedClientId && differenceUsd < -0.01) {
            const newDebts: Debt[] = [];
            // Register each item as an individual debt for granular tracking
            for (const item of cart) {
              const debtId = crypto.randomUUID();
              const debtData: Debt = {
                id: debtId,
                clientId: selectedClientId,
                productId: item.id,
                productName: item.name,
                quantity: item.quantity,
                unitPriceUsdAtTime: item.unitPriceUsd,
                unitPriceBsAtTime: item.unitPriceBs,
                isWeighted: item.isWeighted || false,
                status: 'pending',
                saleId: saleId,
                timestamp: saleData.timestamp
              };

              await supabaseService.saveDebt(debtData);
              newDebts.push(debtData);
            }

            // If there was a partial payment, record it as a negative debt (Abono Inicial)
            // to keep the total balance correct while allowing granular item selection
            if (totalPaidInUsd > 0.01) {
              const abonoId = crypto.randomUUID();
              const abonoData: Debt = {
                id: abonoId,
                clientId: selectedClientId,
                productId: '00000000-0000-0000-0000-000000000000',
                productName: 'Abono Inicial (Venta)',
                quantity: 1,
                unitPriceUsdAtTime: -totalPaidInUsd,
                unitPriceBsAtTime: -totalPaidInUsd * settings.exchangeRate,
                status: 'pending',
                saleId: saleId,
                timestamp: saleData.timestamp
              };
              await supabaseService.saveDebt(abonoData);
              newDebts.push(abonoData);
            }
            setDebts((prev: Debt[]) => [...newDebts, ...prev]);
          }

          let successMsg = 'Venta registrada con éxito';
          if (differenceUsd > 0.01) {
            const changeUsd = differenceUsd;
            const changeBs = differenceUsd * settings.exchangeRate;
            successMsg = `Venta registrada. Vuelto: $${changeUsd.toFixed(2)} / ${changeBs.toFixed(0)} BS`;
          } else if (selectedClientId && differenceUsd < -0.01) {
            successMsg = 'Venta a crédito registrada';
          }

          toast.success(successMsg);
          setCart([]);
          setPaymentModal(false);
          setAmountPaid('');
          setPayments([]);
          setSelectedClientId('');
          setSaleNote('');
        } catch (error) {
          console.error('Error saving sale:', error);
          toast.error('Error al registrar venta');
        }
      }
    );
  };

  const paymentStatus = useMemo(() => {
    const currentAmount = parseFloat(amountPaid) || 0;
    const currentPaidInUsd = totalPaidUsd + (currencyPaid === 'USD' ? currentAmount : currentAmount / settings.exchangeRate);
    const diffUsd = currentPaidInUsd - totals.usd;
    const diffBs = diffUsd * settings.exchangeRate;
    
    return {
      diffUsd,
      diffBs,
      isOverpaid: diffUsd > 0.01,
      isUnderpaid: diffUsd < -0.01,
      isExact: Math.abs(diffUsd) <= 0.01
    };
  }, [amountPaid, currencyPaid, totals.usd, totalPaidUsd, settings.exchangeRate]);

  return (
    <div className="flex flex-col gap-8 h-full">
      <div className="flex flex-col lg:flex-row gap-8 flex-1 overflow-hidden">
        {/* Products Section */}
        <div className="flex-1 flex flex-col gap-6 overflow-hidden">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div>
              <h2 className={`text-3xl font-extrabold tracking-tight ${isDark ? 'text-white' : 'text-slate-800'}`}>Venta Rápida</h2>
              <p className={`text-sm ${isDark ? 'text-white/40' : 'text-slate-500'}`}>Selecciona productos para añadir al carrito</p>
            </div>
            <div className="relative w-full sm:w-72">
              <Search className={`absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 ${isDark ? 'text-white/40' : 'text-slate-500'}`} />
              <input 
                type="text" 
                placeholder="Buscar por nombre..." 
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className={`w-full pl-12 pr-4 py-3 ${themeData.input} border ${themeData.border} rounded-2xl focus:outline-none focus:ring-2 focus:ring-slate-900 transition-all shadow-sm text-sm font-medium ${isDark ? 'text-white placeholder:text-white/20' : 'text-slate-800'}`}
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto pr-2 custom-scrollbar">
            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-4 pb-4">
              {filteredProducts.map(product => (
                <motion.button 
                  key={product.id}
                  onClick={() => addToCart(product)}
                  whileTap={{ scale: 0.95, backgroundColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.05)' }}
                  transition={{ duration: 0.1 }}
                  className={`${themeData.card} p-5 rounded-[2rem] border ${themeData.border} hover:border-slate-900 hover:shadow-xl transition-all text-left flex flex-col gap-3 group relative overflow-hidden`}
                >
                  <div className="absolute top-0 right-0 p-3 opacity-0 group-hover:opacity-100 transition-opacity">
                    <div className={`${themeData.button} text-white p-1.5 rounded-full`}>
                      <Plus className="w-3 h-3" />
                    </div>
                  </div>
                  <div className="flex justify-between items-start">
                    {/* Stock hidden as per request */}
                  </div>
                  <h3 className={`font-bold line-clamp-2 text-sm leading-tight h-10 ${isDark ? 'text-white' : 'text-slate-800'}`}>{product.name}</h3>
                  <div className={`mt-2 pt-3 border-t ${isDark ? 'border-white/10' : 'border-slate-50'}`}>
                    <p className={`text-xl font-mono font-black ${isDark ? 'text-white' : 'text-slate-900'}`}>{product.unitPriceBs.toFixed(0)} BS</p>
                    <p className={`text-[10px] font-bold ${isDark ? 'text-white/40' : 'text-slate-400'}`}>${product.unitPriceUsd.toFixed(2)} USD</p>
                  </div>
                </motion.button>
              ))}
            </div>
          </div>
        </div>

        {/* Cart Section */}
        <div className="w-full lg:w-96 flex flex-col gap-4">
          <div className={`${themeData.card} rounded-[2.5rem] border ${themeData.border} flex flex-col shadow-xl overflow-hidden h-full`}>
            <div className={`p-8 border-b ${isDark ? 'border-white/10 bg-white/5' : 'border-slate-50 bg-slate-50/50'} flex items-center justify-between`}>
              <div>
                <h3 className={`text-xl font-black ${isDark ? 'text-white' : 'text-slate-800'}`}>Carrito</h3>
                <p className={`text-xs ${isDark ? 'text-white/40' : 'text-slate-400'}`}>{cart.length} productos seleccionados</p>
              </div>
              <div className={`${themeData.button} text-white w-10 h-10 rounded-2xl flex items-center justify-center shadow-lg`}>
                <ShoppingCart className="w-5 h-5" />
              </div>
            </div>
            
            <div className="flex-1 overflow-y-auto p-6 flex flex-col gap-4 custom-scrollbar">
              {cart.length === 0 ? (
                <div className={`flex-1 flex flex-col items-center justify-center gap-4 opacity-50 ${isDark ? 'text-white/20' : 'text-slate-300'}`}>
                  <ShoppingCart className="w-16 h-16 stroke-1" />
                  <p className="text-sm font-medium">El carrito está vacío</p>
                </div>
              ) : (
                cart.map(item => (
                  <div key={item.id} className={`flex items-center gap-4 p-4 rounded-3xl border ${isDark ? 'bg-white/5 border-white/10' : 'bg-slate-50 border-slate-100'} group`}>
                    <div className="flex-1">
                      <h4 className={`font-bold text-xs line-clamp-1 ${isDark ? 'text-white' : 'text-slate-800'}`}>{item.name}</h4>
                      {editingPriceId === item.id ? (
                        <div className="flex items-center gap-2 mt-1">
                          <input
                            type="number"
                            value={tempPrice}
                            onChange={(e) => setTempPrice(e.target.value)}
                            onBlur={() => updateCartItemPrice(item.id, parseFloat(tempPrice) || item.unitPriceBs)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') updateCartItemPrice(item.id, parseFloat(tempPrice) || item.unitPriceBs);
                              if (e.key === 'Escape') setEditingPriceId(null);
                            }}
                            autoFocus
                            className={`w-20 p-1 text-[10px] font-mono font-bold rounded border ${isDark ? 'bg-white/10 border-white/20 text-white' : 'bg-white border-slate-200 text-slate-800'}`}
                          />
                          <span className={`text-[10px] font-mono font-bold ${isDark ? 'text-white/40' : 'text-slate-400'}`}>BS</span>
                        </div>
                      ) : (
                        <button 
                          onClick={() => {
                            setEditingPriceId(item.id);
                            setTempPrice(item.unitPriceBs.toString());
                          }}
                          className={`text-[10px] font-mono font-bold hover:underline ${isDark ? 'text-white/40' : 'text-slate-400'}`}
                          title="Click para editar precio"
                        >
                          {item.unitPriceBs.toFixed(0)} BS
                        </button>
                      )}
                    </div>
                    <div className={`flex items-center gap-3 px-3 py-1.5 rounded-2xl shadow-sm border ${isDark ? 'bg-white/10 border-white/20' : 'bg-white border-slate-100'}`}>
                      <button onClick={() => updateQuantity(item.id, -1)} className={`${isDark ? 'text-white/40 hover:text-white' : 'text-slate-400 hover:text-slate-900'} transition-colors`}><MinusCircle className="w-4 h-4" /></button>
                      <span className={`font-mono font-black text-xs ${item.isWeighted ? 'min-w-[3rem]' : 'w-5'} text-center ${isDark ? 'text-white' : 'text-slate-800'}`}>
                        {item.isWeighted ? `${item.quantity.toFixed(3)}kg` : item.quantity}
                      </span>
                      <button onClick={() => updateQuantity(item.id, 1)} className={`${isDark ? 'text-white/40 hover:text-white' : 'text-slate-400 hover:text-slate-900'} transition-colors`}><PlusCircle className="w-4 h-4" /></button>
                    </div>
                    <div className="text-right min-w-[4rem]">
                      <p className={`text-[10px] font-mono font-black ${isDark ? 'text-white' : 'text-slate-800'}`}>
                        {item.isWeighted 
                          ? (Math.round((item.unitPriceBs * item.quantity) / 10) * 10).toFixed(0) 
                          : (item.unitPriceBs * item.quantity).toFixed(0)} BS
                      </p>
                      <p className={`text-[8px] font-mono font-bold ${isDark ? 'text-white/40' : 'text-slate-400'}`}>
                        ${(item.unitPriceUsd * item.quantity).toFixed(2)}
                      </p>
                    </div>
                    <button onClick={() => removeFromCart(item.id)} className={`p-2 transition-all ${isDark ? 'text-white/20 hover:text-red-400 hover:bg-red-400/10' : 'text-slate-300 hover:text-red-500 hover:bg-red-50'} rounded-xl`}>
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))
              )}
            </div>

            <div className="p-8 bg-slate-900 text-white space-y-6">
              <div className="space-y-2">
                <div className="flex justify-between items-center">
                  <span className="text-sm font-black uppercase tracking-widest text-indigo-400">Total BS</span>
                  <span className="text-3xl font-mono font-black">{totals.bs.toFixed(0)} BS</span>
                </div>
                <div className="flex justify-between items-center opacity-60">
                  <span className="text-xs font-bold uppercase tracking-widest">Subtotal USD</span>
                  <span className="text-sm font-mono">${totals.usd.toFixed(2)}</span>
                </div>
              </div>
              <button 
                disabled={cart.length === 0}
                onClick={() => setPaymentModal(true)}
                className="w-full bg-white text-slate-900 py-5 rounded-[1.5rem] font-black uppercase tracking-widest hover:bg-slate-100 transition-all disabled:opacity-30 shadow-xl active:scale-95"
              >
                Procesar Pago
              </button>
            </div>
          </div>
        </div>
      </div>

      {paymentModal && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-[200] flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-8 max-w-md w-full shadow-2xl overflow-y-auto max-h-[90vh]">
            <div className="flex justify-between items-center mb-6">
              <h3 className="text-xl font-bold">Finalizar Pago</h3>
              <button onClick={() => setPaymentModal(false)}><X /></button>
            </div>
            <div className="space-y-6">
              {/* Payments List */}
              {payments.length > 0 && (
                <div className="space-y-2">
                  <label className="text-[10px] font-bold text-neutral-400 uppercase block">Pagos Registrados</label>
                  {payments.map((p, i) => (
                    <div key={i} className="flex justify-between items-center bg-slate-50 p-3 rounded-xl border border-slate-100">
                      <div>
                        <p className="text-xs font-bold text-slate-800">{p.method}</p>
                        <p className="text-[10px] font-mono text-slate-400">
                          {p.currency === 'BS' ? `${p.amount.toFixed(0)} BS` : `$${p.amount.toFixed(2)} USD`}
                        </p>
                      </div>
                      <button onClick={() => removePayment(i)} className="text-red-400 hover:text-red-600">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div>
                <label className="text-[10px] font-bold text-neutral-400 uppercase mb-2 block">Método de Pago</label>
                <div className="grid grid-cols-2 gap-2">
                  {['Efectivo', 'Pago Movil', 'Transferencia', 'Divisas', 'Zelle', 'Crédito'].map(m => (
                    <button key={m} onClick={() => setPaymentMethod(m)} className={`py-2 rounded-lg text-xs font-bold border transition-all ${paymentMethod === m ? 'bg-neutral-900 text-white border-neutral-900' : 'bg-white text-neutral-600 border-neutral-200'}`}>{m}</button>
                  ))}
                </div>
              </div>

              {paymentMethod === 'Crédito' && (
                <div className="space-y-2">
                  <label className="text-[10px] font-bold text-neutral-400 uppercase block">Seleccionar Cliente</label>
                  <select 
                    value={selectedClientId}
                    onChange={(e) => setSelectedClientId(e.target.value)}
                    className="w-full p-3 rounded-xl border border-slate-200 text-sm font-bold outline-none focus:ring-2 focus:ring-slate-900"
                  >
                    <option value="">-- Seleccionar Cliente --</option>
                    {clients.map(c => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
              )}
              <div className="flex gap-4">
                <div className="flex-1">
                  <label className={`text-[10px] font-bold uppercase mb-2 block ${isDark ? 'text-white/40' : 'text-slate-600'}`}>Moneda</label>
                  <div className={`flex ${isDark ? 'bg-white/5' : 'bg-neutral-100'} p-1 rounded-lg`}>
                    <button onClick={() => setCurrencyPaid('BS')} className={`flex-1 py-1.5 rounded-md text-xs font-bold ${currencyPaid === 'BS' ? (isDark ? 'bg-white/20 text-white' : 'bg-white shadow-sm text-slate-900') : (isDark ? 'text-white/40' : 'text-neutral-500')}`}>BS</button>
                    <button onClick={() => setCurrencyPaid('USD')} className={`flex-1 py-1.5 rounded-md text-xs font-bold ${currencyPaid === 'USD' ? (isDark ? 'bg-white/20 text-white' : 'bg-white shadow-sm text-slate-900') : (isDark ? 'text-white/40' : 'text-neutral-500')}`}>USD</button>
                  </div>
                </div>
                <div className="flex-1">
                  <label className={`text-[10px] font-bold uppercase mb-2 block ${isDark ? 'text-white/40' : 'text-slate-600'}`}>Monto</label>
                  <div className="relative">
                    <div className={`absolute left-3 top-1/2 -translate-y-1/2 font-bold text-sm ${isDark ? 'text-white/40' : 'text-slate-400'}`}>
                      {currencyPaid === 'USD' ? '$' : 'BS'}
                    </div>
                    <input 
                      type="number" 
                      value={amountPaid} 
                      onChange={(e) => setAmountPaid(e.target.value)} 
                      placeholder={remainingBs > 0 ? (currencyPaid === 'BS' ? remainingBs.toFixed(0) : remainingUsd.toFixed(2)) : '0'}
                      className={`w-full pl-10 pr-4 py-3 border-2 rounded-xl text-sm font-bold transition-all outline-none ${
                        amountPaid ? (
                          paymentStatus.isUnderpaid ? 'border-red-200 focus:border-red-500 bg-red-50/30' : 
                          paymentStatus.isExact ? 'border-blue-200 focus:border-blue-500 bg-blue-50/30' : 
                          'border-green-200 focus:border-green-500 bg-green-50/30'
                        ) : `border-slate-200 focus:border-slate-900 ${isDark ? 'bg-white/5 text-white' : 'bg-white text-slate-900'}`
                      }`} 
                    />
                  </div>
                  {amountPaid && (
                    <p className={`text-[10px] font-bold mt-1 uppercase tracking-tighter ${
                      paymentStatus.isUnderpaid ? 'text-red-500' : 
                      paymentStatus.isExact ? 'text-blue-500' : 
                      'text-green-600'
                    }`}>
                      {paymentStatus.isUnderpaid ? `Faltan $${Math.abs(paymentStatus.diffUsd).toFixed(2)}` : 
                       paymentStatus.isExact ? 'Monto Exacto' : 
                       `Vuelto $${Math.abs(paymentStatus.diffUsd).toFixed(2)}`}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex gap-2">
                <button 
                  onClick={addPayment}
                  disabled={!amountPaid || parseFloat(amountPaid) <= 0}
                  className="flex-1 bg-slate-100 text-slate-600 py-3 rounded-xl font-bold hover:bg-slate-200 transition-all disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  <PlusCircle className="w-4 h-4" /> Añadir Pago
                </button>
              </div>

              <div className="bg-neutral-50 p-4 rounded-xl border border-neutral-100 space-y-3">
                <div className="flex justify-between items-center text-slate-500">
                  <span className="text-xs font-bold uppercase tracking-wider">Total Pagado</span>
                  <div className="text-right">
                    <p className="text-sm font-mono font-bold text-slate-800">
                      {(totalPaidBs + (currencyPaid === 'BS' ? (parseFloat(amountPaid) || 0) : (parseFloat(amountPaid) || 0) * settings.exchangeRate)).toFixed(0)} BS
                    </p>
                    <p className="text-[10px] font-mono font-bold text-slate-400">
                      ${(totalPaidUsd + (currencyPaid === 'USD' ? (parseFloat(amountPaid) || 0) : (parseFloat(amountPaid) || 0) / settings.exchangeRate)).toFixed(2)} USD
                    </p>
                  </div>
                </div>
                
                <div className="pt-3 border-t border-neutral-200">
                  <div className="flex justify-between items-center">
                    <span className="text-xs font-bold uppercase tracking-wider">Estado</span>
                    <div className="text-right">
                      <p className={`text-lg font-mono font-black ${paymentStatus.isUnderpaid ? 'text-red-500' : paymentStatus.isOverpaid ? 'text-green-600' : 'text-blue-600'}`}>
                        {paymentStatus.isExact ? 'PAGO EXACTO' : paymentStatus.isUnderpaid ? 'FALTANTE' : 'VUELTO'}
                      </p>
                      {!paymentStatus.isExact && (
                        <div className="flex flex-col items-end">
                          <span className={`text-sm font-mono font-bold ${paymentStatus.isUnderpaid ? 'text-red-400' : 'text-green-500'}`}>
                            {Math.abs(paymentStatus.diffBs).toFixed(0)} BS
                          </span>
                          <span className={`text-[10px] font-mono font-bold ${paymentStatus.isUnderpaid ? 'text-red-300' : 'text-green-400'}`}>
                            ${Math.abs(paymentStatus.diffUsd).toFixed(2)} USD
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <label className={`text-[10px] font-bold uppercase block ${isDark ? 'text-white/40' : 'text-slate-600'}`}>Nota (Opcional)</label>
                <textarea 
                  value={saleNote}
                  onChange={(e) => setSaleNote(e.target.value)}
                  placeholder="Agregar una nota a esta venta..."
                  className={`w-full p-3 rounded-xl border-2 border-slate-200 text-sm font-medium outline-none focus:border-slate-900 transition-all resize-none h-20 ${isDark ? 'bg-white/5 text-white border-white/10' : 'bg-white text-slate-900'}`}
                />
              </div>

              <button 
                onClick={finalizeSale} 
                disabled={paymentStatus.isUnderpaid && !selectedClientId}
                className={`w-full py-4 rounded-xl font-bold transition-all shadow-lg active:scale-95 flex items-center justify-center gap-2 ${
                  paymentStatus.isUnderpaid && !selectedClientId 
                    ? 'bg-slate-200 text-slate-400 cursor-not-allowed' 
                    : 'bg-neutral-900 text-white hover:bg-neutral-800'
                }`}
              >
                {paymentStatus.isUnderpaid && selectedClientId ? 'Registrar Venta a Crédito' : 'Finalizar Venta'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Weight Modal */}
      <AnimatePresence>
        {weightModal.isOpen && (
          <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className={`w-full max-w-md p-8 rounded-[2.5rem] border shadow-2xl ${isDark ? 'bg-slate-900 border-white/10 text-white' : 'bg-white border-slate-200 text-slate-900'}`}
            >
              <div className="flex justify-between items-center mb-6">
                <h3 className="text-xl font-black uppercase tracking-tight">Ingresar Peso</h3>
                <button onClick={() => setWeightModal({ isOpen: false, product: null })} className="p-2 hover:bg-slate-100 rounded-full transition-all">
                  <X className="w-5 h-5" />
                </button>
              </div>
              
              <div className="space-y-6">
                <div className={`p-4 rounded-2xl border ${isDark ? 'bg-white/5 border-white/10' : 'bg-slate-50 border-slate-100'}`}>
                  <p className={`text-xs font-black uppercase tracking-widest mb-1 ${isDark ? 'text-white/40' : 'text-slate-400'}`}>Producto</p>
                  <p className={`text-lg font-black ${isDark ? 'text-white' : 'text-slate-800'}`}>{weightModal.product?.name}</p>
                  <p className={`text-sm font-bold ${isDark ? 'text-white/60' : 'text-slate-500'}`}>Precio: ${weightModal.product?.unitPriceUsd.toFixed(2)} / {weightModal.product?.unitPriceBs.toFixed(0)} BS por Kg</p>
                </div>

                <div>
                  <label className="text-xs font-black uppercase tracking-widest block mb-2 opacity-40">Peso (Kg / Gr)</label>
                  <div className="relative">
                    <input 
                      type="number" 
                      autoFocus
                      value={tempWeight} 
                      onChange={(e) => setTempWeight(e.target.value)} 
                      placeholder="0.00"
                      className={`w-full p-6 text-3xl font-black border-2 rounded-3xl outline-none transition-all ${isDark ? 'bg-white/5 border-white/10 text-white' : 'bg-slate-50 border-slate-200 text-slate-900 focus:border-slate-900'}`}
                    />
                    <div className="absolute right-6 top-1/2 -translate-y-1/2 text-xl font-black opacity-20">KG</div>
                  </div>
                  <p className="text-[10px] font-bold uppercase tracking-widest mt-2 opacity-40">Ejemplo: 0.5 para 500gr, 1.25 para 1kg 250gr</p>
                </div>

                {parseFloat(tempWeight) > 0 && weightModal.product && (
                  <div className="p-6 rounded-3xl bg-blue-50 border border-blue-100 flex justify-between items-center">
                    <span className="text-xs font-black uppercase tracking-widest text-blue-400">Total calculado</span>
                    <div className="text-right">
                      <p className="text-2xl font-black text-blue-600">{(parseFloat(tempWeight) * weightModal.product.unitPriceBs).toFixed(0)} BS</p>
                      <p className="text-sm font-bold text-blue-400">${(parseFloat(tempWeight) * weightModal.product.unitPriceUsd).toFixed(2)} USD</p>
                    </div>
                  </div>
                )}

                <button 
                  onClick={confirmWeight}
                  className="w-full bg-slate-900 text-white py-5 rounded-3xl font-black uppercase tracking-widest shadow-xl hover:bg-slate-800 active:scale-95 transition-all"
                >
                  Añadir al Carrito
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}

function InventoryView({ products, setProducts, settings, themeData, isDark, showConfirm }: { products: Product[], setProducts: any, settings: Settings, themeData: any, isDark: boolean, showConfirm: (title: string, message: string, onConfirm: () => void) => void }) {
  const [isAdding, setIsAdding] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [name, setName] = useState('');
  const [packQuantity, setPackQuantity] = useState('1');
  const [packCostUsd, setPackCostUsd] = useState('0');
  const [packCostBs, setPackCostBs] = useState('0');
  const [margin, setMargin] = useState('30');
  const [hasIva, setHasIva] = useState(false);
  const [category, setCategory] = useState('');
  const [isClassifying, setIsClassifying] = useState(false);
  const [search, setSearch] = useState('');
  const [manualPriceBs, setManualPriceBs] = useState<number | null>(null);
  const [isQuickMode, setIsQuickMode] = useState(false);
  const [isWeighted, setIsWeighted] = useState(false);
  const [viewMode, setViewMode] = useState<'general' | 'peso'>('general');
  const [priceHistory, setPriceHistory] = useState<PriceHistory[]>([]);

  const [showSuggestions, setShowSuggestions] = useState(false);

  useEffect(() => {
    if (editingProduct) {
      const fetchHistory = async () => {
        const { data, error } = await supabase
          .from('price_history')
          .select('*')
          .eq('product_id', editingProduct.id)
          .order('timestamp', { ascending: false });
        
        if (data) {
          setPriceHistory(data.map(item => ({
            id: item.id,
            unitPriceUsd: item.unit_price_usd,
            unitPriceBs: item.unit_price_bs,
            timestamp: item.timestamp,
            reason: item.reason
          })));
        }
      };
      fetchHistory();
    } else {
      setPriceHistory([]);
    }
  }, [editingProduct]);

  const suggestions = useMemo(() => {
    if (!search.trim() || !showSuggestions) return [];
    const s = search.toLowerCase();
    return products
      .filter(p => p.name.toLowerCase().includes(s))
      .slice(0, 5);
  }, [products, search, showSuggestions]);

  const autoClassify = async () => {
    if (!name) return toast.error('Escribe el nombre del producto primero');
    setIsClassifying(true);
    const catId = await classifyProductWithAI(name, settings.categories);
    if (catId) {
      setCategory(catId);
      const cat = settings.categories.find(c => c.id === catId);
      if (cat) {
        setMargin(cat.margin.toString());
        setManualPriceBs(null);
      }
      toast.success(`Clasificado como: ${cat?.name}`);
    } else {
      toast.error('No se pudo clasificar automáticamente');
    }
    setIsClassifying(false);
  };

  const handleCategoryChange = (catId: string) => {
    setCategory(catId);
    const cat = settings.categories.find(c => c.id === catId);
    if (cat) {
      setMargin(cat.margin.toString());
      setManualPriceBs(null);
    }
  };

  const calculatedPrices = useMemo(() => {
    const pQty = parseFloat(packQuantity) || 1;
    const pCostUsd = parseFloat(packCostUsd) || 0;
    const m = parseFloat(margin) || 0;
    
    const unitCostUsd = pCostUsd / pQty;
    const priceBeforeIvaUsd = unitCostUsd * (1 + m / 100);
    const unitPriceUsdBase = hasIva ? priceBeforeIvaUsd * 1.16 : priceBeforeIvaUsd;
    const unitPriceBsBase = unitPriceUsdBase * settings.exchangeRate;
    
    // Round to nearest 10
    const roundedBs = Math.round(unitPriceBsBase / 10) * 10;
    const roundedUsd = roundedBs / settings.exchangeRate;
    
    return { 
      unitPriceUsd: roundedUsd, 
      unitPriceBs: roundedBs, 
      unitCostUsd 
    };
  }, [packQuantity, packCostUsd, margin, hasIva, settings.exchangeRate]);

  // Sync manual price with calculated price when inputs change
  useEffect(() => {
    if (!editingProduct || (editingProduct && manualPriceBs === null)) {
      setManualPriceBs(calculatedPrices.unitPriceBs);
    }
  }, [calculatedPrices.unitPriceBs]);

  const finalPriceBs = manualPriceBs ?? calculatedPrices.unitPriceBs;
  const finalPriceUsd = finalPriceBs / settings.exchangeRate;

  const handlePackCostUsdChange = (val: string) => {
    setPackCostUsd(val);
    const num = parseFloat(val) || 0;
    setPackCostBs((num * settings.exchangeRate).toFixed(2));
    setManualPriceBs(null); // Reset manual override on input change
  };

  const handlePackCostBsChange = (val: string) => {
    setPackCostBs(val);
    const num = parseFloat(val) || 0;
    setPackCostUsd((num / settings.exchangeRate).toFixed(2));
    setManualPriceBs(null); // Reset manual override on input change
  };

  const adjustPrice = (delta: number) => {
    setManualPriceBs(prev => (prev ?? calculatedPrices.unitPriceBs) + delta);
  };

  const isDuplicateName = useMemo(() => {
    if (!name.trim()) return false;
    return products.some(p => 
      p.name.toLowerCase().trim() === name.toLowerCase().trim() && 
      (!editingProduct || p.id !== editingProduct.id)
    );
  }, [name, products, editingProduct]);

  const saveProduct = async () => {
    if (!name) return toast.error('El nombre es obligatorio');
    
    // Check for duplicates
    const isDuplicate = products.some(p => 
      p.name.toLowerCase().trim() === name.toLowerCase().trim() && 
      (!editingProduct || p.id !== editingProduct.id)
    );

    if (isDuplicate) {
      return toast.error('Ya existe un producto con este nombre');
    }

    let finalCat = category;
    let finalMargin = parseFloat(margin) || 0;

    // If quick mode and no category, try to auto-classify
    if (isQuickMode && !category) {
      const catId = await classifyProductWithAI(name, settings.categories);
      if (catId) {
        finalCat = catId;
        const cat = settings.categories.find(c => c.id === catId);
        if (cat) finalMargin = cat.margin;
      }
    }

    const productData = {
      name,
      packQuantity: (isQuickMode || isWeighted) ? 1 : (parseFloat(packQuantity) || 1),
      packCostUsd: (isQuickMode || isWeighted) ? 0 : (parseFloat(packCostUsd) || 0),
      packCostBs: (isQuickMode || isWeighted) ? 0 : (parseFloat(packCostBs) || 0),
      margin: (isQuickMode || isWeighted) ? 0 : finalMargin,
      hasIva: (isQuickMode || isWeighted) ? false : hasIva,
      category: (finalCat && finalCat.length > 10) ? finalCat : null, // Ensure it's a valid UUID or null
      unitPriceUsd: finalPriceUsd,
      unitPriceBs: finalPriceBs,
      stock: 999999,
      isWeighted,
      originalUnitPriceUsd: editingProduct ? (editingProduct.originalUnitPriceUsd || finalPriceUsd) : finalPriceUsd,
      originalExchangeRate: editingProduct ? (editingProduct.originalExchangeRate || settings.exchangeRate) : settings.exchangeRate,
      updatedAt: new Date().toISOString()
    };
    try {
      const productId = editingProduct?.id || crypto.randomUUID();
      const finalProduct = {
        ...productData,
        id: productId
      };
      await supabaseService.saveProduct(finalProduct);
      
      setProducts((prev: Product[]) => {
        if (editingProduct) {
          return prev.map(p => p.id === productId ? finalProduct : p);
        } else {
          return [finalProduct, ...prev];
        }
      });

      if (editingProduct) {
        toast.success('Producto actualizado');
      } else {
        toast.success('Producto añadido');
      }
      resetForm();
    } catch (error) {
      console.error('Error saving product:', error);
      toast.error('Error al guardar producto');
    }
  };

  const resetForm = () => {
    setName(''); setPackQuantity('1'); setPackCostUsd('0'); setPackCostBs('0'); setMargin('30'); setHasIva(false); setCategory('');
    setIsAdding(false); setEditingProduct(null); setSearch(''); setManualPriceBs(null); setIsQuickMode(false); setIsWeighted(false);
  };

  const editProduct = (p: Product) => {
    setEditingProduct(p); 
    setName(p.name); 
    setPackQuantity((p.packQuantity || 1).toString());
    setPackCostUsd((p.packCostUsd || 0).toString()); 
    setPackCostBs((p.packCostBs || 0).toString());
    setMargin(p.margin.toString()); 
    setHasIva(p.hasIva); 
    setCategory(p.category || '');
    setManualPriceBs(p.unitPriceBs);
    setIsWeighted(p.isWeighted || false);
    setIsAdding(true);
  };

  const filteredProducts = useMemo(() => {
    const s = search.toLowerCase();
    return products.filter(p => {
      const cat = settings.categories?.find(c => c.id === p.category);
      const catName = cat ? cat.name.toLowerCase() : '';
      const matchesSearch = p.name.toLowerCase().includes(s) || catName.includes(s);
      const matchesMode = viewMode === 'peso' ? p.isWeighted : !p.isWeighted;
      return matchesSearch && matchesMode;
    });
  }, [products, search, settings.categories, viewMode]);

  const deleteProduct = async (id: string) => {
    showConfirm(
      'Eliminar Producto',
      '¿Estás seguro de que deseas eliminar este producto? Esta acción no se puede deshacer.',
      async () => {
        try {
          await supabase.from('products').delete().eq('id', id);
          setProducts((prev: Product[]) => prev.filter(p => p.id !== id));
          toast.success('Eliminado');
        } catch (error) {
          console.error('Error deleting product:', error);
          toast.error('Error al eliminar producto');
        }
      }
    );
  };

  return (
    <div className="flex flex-col gap-8 max-w-5xl mx-auto">
      <div className="flex items-center justify-between">
        <div>
          <h2 className={`text-3xl font-black tracking-tight ${isDark ? 'text-white' : 'text-slate-800'}`}>
            {viewMode === 'peso' ? 'Inventario de Pesados' : 'Inventario General'}
          </h2>
          <p className={`text-sm ${isDark ? 'text-white/40' : 'text-slate-500'}`}>
            {viewMode === 'peso' ? 'Gestiona charcutería, verduras y otros productos por Kg' : 'Calcula precios y gestiona tus productos generales'}
          </p>
        </div>
        <div className="flex gap-4">
          {!isAdding && (
            <div className="relative w-64">
              <Search className={`absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 ${isDark ? 'text-white/40' : 'text-slate-500'}`} />
              <input 
                type="text" 
                placeholder="Buscar por nombre o categoría..." 
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setShowSuggestions(true);
                }}
                onFocus={() => setShowSuggestions(true)}
                onBlur={() => setTimeout(() => setShowSuggestions(false), 200)}
                className={`w-full pl-10 pr-4 py-3 ${themeData.input} border ${themeData.border} rounded-2xl focus:ring-2 focus:ring-slate-900 outline-none transition-all text-sm font-bold ${isDark ? 'text-white' : 'text-slate-800'}`}
              />
              <AnimatePresence>
                {suggestions.length > 0 && (
                  <motion.div 
                    initial={{ opacity: 0, y: -10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    className={`absolute top-full left-0 right-0 mt-2 ${isDark ? 'bg-slate-800' : 'bg-white'} border ${themeData.border} rounded-2xl shadow-xl overflow-hidden z-50`}
                  >
                    {suggestions.map(p => (
                      <button
                        key={p.id}
                        onClick={() => {
                          setSearch(p.name);
                          setShowSuggestions(false);
                        }}
                        className={`w-full text-left px-4 py-3 text-xs font-bold ${isDark ? 'hover:bg-white/5 text-white' : 'hover:bg-slate-50 text-slate-800'} transition-all`}
                      >
                        {p.name}
                      </button>
                    ))}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}
          {!isAdding && (
            <div className="flex gap-2">
              <button 
                onClick={() => { setIsAdding(true); setIsQuickMode(true); setIsWeighted(viewMode === 'peso'); }} 
                className={`bg-orange-500 text-white px-6 py-3 rounded-2xl font-black uppercase tracking-widest flex items-center gap-2 shadow-lg hover:bg-orange-600 transition-all active:scale-95 text-xs`}
              >
                <PlusCircle className="w-4 h-4" /> Registro Rápido
              </button>
              <button 
                onClick={() => { setIsAdding(true); setIsQuickMode(false); setIsWeighted(viewMode === 'peso'); }} 
                className={`${themeData.button} text-white px-8 py-3 rounded-2xl font-black uppercase tracking-widest flex items-center gap-2 shadow-lg hover:bg-slate-800 transition-all active:scale-95 text-xs`}
              >
                <Plus className="w-4 h-4" /> {viewMode === 'peso' ? 'Nuevo Producto por Peso' : 'Nuevo Producto'}
              </button>
            </div>
          )}
        </div>
      </div>

      {!isAdding && (
        <div className="flex gap-4 border-b border-slate-100 pb-4">
          <button 
            onClick={() => setViewMode('general')}
            className={`px-6 py-2 rounded-xl text-xs font-black uppercase tracking-widest transition-all ${viewMode === 'general' ? 'bg-slate-900 text-white shadow-lg' : 'text-slate-400 hover:bg-slate-50'}`}
          >
            Productos Generales
          </button>
          <button 
            onClick={() => setViewMode('peso')}
            className={`px-6 py-2 rounded-xl text-xs font-black uppercase tracking-widest transition-all ${viewMode === 'peso' ? 'bg-indigo-600 text-white shadow-lg' : 'text-slate-400 hover:bg-slate-50'}`}
          >
            Productos por Peso (Charcutería/Verduras)
          </button>
        </div>
      )}

      {isAdding ? (
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className={`${themeData.card} p-10 rounded-[2.5rem] border ${themeData.border} shadow-xl space-y-8`}
        >
          <div className="flex justify-between items-center border-b border-slate-100 pb-6">
            <h3 className={`text-xl font-black ${isDark ? 'text-white' : 'text-slate-800'}`}>
              {editingProduct ? 'Editar Producto' : isQuickMode ? 'Registro Rápido' : 'Nuevo Producto'}
            </h3>
            <button 
              onClick={() => setIsQuickMode(!isQuickMode)}
              className={`text-[10px] font-black uppercase tracking-widest px-4 py-2 rounded-xl border ${themeData.border} ${isQuickMode ? 'bg-orange-500 text-white border-orange-500' : 'bg-slate-100 text-slate-500'}`}
            >
              {isQuickMode ? 'Cambiar a Modo Completo' : 'Cambiar a Modo Rápido'}
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            <div className="space-y-6">
              <div>
                <label className={`text-xs font-black uppercase tracking-widest block mb-2 ${isDark ? 'text-white/40' : 'text-slate-500'}`}>Nombre del Producto</label>
                <div className="flex gap-2">
                  <input 
                    type="text" 
                    value={name} 
                    onChange={(e) => setName(e.target.value)} 
                    placeholder="Ej. Harina Pan 1kg" 
                    className={`flex-1 p-4 ${themeData.input} border ${isDuplicateName ? 'border-red-500 ring-1 ring-red-500' : themeData.border} rounded-2xl focus:ring-2 focus:ring-slate-900 outline-none transition-all font-bold ${isDark ? 'text-white' : 'text-slate-800'}`} 
                  />
                  {!isQuickMode && (
                    <button 
                      onClick={autoClassify} 
                      disabled={isClassifying}
                      className={`px-4 rounded-2xl border ${themeData.border} ${isDark ? 'bg-white/5 hover:bg-white/10' : 'bg-slate-50 hover:bg-slate-100'} transition-all flex items-center gap-2 text-[10px] font-black uppercase tracking-widest ${isDark ? 'text-white/60' : 'text-slate-700'}`}
                      title="Clasificar con IA"
                    >
                      {isClassifying ? <RefreshCw className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
                      IA
                    </button>
                  )}
                </div>
                {isDuplicateName && (
                  <motion.p 
                    initial={{ opacity: 0, y: -10 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="text-[10px] text-red-500 font-black uppercase tracking-widest mt-2 flex items-center gap-1.5"
                  >
                    <AlertCircle className="w-3 h-3" /> Ya existe un producto con este nombre
                  </motion.p>
                )}
              </div>

              {!isQuickMode && !isWeighted && (
                <>
                  <div>
                    <label className={`text-xs font-black uppercase tracking-widest block mb-2 ${isDark ? 'text-white/40' : 'text-slate-500'}`}>Categoría / Clase</label>
                    <select 
                      value={category} 
                      onChange={(e) => handleCategoryChange(e.target.value)} 
                      className={`w-full p-4 ${themeData.input} border ${themeData.border} rounded-2xl focus:ring-2 focus:ring-slate-900 outline-none transition-all font-bold ${isDark ? 'text-white' : 'text-slate-800'}`}
                    >
                      <option value="">Seleccionar categoría...</option>
                      {settings.categories?.map(cat => (
                        <option key={cat.id} value={cat.id}>{cat.name} ({cat.margin}%)</option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className={`text-xs font-black uppercase tracking-widest block mb-2 ${isDark ? 'text-white/40' : 'text-slate-500'}`}>Cant. por Bulto</label>
                      <input type="number" value={packQuantity} onChange={(e) => setPackQuantity(e.target.value)} className={`w-full p-4 ${themeData.input} border ${themeData.border} rounded-2xl focus:ring-2 focus:ring-slate-900 outline-none transition-all font-mono font-bold ${isDark ? 'text-white' : 'text-slate-800'}`} />
                    </div>
                    <div>
                      <label className={`text-xs font-black uppercase tracking-widest block mb-2 ${isDark ? 'text-white/40' : 'text-slate-500'}`}>Margen (%)</label>
                      <input type="number" value={margin} onChange={(e) => { setMargin(e.target.value); setManualPriceBs(null); }} className={`w-full p-4 ${themeData.input} border ${themeData.border} rounded-2xl focus:ring-2 focus:ring-slate-900 outline-none transition-all font-mono font-bold ${isDark ? 'text-white' : 'text-slate-800'}`} />
                    </div>
                  </div>
                  <div className={`flex items-center gap-3 p-4 ${themeData.input} rounded-2xl border ${themeData.border}`}>
                    <input type="checkbox" id="iva" checked={hasIva} onChange={(e) => { setHasIva(e.target.checked); setManualPriceBs(null); }} className="w-5 h-5 rounded border-slate-300 text-slate-900 focus:ring-slate-900" />
                    <label htmlFor="iva" className={`text-sm font-bold cursor-pointer ${isDark ? 'text-white/60' : 'text-slate-700'}`}>Incluir IVA (16%)</label>
                  </div>
                  <div className={`flex items-center gap-3 p-4 ${themeData.input} rounded-2xl border ${themeData.border}`}>
                    <input type="checkbox" id="weighted" checked={isWeighted} onChange={(e) => setIsWeighted(e.target.checked)} className="w-5 h-5 rounded border-slate-300 text-slate-900 focus:ring-slate-900" />
                    <label htmlFor="weighted" className={`text-sm font-bold cursor-pointer ${isDark ? 'text-white/60' : 'text-slate-700'}`}>Venta por peso (Kg/Gr)</label>
                  </div>
                </>
              )}

              {isWeighted && !isQuickMode && (
                <div className="p-6 rounded-2xl bg-indigo-50 border border-indigo-100">
                  <p className="text-xs font-bold text-indigo-800 mb-2 flex items-center gap-2">
                    <AlertCircle className="w-4 h-4" /> Registro de Producto por Peso
                  </p>
                  <p className="text-[10px] text-indigo-600 leading-relaxed">
                    Ingresa el nombre y el precio por Kilogramo directamente en Bolívares. No se requieren cálculos de bulto ni IVA.
                  </p>
                </div>
              )}

              {isQuickMode && (
                <div className="p-6 rounded-2xl bg-orange-50 border border-orange-100">
                  <p className="text-xs font-bold text-orange-800 mb-2 flex items-center gap-2">
                    <AlertCircle className="w-4 h-4" /> Modo Rápido Activo
                  </p>
                  <p className="text-[10px] text-orange-600 leading-relaxed">
                    Solo ingresa el nombre y el precio final en Bolívares. La IA intentará clasificar el producto automáticamente al guardar.
                  </p>
                </div>
              )}
            </div>

            <div className="space-y-6">
              {!isQuickMode && !isWeighted && (
                <div className="grid grid-cols-1 gap-4">
                  <div>
                    <label className={`text-xs font-black uppercase tracking-widest block mb-2 ${isDark ? 'text-white/40' : 'text-slate-400'}`}>Costo del Bulto (USD)</label>
                    <div className="relative">
                      <DollarSign className={`absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 ${isDark ? 'text-white/20' : 'text-slate-400'}`} />
                      <input type="number" value={packCostUsd} onChange={(e) => handlePackCostUsdChange(e.target.value)} className={`w-full pl-12 pr-4 py-4 ${themeData.input} border ${themeData.border} rounded-2xl focus:ring-2 focus:ring-slate-900 outline-none transition-all font-mono font-bold ${isDark ? 'text-white' : 'text-slate-800'}`} />
                    </div>
                  </div>
                  <div>
                    <label className={`text-xs font-black uppercase tracking-widest block mb-2 ${isDark ? 'text-white/40' : 'text-slate-400'}`}>Costo del Bulto (BS)</label>
                    <input type="number" value={packCostBs} onChange={(e) => handlePackCostBsChange(e.target.value)} className={`w-full p-4 ${themeData.input} border ${themeData.border} rounded-2xl focus:ring-2 focus:ring-slate-900 outline-none transition-all font-mono font-bold ${isDark ? 'text-white' : 'text-slate-800'}`} />
                  </div>
                </div>
              )}

              {(isQuickMode || isWeighted) && (
                <div>
                  <label className={`text-xs font-black uppercase tracking-widest block mb-2 ${isDark ? 'text-white/40' : 'text-slate-400'}`}>
                    {isWeighted ? 'Precio por Kg (BS)' : 'Precio Unitario (BS)'}
                  </label>
                  <div className="relative">
                    <div className="absolute left-4 top-1/2 -translate-y-1/2 bg-emerald-500 text-white px-2 py-1 rounded font-bold text-[10px]">BS</div>
                    <input 
                      type="number" 
                      value={manualPriceBs || ''} 
                      onChange={(e) => setManualPriceBs(parseFloat(e.target.value) || 0)} 
                      placeholder="0"
                      className={`w-full pl-12 pr-4 py-6 ${themeData.input} border ${themeData.border} rounded-2xl focus:ring-2 focus:ring-slate-900 outline-none transition-all font-mono text-3xl font-black ${isDark ? 'text-white' : 'text-slate-800'}`} 
                    />
                  </div>
                </div>
              )}
              
              <div className={`${themeData.button} p-8 rounded-[2rem] text-white shadow-2xl relative overflow-hidden`}>
                <div className="absolute top-0 right-0 w-32 h-32 bg-white/5 rounded-full -mr-16 -mt-16 blur-2xl" />
                <div className="flex justify-between items-start mb-4">
                  <span className="text-xs font-black text-white/40 uppercase tracking-widest block">
                    {isQuickMode || isWeighted ? 'Precio Final' : 'Precio de Venta Sugerido'}
                  </span>
                  {!isQuickMode && !isWeighted && (
                    <div className="text-right">
                      <span className="text-[10px] font-black text-white/40 uppercase tracking-widest block">Costo Unitario</span>
                      <span className="text-xs font-mono font-bold">${calculatedPrices.unitCostUsd.toFixed(2)}</span>
                    </div>
                  )}
                </div>
                <div className="flex items-center justify-between">
                  <div className="space-y-1">
                    <p className="text-4xl font-mono font-black">{finalPriceBs.toFixed(0)} BS</p>
                    <p className="text-lg font-mono font-bold text-white/60">${finalPriceUsd.toFixed(2)} USD</p>
                  </div>
                  {!isQuickMode && !isWeighted && (
                    <div className="flex flex-col gap-2">
                      <button onClick={() => adjustPrice(10)} className="p-2 bg-white/10 hover:bg-white/20 rounded-lg transition-colors">
                        <PlusCircle className="w-6 h-6" />
                      </button>
                      <button onClick={() => adjustPrice(-10)} className="p-2 bg-white/10 hover:bg-white/20 rounded-lg transition-colors">
                        <MinusCircle className="w-6 h-6" />
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {editingProduct && (
                <div className="mt-8 pt-8 border-t border-slate-100">
                  <h4 className={`text-sm font-black uppercase tracking-widest mb-4 ${isDark ? 'text-white/60' : 'text-slate-500'}`}>Historial de Precios</h4>
                  <div className="space-y-2 max-h-60 overflow-y-auto pr-2 custom-scrollbar">
                    {priceHistory.length === 0 ? (
                      <p className="text-[10px] font-bold text-slate-400 italic">No hay registros de cambios de precio.</p>
                    ) : (
                      priceHistory.map(h => (
                        <div key={h.id} className={`p-3 rounded-xl border ${themeData.border} flex justify-between items-center ${isDark ? 'bg-white/5' : 'bg-slate-50/50'}`}>
                          <div>
                            <p className={`text-xs font-black ${isDark ? 'text-white' : 'text-slate-800'}`}>{h.unitPriceBs.toFixed(0)} BS / ${h.unitPriceUsd.toFixed(2)} USD</p>
                            <p className="text-[10px] text-slate-400 font-bold">{h.reason || 'Actualización'}</p>
                          </div>
                          <p className="text-[10px] font-mono text-slate-400">
                            {h.timestamp 
                              ? parseDate(h.timestamp).toLocaleString() 
                              : 'Pendiente...'}
                          </p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="flex gap-4 pt-4">
            <button onClick={saveProduct} className={`flex-1 ${themeData.button} text-white py-5 rounded-2xl font-black uppercase tracking-widest shadow-xl hover:bg-slate-800 transition-all active:scale-95`}>
              {editingProduct ? 'Actualizar Producto' : 'Guardar Producto'}
            </button>
            <button onClick={resetForm} className={`px-10 border-2 ${themeData.border} rounded-2xl font-black uppercase tracking-widest ${isDark ? 'text-white/40' : 'text-slate-400'} hover:bg-slate-50 transition-all`}>
              Cancelar
            </button>
          </div>
        </motion.div>
      ) : (
        <div className={`${themeData.card} rounded-[2.5rem] border ${themeData.border} overflow-hidden shadow-xl`}>
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className={`${isDark ? 'bg-white/5' : 'bg-slate-50/50'} border-b ${themeData.border}`}>
                  <th className={`px-8 py-5 font-black uppercase text-[10px] tracking-widest ${isDark ? 'text-white/40' : 'text-slate-400'}`}>Producto</th>
                  <th className={`px-8 py-5 font-black uppercase text-[10px] tracking-widest ${isDark ? 'text-white/40' : 'text-slate-400'}`}>Categoría</th>
                  <th className={`px-8 py-5 font-black uppercase text-[10px] tracking-widest ${isDark ? 'text-white/40' : 'text-slate-400'}`}>Costo Bulto</th>
                  <th className={`px-8 py-5 font-black uppercase text-[10px] tracking-widest ${isDark ? 'text-white/40' : 'text-slate-400'}`}>Cant.</th>
                  <th className={`px-8 py-5 font-black uppercase text-[10px] tracking-widest ${isDark ? 'text-white/40' : 'text-slate-400'}`}>Precio Venta</th>
                  <th className={`px-8 py-5 font-black uppercase text-[10px] tracking-widest text-right ${isDark ? 'text-white/40' : 'text-slate-400'}`}>Acciones</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${themeData.border}`}>
                {filteredProducts.map(p => (
                  <tr key={p.id} className={`hover:bg-slate-50/30 transition-colors group ${isDark ? 'hover:bg-white/5' : ''}`}>
                    <td className="px-8 py-5">
                      <span className={`font-bold block ${isDark ? 'text-white' : 'text-slate-800'}`}>{p.name}</span>
                      <span className={`text-[10px] uppercase font-bold tracking-tighter ${isDark ? 'text-white/40' : 'text-slate-400'}`}>{p.hasIva ? 'Con IVA' : 'Sin IVA'}</span>
                    </td>
                    <td className="px-8 py-5">
                      <span className={`text-[10px] font-black uppercase tracking-widest px-2 py-1 rounded-lg ${isDark ? 'bg-white/10 text-white/60' : 'bg-slate-100 text-slate-600'}`}>
                        {settings.categories?.find(c => c.id === p.category)?.name || 'Sin Clase'}
                      </span>
                    </td>
                    <td className={`px-8 py-5 font-mono text-sm ${isDark ? 'text-white/60' : 'text-slate-500'}`}>
                      <p className="font-bold">{((p.packCostUsd || 0) * settings.exchangeRate).toFixed(0)} BS</p>
                      <p className="text-[10px] opacity-60">${(p.packCostUsd || 0).toFixed(2)} USD</p>
                    </td>
                    <td className={`px-8 py-5 font-mono text-sm ${isDark ? 'text-white/60' : 'text-slate-500'}`}>
                      {p.isWeighted ? 'N/A' : (p.packQuantity || 1)}
                    </td>
                    <td className="px-8 py-5">
                      <span className={`font-mono font-black block ${isDark ? 'text-white' : 'text-slate-900'}`}>{p.unitPriceBs.toFixed(0)} BS</span>
                      <span className={`text-[10px] font-mono ${isDark ? 'text-white/40' : 'text-slate-400'}`}>${p.unitPriceUsd.toFixed(2)} USD</span>
                    </td>
                    <td className="px-8 py-5 text-right">
                      <div className="flex justify-end gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                        <button onClick={() => editProduct(p)} className={`p-2.5 rounded-xl transition-all ${isDark ? 'bg-white/10 text-white/60 hover:bg-white/20' : 'bg-slate-100 text-slate-500 hover:bg-slate-900 hover:text-white'}`}>
                          <SettingsIcon className="w-4 h-4" />
                        </button>
                        <button onClick={() => deleteProduct(p.id)} className="p-2.5 bg-red-50 text-red-400 hover:bg-red-500 hover:text-white rounded-xl transition-all">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

function HistoryView({ sales, themeData, isDark }: { sales: Sale[], themeData: any, isDark: boolean }) {
  return (
    <div className="flex flex-col gap-8 max-w-4xl mx-auto">
      <div>
        <h2 className={`text-3xl font-black tracking-tight ${isDark ? 'text-white' : 'text-slate-800'}`}>Historial de Ventas</h2>
        <p className={`text-sm ${isDark ? 'text-white/40' : 'text-slate-500'}`}>Registro detallado de todas las transacciones</p>
      </div>

      <div className="space-y-4">
        {sales.length === 0 ? (
          <div className={`${themeData.card} p-20 rounded-[2.5rem] border ${themeData.border} flex flex-col items-center justify-center gap-4`}>
            <History className={`w-16 h-16 stroke-1 ${isDark ? 'text-white/20' : 'text-slate-300'}`} />
            <p className={`text-sm font-medium ${isDark ? 'text-white/40' : 'text-slate-400'}`}>No hay ventas registradas aún</p>
          </div>
        ) : (
          sales.map(s => (
            <motion.div 
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              key={s.id} 
              className={`${themeData.card} p-6 rounded-3xl border ${themeData.border} flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 hover:shadow-lg transition-all group`}
            >
              <div className="flex items-center gap-4">
                <div className={`w-12 h-12 rounded-2xl flex items-center justify-center transition-all ${isDark ? 'bg-white/10 text-white group-hover:bg-white group-hover:text-black' : 'bg-slate-50 text-slate-500 group-hover:bg-slate-900 group-hover:text-white'}`}>
                  <Check className="w-6 h-6" />
                </div>
                <div>
                  <p className={`text-[10px] font-black uppercase tracking-widest leading-none mb-1 ${isDark ? 'text-white/40' : 'text-slate-500'}`}>
                    {parseDate(s.timestamp).toLocaleString([], { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
                  </p>
                  <p className={`text-sm font-bold ${isDark ? 'text-white/80' : 'text-slate-700'}`}>
                    {s.items?.length || 0} productos
                  </p>
                  <div className="flex flex-wrap gap-1 mt-1">
                    {s.payments?.map((p, idx) => (
                      <span key={idx} className={`text-[9px] px-1.5 py-0.5 rounded font-bold ${isDark ? 'bg-white/10 text-white/60' : 'bg-slate-100 text-slate-600'}`}>
                        {p.method}: {p.currency === 'BS' ? `${p.amount.toFixed(0)} BS` : `$${p.amount.toFixed(2)} USD`}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
              <div className={`text-left sm:text-right p-3 sm:p-0 rounded-xl w-full sm:w-auto ${isDark ? 'bg-white/5 sm:bg-transparent' : 'bg-slate-50 sm:bg-transparent'}`}>
                <p className={`font-mono font-black text-2xl leading-none ${isDark ? 'text-white' : 'text-slate-900'}`}>{s.totalBs.toFixed(0)} BS</p>
                <p className={`text-xs font-bold mt-1 ${isDark ? 'text-white/40' : 'text-slate-400'}`}>${s.totalUsd.toFixed(2)} USD</p>
              </div>
            </motion.div>
          ))
        )}
      </div>
    </div>
  );
}

function CalculatorView({ settings, themeData, isDark }: { settings: Settings, themeData: any, isDark: boolean }) {
  const [usd, setUsd] = useState('1');
  const [bs, setBs] = useState(settings.exchangeRate.toString());
  const handleUsdChange = (val: string) => { setUsd(val); setBs(((parseFloat(val) || 0) * settings.exchangeRate).toFixed(2)); };
  const handleBsChange = (val: string) => { setBs(val); setUsd(((parseFloat(val) || 0) / settings.exchangeRate).toFixed(2)); };

  return (
    <div className="flex flex-col gap-8 max-w-xl mx-auto h-full justify-center">
      <div className="text-center">
        <h2 className={`text-3xl font-black tracking-tight ${isDark ? 'text-white' : 'text-slate-800'}`}>Conversor</h2>
        <p className={`text-sm ${isDark ? 'text-white/40' : 'text-slate-500'}`}>Conversión rápida basada en la tasa oficial</p>
      </div>

      <div className={`${themeData.card} p-10 rounded-[3rem] border ${themeData.border} shadow-2xl space-y-8 relative overflow-hidden`}>
        <div className={`absolute top-0 right-0 w-40 h-40 rounded-full -mr-20 -mt-20 blur-3xl ${isDark ? 'bg-white/5' : 'bg-slate-50'}`} />
        
        <div className="space-y-4 relative z-10">
          <label className={`text-xs font-black uppercase tracking-widest block ml-2 ${isDark ? 'text-white/40' : 'text-slate-400'}`}>Dólares (USD)</label>
          <div className="relative">
            <div className={`absolute left-6 top-1/2 -translate-y-1/2 p-2 rounded-xl ${isDark ? 'bg-white/10 text-white' : 'bg-slate-900 text-white'}`}>
              <DollarSign className="w-6 h-6" />
            </div>
            <input 
              type="number" 
              value={usd} 
              onChange={(e) => handleUsdChange(e.target.value)} 
              className={`w-full pl-20 pr-8 py-6 ${themeData.input} border ${themeData.border} rounded-[2rem] text-3xl font-mono font-black focus:ring-4 focus:ring-slate-100 outline-none transition-all ${isDark ? 'text-white' : 'text-slate-800'}`} 
            />
          </div>
        </div>

        <div className="flex justify-center relative z-10">
          <div className={`p-4 rounded-2xl shadow-lg text-white animate-pulse ${isDark ? 'bg-white/10' : 'bg-slate-900'}`}>
            <ArrowRightLeft className="w-6 h-6" />
          </div>
        </div>

        <div className="space-y-4 relative z-10">
          <label className={`text-xs font-black uppercase tracking-widest block ml-2 ${isDark ? 'text-white/40' : 'text-slate-400'}`}>Bolívares (BS)</label>
          <div className="relative">
            <div className="absolute left-6 top-1/2 -translate-y-1/2 bg-emerald-500 text-white p-2 rounded-xl font-bold text-xs">
              BS
            </div>
            <input 
              type="number" 
              value={bs} 
              onChange={(e) => handleBsChange(e.target.value)} 
              className={`w-full pl-20 pr-8 py-6 ${themeData.input} border ${themeData.border} rounded-[2rem] text-3xl font-mono font-black focus:ring-4 focus:ring-slate-100 outline-none transition-all ${isDark ? 'text-white' : 'text-slate-800'}`} 
            />
          </div>
        </div>
      </div>
    </div>
  );
}

function InflationMonitor({ products, settings, themeData, isDark }: { products: Product[], settings: Settings, themeData: any, isDark: boolean }) {
  const [updating, setUpdating] = useState(false);

  const affectedProducts = useMemo(() => {
    return products.map(p => {
      const originalUsd = p.originalUnitPriceUsd || p.unitPriceUsd;
      const currentUsd = p.unitPriceBs / settings.exchangeRate;
      const lossUsd = originalUsd - currentUsd;
      const lossPercentage = (lossUsd / originalUsd) * 100;
      
      // Suggested price to maintain original USD value
      const suggestedBs = Math.round((originalUsd * settings.exchangeRate) / 10) * 10;
      
      return {
        ...p,
        currentUsd,
        originalUsd,
        lossUsd,
        lossPercentage,
        suggestedBs,
        isAffected: lossPercentage > 1 // More than 1% loss
      };
    }).filter(p => p.isAffected).sort((a, b) => b.lossPercentage - a.lossPercentage);
  }, [products, settings.exchangeRate]);

  const updateAllPrices = async () => {
    if (affectedProducts.length === 0) return;
    setUpdating(true);
    try {
      const promises = affectedProducts.map(p => 
        supabase.from('products').update({
          unit_price_bs: p.suggestedBs,
          unit_price_usd: p.suggestedBs / settings.exchangeRate,
          updated_at: new Date().toISOString()
        }).eq('id', p.id)
      );
      await Promise.all(promises);
      toast.success(`${affectedProducts.length} productos actualizados`);
    } catch (error) {
      toast.error('Error al actualizar precios');
    } finally {
      setUpdating(false);
    }
  };

  return (
    <div className="h-full flex flex-col p-4 gap-4 overflow-hidden">
      <div className={`${themeData.card} p-4 rounded-xl border ${themeData.border} flex justify-between items-center shadow-sm`}>
        <div>
          <h2 className={`text-lg font-bold ${isDark ? 'text-white' : 'text-slate-800'}`}>Monitor de Inflación</h2>
          <p className={`text-sm ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            Tasa actual: <span className="font-mono font-bold text-orange-500">{settings.exchangeRate.toFixed(2)} Bs/$</span>
          </p>
        </div>
        {affectedProducts.length > 0 && (
          <button
            onClick={updateAllPrices}
            disabled={updating}
            className={`${themeData.button} text-white px-4 py-2 rounded-lg font-bold shadow-lg hover:scale-105 transition-transform flex items-center gap-2 disabled:opacity-50`}
          >
            {updating ? <RefreshCw className="animate-spin w-4 h-4" /> : <RefreshCw className="w-4 h-4" />}
            Actualizar Todo ({affectedProducts.length})
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto pr-2 space-y-3 custom-scrollbar">
        {affectedProducts.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center opacity-50">
            <Check className="w-16 h-16 text-emerald-500 mb-2" />
            <p className="text-lg font-medium">Precios saludables</p>
            <p className="text-sm">Todos los productos mantienen su valor en USD.</p>
          </div>
        ) : (
          affectedProducts.map(p => (
            <div key={p.id} className={`${themeData.card} p-4 rounded-xl border ${themeData.border} shadow-sm flex flex-col gap-3`}>
              <div className="flex justify-between items-start">
                <div>
                  <h3 className={`font-bold ${isDark ? 'text-white' : 'text-slate-800'}`}>{p.name}</h3>
                  <p className="text-xs text-slate-500">Original: {p.originalUsd.toFixed(2)}$ @ {p.originalExchangeRate?.toFixed(2)} Bs</p>
                </div>
                <div className="text-right">
                  <span className="text-xs font-bold px-2 py-1 rounded bg-red-500/20 text-red-500">
                    -{p.lossPercentage.toFixed(1)}% de valor
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-4">
                <div className="p-2 rounded-lg bg-slate-500/5 border border-slate-500/10">
                  <p className="text-[10px] uppercase tracking-wider text-slate-500 mb-1 text-center">Precio Actual</p>
                  <p className={`font-mono font-bold text-center ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>{p.unitPriceBs.toFixed(0)} BS</p>
                  <p className="text-[10px] text-slate-500 text-center">${p.currentUsd.toFixed(2)} USD</p>
                </div>
                <div className="p-2 rounded-lg bg-orange-500/5 border border-orange-500/10">
                  <p className="text-[10px] uppercase tracking-wider text-orange-500 mb-1 text-center">Diferencia</p>
                  <p className="font-mono font-bold text-orange-500 text-center">-{p.lossUsd.toFixed(2)}$</p>
                </div>
                <div className="p-2 rounded-lg bg-emerald-500/5 border border-emerald-500/10">
                  <p className="text-[10px] uppercase tracking-wider text-emerald-500 mb-1 text-center">Sugerido</p>
                  <p className="font-mono font-bold text-emerald-500 text-center">{p.suggestedBs.toFixed(0)} BS</p>
                  <p className="text-[10px] text-emerald-500 text-center">${p.originalUsd.toFixed(2)} USD</p>
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

function NotepadView({ products, settings, themeData, isDark }: { products: Product[], settings: Settings, themeData: any, isDark: boolean }) {
  const [text, setText] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const handleSave = async () => {
    if (!text.trim()) return toast.error('El bloc está vacío');
    setIsSaving(true);
    
    // Split by semicolon
    const lines = text.split(';').map(l => l.trim()).filter(l => l.includes(':'));
    
    if (lines.length === 0) {
      setIsSaving(false);
      return toast.error('Formato inválido. Usa "Producto: Precio;"');
    }

    let created = 0;
    let updated = 0;

    try {
      for (const line of lines) {
        const [namePart, pricePart] = line.split(':').map(s => s.trim());
        const priceBs = parseFloat(pricePart);
        
        if (isNaN(priceBs)) continue;

        const existing = products.find(p => p.name.toLowerCase().trim() === namePart.toLowerCase().trim());
        
        const priceUsd = priceBs / settings.exchangeRate;

        if (existing) {
          await supabase.from('products').update({
            unit_price_bs: priceBs,
            unit_price_usd: priceUsd,
            updated_at: new Date().toISOString()
          }).eq('id', existing.id);
          updated++;
        } else {
          // For new products, we might need a category. We'll use AI or default.
          const catId = await classifyProductWithAI(namePart, settings.categories);
          const productData = {
            id: crypto.randomUUID(),
            name: namePart,
            pack_quantity: 1,
            pack_cost_usd: 0,
            pack_cost_bs: 0,
            margin: 30,
            has_iva: false,
            category: catId || 'viveres',
            unit_price_usd: priceUsd,
            unit_price_bs: priceBs,
            stock: 999999,
            original_unit_price_usd: priceUsd,
            original_exchange_rate: settings.exchangeRate,
            updated_at: new Date().toISOString()
          };
          await supabase.from('products').insert(productData);
          created++;
        }
      }
      toast.success(`Proceso completado: ${created} creados, ${updated} actualizados`);
      setText('');
    } catch (error) {
      console.error('Error in Notepad save:', error);
      toast.error('Error al procesar algunos productos');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="flex flex-col h-full gap-6 p-8">
      <div className="flex justify-between items-center">
        <div>
          <h2 className={`text-2xl font-black ${isDark ? 'text-white' : 'text-slate-800'}`}>Bloc de Notas de Precios</h2>
          <p className={`text-xs ${isDark ? 'text-white/40' : 'text-slate-400'}`}>Formato: Nombre: Precio; Nombre: Precio;</p>
        </div>
        <button 
          onClick={handleSave}
          disabled={isSaving}
          className={`${themeData.button} text-white px-8 py-3 rounded-2xl font-black uppercase tracking-widest flex items-center gap-2 shadow-lg disabled:opacity-50 active:scale-95 transition-all text-xs`}
        >
          {isSaving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          Guardar Cambios
        </button>
      </div>
      <div className="flex-1 relative">
        <textarea 
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Ejemplo: Harina Pan: 45; Arroz Mary: 38; Café Fama: 120;"
          className={`w-full h-full p-8 rounded-[2.5rem] border ${themeData.border} ${themeData.input} font-mono text-sm resize-none focus:ring-2 focus:ring-slate-900 outline-none transition-all ${isDark ? 'text-white' : 'text-slate-800'} shadow-inner`}
        />
        <div className="absolute bottom-6 right-8 flex gap-4">
          <div className={`px-4 py-2 rounded-xl bg-black/5 backdrop-blur-md border ${themeData.border} text-[10px] font-bold ${isDark ? 'text-white/40' : 'text-slate-400'}`}>
            {text.split(';').filter(l => l.trim().includes(':')).length} Productos detectados
          </div>
        </div>
      </div>
      <div className={`p-6 rounded-3xl ${isDark ? 'bg-white/5' : 'bg-slate-50'} border ${themeData.border}`}>
        <h4 className={`text-[10px] font-black uppercase tracking-widest mb-2 ${isDark ? 'text-white/40' : 'text-slate-400'}`}>Instrucciones</h4>
        <p className={`text-[10px] leading-relaxed ${isDark ? 'text-white/60' : 'text-slate-600'}`}>
          Escribe el nombre del producto seguido de dos puntos (:) y el precio en Bolívares. Separa cada producto con un punto y coma (;). 
          Si el producto ya existe, se actualizará su precio. Si no existe, se creará uno nuevo automáticamente usando IA para clasificarlo.
        </p>
      </div>
    </div>
  );
}

function SettingsApp({ user, settings, setSettings, logout, wallpaper, setWallpaper, wallpapers, theme, setTheme, themes, themeData, isDark, showConfirm }: { user: User | null, settings: Settings, setSettings: React.Dispatch<React.SetStateAction<Settings>>, logout: () => void, wallpaper: string, setWallpaper: (w: string) => void, wallpapers: any, theme: string, setTheme: (t: any) => void, themes: any, themeData: any, isDark: boolean, showConfirm: (title: string, message: string, onConfirm: () => void) => void }) {
  const [newRate, setNewRate] = useState(settings.exchangeRate.toString());
  const [isSyncing, setIsSyncing] = useState(false);
  
  const [catName, setCatName] = useState('');
  const [catMargin, setCatMargin] = useState('30');

  const updateRate = async (rateToSet?: number) => {
    const rate = rateToSet || parseFloat(newRate);
    if (isNaN(rate) || rate <= 0) return toast.error('Inválido');
    try {
      await supabaseService.saveSettings({ ...settings, exchangeRate: rate });
      toast.success('Tasa actualizada');
      if (rateToSet) setNewRate(rateToSet.toString());
    } catch (error) {
      console.error('Error updating rate:', error);
      toast.error('Error al actualizar tasa');
    }
  };

  const addCategory = async () => {
    if (!catName) return toast.error('Nombre de categoría requerido');
    const newCat: Category = {
      id: crypto.randomUUID(),
      name: catName,
      margin: parseFloat(catMargin) || 30
    };
    try {
      await supabaseService.saveCategory(newCat);
      setSettings(prev => ({ ...prev, categories: [...(prev.categories || []), newCat] }));
      toast.success('Categoría añadida');
      setCatName('');
      setCatMargin('30');
    } catch (error) {
      console.error('Error adding category:', error);
      toast.error('Error al añadir categoría');
    }
  };

  const deleteCategory = async (id: string) => {
    showConfirm(
      'Eliminar Categoría',
      '¿Estás seguro de que deseas eliminar esta categoría?',
      async () => {
        try {
          await supabase.from('categories').delete().eq('id', id);
          setSettings(prev => ({ ...prev, categories: prev.categories.filter(c => c.id !== id) }));
          toast.success('Categoría eliminada');
        } catch (error) {
          console.error('Error deleting category:', error);
          toast.error('Error al eliminar categoría');
        }
      }
    );
  };

  const fetchBcvRate = async () => {
    setIsSyncing(true);
    try {
      const response = await fetch('/api/bcv-rate?force=true');
      const data = await response.json();
      if (data.rate) {
        await supabaseService.saveSettings({ 
          ...settings, 
          exchangeRate: data.rate,
          rateSource: data.source || 'BCV',
          lastSync: Date.now()
        });
        toast.success(`Sincronizado con ${data.source || 'BCV'}: ${data.rate} BS/$`);
      } else {
        toast.error('No se pudo obtener la tasa del BCV');
      }
    } catch (error) {
      console.error('Error fetching BCV rate:', error);
      toast.error('Error al conectar con el servidor');
    } finally {
      setIsSyncing(false);
    }
  };

  const saveCustomization = async () => {
    try {
      await supabaseService.saveSettings({ 
        ...settings, 
        theme, 
        wallpaper 
      });
      toast.success('Personalización guardada permanentemente');
    } catch (error) {
      console.error('Error saving customization:', error);
      toast.error('Error al guardar personalización');
    }
  };

  return (
    <div className="flex flex-col gap-8 max-w-2xl mx-auto pb-20">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className={`${themeData.card} p-8 rounded-3xl border ${themeData.border} shadow-sm space-y-6`}>
          <div className="flex justify-between items-center">
            <h3 className={`font-bold flex items-center gap-2 ${isDark ? 'text-white' : 'text-slate-800'}`}>
              <DollarSign className="w-5 h-5 text-emerald-500" />
              Tasa de Cambio
            </h3>
            <div className="flex items-center gap-2">
              <div className="text-right">
                <span className={`text-[10px] font-black uppercase tracking-widest block ${isDark ? 'text-white/20' : 'text-slate-300'}`}>
                  Fuente: {settings.rateSource || 'BCV'}
                </span>
                {settings.lastSync && (
                  <span className={`text-[8px] font-bold uppercase tracking-tighter block ${isDark ? 'text-white/10' : 'text-slate-400'}`}>
                    {new Date(settings.lastSync).toLocaleTimeString()}
                  </span>
                )}
              </div>
              <button 
                onClick={fetchBcvRate} 
                disabled={isSyncing}
                className={`p-2 rounded-xl transition-all ${isSyncing ? 'bg-slate-100 text-slate-400 animate-spin' : 'bg-emerald-50 text-emerald-600 hover:bg-emerald-600 hover:text-white'}`}
                title="Sincronizar con BCV"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>
          </div>
          <div className="flex gap-2">
            <input type="number" value={newRate} onChange={(e) => setNewRate(e.target.value)} className={`flex-1 p-3 ${themeData.input} border ${themeData.border} rounded-xl font-mono font-bold focus:ring-2 focus:ring-slate-900 outline-none transition-all ${isDark ? 'text-white' : 'text-slate-800'}`} />
            <button onClick={() => updateRate()} className={`${themeData.button} text-white px-6 rounded-xl font-bold hover:bg-slate-800 transition-all`}>Actualizar</button>
          </div>
          <p className={`text-xs ${isDark ? 'text-white/40' : 'text-slate-400'}`}>Esta tasa se aplica a todos los cálculos del sistema. Puedes sincronizarla automáticamente con el BCV usando el botón de arriba.</p>
        </div>

        <div className={`${themeData.card} p-8 rounded-3xl border ${themeData.border} shadow-sm space-y-6`}>
          <h3 className={`font-bold flex items-center gap-2 ${isDark ? 'text-white' : 'text-slate-800'}`}>
            <Package className="w-5 h-5 text-orange-500" />
            Categorías y Márgenes
          </h3>
          <div className="space-y-4">
            <div className="flex gap-2">
              <input 
                type="text" 
                placeholder="Nombre" 
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                className={`flex-1 p-2 text-xs ${themeData.input} border ${themeData.border} rounded-xl outline-none font-bold ${isDark ? 'text-white' : 'text-slate-800'}`} 
              />
              <input 
                type="number" 
                placeholder="%" 
                value={catMargin}
                onChange={(e) => setCatMargin(e.target.value)}
                className={`w-16 p-2 text-xs ${themeData.input} border ${themeData.border} rounded-xl outline-none font-bold ${isDark ? 'text-white' : 'text-slate-800'}`} 
              />
              <button onClick={addCategory} className="bg-slate-900 text-white p-2 rounded-xl hover:bg-slate-800 transition-all">
                <Plus className="w-4 h-4" />
              </button>
            </div>
            <div className="max-h-40 overflow-y-auto space-y-2 pr-2 custom-scrollbar">
              {settings.categories?.map(cat => (
                <div key={cat.id} className={`flex justify-between items-center p-3 rounded-xl border ${themeData.border} ${isDark ? 'bg-white/5' : 'bg-slate-50'}`}>
                  <div>
                    <p className={`text-xs font-bold ${isDark ? 'text-white' : 'text-slate-800'}`}>{cat.name}</p>
                    <p className={`text-[10px] ${isDark ? 'text-white/40' : 'text-slate-400'}`}>Margen: {cat.margin}%</p>
                  </div>
                  <button onClick={() => deleteCategory(cat.id)} className="text-red-400 hover:text-red-600">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className={`${themeData.card} p-8 rounded-3xl border ${themeData.border} shadow-sm space-y-6 md:col-span-2`}>
          <div className="flex justify-between items-center">
            <h3 className={`font-bold flex items-center gap-2 ${isDark ? 'text-white' : 'text-slate-800'}`}>
              <Monitor className="w-5 h-5 text-blue-500" />
              Personalización Total
            </h3>
            <button 
              onClick={saveCustomization}
              className={`flex items-center gap-2 px-6 py-2 rounded-xl font-bold transition-all shadow-lg active:scale-95 ${themeData.button} text-white`}
            >
              <Save className="w-4 h-4" /> Guardar Cambios
            </button>
          </div>
          
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            <div className="space-y-4">
              <label className={`text-[10px] font-black uppercase tracking-widest block ${isDark ? 'text-white/40' : 'text-slate-400'}`}>Paleta de Colores</label>
              <div className="grid grid-cols-4 gap-3">
                {Object.keys(themes).map(t => (
                  <button 
                    key={t} 
                    onClick={() => setTheme(t as any)} 
                    className={`h-12 rounded-xl border-2 transition-all relative overflow-hidden ${theme === t ? 'border-blue-500 scale-105 shadow-md' : 'border-transparent hover:border-white/20'}`}
                    title={t}
                  >
                    <div className={`absolute inset-0 ${themes[t as keyof typeof themes].pos.main}`} />
                    {theme === t && (
                      <div className="absolute inset-0 flex items-center justify-center bg-black/20">
                        <Check className="w-5 h-5 text-white" />
                      </div>
                    )}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-4">
              <label className={`text-[10px] font-black uppercase tracking-widest block ${isDark ? 'text-white/40' : 'text-slate-400'}`}>Fondo de Pantalla</label>
              <div className="grid grid-cols-4 gap-3">
                {Object.keys(wallpapers).map(w => (
                  <button 
                    key={w} 
                    onClick={() => setWallpaper(w)} 
                    className={`h-12 rounded-xl border-2 transition-all relative overflow-hidden ${wallpaper === w ? 'border-blue-500 scale-105 shadow-md' : 'border-transparent hover:border-white/20'}`}
                    title={w}
                  >
                    <div className={`absolute inset-0 ${wallpapers[w as keyof typeof wallpapers]}`} />
                    {wallpaper === w && (
                      <div className="absolute inset-0 flex items-center justify-center bg-black/20">
                        <Check className="w-5 h-5 text-white" />
                      </div>
                    )}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className={`${themeData.card} p-8 rounded-3xl border ${themeData.border} shadow-sm flex items-center justify-between`}>
        <div className="flex items-center gap-4">
          <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-inner ${isDark ? 'bg-white/10' : 'bg-slate-100'}`}>
            <UserIcon className={`w-7 h-7 ${isDark ? 'text-white/40' : 'text-slate-400'}`} />
          </div>
          <div>
            <p className={`text-lg font-bold ${isDark ? 'text-white' : 'text-slate-800'}`}>{user?.user_metadata?.full_name || user?.email}</p>
            <p className={`text-sm ${isDark ? 'text-white/40' : 'text-slate-400'}`}>{user?.email}</p>
          </div>
        </div>
        <button onClick={logout} className={`px-8 py-3 rounded-xl text-red-500 font-bold border transition-all flex items-center gap-2 ${isDark ? 'border-red-500/20 hover:bg-red-500/10' : 'border-red-100 hover:bg-red-50'}`}>
          <LogOut className="w-5 h-5" />
          Cerrar Sesión
        </button>
      </div>
    </div>
  );
}


function SimulatorView({ products, settings, themeData, isDark }: { products: Product[], settings: Settings, themeData: any, isDark: boolean }) {
  const [search, setSearch] = useState('');
  const [simCart, setSimCart] = useState<CartItem[]>([]);

  const filteredProducts = products.filter(p => p.name.toLowerCase().includes(search.toLowerCase()));

  const totals = useMemo(() => {
    const bs = simCart.reduce((acc, item) => {
      const itemTotalBs = item.unitPriceBs * item.quantity;
      const roundedItemTotalBs = item.isWeighted ? Math.round(itemTotalBs / 10) * 10 : itemTotalBs;
      return acc + roundedItemTotalBs;
    }, 0);
    const usd = bs / settings.exchangeRate;
    return { usd, bs };
  }, [simCart, settings.exchangeRate]);

  const addToSimCart = (product: Product) => {
    setSimCart(prev => {
      const existing = prev.find(item => item.id === product.id);
      if (existing) {
        return prev.map(item => item.id === product.id ? { ...item, quantity: item.quantity + 1 } : item);
      }
      return [...prev, { ...product, quantity: 1 }];
    });
  };

  const removeFromSimCart = (id: string) => {
    setSimCart(prev => prev.filter(item => item.id !== id));
  };

  const updateSimQuantity = (id: string, delta: number) => {
    setSimCart(prev => prev.map(item => {
      if (item.id === id) {
        const step = item.isWeighted ? 0.05 : 1;
        const newQty = Math.max(step, item.quantity + (delta * step));
        return { ...item, quantity: newQty };
      }
      return item;
    }));
  };

  const generateShareText = () => {
    if (simCart.length === 0) return '';
    
    let text = `🛍️ *Simulación de Venta*\n\n`;
    simCart.forEach(item => {
      const itemTotalBs = item.unitPriceBs * item.quantity;
      const roundedItemTotalBs = item.isWeighted ? Math.round(itemTotalBs / 10) * 10 : itemTotalBs;
      text += `• ${item.name} x${item.isWeighted ? item.quantity.toFixed(3) + 'kg' : item.quantity}\n`;
      text += `  Precio: ${item.unitPriceBs.toFixed(0)} BS / $${item.unitPriceUsd.toFixed(2)} USD\n`;
      text += `  Subtotal: ${roundedItemTotalBs.toFixed(0)} BS / $${(roundedItemTotalBs / settings.exchangeRate).toFixed(2)} USD\n\n`;
    });
    
    text += `--------------------------\n`;
    text += `💰 *TOTAL ESTIMADO*\n`;
    text += `🇻🇪 BS: ${totals.bs.toFixed(0)} BS\n`;
    text += `💵 USD: $${totals.usd.toFixed(2)}\n`;
    text += `📊 Tasa: ${settings.exchangeRate} BS/$\n\n`;
    text += `_Generado por POS Rápido OS_`;
    
    return text;
  };

  const copyToClipboard = () => {
    const text = generateShareText();
    if (!text) {
      toast.error('El carrito está vacío');
      return;
    }
    navigator.clipboard.writeText(text);
    toast.success('Simulación copiada al portapapeles');
  };

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="p-6 border-b border-white/10 flex justify-between items-center">
        <div>
          <h2 className={`text-2xl font-black uppercase tracking-tight ${isDark ? 'text-white' : 'text-slate-800'}`}>Simulador de Venta</h2>
          <p className={`text-xs font-bold uppercase tracking-widest ${isDark ? 'text-white/40' : 'text-slate-500'}`}>Crea presupuestos rápidos para compartir</p>
        </div>
        <button 
          onClick={copyToClipboard}
          className={`flex items-center gap-2 px-6 py-3 rounded-xl font-bold transition-all shadow-lg active:scale-95 ${themeData.button} text-white`}
        >
          <Share2 className="w-4 h-4" /> Compartir Simulación
        </button>
      </div>

      <div className="flex-1 flex overflow-hidden">
        {/* Product Selection */}
        <div className="w-1/2 p-6 overflow-y-auto border-r border-white/10 no-scrollbar">
          <div className="relative mb-6">
            <Search className={`absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 ${isDark ? 'text-white/20' : 'text-slate-400'}`} />
            <input 
              type="text" 
              placeholder="Buscar productos para simular..." 
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className={`w-full pl-12 pr-4 py-4 rounded-2xl border-2 transition-all outline-none font-medium ${isDark ? 'bg-white/5 border-white/10 text-white focus:border-white/30' : 'bg-white border-slate-100 text-slate-900 focus:border-slate-900'}`}
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            {filteredProducts.map(p => (
              <button 
                key={p.id} 
                onClick={() => addToSimCart(p)}
                className={`p-4 rounded-2xl border transition-all text-left group relative overflow-hidden ${isDark ? 'bg-white/5 border-white/10 hover:bg-white/10' : 'bg-white border-slate-100 hover:border-slate-900 shadow-sm'}`}
              >
                <div className={`absolute top-0 right-0 w-12 h-12 ${themeData.main} opacity-0 group-hover:opacity-10 transition-all rounded-bl-full`} />
                <p className={`font-black text-sm mb-1 truncate ${isDark ? 'text-white' : 'text-slate-800'}`}>{p.name}</p>
                <div className="flex justify-between items-end">
                  <div>
                    <p className={`text-lg font-mono font-black ${isDark ? 'text-white' : 'text-slate-900'}`}>{p.unitPriceBs.toFixed(0)} BS</p>
                    <p className={`text-[10px] font-mono font-bold ${isDark ? 'text-white/40' : 'text-slate-400'}`}>${p.unitPriceUsd.toFixed(2)} USD</p>
                  </div>
                  <Plus className={`w-5 h-5 ${isDark ? 'text-white/20' : 'text-slate-300'} group-hover:text-teal-500 transition-all`} />
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Simulation Cart */}
        <div className={`w-1/2 flex flex-col ${isDark ? 'bg-black/20' : 'bg-slate-50/50'}`}>
          <div className="flex-1 overflow-y-auto p-6 no-scrollbar">
            <div className="flex items-center gap-2 mb-6">
              <ShoppingCart className={`w-5 h-5 ${isDark ? 'text-white/40' : 'text-slate-400'}`} />
              <h3 className={`text-xs font-black uppercase tracking-widest ${isDark ? 'text-white/40' : 'text-slate-500'}`}>Detalle de Simulación</h3>
            </div>

            {simCart.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center opacity-20">
                <Share2 className="w-16 h-16 mb-4" />
                <p className="text-sm font-black uppercase tracking-widest">Carrito Vacío</p>
              </div>
            ) : (
              <div className="space-y-3">
                {simCart.map(item => (
                  <div key={item.id} className={`p-4 rounded-2xl border flex items-center gap-4 ${isDark ? 'bg-white/5 border-white/10' : 'bg-white border-slate-100 shadow-sm'}`}>
                    <div className="flex-1 min-w-0">
                      <p className={`font-black text-sm truncate ${isDark ? 'text-white' : 'text-slate-800'}`}>{item.name}</p>
                      <p className={`text-[10px] font-mono font-bold ${isDark ? 'text-white/40' : 'text-slate-400'}`}>
                        {item.unitPriceBs.toFixed(0)} BS / ${item.unitPriceUsd.toFixed(2)} USD
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="text-right mr-3">
                        <p className={`text-[10px] font-mono font-black ${isDark ? 'text-white' : 'text-slate-800'}`}>
                          {item.isWeighted 
                            ? (Math.round((item.unitPriceBs * item.quantity) / 10) * 10).toFixed(0) 
                            : (item.unitPriceBs * item.quantity).toFixed(0)} BS
                        </p>
                      </div>
                      <button onClick={() => updateSimQuantity(item.id, -1)} className={`p-1 rounded-lg hover:bg-red-500/10 text-red-400 transition-all`}><MinusCircle className="w-5 h-5" /></button>
                      <span className={`font-mono font-black text-sm ${item.isWeighted ? 'min-w-[3rem]' : 'w-6'} text-center ${isDark ? 'text-white' : 'text-slate-900'}`}>
                        {item.isWeighted ? `${item.quantity.toFixed(3)}kg` : item.quantity}
                      </span>
                      <button onClick={() => updateSimQuantity(item.id, 1)} className={`p-1 rounded-lg hover:bg-green-500/10 text-green-400 transition-all`}><PlusCircle className="w-5 h-5" /></button>
                      <button onClick={() => removeFromSimCart(item.id)} className="ml-2 text-slate-300 hover:text-red-500 transition-all"><Trash2 className="w-4 h-4" /></button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="p-6 border-t border-white/10 bg-black/5">
            <div className="flex justify-between items-end mb-6">
              <div>
                <p className={`text-[10px] font-black uppercase tracking-widest mb-1 ${isDark ? 'text-white/40' : 'text-slate-500'}`}>Total Simulado</p>
                <p className={`text-4xl font-mono font-black ${isDark ? 'text-white' : 'text-slate-900'}`}>{totals.bs.toFixed(0)} BS</p>
              </div>
              <div className="text-right">
                <p className={`text-lg font-mono font-black ${isDark ? 'text-white/60' : 'text-slate-600'}`}>${totals.usd.toFixed(2)} USD</p>
                <p className={`text-[10px] font-mono font-bold ${isDark ? 'text-white/30' : 'text-slate-400'}`}>Tasa: {settings.exchangeRate}</p>
              </div>
            </div>
            <button 
              onClick={() => setSimCart([])}
              className={`w-full py-4 rounded-2xl font-black uppercase tracking-widest border-2 transition-all active:scale-95 ${isDark ? 'border-white/10 text-white/40 hover:bg-white/5' : 'border-slate-100 text-slate-400 hover:bg-slate-50'}`}
            >
              Limpiar Simulador
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
