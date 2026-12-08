import React, { useState } from 'react';
import { Delete, KeyRound, Lock } from 'lucide-react';
import { StaffMember } from '../types';

interface StaffLockScreenProps {
  staffDirectory: StaffMember[];
  onSignIn: (pin: string) => { ok: boolean; error?: string };
}

export const StaffLockScreen: React.FC<StaffLockScreenProps> = ({
  staffDirectory,
  onSignIn,
}) => {
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);

  const handleDigit = (digit: string) => {
    if (pin.length >= 6) return;
    setError(null);
    setPin((prev) => prev + digit);
  };

  const handleBackspace = () => {
    setError(null);
    setPin((prev) => prev.slice(0, -1));
  };

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const res = onSignIn(pin);
    if (!res.ok) {
      setError(res.error ?? 'Invalid PIN');
      setPin('');
    }
  };

  const quickSignIn = (staffPin: string) => {
    setError(null);
    onSignIn(staffPin);
  };

  return (
    <div className="min-h-screen bg-slate-100 flex items-center justify-center p-6">
      <div className="w-full max-w-3xl bg-white border border-slate-200 rounded-xl grid grid-cols-1 md:grid-cols-2 overflow-hidden">
        <div className="p-8 border-b md:border-b-0 md:border-r border-slate-200 flex flex-col justify-between bg-slate-50/70">
          <div>
            <div className="flex items-center gap-2.5 text-slate-900 mb-6">
              <Lock className="w-5 h-5 text-amber-700" />
              <span className="text-base font-semibold tracking-tight">
                Hardware Retail Workstation
              </span>
            </div>
            <h1 className="text-2xl font-semibold text-slate-900 tracking-tight mb-2">
              Offline Staff Sign-In
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              Enter your 4-digit staff PIN to unlock the counter terminal. Credentials are verified
              against the local workstation directory even when offline.
            </p>
          </div>

          <div className="mt-8 pt-6 border-t border-slate-200">
            <h2 className="text-xs font-semibold text-slate-500 mb-3">
              Local Staff Directory
            </h2>
            <div className="space-y-2">
              {staffDirectory.map((member) => (
                <button
                  key={member.id}
                  type="button"
                  onClick={() => quickSignIn(member.pin)}
                  className="w-full flex items-center justify-between px-3 py-2.5 text-left bg-white border border-slate-200 rounded-lg hover:border-slate-300 hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  <div>
                    <div className="text-sm font-medium text-slate-900">{member.name}</div>
                    <div className="text-xs text-slate-500">
                      {member.role} · {member.badgeCode}
                    </div>
                  </div>
                  <span className="font-mono-tabular text-xs font-medium text-slate-700">
                    PIN {member.pin}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-8 flex flex-col justify-between">
          <div>
            <label
              htmlFor="staff-pin-input"
              className="block text-xs font-medium text-slate-600 mb-2"
            >
              Staff PIN
            </label>
            <div className="relative">
              <input
                id="staff-pin-input"
                type="password"
                inputMode="numeric"
                value={pin}
                onChange={(e) => {
                  setError(null);
                  setPin(e.target.value.replace(/\D/g, '').slice(0, 6));
                }}
                placeholder="Enter 4-digit PIN"
                className="w-full h-12 px-4 font-mono-tabular text-lg tracking-widest bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900 focus:border-slate-900"
                autoFocus
              />
              <KeyRound className="w-4 h-4 text-slate-400 absolute right-3.5 top-4" />
            </div>

            {error && (
              <p className="mt-2 text-xs font-medium text-red-600" role="alert">
                {error}
              </p>
            )}

            <div className="grid grid-cols-3 gap-2.5 mt-5">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => handleDigit(d)}
                  className="h-12 font-mono-tabular text-base font-medium bg-white border border-slate-200 rounded-lg hover:bg-slate-50 active:bg-slate-100 text-slate-900 transition-colors cursor-pointer"
                >
                  {d}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setPin('');
                }}
                className="h-12 text-xs font-medium bg-white border border-slate-200 rounded-lg hover:bg-slate-50 text-slate-600 transition-colors cursor-pointer"
              >
                Clear
              </button>
              <button
                type="button"
                onClick={() => handleDigit('0')}
                className="h-12 font-mono-tabular text-base font-medium bg-white border border-slate-200 rounded-lg hover:bg-slate-50 active:bg-slate-100 text-slate-900 transition-colors cursor-pointer"
              >
                0
              </button>
              <button
                type="button"
                onClick={handleBackspace}
                aria-label="Backspace"
                className="h-12 flex items-center justify-center bg-white border border-slate-200 rounded-lg hover:bg-slate-50 text-slate-700 transition-colors cursor-pointer"
              >
                <Delete className="w-4 h-4" />
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={pin.length < 4}
            className="mt-6 w-full h-11 px-4 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:bg-slate-300 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            Unlock Terminal
          </button>
        </form>
      </div>
    </div>
  );
};
