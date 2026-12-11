import React, { useState, useEffect } from 'react';
import { AlertTriangle, MapPin, PhoneCall, ShieldCheck, X } from 'lucide-react';
import { triggerSOS } from '../services/api';

export default function SOSModal({ isOpen, onClose, telemetry }) {
  const [isSending, setIsSending] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setIsSending(true);
      triggerSOS('Emergency SOS button pressed on dashboard', telemetry)
        .finally(() => setIsSending(false));
    }
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 backdrop-blur-md p-4 animate-fade-in">
      <div className="relative w-full max-w-lg rounded-3xl bg-slate-900/95 border-2 border-red-500/80 shadow-[0_0_50px_rgba(239,68,68,0.7)] p-6 md:p-8 text-white">
        <button
          onClick={onClose}
          className="absolute top-4 right-4 text-gray-400 hover:text-white p-2 rounded-full hover:bg-white/10 transition"
        >
          <X className="w-6 h-6" />
        </button>

        <div className="flex items-center gap-4 border-b border-red-500/30 pb-4">
          <div className="w-14 h-14 rounded-2xl bg-red-600/30 border border-red-500 flex items-center justify-center animate-pulse">
            <AlertTriangle className="w-8 h-8 text-red-500" />
          </div>
          <div>
            <h2 className="text-2xl font-bold tracking-tight text-red-400">
              EMERGENCY SOS
            </h2>
            <p className="text-xs text-red-200">High-priority alert broadcast sequence</p>
          </div>
        </div>

        <div className="mt-6 space-y-4">
          <div className="rounded-2xl bg-red-950/40 border border-red-500/30 p-4 space-y-3">
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-emerald-400 mt-0.5" />
              <div>
                <h4 className="font-semibold text-white text-sm">Emergency Dispatch Active</h4>
                <p className="text-xs text-gray-300">
                  Warning banner is now latched across the app until acknowledged.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <MapPin className="w-5 h-5 text-cyan-400 mt-0.5" />
              <div>
                <h4 className="font-semibold text-white text-sm">Live Location Broadcasted</h4>
                <p className="text-xs font-mono text-cyan-300">
                  Lat: {telemetry?.LAT ?? '30.765278'}, Lon: {telemetry?.LON ?? '76.785556'}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <PhoneCall className="w-5 h-5 text-yellow-400 mt-0.5" />
              <div>
                <h4 className="font-semibold text-white text-sm">Parents & School Alerted</h4>
                <p className="text-xs text-gray-300">Auto-dialer standby and LoRa gateway pinged.</p>
              </div>
            </div>
          </div>

          <div className="p-3 rounded-xl bg-white/5 border border-white/10 text-center">
            <span className="text-xs text-gray-300">
              {isSending
                ? 'Broadcasting emergency alert...'
                : '✅ Emergency alert latched. Dismiss modal to view persistent warning banner.'}
            </span>
          </div>
        </div>

        <div className="mt-6 flex items-center gap-3">
          <button
            onClick={onClose}
            className="flex-1 py-3 px-4 rounded-xl bg-red-600 hover:bg-red-500 text-white font-bold transition shadow-[0_0_20px_rgba(239,68,68,0.5)] cursor-pointer"
          >
            Close Modal
          </button>
        </div>
      </div>
    </div>
  );
}