import React, { useState } from 'react';
import { CloudOff, RefreshCw, RotateCcw, Wifi } from 'lucide-react';
import { OutboxEntry, StaffMember } from '../types';

interface SyncOutboxViewProps {
  outbox: OutboxEntry[];
  isOfflineMode: boolean;
  lastSyncedAt: string | null;
  activeStaff: StaffMember;
  onToggleOffline: () => void;
  onSyncNow: () => { ok: boolean; syncedCount: number; message: string };
  onResetDemo: () => void;
}

export const SyncOutboxView: React.FC<SyncOutboxViewProps> = ({
  outbox,
  isOfflineMode,
  lastSyncedAt,
  activeStaff,
  onToggleOffline,
  onSyncNow,
  onResetDemo,
}) => {
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const pendingCount = outbox.filter((e) => e.status === 'Pending').length;

  const handleSync = () => {
    const result = onSyncNow();
    setFeedback({ ok: result.ok, text: result.message });
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Workstation Synchronisation Outbox
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            All counter sales, voids, stock adjustments, and shift unlocks persist locally first and
            queue here for controlled upstream sync.
          </p>
          <div className="text-xs text-slate-500 mt-2 font-mono-tabular">
            Pending events: {pendingCount} · Last synced:{' '}
            {lastSyncedAt ? new Date(lastSyncedAt).toLocaleString() : 'Never'}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onToggleOffline}
            className={`h-9 px-3.5 inline-flex items-center gap-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
              isOfflineMode
                ? 'bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            {isOfflineMode ? <CloudOff className="w-3.5 h-3.5" /> : <Wifi className="w-3.5 h-3.5" />}
            {isOfflineMode ? 'Simulated Offline' : 'Simulated Online'}
          </button>

          <button
            type="button"
            disabled={!activeStaff.canRunSync || pendingCount === 0}
            onClick={handleSync}
            className="h-9 px-4 inline-flex items-center gap-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:bg-slate-300 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Sync Pending ({pendingCount})
          </button>

          <button
            type="button"
            onClick={() => {
              onResetDemo();
              setFeedback({ ok: true, text: 'Local workstation dataset reset to initial baseline.' });
            }}
            className="h-9 px-3.5 inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Demo Data
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`px-4 py-3 rounded-lg border text-xs font-medium ${
            feedback.ok
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-amber-50 border-amber-200 text-amber-900'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                <th className="py-2.5 px-4">Event Type</th>
                <th className="py-2.5 px-4">Mutation Summary</th>
                <th className="py-2.5 px-4">Staff</th>
                <th className="py-2.5 px-4">Queued At</th>
                <th className="py-2.5 px-4">Sync State</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {outbox.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-slate-500">
                    Outbox queue is empty.
                  </td>
                </tr>
              ) : (
                outbox.map((entry) => (
                  <tr key={entry.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-2.5 px-4 font-mono-tabular text-xs font-semibold text-slate-700 whitespace-nowrap">
                      {entry.eventType}
                    </td>
                    <td className="py-2.5 px-4 text-slate-900">{entry.summary}</td>
                    <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">
                      {entry.staffName}
                    </td>
                    <td className="py-2.5 px-4 font-mono-tabular text-xs text-slate-500 whitespace-nowrap">
                      {new Date(entry.createdAt).toLocaleString()}
                    </td>
                    <td className="py-2.5 px-4 text-xs font-medium whitespace-nowrap">
                      {entry.status === 'Synced' ? (
                        <span className="text-emerald-700">Synced</span>
                      ) : (
                        <span className="text-amber-700">Pending</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
