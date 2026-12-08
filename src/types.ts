export type ProductCategory =
  | 'Fasteners & Fixings'
  | 'Power Tools'
  | 'Hand Tools'
  | 'Plumbing'
  | 'Electrical'
  | 'Lumber & Sheet'
  | 'Paint & Adhesives';

export interface Product {
  id: string;
  sku: string;
  barcode: string;
  name: string;
  category: ProductCategory;
  aisleBin: string;
  unit: string;
  costPrice: number;
  retailPrice: number;
  stockOnHand: number;
  reorderPoint: number;
  supplier: string;
  updatedAt: string;
}

export type StaffRole = 'Store Manager' | 'Inventory Lead' | 'Counter Cashier';

export interface StaffMember {
  id: string;
  name: string;
  role: StaffRole;
  pin: string;
  badgeCode: string;
  canEditInventory: boolean;
  canVoidSales: boolean;
  canRunSync: boolean;
}

export type PaymentMethod = 'Card' | 'Cash' | 'Trade Account';

export interface SaleLineItem {
  productId: string;
  sku: string;
  name: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface SaleReceipt {
  id: string;
  receiptNumber: string;
  createdAt: string;
  staffId: string;
  staffName: string;
  customerName: string;
  paymentMethod: PaymentMethod;
  discountPercent: number;
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  total: number;
  tenderedAmount: number;
  changeDue: number;
  status: 'Completed' | 'Voided';
  items: SaleLineItem[];
}

export type OutboxEventType =
  | 'SALE_CREATED'
  | 'SALE_VOIDED'
  | 'STOCK_ADJUSTED'
  | 'PRODUCT_ADDED'
  | 'SHIFT_SIGN_IN';

export type OutboxStatus = 'Pending' | 'Synced';

export interface OutboxEntry {
  id: string;
  eventType: OutboxEventType;
  summary: string;
  staffName: string;
  createdAt: string;
  syncedAt: string | null;
  status: OutboxStatus;
  attempts: number;
}

export interface StockAdjustmentLog {
  id: string;
  productId: string;
  sku: string;
  productName: string;
  delta: number;
  previousQty: number;
  newQty: number;
  reason: string;
  staffName: string;
  createdAt: string;
}

export type ActiveTab = 'pos' | 'inventory' | 'sales' | 'sync';
