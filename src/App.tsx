import React, { useState } from 'react';
import {
  Boxes,
  CloudOff,
  Lock,
  ReceiptText,
  RefreshCw,
  ShoppingCart,
  Wifi,
} from 'lucide-react';
import { InventoryLedger } from './components/InventoryLedger';
import { PosTerminal } from './components/PosTerminal';
import { SalesHistory } from './components/SalesHistory';
import { StaffLockScreen } from './components/StaffLockScreen';
import { SyncOutboxView } from './components/SyncOutboxView';
import { useRetailStore } from './store/useRetailStore';
import { ActiveTab } from './types';

const NAV_ITEMS: Array<{ id: ActiveTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'pos', label: 'Counter POS', icon: ShoppingCart },
  { id: 'inventory', label: 'Inventory Ledger', icon: Boxes },
  { id: 'sales', label: 'Sales & Receipts', icon: ReceiptText },
  { id: 'sync', label: 'Sync Outbox', icon: RefreshCw },
];

export function App() {
  const store = useRetailStore();
  const [activeTab, setActiveTab] = useState<ActiveTab>('pos');

  if (!store.activeStaff) {
    return (
      <StaffLockScreen
        staffDirectory={store.staffDirectory}
        onSignIn={store.signInWithPin}
      />
    );
  }

  const pendingOutboxCount = store.outbox.filter((e) => e.status === 'Pending').length;
  const lowStockCount = store.products.filter((p) => p.stockOnHand <= p.reorderPoint).length;
  const activeNav = NAV_ITEMS.find((item) => item.id === activeTab) ?? NAV_ITEMS[0];

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      <aside className="w-full lg:w-64 bg-white border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col justify-between shrink-0">
        <div>
          <div className="px-5 py-4 border-b border-slate-200">
            <div className="text-sm font-bold tracking-tight text-slate-900">
              Hardware Retail
            </div>
            <div className="text-xs text-slate-500 mt-0.5">
              Counter Workstation · Local Store
            </div>
          </div>

          <nav className="p-3 flex lg:flex-col gap-1 overflow-x-auto">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </span>
                  {item.id === 'inventory' && lowStockCount > 0 && (
                    <span
                      className={`font-mono-tabular text-xs ${
                        isActive ? 'text-amber-300' : 'text-amber-700'
                      }`}
                    >
                      {lowStockCount}
                    </span>
                  )}
                  {item.id === 'sync' && pendingOutboxCount > 0 && (
                    <span
                      className={`font-mono-tabular text-xs ${
                        isActive ? 'text-amber-300' : 'text-amber-700'
                      }`}
                    >
                      {pendingOutboxCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="hidden lg:block p-4 border-t border-slate-200 space-y-3">
          <div>
            <div className="text-xs font-medium text-slate-900">{store.activeStaff.name}</div>
            <div className="text-xs text-slate-500">
              {store.activeStaff.role} · {store.activeStaff.badgeCode}
            </div>
          </div>

          <button
            type="button"
            onClick={store.lockWorkstation}
            className="w-full h-9 px-3 inline-flex items-center justify-center gap-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
          >
            <Lock className="w-3.5 h-3.5" />
            Lock / Switch Staff
          </button>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-14 px-6 bg-white border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="text-sm text-slate-500 truncate">
            <span>Store Terminal</span>
            <span className="mx-2 text-slate-300">/</span>
            <span className="font-semibold text-slate-900">{activeNav.label}</span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={store.toggleOfflineMode}
              className={`h-8 px-3 inline-flex items-center gap-1.5 text-xs font-medium rounded-lg border whitespace-nowrap transition-colors cursor-pointer ${
                store.isOfflineMode
                  ? 'bg-amber-50 text-amber-800 border-amber-300'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {store.isOfflineMode ? (
                <CloudOff className="w-3.5 h-3.5" />
              ) : (
                <Wifi className="w-3.5 h-3.5" />
              )}
              {store.isOfflineMode ? 'Offline Mode' : 'Online'}
            </button>

            <button
              type="button"
              onClick={store.lockWorkstation}
              className="lg:hidden h-8 px-3 inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg whitespace-nowrap cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" />
              Switch Staff
            </button>
          </div>
        </header>

        <main className="p-6 max-w-[1400px] w-full mx-auto">
          {activeTab === 'pos' && (
            <PosTerminal
              products={store.products}
              onCompleteSale={store.completeSale}
            />
          )}
          {activeTab === 'inventory' && (
            <InventoryLedger
              products={store.products}
              adjustments={store.adjustments}
              activeStaff={store.activeStaff}
              onAdjustStock={store.adjustStock}
              onAddProduct={store.addProduct}
            />
          )}
          {activeTab === 'sales' && (
            <SalesHistory
              sales={store.sales}
              activeStaff={store.activeStaff}
              onVoidSale={store.voidSale}
            />
          )}
          {activeTab === 'sync' && (
            <SyncOutboxView
              outbox={store.outbox}
              isOfflineMode={store.isOfflineMode}
              lastSyncedAt={store.lastSyncedAt}
              activeStaff={store.activeStaff}
              onToggleOffline={store.toggleOfflineMode}
              onSyncNow={store.syncOutbox}
              onResetDemo={store.resetDemoData}
            />
          )}
        </main>
      </div>
    </div>
  );
}

export default App;
