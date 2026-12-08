import React, { useMemo, useState } from 'react';
import { Receipt, RotateCcw, Search, X } from 'lucide-react';
import { PaymentMethod, SaleReceipt, StaffMember } from '../types';

interface SalesHistoryProps {
  sales: SaleReceipt[];
  activeStaff: StaffMember;
  onVoidSale: (saleId: string) => void;
}

export const SalesHistory: React.FC<SalesHistoryProps> = ({
  sales,
  activeStaff,
  onVoidSale,
}) => {
  const [search, setSearch] = useState('');
  const [methodFilter, setMethodFilter] = useState<'All' | PaymentMethod>('All');
  const [selectedReceipt, setSelectedReceipt] = useState<SaleReceipt | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sales.filter((s) => {
      if (methodFilter !== 'All' && s.paymentMethod !== methodFilter) return false;
      if (!q) return true;
      return (
        s.receiptNumber.toLowerCase().includes(q) ||
        s.customerName.toLowerCase().includes(q) ||
        s.staffName.toLowerCase().includes(q)
      );
    });
  }, [sales, search, methodFilter]);

  const completedRevenue = useMemo(
    () =>
      sales
        .filter((s) => s.status === 'Completed')
        .reduce((sum, s) => sum + s.total, 0),
    [sales]
  );

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Completed Sales Total</div>
          <div className="font-mono-tabular text-2xl font-semibold text-slate-900 mt-1">
            £{completedRevenue.toFixed(2)}
          </div>
          <div className="text-xs text-slate-500 mt-1">Including 8% tax</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Completed Tickets</div>
          <div className="font-mono-tabular text-2xl font-semibold text-slate-900 mt-1">
            {sales.filter((s) => s.status === 'Completed').length}
          </div>
          <div className="text-xs text-slate-500 mt-1">Recorded in local store</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Voided Tickets</div>
          <div className="font-mono-tabular text-2xl font-semibold text-slate-900 mt-1">
            {sales.filter((s) => s.status === 'Voided').length}
          </div>
          <div className="text-xs text-slate-500 mt-1">Restocked automatically</div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[240px] max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search receipt #, customer, or cashier..."
              className="w-full h-10 pl-9 pr-3 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(['All', 'Card', 'Cash', 'Trade Account'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMethodFilter(m)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors cursor-pointer ${
                  methodFilter === m
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                <th className="py-2.5 px-4">Receipt</th>
                <th className="py-2.5 px-4">Timestamp</th>
                <th className="py-2.5 px-4">Customer</th>
                <th className="py-2.5 px-4">Staff</th>
                <th className="py-2.5 px-4">Method</th>
                <th className="py-2.5 px-4 text-right">Total</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4 text-right">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-500">
                    No receipts match your filter.
                  </td>
                </tr>
              ) : (
                filtered.map((sale) => (
                  <tr key={sale.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-2.5 px-4 font-mono-tabular text-xs font-semibold text-slate-800 whitespace-nowrap">
                      {sale.receiptNumber}
                    </td>
                    <td className="py-2.5 px-4 font-mono-tabular text-xs text-slate-500 whitespace-nowrap">
                      {new Date(sale.createdAt).toLocaleString()}
                    </td>
                    <td className="py-2.5 px-4 text-slate-900 font-medium">
                      {sale.customerName}
                    </td>
                    <td className="py-2.5 px-4 text-slate-600">{sale.staffName}</td>
                    <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">
                      {sale.paymentMethod}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono-tabular font-semibold text-slate-900">
                      £{sale.total.toFixed(2)}
                    </td>
                    <td className="py-2.5 px-4 text-xs font-medium whitespace-nowrap">
                      {sale.status === 'Completed' ? (
                        <span className="text-emerald-700">Completed</span>
                      ) : (
                        <span className="text-red-600">Voided</span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setSelectedReceipt(sale)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-slate-200 rounded-md bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <Receipt className="w-3.5 h-3.5" />
                        Inspect
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {selectedReceipt && (
        <div className="fixed inset-0 bg-slate-950/40 flex items-center justify-center p-4 z-50">
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-slate-900 font-mono-tabular">
                  {selectedReceipt.receiptNumber}
                </h3>
                <p className="text-xs text-slate-500">
                  {selectedReceipt.customerName} · {selectedReceipt.paymentMethod} ·{' '}
                  {selectedReceipt.staffName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedReceipt(null)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                {selectedReceipt.items.map((item) => (
                  <div
                    key={item.productId}
                    className="px-3.5 py-2.5 flex items-center justify-between text-sm"
                  >
                    <div>
                      <div className="font-medium text-slate-900">{item.name}</div>
                      <div className="text-xs text-slate-500 font-mono-tabular">
                        {item.sku} · {item.quantity} × £{item.unitPrice.toFixed(2)}
                      </div>
                    </div>
                    <div className="font-mono-tabular font-semibold text-slate-900">
                      £{item.lineTotal.toFixed(2)}
                    </div>
                  </div>
                ))}
              </div>

              <div className="space-y-1 text-sm pt-2">
                <div className="flex justify-between text-slate-600">
                  <span>Subtotal</span>
                  <span className="font-mono-tabular">£{selectedReceipt.subtotal.toFixed(2)}</span>
                </div>
                {selectedReceipt.discountAmount > 0 && (
                  <div className="flex justify-between text-amber-700">
                    <span>Discount ({selectedReceipt.discountPercent}%)</span>
                    <span className="font-mono-tabular">
                      -£{selectedReceipt.discountAmount.toFixed(2)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between text-slate-600">
                  <span>Tax</span>
                  <span className="font-mono-tabular">
                    £{selectedReceipt.taxAmount.toFixed(2)}
                  </span>
                </div>
                <div className="flex justify-between font-semibold text-slate-900 pt-1.5 border-t border-slate-200">
                  <span>Total</span>
                  <span className="font-mono-tabular">£{selectedReceipt.total.toFixed(2)}</span>
                </div>
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between">
              {selectedReceipt.status === 'Completed' && activeStaff.canVoidSales ? (
                <button
                  type="button"
                  onClick={() => {
                    onVoidSale(selectedReceipt.id);
                    setSelectedReceipt(null);
                  }}
                  className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Void &amp; Restock
                </button>
              ) : (
                <span className="text-xs text-slate-500">
                  {selectedReceipt.status === 'Voided'
                    ? 'Ticket already voided'
                    : 'Manager role required to void'}
                </span>
              )}
              <button
                type="button"
                onClick={() => setSelectedReceipt(null)}
                className="h-9 px-4 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
