import React, { useMemo, useState } from 'react';
import { PackagePlus, Search, SlidersHorizontal, X } from 'lucide-react';
import { Product, ProductCategory, StaffMember, StockAdjustmentLog } from '../types';

interface InventoryLedgerProps {
  products: Product[];
  adjustments: StockAdjustmentLog[];
  activeStaff: StaffMember;
  onAdjustStock: (productId: string, delta: number, reason: string) => void;
  onAddProduct: (input: Omit<Product, 'id' | 'updatedAt'>) => void;
}

const CATEGORIES: ProductCategory[] = [
  'Fasteners & Fixings',
  'Power Tools',
  'Hand Tools',
  'Plumbing',
  'Electrical',
  'Lumber & Sheet',
  'Paint & Adhesives',
];

export const InventoryLedger: React.FC<InventoryLedgerProps> = ({
  products,
  adjustments,
  activeStaff,
  onAdjustStock,
  onAddProduct,
}) => {
  const [search, setSearch] = useState('');
  const [stockFilter, setStockFilter] = useState<'all' | 'low' | 'out'>('all');
  const [adjustTarget, setAdjustTarget] = useState<Product | null>(null);
  const [adjustDelta, setAdjustDelta] = useState<string>('10');
  const [adjustReason, setAdjustReason] = useState<string>('Supplier delivery received');
  const [showAddModal, setShowAddModal] = useState(false);

  const [newSku, setNewSku] = useState('');
  const [newBarcode, setNewBarcode] = useState('');
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState<ProductCategory>('Fasteners & Fixings');
  const [newAisleBin, setNewAisleBin] = useState('A1-B01');
  const [newUnit, setNewUnit] = useState('each');
  const [newCost, setNewCost] = useState('10.00');
  const [newRetail, setNewRetail] = useState('16.95');
  const [newStock, setNewStock] = useState('20');
  const [newReorder, setNewReorder] = useState('5');
  const [newSupplier, setNewSupplier] = useState('Apex Fastening Ltd');

  const stats = useMemo(() => {
    const totalSkus = products.length;
    const totalUnits = products.reduce((s, p) => s + p.stockOnHand, 0);
    const lowStock = products.filter(
      (p) => p.stockOnHand > 0 && p.stockOnHand <= p.reorderPoint
    ).length;
    const outOfStock = products.filter((p) => p.stockOnHand <= 0).length;
    const stockValuation = products.reduce((s, p) => s + p.costPrice * p.stockOnHand, 0);
    return { totalSkus, totalUnits, lowStock, outOfStock, stockValuation };
  }, [products]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (stockFilter === 'low' && (p.stockOnHand <= 0 || p.stockOnHand > p.reorderPoint)) {
        return false;
      }
      if (stockFilter === 'out' && p.stockOnHand > 0) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.supplier.toLowerCase().includes(q) ||
        p.aisleBin.toLowerCase().includes(q)
      );
    });
  }, [products, search, stockFilter]);

  const submitAdjustment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustTarget) return;
    const delta = parseInt(adjustDelta, 10);
    if (Number.isNaN(delta) || delta === 0) return;
    onAdjustStock(adjustTarget.id, delta, adjustReason);
    setAdjustTarget(null);
  };

  const submitNewProduct = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSku.trim() || !newName.trim()) return;
    onAddProduct({
      sku: newSku.trim().toUpperCase(),
      barcode: newBarcode.trim() || `5012345${Math.floor(100000 + Math.random() * 899999)}`,
      name: newName.trim(),
      category: newCategory,
      aisleBin: newAisleBin.trim() || 'A1-01',
      unit: newUnit.trim() || 'each',
      costPrice: Math.max(0, Number(newCost) || 0),
      retailPrice: Math.max(0, Number(newRetail) || 0),
      stockOnHand: Math.max(0, parseInt(newStock, 10) || 0),
      reorderPoint: Math.max(0, parseInt(newReorder, 10) || 0),
      supplier: newSupplier.trim() || 'Local Supplier',
    });
    setShowAddModal(false);
    setNewSku('');
    setNewBarcode('');
    setNewName('');
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Active SKUs</div>
          <div className="font-mono-tabular text-2xl font-semibold text-slate-900 mt-1">
            {stats.totalSkus}
          </div>
          <div className="text-xs text-slate-500 mt-1 font-mono-tabular">
            {stats.totalUnits} total units on hand
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Stock Cost Valuation</div>
          <div className="font-mono-tabular text-2xl font-semibold text-slate-900 mt-1">
            £{stats.stockValuation.toFixed(2)}
          </div>
          <div className="text-xs text-slate-500 mt-1">Local inventory ledger</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Low Stock Warnings</div>
          <div className="font-mono-tabular text-2xl font-semibold text-amber-700 mt-1">
            {stats.lowStock}
          </div>
          <div className="text-xs text-slate-500 mt-1">At or below reorder point</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Out of Stock</div>
          <div className="font-mono-tabular text-2xl font-semibold text-red-600 mt-1">
            {stats.outOfStock}
          </div>
          <div className="text-xs text-slate-500 mt-1">Requires immediate restock</div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[260px]">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter by SKU, item name, bin, or supplier..."
                className="w-full h-10 pl-9 pr-3 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white"
              />
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  { id: 'all', label: 'All SKUs' },
                  { id: 'low', label: 'Low Stock' },
                  { id: 'out', label: 'Out of Stock' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStockFilter(tab.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors cursor-pointer ${
                    stockFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {activeStaff.canEditInventory ? (
            <button
              type="button"
              onClick={() => setShowAddModal(true)}
              className="h-10 px-4 inline-flex items-center gap-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              <PackagePlus className="w-4 h-4" />
              Add Hardware SKU
            </button>
          ) : (
            <span className="text-xs text-slate-500">
              Read-only ledger ({activeStaff.role})
            </span>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                <th className="py-2.5 px-4">SKU</th>
                <th className="py-2.5 px-4">Product &amp; Supplier</th>
                <th className="py-2.5 px-4">Bin</th>
                <th className="py-2.5 px-4 text-right">Cost</th>
                <th className="py-2.5 px-4 text-right">Retail</th>
                <th className="py-2.5 px-4 text-right">On Hand</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-500">
                    No inventory items match the current filter.
                  </td>
                </tr>
              ) : (
                filtered.map((p) => {
                  const isOut = p.stockOnHand <= 0;
                  const isLow = !isOut && p.stockOnHand <= p.reorderPoint;
                  return (
                    <tr key={p.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-2.5 px-4 font-mono-tabular text-xs font-medium text-slate-700 whitespace-nowrap">
                        {p.sku}
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-slate-900">{p.name}</div>
                        <div className="text-xs text-slate-500">
                          {p.category} · {p.supplier}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 font-mono-tabular text-xs text-slate-600 whitespace-nowrap">
                        {p.aisleBin}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-tabular text-slate-600">
                        £{p.costPrice.toFixed(2)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-tabular font-medium text-slate-900">
                        £{p.retailPrice.toFixed(2)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-tabular font-semibold text-slate-900">
                        {p.stockOnHand}{' '}
                        <span className="text-xs font-normal text-slate-500">{p.unit}</span>
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap text-xs font-medium">
                        {isOut ? (
                          <span className="text-red-600">Out of Stock</span>
                        ) : isLow ? (
                          <span className="text-amber-700">Low (Min {p.reorderPoint})</span>
                        ) : (
                          <span className="text-emerald-700">Nominal</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          disabled={!activeStaff.canEditInventory}
                          onClick={() => {
                            setAdjustTarget(p);
                            setAdjustDelta('10');
                            setAdjustReason('Supplier delivery received');
                          }}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-slate-200 rounded-md bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5" />
                          Adjust
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900">Recent Stock Adjustments</h3>
          <span className="text-xs text-slate-500 font-mono-tabular">
            {adjustments.length} logged
          </span>
        </div>
        <div className="divide-y divide-slate-100">
          {adjustments.slice(0, 6).map((adj) => (
            <div
              key={adj.id}
              className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
            >
              <div>
                <span className="font-mono-tabular font-semibold text-slate-800">{adj.sku}</span>
                <span className="text-slate-400 mx-2">·</span>
                <span className="text-slate-900 font-medium">{adj.productName}</span>
                <span className="text-slate-400 mx-2">·</span>
                <span className="text-slate-600">{adj.reason}</span>
              </div>
              <div className="font-mono-tabular text-slate-600">
                <span
                  className={adj.delta >= 0 ? 'text-emerald-700 font-semibold' : 'text-red-600 font-semibold'}
                >
                  {adj.delta > 0 ? `+${adj.delta}` : adj.delta}
                </span>{' '}
                ({adj.previousQty} → {adj.newQty}) · {adj.staffName}
              </div>
            </div>
          ))}
        </div>
      </div>

      {adjustTarget && (
        <div className="fixed inset-0 bg-slate-950/40 flex items-center justify-center p-4 z-50">
          <form
            onSubmit={submitAdjustment}
            className="w-full max-w-md bg-white border border-slate-200 rounded-xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">Adjust Stock Level</h3>
              <button
                type="button"
                onClick={() => setAdjustTarget(null)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div className="text-sm">
                <div className="font-mono-tabular text-xs text-slate-500">{adjustTarget.sku}</div>
                <div className="font-medium text-slate-900">{adjustTarget.name}</div>
                <div className="text-xs text-slate-500 mt-0.5 font-mono-tabular">
                  Current stock: {adjustTarget.stockOnHand} {adjustTarget.unit}
                </div>
              </div>

              <div>
                <label
                  htmlFor="adjust-delta"
                  className="block text-xs font-medium text-slate-600 mb-1"
                >
                  Quantity Change (positive to receive, negative to write off)
                </label>
                <input
                  id="adjust-delta"
                  type="number"
                  value={adjustDelta}
                  onChange={(e) => setAdjustDelta(e.target.value)}
                  className="w-full h-10 px-3 font-mono-tabular text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                  required
                />
              </div>

              <div>
                <label
                  htmlFor="adjust-reason"
                  className="block text-xs font-medium text-slate-600 mb-1"
                >
                  Reason
                </label>
                <input
                  id="adjust-reason"
                  type="text"
                  value={adjustReason}
                  onChange={(e) => setAdjustReason(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                  required
                />
              </div>
            </div>
            <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAdjustTarget(null)}
                className="h-9 px-4 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-9 px-4 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
              >
                Save Adjustment
              </button>
            </div>
          </form>
        </div>
      )}

      {showAddModal && (
        <div className="fixed inset-0 bg-slate-950/40 flex items-center justify-center p-4 z-50">
          <form
            onSubmit={submitNewProduct}
            className="w-full max-w-lg bg-white border border-slate-200 rounded-xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">Add New Hardware SKU</h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">SKU Code</label>
                <input
                  type="text"
                  value={newSku}
                  onChange={(e) => setNewSku(e.target.value)}
                  placeholder="FST-9120"
                  className="w-full h-9 px-3 font-mono-tabular text-sm border border-slate-200 rounded-lg"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Barcode</label>
                <input
                  type="text"
                  value={newBarcode}
                  onChange={(e) => setNewBarcode(e.target.value)}
                  placeholder="Auto-generated if blank"
                  className="w-full h-9 px-3 font-mono-tabular text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Product Description
                </label>
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="M10 x 100mm Masonry Sleeve Anchors (Box of 25)"
                  className="w-full h-9 px-3 text-sm border border-slate-200 rounded-lg"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Category</label>
                <select
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value as ProductCategory)}
                  className="w-full h-9 px-2.5 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Aisle / Bin</label>
                <input
                  type="text"
                  value={newAisleBin}
                  onChange={(e) => setNewAisleBin(e.target.value)}
                  className="w-full h-9 px-3 font-mono-tabular text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Cost Price (£)
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={newCost}
                  onChange={(e) => setNewCost(e.target.value)}
                  className="w-full h-9 px-3 font-mono-tabular text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Retail Price (£)
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={newRetail}
                  onChange={(e) => setNewRetail(e.target.value)}
                  className="w-full h-9 px-3 font-mono-tabular text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Opening Stock
                </label>
                <input
                  type="number"
                  value={newStock}
                  onChange={(e) => setNewStock(e.target.value)}
                  className="w-full h-9 px-3 font-mono-tabular text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Reorder Point &amp; Unit
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    value={newReorder}
                    onChange={(e) => setNewReorder(e.target.value)}
                    className="w-full h-9 px-2.5 font-mono-tabular text-sm border border-slate-200 rounded-lg"
                  />
                  <input
                    type="text"
                    value={newUnit}
                    onChange={(e) => setNewUnit(e.target.value)}
                    className="w-full h-9 px-2.5 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 mb-1">Supplier</label>
                <input
                  type="text"
                  value={newSupplier}
                  onChange={(e) => setNewSupplier(e.target.value)}
                  className="w-full h-9 px-3 text-sm border border-slate-200 rounded-lg"
                />
              </div>
            </div>
            <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="h-9 px-4 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-9 px-4 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
              >
                Create SKU
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
