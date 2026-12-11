import { useEffect, useState } from 'react';

const MAX_LOG = 25;
const deviceSetters = new Set();
let latestDeviceId = 'KAV01';
let localLatchUntil = 0;

const toLogEntry = (s) => ({
  seq: s.seq,
  status: s.status,
  trigger: s.trigger,
  vitals: s.vitals,
  receivedAt: s.receivedAt,
  gps: s.gps,
  accel: s.accel,
  gyro: s.gyro,
  rssi: s.rssi,
});

function broadcastState(updater) {
  deviceSetters.forEach((setter) => setter(updater));
}

export function raiseLocalSOS(sosLatch) {
  localLatchUntil = Date.now() + 3000;
  broadcastState((prev) => ({
    ...prev,
    sosLatch: sosLatch || prev.sosLatch,
  }));
}

export function useDevice() {
  const [device, setDevice] = useState({ hasData: false, online: false, sosLatch: null });
  const [log, setLog] = useState([]);
  const [linkUp, setLinkUp] = useState(false);

  useEffect(() => {
    deviceSetters.add(setDevice);

    // Poll /api/device every 1.5s so hardware SOS always shows even if SSE is buffered
    const syncDevice = async () => {
      try {
        const res = await fetch('/api/device');
        if (!res.ok) return;
        const s = await res.json();
        if (s.deviceId) latestDeviceId = s.deviceId;
        if (s.sosLatch) localLatchUntil = 0;
        setDevice((prev) => ({
          ...prev,
          ...s,
          sosLatch: s.sosLatch ?? (Date.now() < localLatchUntil ? prev.sosLatch : null),
        }));
      } catch (_) {}
    };

    syncDevice();
    const pollTimer = setInterval(syncDevice, 1500);

    const es = new EventSource('/api/stream');
    es.onopen = () => setLinkUp(true);
    es.onerror = () => setLinkUp(false);

    es.addEventListener('state', (e) => {
      const s = JSON.parse(e.data);
      if (s.deviceId) latestDeviceId = s.deviceId;
      setDevice(s);
      setLog((s.recent || []).slice().reverse().slice(0, MAX_LOG));
    });
    es.addEventListener('telemetry', (e) => {
      const s = JSON.parse(e.data);
      if (s.deviceId) latestDeviceId = s.deviceId;
      setDevice((prev) => ({ ...prev, ...s }));
      setLog((prev) => [toLogEntry(s), ...prev].slice(0, MAX_LOG));
    });
    es.addEventListener('status', (e) => {
      setDevice((prev) => ({ ...prev, ...JSON.parse(e.data) }));
    });
    es.addEventListener('sos-ack', () => {
      setDevice((prev) => ({ ...prev, sosLatch: null }));
    });

    return () => {
      deviceSetters.delete(setDevice);
      clearInterval(pollTimer);
      es.close();
    };
  }, []);

  return { device, log, linkUp };
}

export async function acknowledgeSOS(devId) {
  const targetId = devId || latestDeviceId || 'KAV01';
  localLatchUntil = 0;
  try {
    await fetch('/api/device/ack-sos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ devId: targetId }),
    });
  } catch (_) {}

  broadcastState((prev) => ({ ...prev, sosLatch: null }));
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('kavach:sos-ack'));
  }
}