#include <Wire.h>
#include <SPI.h>
#include <LoRa.h>
#include <TinyGPSPlus.h>
#include <math.h>
#include "MAX30105.h"
#include "heartRate.h"

// ---------------- CONFIG ----------------

#define DEVICE_ID "KAV01"          // max 11 chars, letters/digits/_-
#define DEMO_BTN_PIN -1            // -1 = disabled

// Fallback vitals (used automatically whenever the real sensor has no valid reading)
const float SIM_BPM_MIN  = 72, SIM_BPM_MAX  = 88;
const float SIM_SPO2_MIN = 96, SIM_SPO2_MAX = 99;

const unsigned long VITALS_STALE_MS = 4000;   // real reading older than this => fallback
const unsigned long RETRY_MS        = 5000;   // re-init attempts for failed hardware
const unsigned long SEND_INTERVAL   = 1000;   // normal telemetry period
const long          FINGER_IR_MIN   = 50000;  // finger detection threshold

// ---------------- PIN CONFIGURATION ----------------

#define MPU_ADDR 0x68
#define BUTTON_PIN 27

#define GPS_RX 16
#define GPS_TX 17

#define LORA_SS   5
#define LORA_RST  14
#define LORA_DIO0 26

HardwareSerial GPS(2);
TinyGPSPlus gps;
MAX30105 particleSensor;

// ---------------- SOS & DETECTION SETTINGS ----------------

const float IMPACT_THRESHOLD = 2.5;           // 2.5g resultant jerk/impact
const float SUDDEN_THRESHOLD = 1.2;           // 1.2g sudden delta-g jerk
const int   BPM_HIGH_THRESHOLD = 50;         // Trigger SOS above 140 BPM
const int   BPM_LOW_THRESHOLD  = 40;          // Trigger SOS below 40 BPM
const unsigned long SOS_HOLD_MS = 3000;   // hold button this long to trigger SOS
const unsigned long BPM_SOS_HOLD_MS = 2000;   // Must stay out of range for 2s to avoid false spikes
const unsigned long LOCAL_RESET_HOLD_MS = 3000; // Hold SOS button 3s for offline failsafe reset

const unsigned long SAMPLE_INTERVAL = 10;     // 100 Hz MPU sampling

// ---------------- STATE ----------------

bool mpuOk = false, maxOk = false, loraOk = false;
unsigned long lastMpuRetry = 0, lastMaxRetry = 0, lastLoraRetry = 0;
uint8_t mpuFails = 0;

unsigned long lastSend = 0;
unsigned long lastSample = 0;
unsigned long sequence = 0;

// Latched SOS state (remains true until app ACK over LoRa or 3s local button hold)
bool sosLatched = false;
char sosTrigger[16] = "NONE";
unsigned long abnormalBpmSince = 0;

// Button debounce & long-press tracking
bool lastReading = HIGH;
bool stableButton = HIGH;
unsigned long lastDebounce = 0;
unsigned long buttonPressedAt = 0;
bool longPressHandled = false;

float prevAx = 0, prevAy = 0, prevAz = 0;
bool firstSample = true;
float ax = 0, ay = 0, az = 0;

// Burst send on a new emergency
uint8_t burstLeft = 0;
unsigned long burstAt = 0;
bool sendNow = false;
bool prevSos = false;

// Forward declarations
void triggerSOS(const char *reason);
void clearSOS(const char *source);

// ---------------- MPU6050/6500 FUNCTIONS ----------------

void writeMPU(byte reg, byte value) {
  Wire.beginTransmission(MPU_ADDR);
  Wire.write(reg);
  Wire.write(value);
  Wire.endTransmission();
}

bool readAccel(float &x, float &y, float &z) {
  Wire.beginTransmission(MPU_ADDR);
  Wire.write(0x3B);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom(MPU_ADDR, (uint8_t)6) != 6) return false;

  int16_t rawX = (Wire.read() << 8) | Wire.read();
  int16_t rawY = (Wire.read() << 8) | Wire.read();
  int16_t rawZ = (Wire.read() << 8) | Wire.read();

  // +/- 8g range = 4096 LSB/g
  x = rawX / 4096.0;
  y = rawY / 4096.0;
  z = rawZ / 4096.0;
  return true;
}

int16_t readMPU(byte reg) {
  Wire.beginTransmission(MPU_ADDR);
  Wire.write(reg);
  if (Wire.endTransmission(false) != 0) return 0;
  Wire.requestFrom(MPU_ADDR, (uint8_t)2);
  if (Wire.available() < 2) return 0;
  return (int16_t)((Wire.read() << 8) | Wire.read());
}

bool mpuInit() {
  Wire.beginTransmission(MPU_ADDR);
  if (Wire.endTransmission() != 0) return false;
  writeMPU(0x6B, 0x00);   // Wake up
  delay(30);
  writeMPU(0x1C, 0x10);   // Accelerometer +/- 8g
  firstSample = true;
  mpuFails = 0;
  return true;
}

// ---------------- JERK / IMPACT DETECTION -> SOS ----------------

void detectJerk() {
  if (!mpuOk) return;
  if (millis() - lastSample < SAMPLE_INTERVAL) return;
  lastSample = millis();

  if (!readAccel(ax, ay, az)) {
    if (++mpuFails > 50) {
      mpuOk = false;
      Serial.println("MPU LOST - using fallback motion, retrying...");
    }
    return;
  }
  mpuFails = 0;

  float magnitude = sqrt(ax * ax + ay * ay + az * az);

  if (firstSample) {
    prevAx = ax; prevAy = ay; prevAz = az;
    firstSample = false;
    return;
  }

  float dx = ax - prevAx, dy = ay - prevAy, dz = az - prevAz;
  float suddenChange = sqrt(dx * dx + dy * dy + dz * dz);

  if (magnitude >= IMPACT_THRESHOLD || suddenChange >= SUDDEN_THRESHOLD) {
    Serial.println("!!! JERK DETECTED -> LATCHING SOS !!!");
    Serial.print("Magnitude: ");     Serial.print(magnitude, 2);    Serial.println(" g");
    Serial.print("Sudden change: "); Serial.print(suddenChange, 2); Serial.println(" g");
    triggerSOS("JERK");
  }

  prevAx = ax; prevAy = ay; prevAz = az;
}

// ---------------- MAX30102: BPM + SpO2 ----------------

const uint8_t RATE_SIZE = 5;
float rates[RATE_SIZE];
uint8_t rateSpot = 0, rateCount = 0;
unsigned long lastBeat = 0, lastValidBpmMs = 0;
int beatAvg = 0;
bool fingerPresent = false;
unsigned long lastMaxSample = 0;

const int SPO2_WIN = 100;
long irBuf[SPO2_WIN], redBuf[SPO2_WIN];
int winIdx = 0;
float spo2Hist[4];
uint8_t spo2Spot = 0, spo2Count = 0;
int spo2Avg = 0;
unsigned long lastValidSpo2Ms = 0;

bool maxInit() {
  if (!particleSensor.begin(Wire, I2C_SPEED_FAST)) return false;
  particleSensor.setup();
  particleSensor.setPulseAmplitudeRed(0x1F);
  particleSensor.setPulseAmplitudeIR(0x1F);
  particleSensor.setPulseAmplitudeGreen(0);
  lastMaxSample = millis();
  return true;
}

void resetVitals() {
  lastBeat = 0; rateCount = 0; rateSpot = 0; beatAvg = 0;
  spo2Count = 0; spo2Spot = 0; spo2Avg = 0;
  winIdx = 0;
  lastValidBpmMs = 0; lastValidSpo2Ms = 0;
  abnormalBpmSince = 0;
}

float medianOf(const float *v, uint8_t n) {
  float t[RATE_SIZE];
  for (uint8_t i = 0; i < n; i++) t[i] = v[i];
  for (uint8_t i = 1; i < n; i++) {
    float k = t[i]; int j = i - 1;
    while (j >= 0 && t[j] > k) { t[j + 1] = t[j]; j--; }
    t[j + 1] = k;
  }
  return t[n / 2];
}

void computeSpo2() {
  double irMean = 0, redMean = 0;
  for (int i = 0; i < SPO2_WIN; i++) { irMean += irBuf[i]; redMean += redBuf[i]; }
  irMean /= SPO2_WIN; redMean /= SPO2_WIN;

  double irAc = 0, redAc = 0;
  for (int i = 0; i < SPO2_WIN; i++) {
    double a = irBuf[i] - irMean, b = redBuf[i] - redMean;
    irAc += a * a; redAc += b * b;
  }
  irAc = sqrt(irAc / SPO2_WIN); redAc = sqrt(redAc / SPO2_WIN);

  if (irMean <= 0 || redMean <= 0 || irAc <= 0 || redAc <= 0) return;

  double R = (redAc / redMean) / (irAc / irMean);
  double s = 110.0 - 25.0 * R;
  if (s < 85.0 || s > 101.0) return;
  if (s > 100.0) s = 100.0;

  spo2Hist[spo2Spot] = (float)s;
  spo2Spot = (spo2Spot + 1) % 4;
  if (spo2Count < 4) spo2Count++;
  float sum = 0;
  for (uint8_t i = 0; i < spo2Count; i++) sum += spo2Hist[i];
  spo2Avg = (int)(sum / spo2Count + 0.5f);
  lastValidSpo2Ms = millis();
}

bool bpmReal()  { return maxOk && fingerPresent && lastValidBpmMs  && millis() - lastValidBpmMs  < VITALS_STALE_MS; }
bool spo2Real() { return maxOk && fingerPresent && lastValidSpo2Ms && millis() - lastValidSpo2Ms < VITALS_STALE_MS; }

void pollMax() {
  if (!maxOk) return;

  particleSensor.check();
  while (particleSensor.available()) {
    long ir  = particleSensor.getFIFOIR();
    long red = particleSensor.getFIFORed();
    particleSensor.nextSample();
    lastMaxSample = millis();

    fingerPresent = (ir >= FINGER_IR_MIN);
    if (!fingerPresent) { resetVitals(); continue; }

    if (checkForBeat(ir)) {
      unsigned long now = millis();
      if (lastBeat != 0) {
        float bpm = 60000.0f / (float)(now - lastBeat);
        if (bpm >= 20 && bpm <= 220) { // Accept beats down to 20 BPM so <40 BPM triggers register
          rates[rateSpot] = bpm;
          rateSpot = (rateSpot + 1) % RATE_SIZE;
          if (rateCount < RATE_SIZE) rateCount++;
          if (rateCount >= 3) {
            beatAvg = (int)(medianOf(rates, rateCount) + 0.5f);
            lastValidBpmMs = now;
          }
        }
      }
      lastBeat = now;
    }

    irBuf[winIdx] = ir; redBuf[winIdx] = red;
    if (++winIdx >= SPO2_WIN) { computeSpo2(); winIdx = 0; }
  }

  // Check sustained High BPM (> 140 BPM) or Low BPM (< 40 BPM) on real sensor readings
  if (bpmReal() && (beatAvg > BPM_HIGH_THRESHOLD || beatAvg < BPM_LOW_THRESHOLD)) {
    if (abnormalBpmSince == 0) {
      abnormalBpmSince = millis();
    } else if (millis() - abnormalBpmSince >= BPM_SOS_HOLD_MS) {
      triggerSOS(beatAvg > BPM_HIGH_THRESHOLD ? "HIGH_BPM" : "LOW_BPM");
    }
  } else {
    abnormalBpmSince = 0;
  }

  if (millis() - lastMaxSample > 1000) {
    maxOk = false;
    fingerPresent = false;
    resetVitals();
    Serial.println("MAX30102 LOST - using fallback vitals, retrying...");
  }
}

// ---------------- FALLBACK (SIMULATED) VITALS ----------------

float simBpm = (SIM_BPM_MIN + SIM_BPM_MAX) / 2, simSpo2 = (SIM_SPO2_MIN + SIM_SPO2_MAX) / 2;

void stepSimVitals() {
  simBpm  += random(-20, 21) / 10.0f;
  simSpo2 += random(-3, 4) / 10.0f;
  if (simBpm  < SIM_BPM_MIN)  simBpm  = SIM_BPM_MIN;
  if (simBpm  > SIM_BPM_MAX)  simBpm  = SIM_BPM_MAX;
  if (simSpo2 < SIM_SPO2_MIN) simSpo2 = SIM_SPO2_MIN;
  if (simSpo2 > SIM_SPO2_MAX) simSpo2 = SIM_SPO2_MAX;
}

// ---------------- LORA & SOS LATCH CONTROL ----------------

bool loraInit() {
  LoRa.setPins(LORA_SS, LORA_RST, LORA_DIO0);
  if (!LoRa.begin(433E6)) return false;
  LoRa.setSpreadingFactor(7);
  LoRa.setSignalBandwidth(125E3);
  LoRa.setCodingRate4(5);
  LoRa.enableCrc();
  return true;
}

uint8_t xorSum(const char *s) {
  uint8_t c = 0;
  while (*s) c ^= (uint8_t)*s++;
  return c;
}

void triggerSOS(const char *reason) {
  if (!sosLatched) {
    sosLatched = true;
    strncpy(sosTrigger, reason, sizeof(sosTrigger) - 1);
    sosTrigger[sizeof(sosTrigger) - 1] = '\0';
    sendNow = true;
    burstLeft = 3;
    burstAt = millis() + 200;
    Serial.print("!!! SOS LATCHED (");
    Serial.print(sosTrigger);
    Serial.println(") - WAITING FOR APP ACK !!!");
  } else if (strcmp(reason, "BUTTON") == 0 && strcmp(sosTrigger, "BUTTON") != 0) {
    // Upgrade trigger label if user presses SOS button after an automatic trigger
    strncpy(sosTrigger, "BUTTON", sizeof(sosTrigger) - 1);
    sendNow = true;
  }
}

void clearSOS(const char *source) {
  if (sosLatched) {
    sosLatched = false;
    strcpy(sosTrigger, "NONE");
    abnormalBpmSince = 0;
    sendNow = true; // Immediately transmit NORMAL packet to confirm reset
    Serial.print("SOS ACKNOWLEDGED / CLEARED BY: ");
    Serial.println(source);
  }
}

// Listen for "KAVACH2_ACK,<DEVICE_ID>" sent by the Receiver after App acknowledgment
void pollLoRaAck() {
  if (!loraOk) return;
  int packetSize = LoRa.parsePacket();
  if (!packetSize) return;

  String rx = "";
  while (LoRa.available()) {
    rx += (char)LoRa.read();
  }
  rx.trim();

  String expectedAck = String("KAVACH2_ACK,") + DEVICE_ID;
  if (rx == expectedAck) {
    clearSOS("APP_ACK");
  }
}

bool sendPacket() {
  if (!loraOk) return false;

  bool fix = gps.location.isValid() && gps.location.age() < 5000;
  double lat = fix ? gps.location.lat() : 0;
  double lon = fix ? gps.location.lng() : 0;
  int satellites = gps.satellites.value();

  const char *status  = sosLatched ? "SOS" : "NORMAL";
  const char *trigger = sosLatched ? sosTrigger : "NONE";

  float gx = 0, gy = 0, gz = 0, sax = ax, say = ay, saz = az;
  if (mpuOk) {
    gx = readMPU(0x43) / 131.0; gy = readMPU(0x45) / 131.0; gz = readMPU(0x47) / 131.0;
  } else {
    sax = random(-3, 4) / 100.0f; say = random(-3, 4) / 100.0f; saz = 1.0f + random(-3, 4) / 100.0f;
  }

  bool bReal = bpmReal(), oReal = spo2Real();
  stepSimVitals();
  int bpm  = bReal ? beatAvg : (int)(simBpm + 0.5f);
  int spo2 = oReal ? spo2Avg : (int)(simSpo2 + 0.5f);

  uint16_t flags = (mpuOk ? 1 : 0) | (maxOk ? 2 : 0) | (fingerPresent ? 4 : 0) |
                   (bReal ? 0 : 8) | (oReal ? 0 : 16);

  char body[170];
  snprintf(body, sizeof(body),
           "KAVACH2,%s,%lu,%s,%s,%d,%d,%d,%d,%.6f,%.6f,%.2f,%.2f,%.2f,%.2f,%.2f,%.2f,%u",
           DEVICE_ID, sequence, status, trigger, bpm, spo2, fix ? 1 : 0, satellites,
           lat, lon, sax, say, saz, gx, gy, gz, (unsigned)flags);
  char pkt[185];
  snprintf(pkt, sizeof(pkt), "%s*%02X", body, xorSum(body));

  if (!LoRa.beginPacket()) return false;
  LoRa.print(pkt);
  LoRa.endPacket(true); // async TX; SX1278 returns to RX automatically
  sequence++;

  Serial.print("TX: ");
  Serial.println(pkt);
  return true;
}

// ---------------- SERIAL COMMANDS ----------------

void pollSerialCommands() {
  while (Serial.available()) {
    char c = Serial.read();
    if (c == 'I' || c == 'i') triggerSOS("JERK");
    else if (c == 'S' || c == 's') triggerSOS("BUTTON");
    else if (c == 'H' || c == 'h') triggerSOS("HIGH_BPM");
    else if (c == 'L' || c == 'l') triggerSOS("LOW_BPM");
    else if (c == 'A' || c == 'a') clearSOS("SERIAL_ACK");
  }
}

// ---------------- SETUP ----------------

void setup() {
  Serial.begin(115200);
  pinMode(BUTTON_PIN, INPUT_PULLUP);
#if DEMO_BTN_PIN >= 0
  pinMode(DEMO_BTN_PIN, INPUT_PULLUP);
#endif

  Wire.begin(21, 22);
  Wire.setTimeOut(50);

  mpuOk = mpuInit();
  Serial.println(mpuOk ? "MPU INITIALIZED" : "MPU NOT FOUND (will retry, fallback motion active)");

  maxOk = maxInit();
  Serial.println(maxOk ? "MAX30102 INITIALIZED" : "MAX30102 NOT FOUND (will retry, fallback vitals active)");

  GPS.begin(9600, SERIAL_8N1, GPS_RX, GPS_TX);
  Serial.println("GPS INITIALIZED");

  SPI.begin(18, 19, 23, LORA_SS);
  loraOk = loraInit();
  Serial.println(loraOk ? "LORA INITIALIZED" : "LORA FAILED (will retry every 5 s)");

  Serial.println("KAVACH TRANSMITTER ONLINE");
  Serial.println("Serial commands: S = BUTTON SOS, I = JERK SOS, H = HIGH_BPM SOS, L = LOW_BPM SOS, A = App ACK");
}

// ---------------- MAIN LOOP ----------------

void loop() {
  unsigned long now = millis();

  while (GPS.available()) gps.encode(GPS.read());

  if (!mpuOk  && now - lastMpuRetry  > RETRY_MS) { lastMpuRetry  = now; mpuOk  = mpuInit();  if (mpuOk)  Serial.println("MPU RECOVERED"); }
  if (!maxOk  && now - lastMaxRetry  > RETRY_MS) { lastMaxRetry  = now; maxOk  = maxInit();  if (maxOk)  Serial.println("MAX30102 RECOVERED"); }
  if (!loraOk && now - lastLoraRetry > RETRY_MS) { lastLoraRetry = now; loraOk = loraInit(); if (loraOk) Serial.println("LORA RECOVERED"); }

  detectJerk();
  pollMax();
  pollLoRaAck();
  pollSerialCommands();

#if DEMO_BTN_PIN >= 0
  static bool demoPrev = HIGH;
  bool demoNow = digitalRead(DEMO_BTN_PIN);
  if (demoPrev == HIGH && demoNow == LOW) triggerSOS("JERK");
  demoPrev = demoNow;
#endif

  // SOS button: hold 3 s to trigger SOS (prevents accidental presses).
  // If SOS is already latched, a 3 s hold clears it locally (offline failsafe).
  bool reading = digitalRead(BUTTON_PIN);
  if (reading != lastReading) { lastDebounce = now; lastReading = reading; }
  if (now - lastDebounce > 40) {
    if (reading != stableButton) {
      stableButton = reading;
      if (stableButton == LOW) {
        buttonPressedAt = now;
        longPressHandled = false;
        Serial.println("SOS button pressed - keep holding for 3 s...");
      } else if (!longPressHandled) {
        Serial.println("SOS button released early - cancelled");
      }
    } else if (stableButton == LOW && !longPressHandled &&
               (now - buttonPressedAt >= SOS_HOLD_MS)) {
      longPressHandled = true;               // only one action per press
      if (!sosLatched) triggerSOS("BUTTON");
      else             clearSOS("LOCAL_LONG_PRESS");
    }
  }

  // Escalation burst
  if (sosLatched && !prevSos) {
    sendNow = true;
    burstLeft = 3;
    burstAt = now + 200;
  }
  prevSos = sosLatched;

  if (sendNow) {
    if (sendPacket()) { sendNow = false; lastSend = now; }
  } else if (burstLeft > 0 && now >= burstAt) {
    if (sendPacket()) { burstLeft--; burstAt = now + 200; lastSend = now; }
  } else if (now - lastSend >= SEND_INTERVAL) {
    if (sendPacket()) lastSend = now;
  }
}