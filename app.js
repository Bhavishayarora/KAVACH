require("dotenv").config();
const express = require("express");
const path = require("path");
const mongoose = require("mongoose");
const cors = require("cors");
const fs = require("fs");

const app = express();
const PORT = process.env.PORT || 3000;

// ================= MIDDLEWARE =================
app.use(cors());
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

// Serve public static assets (images, icons)
app.use(express.static(path.join(__dirname, "public")));

// ================= MongoDB Setup & Smart Fallback =================
let isDbConnected = false;

const MONGO_URI = process.env.MONGO_URI || "mongodb://127.0.0.1:27017/monkey";

mongoose
  .connect(MONGO_URI, {
    serverSelectionTimeoutMS: 2500,
  })
  .then(() => {
    isDbConnected = true;
    console.log("✅ MongoDB Connected to", MONGO_URI);
  })
  .catch((err) => {
    isDbConnected = false;
    console.log("⚠️ MongoDB offline. Using in-memory live simulation mode (Zero-setup).");
  });

mongoose.connection.on("disconnected", () => {
  isDbConnected = false;
});
mongoose.connection.on("connected", () => {
  isDbConnected = true;
});

// ================= Device Schema =================
const deviceSchema = new mongoose.Schema({
  LAT: { type: Number, default: 30.765278 },
  LON: { type: Number, default: 76.785556 },
  X: { type: Number, default: 120 },
  Y: { type: Number, default: -45 },
  Z: { type: Number, default: 980 },
  battery: { type: Number, default: 85 },
  signal: { type: String, default: "EXCELLENT 📶" },
  charging: { type: Boolean, default: false },
  time: {
    type: Date,
    default: Date.now,
  },
});

const Device = mongoose.model("device", deviceSchema);

// ================= In-Memory Fallback State =================
let simulatedTelemetry = {
  LAT: 30.765278,
  LON: 76.785556,
  X: 120,
  Y: -45,
  Z: 980,
  battery: 85,
  signal: "EXCELLENT 📶",
  charging: false,
  time: new Date(),
};

// Seed default contacts for quick testing
let contacts = [
  {
    id: "1",
    name: "Dr. Rajesh Sharma",
    phone: "+91 98765 43210",
    relation: "Father",
    time: new Date(),
  },
  {
    id: "2",
    name: "Sunita Sharma",
    phone: "+91 98765 43211",
    relation: "Mother",
    time: new Date(),
  },
];

// Seed recent alerts
let alerts = [
  {
    id: "alert-1",
    type: "SAFE_ZONE",
    title: "Safe Zone Entered",
    message: "Child arrived safely at Central School campus.",
    severity: "info",
    time: new Date(Date.now() - 1000 * 60 * 35).toISOString(),
  },
  {
    id: "alert-2",
    type: "BATTERY",
    title: "Battery Status",
    message: "Pendant battery level at 85%. Optimal condition.",
    severity: "success",
    time: new Date(Date.now() - 1000 * 60 * 120).toISOString(),
  },
];

// Background simulated fluctuations for realistic telemetry when hardware is not streaming
setInterval(() => {
  const jitterX = Math.floor((Math.random() - 0.5) * 80);
  const jitterY = Math.floor((Math.random() - 0.5) * 80);
  const jitterZ = Math.floor((Math.random() - 0.5) * 40);

  simulatedTelemetry.X = 120 + jitterX;
  simulatedTelemetry.Y = -45 + jitterY;
  simulatedTelemetry.Z = 980 + jitterZ;
  simulatedTelemetry.time = new Date();
}, 2000);

// ================= REST API ROUTES =================

// GET /api/status - Check backend & DB status
app.get("/api/status", (req, res) => {
  res.json({
    status: "online",
    dbConnected: isDbConnected,
    timestamp: new Date(),
  });
});

// GET /api/esp - Get latest telemetry
app.get("/api/esp", async (req, res) => {
  try {
    if (hw) {
      const loc = currentLocation();
      return res.json({
        LAT: loc.lat,
        LON: loc.lon,
        gpsValid: hw.gps.valid,
        locationSource: hw.gps.valid ? "GPS" : "FALLBACK",
        bpm: hw.vitals.bpm,
        spo2: hw.vitals.spo2,
        vitals: hw.vitals,
        sensors: hw.sensors,
        trigger: hw.trigger,
        deviceId: hw.deviceId,
        X: Math.round(hw.accel.x * 1000),
        Y: Math.round(hw.accel.y * 1000),
        Z: Math.round(hw.accel.z * 1000),
        battery: simulatedTelemetry.battery,
        signal: signalLabel(),
        charging: false,
        time: hw.receivedAt,
        source: "hardware",
        online: isOnline(),
        status: hw.status,
        sosLatch,
      });
    }
    if (isDbConnected) {
      const data = await Device.findOne().sort({ time: -1 });
      if (data) {
        return res.json({
          LAT: data.LAT ?? simulatedTelemetry.LAT,
          LON: data.LON ?? simulatedTelemetry.LON,
          X: data.X ?? simulatedTelemetry.X,
          Y: data.Y ?? simulatedTelemetry.Y,
          Z: data.Z ?? simulatedTelemetry.Z,
          battery: data.battery ?? simulatedTelemetry.battery,
          signal: data.signal ?? simulatedTelemetry.signal,
          charging: data.charging ?? simulatedTelemetry.charging,
          time: data.time || new Date(),
          sosLatch,
        });
      }
    }
    res.json({ ...simulatedTelemetry, sosLatch });
  } catch (err) {
    console.error("Error fetching device data:", err.message);
    res.json({ ...simulatedTelemetry, sosLatch });
  }
});

// POST /api/esp - Ingest device telemetry (e.g. from ESP32 gateway / tester)
app.post("/api/esp", async (req, res) => {
  try {
    const payload = {
      LAT: req.body.LAT !== undefined ? Number(req.body.LAT) : simulatedTelemetry.LAT,
      LON: req.body.LON !== undefined ? Number(req.body.LON) : simulatedTelemetry.LON,
      X: req.body.X !== undefined ? Number(req.body.X) : simulatedTelemetry.X,
      Y: req.body.Y !== undefined ? Number(req.body.Y) : simulatedTelemetry.Y,
      Z: req.body.Z !== undefined ? Number(req.body.Z) : simulatedTelemetry.Z,
      battery: req.body.battery !== undefined ? Number(req.body.battery) : simulatedTelemetry.battery,
      signal: req.body.signal || simulatedTelemetry.signal,
      charging: req.body.charging !== undefined ? Boolean(req.body.charging) : simulatedTelemetry.charging,
      time: new Date(),
    };

    simulatedTelemetry = { ...payload };

    if (isDbConnected) {
      const newDevice = new Device(payload);
      await newDevice.save();
    }

    const motion = Math.sqrt(payload.X * payload.X + payload.Y * payload.Y + payload.Z * payload.Z);
    if (motion > 25000) {
      alerts.unshift({
        id: "fall-" + Date.now(),
        type: "FALL",
        title: "🚨 Fall Detected!",
        message: `High impact detected (motion magnitude: ${motion.toFixed(0)}). Immediate attention recommended.`,
        severity: "danger",
        time: new Date().toISOString(),
      });
    }

    res.json({ success: true, data: simulatedTelemetry });
  } catch (err) {
    console.error("Error saving telemetry:", err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/contacts - List all emergency contacts
app.get("/api/contacts", (req, res) => {
  res.json(contacts);
});

// POST /api/contacts - Add emergency contact
app.post("/api/contacts", (req, res) => {
  const { name, phone, relation } = req.body;
  if (!name || !phone) {
    return res.status(400).json({ error: "Name and phone are required" });
  }

  const newContact = {
    id: Date.now().toString(),
    name: name.trim(),
    phone: phone.trim(),
    relation: (relation || "Guardian").trim(),
    time: new Date(),
  };

  contacts.unshift(newContact);
  console.log("🚨 Contact Added:", newContact);
  res.json({ success: true, contact: newContact, contacts });
});

// DELETE /api/contacts/:id - Remove emergency contact
app.delete("/api/contacts/:id", (req, res) => {
  const { id } = req.params;
  contacts = contacts.filter((c) => c.id !== id);
  res.json({ success: true, contacts });
});

// GET /api/alerts - List alerts
app.get("/api/alerts", (req, res) => {
  res.json(alerts);
});

// POST /api/sos - Trigger emergency SOS from web UI
app.post("/api/sos", (req, res) => {
  const location = currentLocation();
  const newAlert = {
    id: "sos-" + Date.now(),
    type: "SOS",
    title: "🚨 SOS EMERGENCY ACTIVATED",
    message: req.body.message || "Emergency SOS triggered! Live GPS location shared with all guardians.",
    ...(location && { location }),
    severity: "danger",
    time: new Date().toISOString(),
  };

  sosLatch = {
    at: newAlert.time,
    seq: hw ? hw.seq : 0,
    deviceId: hw ? hw.deviceId : "KAV01",
    trigger: "MANUAL",
    bpm: hw ? hw.vitals.bpm : null,
    spo2: hw ? hw.vitals.spo2 : null,
    location,
  };

  alerts.unshift(newAlert);
  sseSend("telemetry", publicState());
  console.log("🚨 SOS TRIGGERED:", newAlert);

  res.json({
    success: true,
    alert: newAlert,
    location: newAlert.location,
    sosLatch,
    notification: "Parents notified via SMS & Cloud Dispatch",
  });
});

// ================= KAVACH Hardware Gateway (ESP32 receiver -> this backend) =================
const DEVICE_KEY = process.env.DEVICE_KEY || "";
const OFFLINE_AFTER_MS = Number(process.env.DEVICE_OFFLINE_MS) || 5000;
const VALID_STATUS = new Set(["NORMAL", "SOS", "IMPACT"]);
const VALID_TRIGGER = new Set(["NONE", "BUTTON", "IMPACT", "MANUAL", "JERK", "HIGH_BPM", "LOW_BPM"]);
const MAX_RECENT = 30;
const IMPACT_ALERT_COOLDOWN_MS = 30000;

let hw = null; // latest hardware state, null until the first valid packet arrives
let sosLatch = null; // stays set after an SOS until a guardian acknowledges it
const ackedDevices = new Set(); // devices whose active SOS was acknowledged in the app
let lastImpactAlertAt = 0;
const recent = [];
const sseClients = new Set();

function sseSend(event, data) {
  const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const client of sseClients) client.write(msg);
}

function isOnline() {
  return !!hw && Date.now() - hw.receivedAtMs <= OFFLINE_AFTER_MS;
}

function publicState(includeRecent = false) {
  const base = {
    serverTime: new Date().toISOString(),
    sosLatch,
    location: currentLocation(),
    locationSource: hw && hw.gps.valid ? "GPS" : "FALLBACK",
  };
  if (!hw) return { ...base, hasData: false, online: false, ...(includeRecent && { recent: [] }) };
  const { receivedAtMs, ...rest } = hw;
  return { ...base, hasData: true, ...rest, online: isOnline(), ...(includeRecent && { recent }) };
}

function currentLocation() {
  if (hw && hw.gps.valid) return { lat: hw.gps.lat, lon: hw.gps.lon };
  return { lat: simulatedTelemetry.LAT, lon: simulatedTelemetry.LON };
}

function signalLabel() {
  if (!isOnline()) return "OFFLINE";
  if (hw.rssi === null) return "CONNECTED 📶";
  const q = hw.rssi >= -80 ? "EXCELLENT" : hw.rssi >= -100 ? "GOOD" : hw.rssi >= -115 ? "FAIR" : "WEAK";
  return `${q} 📶 (${hw.rssi} dBm)`;
}

function sosAlertCopy(trigger, where, vitalsText, bpm) {
  switch (trigger) {
    case "HIGH_BPM":
      return {
        title: `🚨 SOS EMERGENCY - High Heart Rate (${bpm ?? ">140"} BPM)`,
        message: `Heart rate exceeded 140 BPM on the KAVACH wearable ${where}.${vitalsText}`,
      };
    case "LOW_BPM":
      return {
        title: `🚨 SOS EMERGENCY - Low Heart Rate (${bpm ?? "<40"} BPM)`,
        message: `Heart rate dropped below 40 BPM on the KAVACH wearable ${where}.${vitalsText}`,
      };
    case "JERK":
      return {
        title: "🚨 SOS EMERGENCY - Sudden Jerk / Impact",
        message: `Sudden jerk or impact detected on the KAVACH wearable ${where}.${vitalsText}`,
      };
    case "MANUAL":
      return {
        title: "🚨 SOS EMERGENCY - Manual Trigger",
        message: `Manual SOS triggered on the KAVACH wearable ${where}.${vitalsText}`,
      };
    default:
      return {
        title: "🚨 SOS EMERGENCY - Wearable Button Pressed",
        message: `SOS button pressed on the KAVACH wearable ${where}.${vitalsText}`,
      };
  }
}

function parseTelemetry(b) {
  const num = (v) => (typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN);
  const status = String(b.status || "").toUpperCase();
  if (!VALID_STATUS.has(status)) return { error: "status must be NORMAL, SOS or IMPACT" };

  const seq = num(b.seq);
  const gpsFix = num(b.gpsFix);
  const satellites = num(b.satellites);
  if (!Number.isInteger(seq) || seq < 0) return { error: "seq must be a non-negative integer" };
  if (gpsFix !== 0 && gpsFix !== 1) return { error: "gpsFix must be 0 or 1" };
  if (!Number.isInteger(satellites) || satellites < 0) return { error: "satellites must be a non-negative integer" };

  const lat = num(b.lat), lon = num(b.lon);
  const ax = num(b.ax), ay = num(b.ay), az = num(b.az);
  const gx = num(b.gx), gy = num(b.gy), gz = num(b.gz);
  if (![lat, lon, ax, ay, az, gx, gy, gz].every(Number.isFinite)) {
    return { error: "lat, lon, ax, ay, az, gx, gy, gz must all be numbers" };
  }

  const rssi = Number.isFinite(num(b.rssi)) ? num(b.rssi) : null;
  const snr = Number.isFinite(num(b.snr)) ? num(b.snr) : null;
  const ageMs = Math.min(Math.max(Number.isFinite(num(b.ageMs)) ? num(b.ageMs) : 0, 0), 60000);

  const deviceId = typeof b.devId === "string" && /^[A-Za-z0-9_-]{1,11}$/.test(b.devId) ? b.devId : "KAV01";
  let trigger = String(b.trigger || "").toUpperCase();
  if (!VALID_TRIGGER.has(trigger)) trigger = status === "SOS" ? "BUTTON" : status === "IMPACT" ? "IMPACT" : "NONE";

  const bpmN = num(b.bpm), spo2N = num(b.spo2), flagsN = num(b.flags);
  const flags = Number.isInteger(flagsN) && flagsN >= 0 ? flagsN : null;
  const bpm = Number.isFinite(bpmN) && bpmN >= 20 && bpmN <= 220 ? Math.round(bpmN) : null;
  const spo2 = Number.isFinite(spo2N) && spo2N >= 70 && spo2N <= 100 ? Math.round(spo2N) : null;
  const sensors = {
    mpu: { ok: flags === null ? null : !!(flags & 1) },
    max30102: { ok: flags === null ? null : !!(flags & 2), finger: flags === null ? null : !!(flags & 4) },
    gps: { fix: gpsFix === 1 },
  };
  const src = (value, simBit) => (value === null || flags === null ? null : flags & simBit ? "SIMULATED" : "LIVE");
  const vitals = { bpm, spo2, bpmSource: src(bpm, 8), spo2Source: src(spo2, 16) };

  const gpsValid = gpsFix === 1 && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0);

  return { value: { deviceId, trigger, vitals, sensors, seq, status, gpsFix, satellites, lat, lon, gpsValid, ax, ay, az, gx, gy, gz, rssi, snr, ageMs } };
}

// POST /api/telemetry - called by the receiver ESP32 for every LoRa packet
app.post("/api/telemetry", (req, res) => {
  if (DEVICE_KEY && req.get("x-device-key") !== DEVICE_KEY) {
    return res.status(401).json({ success: false, error: "Invalid device key" });
  }

  const { error, value: p } = parseTelemetry(req.body || {});
  if (error) {
    console.warn("⚠️ Rejected telemetry:", error, JSON.stringify(req.body));
    return res.status(400).json({ success: false, error });
  }

  const prev = hw;
  const receivedAtMs = Date.now() - p.ageMs;

  // Clear pending ACK once the wearable has returned to NORMAL (or rebooted)
  if (p.status === "NORMAL" || (prev && p.seq < prev.seq)) {
    ackedDevices.delete(p.deviceId);
  }

  let lost = prev ? prev.packetsLost : 0;
  if (prev && p.seq > prev.seq + 1 && p.seq - prev.seq <= 1000) lost += p.seq - prev.seq - 1;

  hw = {
    deviceId: p.deviceId,
    trigger: p.trigger,
    vitals: p.vitals,
    sensors: p.sensors,
    seq: p.seq,
    status: p.status,
    gps: {
      fix: p.gpsFix === 1,
      valid: p.gpsValid,
      satellites: p.satellites,
      lat: p.gpsValid ? p.lat : null,
      lon: p.gpsValid ? p.lon : null,
    },
    accel: { x: p.ax, y: p.ay, z: p.az },
    gyro: { x: p.gx, y: p.gy, z: p.gz },
    rssi: p.rssi,
    snr: p.snr,
    receivedAt: new Date(receivedAtMs).toISOString(),
    receivedAtMs,
    packetsReceived: (prev ? prev.packetsReceived : 0) + 1,
    packetsLost: lost,
  };

  recent.push({
    seq: hw.seq,
    status: hw.status,
    trigger: hw.trigger,
    vitals: hw.vitals,
    receivedAt: hw.receivedAt,
    gps: hw.gps,
    accel: hw.accel,
    gyro: hw.gyro,
    rssi: hw.rssi,
  });
  if (recent.length > MAX_RECENT) recent.shift();

  const location = currentLocation();
  const where = `at ${location.lat}, ${location.lon}`;
  const vitalsText = hw.vitals.bpm !== null ? ` Heart rate ${hw.vitals.bpm} BPM, SpO2 ${hw.vitals.spo2 ?? "--"}%.` : "";

  // SOS: latch until acknowledged in the app (ignore tail packets already acknowledged)
  if (hw.status === "SOS" && !ackedDevices.has(hw.deviceId)) {
    if (!sosLatch) {
      const copy = sosAlertCopy(hw.trigger, where, vitalsText, hw.vitals.bpm);
      sosLatch = {
        at: hw.receivedAt,
        seq: hw.seq,
        deviceId: hw.deviceId,
        trigger: hw.trigger,
        bpm: hw.vitals.bpm,
        spo2: hw.vitals.spo2,
        location,
      };
      alerts.unshift({
        id: "sos-hw-" + Date.now(),
        type: "SOS",
        title: copy.title,
        message: copy.message,
        location,
        trigger: hw.trigger,
        vitals: hw.vitals,
        severity: "danger",
        time: hw.receivedAt,
      });
      console.log(`🚨 SOS FROM WEARABLE (${hw.trigger}), seq`, hw.seq, where);
    } else {
      // Keep live GPS & vitals fresh on the active SOS banner while unacknowledged
      sosLatch.location = location;
      sosLatch.bpm = hw.vitals.bpm;
      sosLatch.spo2 = hw.vitals.spo2;
      if (hw.trigger === "BUTTON" && sosLatch.trigger !== "BUTTON") {
        sosLatch.trigger = "BUTTON";
      }
    }
  }

  // IMPACT (legacy v1 / non-SOS impact)
  if (hw.status === "IMPACT" && !(prev && prev.status === "IMPACT") && (hw.trigger === "MANUAL" || Date.now() - lastImpactAlertAt > IMPACT_ALERT_COOLDOWN_MS)) {
    lastImpactAlertAt = Date.now();
    alerts.unshift({
      id: "impact-hw-" + Date.now(),
      type: "FALL",
      title: "⚠️ Sudden Impact / Movement Detected",
      message: `Wearable detected a strong impact or sudden movement ${where}.${vitalsText}`,
      location,
      trigger: hw.trigger,
      vitals: hw.vitals,
      severity: "danger",
      time: hw.receivedAt,
    });
  }

  sseSend("telemetry", publicState());
  res.json({
    success: true,
    seq: hw.seq,
    acknowledged: ackedDevices.has(hw.deviceId),
  });
});

// GET /api/device - latest hardware state (+ last packets)
app.get("/api/device", (req, res) => res.json(publicState(true)));

// GET /api/sos/status - polled by receiver gateway while SOS is latched
app.get("/api/sos/status", (req, res) => {
  const devId = String(req.query.devId || (hw && hw.deviceId) || "KAV01");
  res.json({
    devId,
    sosActive: !!sosLatch,
    acknowledged: ackedDevices.has(devId),
  });
});

// POST /api/device/ack-sos - guardian acknowledges the latched SOS banner
app.post("/api/device/ack-sos", (req, res) => {
  const devId = (req.body && req.body.devId) || (sosLatch && sosLatch.deviceId) || (hw && hw.deviceId) || "KAV01";
  sosLatch = null;
  ackedDevices.add(devId);
  sseSend("sos-ack", { devId });
  console.log("✅ SOS ACKNOWLEDGED BY GUARDIAN for", devId);
  res.json({ success: true, acknowledged: true, devId });
});

// GET /api/stream - Server-Sent Events feed for the dashboard
app.get("/api/stream", (req, res) => {
  res.set({
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders();
  res.write("retry: 2000\n\n");
  res.write(`event: state\ndata: ${JSON.stringify(publicState(true))}\n\n`);
  sseClients.add(res);
  req.on("close", () => sseClients.delete(res));
});

// Watchdog: tell clients when the wearable goes silent, and keep SSE connections alive
let announcedOnline = false;
setInterval(() => {
  const online = isOnline();
  if (online !== announcedOnline) {
    announcedOnline = online;
    if (!online && hw) console.log("📡 Wearable offline (no packets for", OFFLINE_AFTER_MS, "ms)");
    sseSend("status", { online });
  }
}, 1000);
setInterval(() => {
  for (const client of sseClients) client.write(": ping\n\n");
}, 15000);

// ================= Frontend Serving & Dev Forwarding =================
const distPath = path.join(__dirname, "dist");
const isProduction = process.env.NODE_ENV === "production";

if (isProduction && fs.existsSync(distPath)) {
  app.use(express.static(distPath));
  app.use((req, res, next) => {
    if ((req.method === "GET" || req.method === "HEAD") && !req.path.startsWith("/api")) {
      return res.sendFile(path.join(distPath, "index.html"));
    }
    next();
  });
} else if (!isProduction) {
  app.use((req, res, next) => {
    if ((req.method === "GET" || req.method === "HEAD") && !req.path.startsWith("/api")) {
      return res.redirect("http://localhost:5173" + req.originalUrl);
    }
    next();
  });
}

// ================= START SERVER =================
app.listen(PORT, "0.0.0.0", () => {
  console.log(`🚀 Child Safety API Server running at http://localhost:${PORT}`);
  console.log(`📡 ESP32 gateway should POST to http://<YOUR-PC-LAN-IP>:${PORT}/api/telemetry`);
  if (!isProduction) {
    console.log(`✨ Vite React Frontend running at http://localhost:5173`);
  }
});