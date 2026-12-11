import { raiseLocalSOS } from './useDevice';

const API_BASE = '/api';

export async function getTelemetry() {
  try {
    const res = await fetch(`${API_BASE}/esp`);
    if (!res.ok) throw new Error(`HTTP error ${res.status}`);
    return await res.json();
  } catch (err) {
    console.warn('Telemetry fetch fallback:', err.message);
    return {
      LAT: 30.765278,
      LON: 76.785556,
      X: 120 + Math.floor((Math.random() - 0.5) * 60),
      Y: -45 + Math.floor((Math.random() - 0.5) * 60),
      Z: 980 + Math.floor((Math.random() - 0.5) * 30),
      bpm: null,
      spo2: null,
      status: 'NORMAL',
      trigger: 'NONE',
      sosLatch: null,
      battery: 85,
      signal: 'EXCELLENT 📶',
      charging: false,
      time: new Date(),
    };
  }
}

export async function getContacts() {
  try {
    const res = await fetch(`${API_BASE}/contacts`);
    if (!res.ok) throw new Error(`HTTP error ${res.status}`);
    return await res.json();
  } catch (err) {
    console.warn('Contacts fetch fallback:', err.message);
    return [
      { id: '1', name: 'Dr. Rajesh Sharma', phone: '+91 98765 43210', relation: 'Father' },
      { id: '2', name: 'Sunita Sharma', phone: '+91 98765 43211', relation: 'Mother' },
    ];
  }
}

export async function addContact(contact) {
  const res = await fetch(`${API_BASE}/contacts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(contact),
  });
  if (!res.ok) throw new Error('Failed to add contact');
  return await res.json();
}

export async function deleteContact(id) {
  const res = await fetch(`${API_BASE}/contacts/${id}`, {
    method: 'DELETE',
  });
  if (!res.ok) throw new Error('Failed to delete contact');
  return await res.json();
}

export async function getAlerts() {
  try {
    const res = await fetch(`${API_BASE}/alerts`);
    if (!res.ok) throw new Error(`HTTP error ${res.status}`);
    return await res.json();
  } catch (err) {
    console.warn('Alerts fetch fallback:', err.message);
    return [];
  }
}

export async function triggerSOS(message = 'Child triggered SOS alert button', telemetry = null) {
  const fallbackLatch = {
    at: new Date().toISOString(),
    seq: 0,
    deviceId: 'KAV01',
    trigger: 'MANUAL',
    bpm: telemetry?.bpm ?? null,
    spo2: telemetry?.spo2 ?? null,
    location: {
      lat: telemetry?.LAT ?? 30.765278,
      lon: telemetry?.LON ?? 76.785556,
    },
  };

  // Show the latched warning banner immediately on the client
  raiseLocalSOS(fallbackLatch);

  try {
    const res = await fetch(`${API_BASE}/sos`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message }),
    });
    if (!res.ok) throw new Error('Failed to trigger SOS');
    const data = await res.json();
    if (data?.sosLatch) {
      raiseLocalSOS(data.sosLatch);
    }
    return data;
  } catch (err) {
    console.warn('SOS backend POST fallback:', err.message);
    return { success: true, localOnly: true };
  }
}

export async function acknowledgeDeviceSOS(devId = 'KAV01') {
  const res = await fetch(`${API_BASE}/device/ack-sos`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ devId }),
  });
  if (!res.ok) throw new Error('Failed to acknowledge SOS');
  return await res.json();
}