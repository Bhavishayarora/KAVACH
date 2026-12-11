import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, MapPin, Heart, Activity } from 'lucide-react';
import { acknowledgeSOS } from '../services/useDevice';

function getSosDetails(sosLatch) {
  const timeStr = sosLatch.at ? new Date(sosLatch.at).toLocaleTimeString() : 'Just now';
  const seqStr = sosLatch.seq ? ` • packet #${sosLatch.seq}` : '';

  switch (sosLatch.trigger) {
    case 'HIGH_BPM':
      return {
        heading: 'WARNING: HIGH HEART RATE (>140 BPM)',
        subtext: `Heart rate exceeded 140 BPM (${sosLatch.bpm ?? '>140'} BPM) at ${timeStr}${seqStr}`,
      };
    case 'LOW_BPM':
      return {
        heading: 'WARNING: LOW HEART RATE (<40 BPM)',
        subtext: `Heart rate dropped below 40 BPM (${sosLatch.bpm ?? '<40'} BPM) at ${timeStr}${seqStr}`,
      };
    case 'JERK':
      return {
        heading: 'WARNING: SUDDEN JERK / IMPACT DETECTED',
        subtext: `High-G movement detected on wearable at ${timeStr}${seqStr}`,
      };
    case 'MANUAL':
      return {
        heading: 'WARNING: EMERGENCY SOS TRIGGERED',
        subtext: `Manual SOS activated at ${timeStr}${seqStr}`,
      };
    default:
      return {
        heading: 'WARNING: WEARABLE SOS BUTTON PRESSED',
        subtext: `Emergency SOS button pressed at ${timeStr}${seqStr}`,
      };
  }
}

// Floats over navbar, modals, and game canvas until a guardian clicks Acknowledge.
export default function SosBanner({ sosLatch }) {
  useEffect(() => {
    if (!sosLatch) return;
    try {
      const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(880, audioCtx.currentTime);
      gain.gain.setValueAtTime(0.15, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.35);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.35);
    } catch (_) {}
  }, [sosLatch?.at, sosLatch?.trigger]);

  if (!sosLatch || typeof document === 'undefined') return null;

  const loc = sosLatch.location;
  const { heading, subtext } = getSosDetails(sosLatch);
  const triggerLabel = sosLatch.trigger || 'BUTTON';

  return createPortal(
    <div
      role="alert"
      data-testid="sos-banner"
      style={{
        position: 'fixed',
        top: '16px',
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 99999,
      }}
      className="w-[95%] max-w-3xl rounded-2xl border-2 border-yellow-300 bg-red-700/95 backdrop-blur-md shadow-[0_10px_50px_rgba(239,68,68,0.95)] p-4 text-white"
    >
      <div className="flex flex-wrap items-center gap-3">
        <div className="w-11 h-11 rounded-xl bg-red-950/60 border border-yellow-300/60 flex items-center justify-center shrink-0 animate-bounce">
          <AlertTriangle className="w-7 h-7 text-yellow-300" />
        </div>

        <div className="flex-1 min-w-[210px]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-black tracking-wide text-sm md:text-base text-yellow-200">
              {heading}
            </span>
            <span className="px-2 py-0.5 rounded bg-yellow-300 text-red-950 text-[10px] font-black uppercase tracking-wider">
              {triggerLabel}
            </span>
          </div>
          <div className="text-xs text-red-100">{subtext}</div>

          <div className="flex flex-wrap items-center gap-3 mt-1.5 text-xs font-mono">
            {loc && (
              <span className="flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5 text-yellow-300" />
                <a
                  className="underline hover:text-yellow-200"
                  target="_blank"
                  rel="noopener noreferrer"
                  href={`https://www.google.com/maps/search/?api=1&query=${loc.lat},${loc.lon}`}
                >
                  {Number(loc.lat).toFixed(6)}, {Number(loc.lon).toFixed(6)}
                </a>
              </span>
            )}

            {sosLatch.bpm != null && (
              <span className="flex items-center gap-1 px-2 py-0.5 rounded bg-red-950/70 border border-red-300/30">
                <Heart className="w-3 h-3 text-yellow-300" /> {sosLatch.bpm} BPM
              </span>
            )}

            {sosLatch.spo2 != null && (
              <span className="flex items-center gap-1 px-2 py-0.5 rounded bg-red-950/70 border border-red-300/30">
                <Activity className="w-3 h-3 text-cyan-300" /> SpO2 {sosLatch.spo2}%
              </span>
            )}
          </div>
        </div>

        <button
          onClick={() => acknowledgeSOS(sosLatch.deviceId)}
          className="px-4 py-2.5 rounded-xl bg-white text-red-700 hover:bg-yellow-100 text-xs font-black uppercase tracking-wider shadow-lg cursor-pointer transition"
        >
          Acknowledge
        </button>
      </div>
    </div>,
    document.body
  );
}