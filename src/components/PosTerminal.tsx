import React, { useMemo, useState } from 'react';
import { CheckCircle2, Minus, Plus, Search, ShoppingBag, Trash2 } from 'lucide-react';
import {
  PaymentMethod,
  Product,
  ProductCategory,
  SaleLineItem,
  SaleReceipt,
} from '../types';

interface PosTerminalProps {
  products: Product[];
  onCompleteSale: (params: {
    items: SaleLineItem[];
    customerName: string;
    paymentMethod: PaymentMethod;
    discountPercent: number;
    tenderedAmount: number;
  }) => SaleReceipt | null;
}

const CATEGORIES: Array<'All' | ProductCategory> = [
  'All',
  'Fasteners & Fixings',
  'Power Tools',
  'Hand Tools',
  'Plumbing',
  'Electrical',
  'Lumber & Sheet',
  'Paint & Adhesives',
];

export const PosTerminal: React.FC<PosTerminalProps> = ({ products, onCompleteSale }) => {
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<'All' | ProductCategory>('All');
  const [cart, setCart] = useState<Array<{ productId: string; quantity: number }>>([]);
  const [customerName, setCustomerName] = useState('');
  const [discountPercent, setDiscountPercent] = useState<number>(0);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Card');
  const [cashTendered, setCashTendered] = useState<string>('');
  const [lastReceipt, setLastReceipt] = useState<SaleReceipt | null>(null);

  const productById = useMemo(() => {
    const map = new Map<string, Product>();
    for (const p of products) map.set(p.id, p);
    return map;
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (selectedCategory !== 'All' && p.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.barcode.includes(q) ||
        p.aisleBin.toLowerCase().includes(q)
      );
    });
  }, [products, search, selectedCategory]);

  const cartLines: SaleLineItem[] = useMemo(() => {
    return cart
      .map((entry) => {
        const product = productById.get(entry.productId);
        if (!product) return null;
        return {
          productId: product.id,
          sku: product.sku,
          name: product.name,
          unit: product.unit,
          quantity: entry.quantity,
          unitPrice: product.retailPrice,
          lineTotal: Number((product.retailPrice * entry.quantity).toFixed(2)),
        };
      })
      .filter((x): x is SaleLineItem => x !== null);
  }, [cart, productById]);

  const subtotal = useMemo(
    () => cartLines.reduce((sum, line) => sum + line.lineTotal, 0),
    [cartLines]
  );
  const discountAmount = Number(((subtotal * discountPercent) / 100).toFixed(2));
  const discounted = Math.max(0, subtotal - discountAmount);
  const taxAmount = Number((discounted * 0.08).toFixed(2));
  const total = Number((discounted + taxAmount).toFixed(2));

  const parsedCash = Number(cashTendered) || 0;
  const cashChangeDue = paymentMethod === 'Cash' ? Math.max(0, parsedCash - total) : 0;

  const addToCart = (product: Product) => {
    if (product.stockOnHand <= 0) return;
    setLastReceipt(null);
    setCart((prev) => {
      const existing = prev.find((item) => item.productId === product.id);
      if (existing) {
        const nextQty = Math.min(product.stockOnHand, existing.quantity + 1);
        return prev.map((item) =>
          item.productId === product.id ? { ...item, quantity: nextQty } : item
        );
      }
      return [...prev, { productId: product.id, quantity: 1 }];
    });
  };

  const updateQty = (productId: string, delta: number) => {
    const product = productById.get(productId);
    if (!product) return;
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.productId !== productId) return item;
          const next = item.quantity + delta;
          if (next <= 0) return null;
          return { ...item, quantity: Math.min(product.stockOnHand, next) };
        })
        .filter((x): x is { productId: string; quantity: number } => x !== null)
    );
  };

  const removeFromCart = (productId: string) => {
    setCart((prev) => prev.filter((item) => item.productId !== productId));
  };

  const handleCheckout = () => {
    if (cartLines.length === 0) return;
    const receipt = onCompleteSale({
      items: cartLines,
      customerName,
      paymentMethod,
      discountPercent,
      tenderedAmount: paymentMethod === 'Cash' ? parsedCash : total,
    });
    if (receipt) {
      setLastReceipt(receipt);
      setCart([]);
      setCustomerName('');
      setDiscountPercent(0);
      setCashTendered('');
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      <div className="xl:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 space-y-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Scan barcode or search SKU, product name, aisle bin..."
              className="w-full h-10 pl-10 pr-4 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white"
            />
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {CATEGORIES.map((category) => (
              <button
                key={category}
                type="button"
                onClick={() => setSelectedCategory(category)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  selectedCategory === category
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
                }`}
              >
                {category}
              </button>
            ))}
          </div>
        </div>

        <div className="divide-y divide-slate-100 max-h-[640px] overflow-y-auto">
          {filteredProducts.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              No matching SKUs found in local catalog.
            </div>
          ) : (
            filteredProducts.map((product) => {
              const outOfStock = product.stockOnHand <= 0;
              const lowStock = !outOfStock && product.stockOnHand <= product.reorderPoint;
              const inCart = cart.find((c) => c.productId === product.id)?.quantity ?? 0;

              return (
                <div
                  key={product.id}
                  className="px-4 py-3 flex items-center justify-between gap-4 hover:bg-slate-50 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <span className="font-mono-tabular font-medium text-slate-700">
                        {product.sku}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{product.category}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular">Bin {product.aisleBin}</span>
                    </div>
                    <div className="text-sm font-medium text-slate-900 truncate mt-0.5">
                      {product.name}
                    </div>
                  </div>

                  <div className="flex items-center gap-4 shrink-0">
                    <div className="text-right">
                      <div className="font-mono-tabular text-sm font-semibold text-slate-900">
                        £{product.retailPrice.toFixed(2)}
                        <span className="text-xs font-normal text-slate-500">
                          /{product.unit}
                        </span>
                      </div>
                      <div
                        className={`text-xs font-mono-tabular ${
                          outOfStock
                            ? 'text-red-600 font-medium'
                            : lowStock
                              ? 'text-amber-700 font-medium'
                              : 'text-slate-500'
                        }`}
                      >
                        {outOfStock ? 'Out of stock' : `${product.stockOnHand} on hand`}
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={outOfStock || inCart >= product.stockOnHand}
                      onClick={() => addToCart(product)}
                      className="h-9 px-3.5 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                    >
                      {inCart > 0 ? `Add (${inCart})` : 'Add Item'}
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      <div className="xl:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Counter Ticket</h2>
            <p className="text-xs text-slate-500">
              {cartLines.length === 0
                ? 'Select items from the catalog to start a sale'
                : `${cartLines.reduce((s, l) => s + l.quantity, 0)} unit(s) across ${cartLines.length} line(s)`}
            </p>
          </div>
          {cartLines.length > 0 && (
            <button
              type="button"
              onClick={() => setCart([])}
              className="text-xs font-medium text-slate-500 hover:text-red-600 transition-colors cursor-pointer"
            >
              Clear Ticket
            </button>
          )}
        </div>

        {lastReceipt && (
          <div className="mx-5 mt-4 p-3.5 bg-emerald-50 border border-emerald-200 rounded-lg flex items-start gap-3">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 mt-0.5 shrink-0" />
            <div className="text-xs text-emerald-900">
              <div className="font-semibold">
                Sale recorded · {lastReceipt.receiptNumber}
              </div>
              <div className="mt-0.5 text-emerald-800 font-mono-tabular">
                Total £{lastReceipt.total.toFixed(2)} via {lastReceipt.paymentMethod}
                {lastReceipt.changeDue > 0
                  ? ` · Change due £${lastReceipt.changeDue.toFixed(2)}`
                  : ''}{' '}
                · Queued in sync outbox
              </div>
            </div>
          </div>
        )}

        <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto px-5">
          {cartLines.length === 0 ? (
            <div className="py-12 text-center">
              <ShoppingBag className="w-7 h-7 text-slate-300 mx-auto mb-2" />
              <p className="text-sm text-slate-500">Counter ticket is empty.</p>
            </div>
          ) : (
            cartLines.map((line) => (
              <div key={line.productId} className="py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 truncate">{line.name}</div>
                  <div className="text-xs text-slate-500 font-mono-tabular">
                    {line.sku} · £{line.unitPrice.toFixed(2)}/{line.unit}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <div className="flex items-center border border-slate-200 rounded-md">
                    <button
                      type="button"
                      onClick={() => updateQty(line.productId, -1)}
                      aria-label="Decrease quantity"
                      className="w-7 h-7 flex items-center justify-center text-slate-600 hover:bg-slate-100 cursor-pointer"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="w-8 text-center font-mono-tabular text-xs font-semibold text-slate-900">
                      {line.quantity}
                    </span>
                    <button
                      type="button"
                      onClick={() => updateQty(line.productId, 1)}
                      aria-label="Increase quantity"
                      className="w-7 h-7 flex items-center justify-center text-slate-600 hover:bg-slate-100 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="w-16 text-right font-mono-tabular text-sm font-semibold text-slate-900">
                    £{line.lineTotal.toFixed(2)}
                  </div>

                  <button
                    type="button"
                    onClick={() => removeFromCart(line.productId)}
                    aria-label="Remove item"
                    className="p-1.5 text-slate-400 hover:text-red-600 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        <div className="p-5 border-t border-slate-200 bg-slate-50/70 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="customer-name"
                className="block text-xs font-medium text-slate-600 mb-1"
              >
                Customer / Trade Account
              </label>
              <input
                id="customer-name"
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Walk-in Customer"
                className="w-full h-9 px-3 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Trade Discount
              </label>
              <div className="grid grid-cols-4 gap-1 bg-slate-200/70 p-1 rounded-lg">
                {[0, 5, 10, 15].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => setDiscountPercent(pct)}
                    className={`h-7 text-xs font-mono-tabular font-medium rounded-md transition-colors cursor-pointer ${
                      discountPercent === pct
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {pct}%
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Payment Method
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(['Card', 'Cash', 'Trade Account'] as PaymentMethod[]).map((method) => (
                <button
                  key={method}
                  type="button"
                  onClick={() => setPaymentMethod(method)}
                  className={`h-9 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                    paymentMethod === method
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {method}
                </button>
              ))}
            </div>
          </div>

          {paymentMethod === 'Cash' && (
            <div className="grid grid-cols-2 gap-3 items-center">
              <div>
                <label
                  htmlFor="cash-tendered"
                  className="block text-xs font-medium text-slate-600 mb-1"
                >
                  Cash Tendered (£)
                </label>
                <input
                  id="cash-tendered"
                  type="number"
                  min={0}
                  step="0.01"
                  value={cashTendered}
                  onChange={(e) => setCashTendered(e.target.value)}
                  placeholder={total.toFixed(2)}
                  className="w-full h-9 px-3 font-mono-tabular text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
              </div>
              <div className="text-right">
                <div className="text-xs text-slate-500">Change Due</div>
                <div className="font-mono-tabular text-base font-semibold text-slate-900">
                  £{cashChangeDue.toFixed(2)}
                </div>
              </div>
            </div>
          )}

          <div className="pt-3 border-t border-slate-200 space-y-1.5 text-sm">
            <div className="flex justify-between text-slate-600">
              <span>Subtotal</span>
              <span className="font-mono-tabular">£{subtotal.toFixed(2)}</span>
            </div>
            {discountAmount > 0 && (
              <div className="flex justify-between text-amber-700">
                <span>Trade Discount ({discountPercent}%)</span>
                <span className="font-mono-tabular">-£{discountAmount.toFixed(2)}</span>
              </div>
            )}
            <div className="flex justify-between text-slate-600">
              <span>Tax (8%)</span>
              <span className="font-mono-tabular">£{taxAmount.toFixed(2)}</span>
            </div>
            <div className="flex justify-between text-base font-semibold text-slate-900 pt-1.5 border-t border-slate-200">
              <span>Total Due</span>
              <span className="font-mono-tabular">£{total.toFixed(2)}</span>
            </div>
          </div>

          <button
            type="button"
            disabled={
              cartLines.length === 0 ||
              (paymentMethod === 'Cash' && cashTendered !== '' && parsedCash < total)
            }
            onClick={handleCheckout}
            className="w-full h-11 px-4 text-sm font-semibold text-white bg-amber-700 rounded-lg hover:bg-amber-800 disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            Complete Sale · £{total.toFixed(2)}
          </button>
        </div>
      </div>
    </div>
  );
};
