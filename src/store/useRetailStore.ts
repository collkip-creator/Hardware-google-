import { useEffect, useState } from 'react';
import {
  SEED_ADJUSTMENTS,
  SEED_OUTBOX,
  SEED_PRODUCTS,
  SEED_SALES,
  SEED_STAFF,
} from '../data/seedData';
import {
  OutboxEntry,
  OutboxEventType,
  PaymentMethod,
  Product,
  SaleLineItem,
  SaleReceipt,
  StaffMember,
  StockAdjustmentLog,
} from '../types';

const STORAGE_KEY = 'hrms_workstation_v1';

interface PersistedState {
  products: Product[];
  sales: SaleReceipt[];
  outbox: OutboxEntry[];
  adjustments: StockAdjustmentLog[];
  activeStaffId: string | null;
  isOfflineMode: boolean;
  lastSyncedAt: string | null;
}

function loadInitialState(): PersistedState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedState>;
      if (Array.isArray(parsed.products) && Array.isArray(parsed.sales)) {
        return {
          products: parsed.products,
          sales: parsed.sales,
          outbox: Array.isArray(parsed.outbox) ? parsed.outbox : SEED_OUTBOX,
          adjustments: Array.isArray(parsed.adjustments) ? parsed.adjustments : SEED_ADJUSTMENTS,
          activeStaffId: parsed.activeStaffId ?? SEED_STAFF[0].id,
          isOfflineMode: Boolean(parsed.isOfflineMode),
          lastSyncedAt: parsed.lastSyncedAt ?? '2026-12-08T09:14:12Z',
        };
      }
    }
  } catch {
    // Fallback to clean seed state if localStorage is unavailable or malformed
  }
  return {
    products: SEED_PRODUCTS,
    sales: SEED_SALES,
    outbox: SEED_OUTBOX,
    adjustments: SEED_ADJUSTMENTS,
    activeStaffId: SEED_STAFF[0].id,
    isOfflineMode: false,
    lastSyncedAt: '2026-12-08T09:14:12Z',
  };
}

export function useRetailStore() {
  const [state, setState] = useState<PersistedState>(loadInitialState);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore quota errors in restricted sandboxes
    }
  }, [state]);

  const activeStaff: StaffMember | null =
    SEED_STAFF.find((s) => s.id === state.activeStaffId) ?? null;

  const createOutboxEntry = (
    eventType: OutboxEventType,
    summary: string,
    staffName: string
  ): OutboxEntry => ({
    id: `out-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    eventType,
    summary,
    staffName,
    createdAt: new Date().toISOString(),
    syncedAt: null,
    status: 'Pending',
    attempts: 0,
  });

  const signInWithPin = (pin: string): { ok: boolean; staff?: StaffMember; error?: string } => {
    const match = SEED_STAFF.find((s) => s.pin === pin.trim());
    if (!match) {
      return { ok: false, error: 'PIN not recognized in offline staff directory.' };
    }
    setState((prev) => ({
      ...prev,
      activeStaffId: match.id,
      outbox: [
        createOutboxEntry('SHIFT_SIGN_IN', `Workstation unlock (${match.role})`, match.name),
        ...prev.outbox,
      ],
    }));
    return { ok: true, staff: match };
  };

  const lockWorkstation = () => {
    setState((prev) => ({ ...prev, activeStaffId: null }));
  };

  const toggleOfflineMode = () => {
    setState((prev) => ({ ...prev, isOfflineMode: !prev.isOfflineMode }));
  };

  const completeSale = (params: {
    items: SaleLineItem[];
    customerName: string;
    paymentMethod: PaymentMethod;
    discountPercent: number;
    tenderedAmount: number;
  }): SaleReceipt | null => {
    if (!activeStaff || params.items.length === 0) return null;

    const subtotal = params.items.reduce((sum, item) => sum + item.lineTotal, 0);
    const discountAmount = Number(((subtotal * params.discountPercent) / 100).toFixed(2));
    const discounted = Math.max(0, subtotal - discountAmount);
    const taxAmount = Number((discounted * 0.08).toFixed(2));
    const total = Number((discounted + taxAmount).toFixed(2));
    const tendered =
      params.paymentMethod === 'Cash' ? Math.max(total, params.tenderedAmount) : total;
    const changeDue = Number(Math.max(0, tendered - total).toFixed(2));

    const nextSeq = 420 + state.sales.length;
    const receipt: SaleReceipt = {
      id: `sale-${Date.now()}`,
      receiptNumber: `TKT-2026-0${nextSeq}`,
      createdAt: new Date().toISOString(),
      staffId: activeStaff.id,
      staffName: activeStaff.name,
      customerName: params.customerName.trim() || 'Walk-in Customer',
      paymentMethod: params.paymentMethod,
      discountPercent: params.discountPercent,
      subtotal: Number(subtotal.toFixed(2)),
      discountAmount,
      taxAmount,
      total,
      tenderedAmount: Number(tendered.toFixed(2)),
      changeDue,
      status: 'Completed',
      items: params.items,
    };

    const qtyById = new Map<string, number>();
    for (const item of params.items) {
      qtyById.set(item.productId, (qtyById.get(item.productId) ?? 0) + item.quantity);
    }

    const now = new Date().toISOString();

    setState((prev) => ({
      ...prev,
      products: prev.products.map((p) => {
        const deducted = qtyById.get(p.id);
        if (!deducted) return p;
        return {
          ...p,
          stockOnHand: Math.max(0, p.stockOnHand - deducted),
          updatedAt: now,
        };
      }),
      sales: [receipt, ...prev.sales],
      outbox: [
        createOutboxEntry(
          'SALE_CREATED',
          `Receipt ${receipt.receiptNumber} · £${receipt.total.toFixed(2)} (${receipt.paymentMethod})`,
          activeStaff.name
        ),
        ...prev.outbox,
      ],
    }));

    return receipt;
  };

  const voidSale = (saleId: string) => {
    if (!activeStaff || !activeStaff.canVoidSales) return;
    const target = state.sales.find((s) => s.id === saleId);
    if (!target || target.status === 'Voided') return;

    const restockById = new Map<string, number>();
    for (const item of target.items) {
      restockById.set(item.productId, (restockById.get(item.productId) ?? 0) + item.quantity);
    }

    const now = new Date().toISOString();

    setState((prev) => ({
      ...prev,
      products: prev.products.map((p) => {
        const addBack = restockById.get(p.id);
        if (!addBack) return p;
        return { ...p, stockOnHand: p.stockOnHand + addBack, updatedAt: now };
      }),
      sales: prev.sales.map((s) => (s.id === saleId ? { ...s, status: 'Voided' } : s)),
      outbox: [
        createOutboxEntry(
          'SALE_VOIDED',
          `Voided ${target.receiptNumber} · £${target.total.toFixed(2)} restocked`,
          activeStaff.name
        ),
        ...prev.outbox,
      ],
    }));
  };

  const adjustStock = (productId: string, delta: number, reason: string) => {
    if (!activeStaff || !activeStaff.canEditInventory || delta === 0) return;
    const product = state.products.find((p) => p.id === productId);
    if (!product) return;

    const previousQty = product.stockOnHand;
    const newQty = Math.max(0, previousQty + delta);
    const actualDelta = newQty - previousQty;
    if (actualDelta === 0) return;

    const now = new Date().toISOString();
    const adjLog: StockAdjustmentLog = {
      id: `adj-${Date.now()}`,
      productId: product.id,
      sku: product.sku,
      productName: product.name,
      delta: actualDelta,
      previousQty,
      newQty,
      reason: reason.trim() || 'Manual stock count adjustment',
      staffName: activeStaff.name,
      createdAt: now,
    };

    setState((prev) => ({
      ...prev,
      products: prev.products.map((p) =>
        p.id === productId ? { ...p, stockOnHand: newQty, updatedAt: now } : p
      ),
      adjustments: [adjLog, ...prev.adjustments],
      outbox: [
        createOutboxEntry(
          'STOCK_ADJUSTED',
          `${product.sku} (${actualDelta > 0 ? `+${actualDelta}` : actualDelta}) · ${adjLog.reason}`,
          activeStaff.name
        ),
        ...prev.outbox,
      ],
    }));
  };

  const addProduct = (input: Omit<Product, 'id' | 'updatedAt'>) => {
    if (!activeStaff || !activeStaff.canEditInventory) return;
    const now = new Date().toISOString();
    const created: Product = {
      ...input,
      id: `prod-${Date.now()}`,
      updatedAt: now,
    };
    setState((prev) => ({
      ...prev,
      products: [created, ...prev.products],
      outbox: [
        createOutboxEntry(
          'PRODUCT_ADDED',
          `Added SKU ${created.sku} · ${created.name} (${created.stockOnHand} ${created.unit})`,
          activeStaff.name
        ),
        ...prev.outbox,
      ],
    }));
  };

  const syncOutbox = (): { ok: boolean; syncedCount: number; message: string } => {
    if (state.isOfflineMode) {
      return {
        ok: false,
        syncedCount: 0,
        message: 'Workstation is in Offline Mode. Switch to Online to flush pending outbox events.',
      };
    }
    const pendingCount = state.outbox.filter((e) => e.status === 'Pending').length;
    if (pendingCount === 0) {
      return { ok: true, syncedCount: 0, message: 'All local events are already synchronized.' };
    }
    const now = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      lastSyncedAt: now,
      outbox: prev.outbox.map((entry) =>
        entry.status === 'Pending'
          ? { ...entry, status: 'Synced', syncedAt: now, attempts: entry.attempts + 1 }
          : entry
      ),
    }));
    return {
      ok: true,
      syncedCount: pendingCount,
      message: `Synchronized ${pendingCount} queued outbox event${pendingCount === 1 ? '' : 's'}.`,
    };
  };

  const resetDemoData = () => {
    const fresh: PersistedState = {
      products: SEED_PRODUCTS,
      sales: SEED_SALES,
      outbox: SEED_OUTBOX,
      adjustments: SEED_ADJUSTMENTS,
      activeStaffId: SEED_STAFF[0].id,
      isOfflineMode: false,
      lastSyncedAt: '2026-12-08T09:14:12Z',
    };
    setState(fresh);
  };

  return {
    products: state.products,
    sales: state.sales,
    outbox: state.outbox,
    adjustments: state.adjustments,
    staffDirectory: SEED_STAFF,
    activeStaff,
    isOfflineMode: state.isOfflineMode,
    lastSyncedAt: state.lastSyncedAt,
    signInWithPin,
    lockWorkstation,
    toggleOfflineMode,
    completeSale,
    voidSale,
    adjustStock,
    addProduct,
    syncOutbox,
    resetDemoData,
  };
}
