/*
  KAVACH RECEIVER / GATEWAY - 16x2 I2C LCD (0x27) Edition
  --------------------------------------------------------
  - Core 1: LoRa RX/TX + 16x2 LCD emergency, type & GPS display
  - Core 0: Wi-Fi / HTTPClient (POSTs telemetry, syncs Web SOS & App ACK)
  - Serial test commands (115200 baud):
      TEST SOS | TEST JERK | TEST HIGH_BPM | TEST LOW_BPM | TEST NORMAL | TEST ACK
*/

#include <SPI.h>
#include <LoRa.h>
#include <WiFi.h>
#include <HTTPClient.h>
#include <Wire.h>
#include <LiquidCrystal_I2C.h>
#include <stdlib.h>
#include <string.h>
#include <stdint.h>
#include "secrets.h"

// ---------------- PIN & LCD CONFIGURATION ----------------

#define LORA_SS   5
#define LORA_RST  14
#define LORA_DIO0 26

#define BUZZER_PIN 25
#define LED_PIN    27

#define LCD_SDA 21
#define LCD_SCL 22

#define LED_ON  LOW      // active LOW LED
#define LED_OFF HIGH

// Predefined fallback coordinates (30°45'55"N, 76°47'8"E) when GPS has no fix
const double DEFAULT_LAT = 30.765278;
const double DEFAULT_LON = 76.785556;

LiquidCrystal_I2C lcd(0x27, 16, 2);
bool lcdOk = false;

// ---------------- DISPLAY STATE (Core 1) ----------------

unsigned long impactBannerUntil = 0;
unsigned long lastDisplayRefresh = 0;
uint8_t lcdPage = 0;

bool   dispGpsFix = false;
double dispLat = DEFAULT_LAT;
double dispLon = DEFAULT_LON;
int16_t dispBpm = 0;
int16_t dispSpo2 = 0;
char   dispTrigger[12] = "NONE";
char   dispDevId[12] = "KAV01";
bool   hasTelemetry = false;

// ---------------- GATEWAY & SOS LATCH SETTINGS ----------------

#define TX_QUEUE_LEN        10
#define HTTP_TIMEOUT_MS     1500
#define WIFI_RETRY_MS       10000
#define LORA_RETRY_MS       5000
#define MAX_NORMAL_AGE_MS   5000
#define URGENT_RETRY_GAP_MS 500
#define URGENT_MAX_TRIES    40
#define STATUS_POLL_MS      1200

unsigned long alarmUntil = 0;
bool loraOk = false;
unsigned long lastLoraRetry = 0;

// Cross-core flags (Core 0 sets flags; Core 1 updates LCD & LoRa safely)
volatile bool sosLatched = false;
volatile bool pendingLoRaAck = false;
volatile bool pendingWebSos = false;
char webSosTrigger[12] = "MANUAL";
char latchedDevId[12] = "KAV01";

// ---------------- TELEMETRY STRUCTURE ----------------

struct Telemetry {
  uint32_t seq;
  char devId[12];
  char status[8];     // NORMAL | IMPACT | SOS
  char trigger[12];   // NONE | BUTTON | IMPACT | MANUAL | JERK | HIGH_BPM | LOW_BPM

  int16_t bpm;
  int16_t spo2;
  uint16_t flags;
  uint8_t version;

  uint8_t gpsFix;
  uint16_t satellites;
  double lat, lon;
  float ax, ay, az;
  float gx, gy, gz;

  int rssi;
  float snr;
  uint32_t rxMs;
};

// ---------------- PACKET PARSER ----------------

static bool parseUInt(const char* s, unsigned long maxVal, unsigned long& out) {
  if (!*s || *s == '-' || *s == '+') return false;
  char* end;
  unsigned long v = strtoul(s, &end, 10);
  if (*end != '\0' || v > maxVal) return false;
  out = v;
  return true;
}

static bool parseDouble(const char* s, double& out) {
  if (!*s) return false;
  char* end;
  double v = strtod(s, &end);
  if (*end != '\0' || v != v) return false;
  out = v;
  return true;
}

static uint8_t xorSum(const char* s) {
  uint8_t c = 0;
  while (*s) c ^= (uint8_t)*s++;
  return c;
}

static bool validStatus(const char* s) {
  return !strcmp(s, "NORMAL") || !strcmp(s, "SOS") || !strcmp(s, "IMPACT");
}

static bool validTrigger(const char* s) {
  return !strcmp(s, "NONE") || !strcmp(s, "BUTTON") || !strcmp(s, "IMPACT") ||
         !strcmp(s, "MANUAL") || !strcmp(s, "JERK") || !strcmp(s, "HIGH_BPM") ||
         !strcmp(s, "LOW_BPM");
}

static bool validDevId(const char* s) {
  size_t n = strlen(s);
  if (n < 1 || n > 11) return false;
  for (size_t i = 0; i < n; i++) {
    char c = s[i];
    if (!((c >= '0' && c <= '9') || (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || c == '_' || c == '-')) return false;
  }
  return true;
}

static bool parseV1(char* buf, Telemetry& t) {
  char* f[16];
  int n = 0;
  f[n++] = buf;
  for (char* p = buf; *p; p++) {
    if (*p == ',') {
      if (n >= 16) return false;
      *p = '\0';
      f[n++] = p + 1;
    }
  }
  if (n != 13 || strcmp(f[0], "KAVACH") != 0) return false;

  unsigned long u;
  if (!parseUInt(f[1], 4294967295UL, u)) return false;
  t.seq = (uint32_t)u;
  if (!validStatus(f[2])) return false;
  strncpy(t.status, f[2], sizeof(t.status) - 1); t.status[sizeof(t.status) - 1] = '\0';
  if (!parseUInt(f[3], 1, u)) return false;   t.gpsFix = (uint8_t)u;
  if (!parseUInt(f[4], 255, u)) return false; t.satellites = (uint16_t)u;

  double d[8];
  for (int i = 0; i < 8; i++) if (!parseDouble(f[5 + i], d[i])) return false;
  t.lat = d[0]; t.lon = d[1];
  t.ax = d[2]; t.ay = d[3]; t.az = d[4];
  t.gx = d[5]; t.gy = d[6]; t.gz = d[7];

  strcpy(t.devId, "KAV01");
  strcpy(t.trigger, !strcmp(t.status, "SOS") ? "BUTTON" : (!strcmp(t.status, "IMPACT") ? "IMPACT" : "NONE"));
  t.bpm = 0; t.spo2 = 0; t.flags = 0; t.version = 1;
  return true;
}

static bool parseV2(char* buf, Telemetry& t) {
  char* star = strrchr(buf, '*');
  if (!star || strlen(star) != 3) return false;
  char* endp;
  unsigned long cs = strtoul(star + 1, &endp, 16);
  if (*endp != '\0') return false;
  *star = '\0';
  if (xorSum(buf) != (uint8_t)cs) return false;

  char* f[20];
  int n = 0;
  f[n++] = buf;
  for (char* p = buf; *p; p++) {
    if (*p == ',') {
      if (n >= 20) return false;
      *p = '\0';
      f[n++] = p + 1;
    }
  }
  if (n != 18 || strcmp(f[0], "KAVACH2") != 0) return false;

  unsigned long u;
  if (!validDevId(f[1])) return false;
  strcpy(t.devId, f[1]);
  if (!parseUInt(f[2], 4294967295UL, u)) return false; t.seq = (uint32_t)u;
  if (!validStatus(f[3])) return false;
  strncpy(t.status, f[3], sizeof(t.status) - 1); t.status[sizeof(t.status) - 1] = '\0';

  if (!validTrigger(f[4])) return false;
  strcpy(t.trigger, f[4]);

  if (!parseUInt(f[5], 255, u)) return false; t.bpm = (int16_t)u;
  if (!parseUInt(f[6], 100, u)) return false; t.spo2 = (int16_t)u;
  if (!parseUInt(f[7], 1, u))   return false; t.gpsFix = (uint8_t)u;
  if (!parseUInt(f[8], 255, u)) return false; t.satellites = (uint16_t)u;

  double d[8];
  for (int i = 0; i < 8; i++) if (!parseDouble(f[9 + i], d[i])) return false;
  t.lat = d[0]; t.lon = d[1];
  t.ax = d[2]; t.ay = d[3]; t.az = d[4];
  t.gx = d[5]; t.gy = d[6]; t.gz = d[7];

  if (!parseUInt(f[17], 65535, u)) return false; t.flags = (uint16_t)u;
  t.version = 2;
  return true;
}

static bool parsePacket(const char* line, Telemetry& t) {
  char buf[200];
  if (strlen(line) >= sizeof(buf)) return false;
  strcpy(buf, line);
  if (!strncmp(buf, "KAVACH2,", 8)) return parseV2(buf, t);
  if (!strncmp(buf, "KAVACH,", 7))  return parseV1(buf, t);
  return false;
}

// ---------------- 16x2 LCD RENDERING (Core 1 only) ----------------

const char* formatLcdType(const char* trig) {
  if (!strcmp(trig, "HIGH_BPM")) return "HIGH >140";
  if (!strcmp(trig, "LOW_BPM"))  return "LOW <40";
  if (!strcmp(trig, "JERK"))     return "JERK/IMPCT";
  if (!strcmp(trig, "BUTTON"))   return "SOS BUTTON";
  if (!strcmp(trig, "MANUAL"))   return "MANUAL SOS";
  if (!strcmp(trig, "IMPACT"))   return "IMPACT";
  return trig;
}

void lcdPrintRow(uint8_t row, const char* text) {
  char line[17];
  size_t len = strlen(text);
  for (size_t i = 0; i < 16; i++) {
    line[i] = (i < len) ? text[i] : ' ';
  }
  line[16] = '\0';
  lcd.setCursor(0, row);
  lcd.print(line);
}

void renderLCD() {
  if (!lcdOk) return;

  static bool wasEmergency = false;
  bool isEmergency = sosLatched || (millis() < impactBannerUntil);

  // Re-init on state change or while in emergency (recovers from power/I2C glitches)
  if (isEmergency != wasEmergency || isEmergency) {
    lcd.init();
    lcd.backlight();
    lcd.clear();
    wasEmergency = isEmergency;
  }

  char row0[24];
  char row1[24];

  if (isEmergency) {
    snprintf(row0, sizeof(row0), "%s", sosLatched ? "!! EMERGENCY !!" : "! IMPACT ALERT !");
    uint8_t page = lcdPage % 3;
    if (page == 0)      snprintf(row1, sizeof(row1), "TYPE: %s", formatLcdType(dispTrigger));
    else if (page == 1) snprintf(row1, sizeof(row1), "LAT: %.6f", dispLat);
    else                snprintf(row1, sizeof(row1), "LON: %.6f", dispLon);
    lcdPage++;
  } else if (!hasTelemetry) {
    snprintf(row0, sizeof(row0), "KAVACH GATEWAY");
    snprintf(row1, sizeof(row1), "%s", loraOk ? "WAITING LORA..." : "LORA RETRYING...");
  } else {
    snprintf(row0, sizeof(row0), "SAFE HR:%d O2:%d", (int)dispBpm, (int)dispSpo2);
    snprintf(row1, sizeof(row1), (lcdPage % 2 == 0) ? "LAT: %.6f" : "LON: %.6f",
             (lcdPage % 2 == 0) ? dispLat : dispLon);
    lcdPage++;
  }

  lcdPrintRow(0, row0);
  lcdPrintRow(1, row1);
}

void updateEmergencyState(const Telemetry& t, bool isSosEvent) {
  strncpy(dispDevId, t.devId, sizeof(dispDevId) - 1);
  dispDevId[sizeof(dispDevId) - 1] = '\0';

  if (isSosEvent || !sosLatched) {
    strncpy(dispTrigger, t.trigger, sizeof(dispTrigger) - 1);
    dispTrigger[sizeof(dispTrigger) - 1] = '\0';
  }

  dispBpm = t.bpm;
  dispSpo2 = t.spo2;
  hasTelemetry = true;

  bool validCoords = (t.gpsFix == 1) && !(t.lat == 0.0 && t.lon == 0.0);
  dispGpsFix = validCoords;
  if (validCoords) {
    dispLat = t.lat;
    dispLon = t.lon;
  } else {
    dispLat = DEFAULT_LAT;
    dispLon = DEFAULT_LON;
  }

  if (isSosEvent) {
    lcdPage = 0; // Show "!! EMERGENCY !!" + "TYPE: ..." immediately
  }
  lastDisplayRefresh = millis();
  renderLCD();
}

// ---------------- QUEUE + HTTP POST ----------------

QueueHandle_t txQueue;

static void triggerAppAcknowledged() {
  if (sosLatched) {
    sosLatched = false;
    alarmUntil = 0;
    impactBannerUntil = 0;
    strcpy(dispTrigger, "NONE");
    pendingLoRaAck = true;
    Serial.println("[ack] SOS ACKNOWLEDGED IN APP -> QUEUING LORA ACK");
  }
}

static bool postTelemetry(const Telemetry& t, uint32_t ageMs) {
  char body[560];

  snprintf(body, sizeof(body),
    "{\"devId\":\"%s\",\"ver\":%u,\"seq\":%lu,\"status\":\"%s\",\"trigger\":\"%s\","
    "\"bpm\":%d,\"spo2\":%d,\"flags\":%u,"
    "\"gpsFix\":%u,\"satellites\":%u,"
    "\"lat\":%.6f,\"lon\":%.6f,"
    "\"ax\":%.2f,\"ay\":%.2f,\"az\":%.2f,"
    "\"gx\":%.2f,\"gy\":%.2f,\"gz\":%.2f,"
    "\"rssi\":%d,\"snr\":%.1f,\"ageMs\":%lu}",
    t.devId, (unsigned)t.version, (unsigned long)t.seq, t.status, t.trigger,
    (int)t.bpm, (int)t.spo2, (unsigned)t.flags,
    (unsigned)t.gpsFix, (unsigned)t.satellites,
    t.lat, t.lon,
    t.ax, t.ay, t.az,
    t.gx, t.gy, t.gz,
    t.rssi, t.snr, (unsigned long)ageMs);

  String url = String("http://") + SERVER_HOST + ":" + String(SERVER_PORT) + "/api/telemetry";

  HTTPClient http;
  http.setConnectTimeout(HTTP_TIMEOUT_MS);
  http.setTimeout(HTTP_TIMEOUT_MS);
  if (!http.begin(url)) return false;

  http.addHeader("Content-Type", "application/json");
  if (strlen(DEVICE_KEY) > 0) http.addHeader("x-device-key", DEVICE_KEY);

  int code = http.POST((uint8_t*)body, strlen(body));
  String resp = (code == 200) ? http.getString() : "";
  http.end();

  Serial.print("[net] POST seq ");
  Serial.print(t.seq);
  Serial.print(" -> ");
  Serial.println(code);

  if (code == 200 && (resp.indexOf("\"acknowledged\":true") != -1 || resp.indexOf("\"ack\":true") != -1)) {
    triggerAppAcknowledged();
  }

  return code == 200;
}

// Polls backend both for Web-triggered SOS and App Acknowledgment
static void pollBackendSosStatus() {
  String url = String("http://") + SERVER_HOST + ":" + String(SERVER_PORT) +
               "/api/sos/status?devId=" + String(latchedDevId);

  HTTPClient http;
  http.setConnectTimeout(HTTP_TIMEOUT_MS);
  http.setTimeout(HTTP_TIMEOUT_MS);
  if (!http.begin(url)) return;
  if (strlen(DEVICE_KEY) > 0) http.addHeader("x-device-key", DEVICE_KEY);

  int code = http.GET();
  String resp = (code == 200) ? http.getString() : "";
  http.end();

  if (code != 200) return;

  if (sosLatched && (resp.indexOf("\"acknowledged\":true") != -1 || resp.indexOf("\"ack\":true") != -1)) {
    triggerAppAcknowledged();
  } else if (!sosLatched && resp.indexOf("\"sosActive\":true") != -1) {
    // Web dashboard triggered SOS -> latch LCD, buzzer & LED on receiver
    int trigIdx = resp.indexOf("\"trigger\":\"");
    if (trigIdx != -1) {
      int start = trigIdx + 11;
      int end = resp.indexOf('"', start);
      if (end > start) {
        String tr = resp.substring(start, end);
        strncpy(webSosTrigger, tr.c_str(), sizeof(webSosTrigger) - 1);
        webSosTrigger[sizeof(webSosTrigger) - 1] = '\0';
      }
    } else {
      strcpy(webSosTrigger, "MANUAL");
    }
    pendingWebSos = true;
  }
}

// ---------------- WIFI / HTTP TASK (core 0) ----------------

static void netTask(void* arg) {
  WiFi.persistent(false);
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  Serial.println("[net] Connecting to Wi-Fi...");

  unsigned long lastAttempt = millis();
  unsigned long lastStatusPoll = 0;
  bool wasConnected = false;
  Telemetry t;

  for (;;) {
    bool connected = (WiFi.status() == WL_CONNECTED);

    if (connected && !wasConnected) {
      Serial.print("[net] Wi-Fi connected, IP: ");
      Serial.println(WiFi.localIP());
    } else if (!connected && wasConnected) {
      Serial.println("[net] Wi-Fi lost");
    }
    wasConnected = connected;

    if (!connected) {
      if (millis() - lastAttempt > WIFI_RETRY_MS) {
        Serial.println("[net] Reconnecting...");
        WiFi.disconnect();
        WiFi.begin(WIFI_SSID, WIFI_PASS);
        lastAttempt = millis();
      }
      vTaskDelay(pdMS_TO_TICKS(500));
      continue;
    }

    if (xQueueReceive(txQueue, &t, pdMS_TO_TICKS(200)) == pdTRUE) {
      bool urgent = (strcmp(t.status, "NORMAL") != 0);

      if (!urgent) {
        uint32_t age = millis() - t.rxMs;
        if (age <= MAX_NORMAL_AGE_MS) postTelemetry(t, age);
      } else {
        for (int tries = 0; tries < URGENT_MAX_TRIES; tries++) {
          if (WiFi.status() == WL_CONNECTED && postTelemetry(t, millis() - t.rxMs)) break;
          vTaskDelay(pdMS_TO_TICKS(URGENT_RETRY_GAP_MS));
        }
      }
    }

    if (millis() - lastStatusPoll >= STATUS_POLL_MS) {
      lastStatusPoll = millis();
      pollBackendSosStatus();
    }
  }
}

// ---------------- LORA INIT & ACK TX ----------------

bool loraInit() {
  LoRa.setPins(LORA_SS, LORA_RST, LORA_DIO0);
  if (!LoRa.begin(433E6)) return false;
  LoRa.setSpreadingFactor(7);
  LoRa.setSignalBandwidth(125E3);
  LoRa.setCodingRate4(5);
  LoRa.enableCrc();
  return true;
}

void transmitLoRaAck() {
  if (!loraOk) return;
  char ackPkt[32];
  snprintf(ackPkt, sizeof(ackPkt), "KAVACH2_ACK,%s", latchedDevId);

  for (int i = 0; i < 3; i++) {
    LoRa.beginPacket();
    LoRa.print(ackPkt);
    LoRa.endPacket();
    delay(60);
  }
  Serial.print("[lora] TX ACK -> ");
  Serial.println(ackPkt);
}

// ---------------- PACKET HANDLING ----------------

void handlePacket(const String& packet, int rssi, float snr) {
  Telemetry t;
  memset(&t, 0, sizeof(t));

  if (!parsePacket(packet.c_str(), t)) {
    Serial.print("INVALID KAVACH PACKET: ");
    Serial.println(packet);
    return;
  }

  static char lastDev[12] = "";
  static uint32_t lastSeq = 0;
  static bool haveLast = false;
  static char lastStatus[8] = "NORMAL";

  if (haveLast && !strcmp(lastDev, t.devId) && lastSeq == t.seq) {
    Serial.println("DUPLICATE PACKET - IGNORED");
    return;
  }
  strcpy(lastDev, t.devId); lastSeq = t.seq; haveLast = true;

  bool isSOS = !strcmp(t.status, "SOS");
  bool isImpact = !strcmp(t.status, "IMPACT");
  bool wasNormal = !strcmp(lastStatus, "NORMAL");
  bool newEvent = (isSOS || isImpact) && (wasNormal || (isSOS && strcmp(lastStatus, "SOS") != 0));

  if (isSOS) {
    strncpy(latchedDevId, t.devId, sizeof(latchedDevId) - 1);
    latchedDevId[sizeof(latchedDevId) - 1] = '\0';

    bool freshLatch = !sosLatched || newEvent;
    if (freshLatch) {
      Serial.print("!!! LATCHED EMERGENCY (");
      Serial.print(t.trigger);
      Serial.println(") !!!");
      sosLatched = true;
    }
    updateEmergencyState(t, freshLatch);
  } else if (isImpact && newEvent) {
    Serial.println("!!! IMPACT DETECTED !!!");
    alarmUntil = millis() + 3000;
    impactBannerUntil = millis() + 3000;
    updateEmergencyState(t, true);
  } else if (!isSOS && !isImpact) {
    Serial.println("NORMAL STATUS");
    if (sosLatched) {
      sosLatched = false;
      alarmUntil = 0;
      impactBannerUntil = 0;
      Serial.println("SOS CLEARED BY PENDANT");
    }
    updateEmergencyState(t, false);
  }

  strncpy(lastStatus, t.status, sizeof(lastStatus) - 1);
  lastStatus[sizeof(lastStatus) - 1] = '\0';

  t.rssi = rssi;
  t.snr = snr;
  t.rxMs = millis();

  if (xQueueSend(txQueue, &t, 0) != pdTRUE) {
    Telemetry dropped;
    xQueueReceive(txQueue, &dropped, 0);
    xQueueSend(txQueue, &t, 0);
  }
}

// ---------------- SERIAL TEST INJECTION ----------------

static void makeTestPacket(const char* status, const char* trig, int bpm, char* out, size_t n) {
  static uint32_t s = 1;
  char body[170];
  snprintf(body, sizeof(body),
    "KAVACH2,KAV01,%lu,%s,%s,%d,98,1,7,30.765278,76.785556,0.01,0.02,1.00,0.10,0.20,0.30,23",
    (unsigned long)(s++), status, trig, bpm);
  snprintf(out, n, "%s*%02X", body, xorSum(body));
}

static void handleSerialLine(String line) {
  line.trim();
  if (!line.length()) return;

  if (line.equalsIgnoreCase("TEST ACK")) {
    triggerAppAcknowledged();
    renderLCD();
    return;
  }

  char pkt[200];
  if (line.equalsIgnoreCase("TEST SOS"))          makeTestPacket("SOS", "BUTTON", 82, pkt, sizeof(pkt));
  else if (line.equalsIgnoreCase("TEST JERK"))    makeTestPacket("SOS", "JERK", 85, pkt, sizeof(pkt));
  else if (line.equalsIgnoreCase("TEST HIGH_BPM") || line.equalsIgnoreCase("TEST BPM"))
                                                  makeTestPacket("SOS", "HIGH_BPM", 152, pkt, sizeof(pkt));
  else if (line.equalsIgnoreCase("TEST LOW_BPM")) makeTestPacket("SOS", "LOW_BPM", 35, pkt, sizeof(pkt));
  else if (line.equalsIgnoreCase("TEST IMPACT"))  makeTestPacket("IMPACT", "IMPACT", 82, pkt, sizeof(pkt));
  else if (line.equalsIgnoreCase("TEST NORMAL"))  makeTestPacket("NORMAL", "NONE", 78, pkt, sizeof(pkt));
  else if (line.startsWith("KAVACH")) { strncpy(pkt, line.c_str(), sizeof(pkt) - 1); pkt[sizeof(pkt) - 1] = '\0'; }
  else {
    Serial.println("Commands: TEST SOS | TEST JERK | TEST HIGH_BPM | TEST LOW_BPM | TEST NORMAL | TEST ACK");
    return;
  }

  Serial.print("[test] injecting: ");
  Serial.println(pkt);
  handlePacket(String(pkt), -50, 9.0f);
}

static String serialLine;
static void pollSerial() {
  while (Serial.available()) {
    char c = Serial.read();
    if (c == '\n' || c == '\r') {
      if (serialLine.length()) handleSerialLine(serialLine);
      serialLine = "";
    } else if (serialLine.length() < 190) {
      serialLine += c;
    }
  }
}

// ---------------- SETUP ----------------

void setup() {
  Serial.begin(115200);
  delay(1000);

  pinMode(BUZZER_PIN, OUTPUT);
  pinMode(LED_PIN, OUTPUT);
  digitalWrite(BUZZER_PIN, LOW);
  digitalWrite(LED_PIN, LED_OFF);

  Wire.begin(LCD_SDA, LCD_SCL);
  Wire.beginTransmission(0x27);
  if (Wire.endTransmission() == 0) {
    lcd.init();
    lcd.backlight();
    lcdOk = true;
    Serial.println("16x2 LCD INITIALIZED at 0x27");
  } else {
    Serial.println("16x2 LCD NOT FOUND at 0x27");
  }

  renderLCD();

  SPI.begin(18, 19, 23, LORA_SS);
  loraOk = loraInit();
  Serial.println(loraOk ? "KAVACH RECEIVER ONLINE" : "LORA INIT FAILED - retrying every 5 s");
  Serial.println("WAITING FOR TRANSMITTER...");

  txQueue = xQueueCreate(TX_QUEUE_LEN, sizeof(Telemetry));
  if (txQueue == NULL) {
    Serial.println("QUEUE CREATION FAILED!");
    while (true) delay(1000);
  }

  xTaskCreatePinnedToCore(netTask, "net", 10240, NULL, 1, NULL, 0);
}

// ---------------- MAIN LOOP (Core 1) ----------------

void loop() {
  if (!loraOk && millis() - lastLoraRetry > LORA_RETRY_MS) {
    lastLoraRetry = millis();
    loraOk = loraInit();
    if (loraOk) Serial.println("LORA RECOVERED");
  }

  if (pendingWebSos) {
    pendingWebSos = false;
    if (!sosLatched) {
      sosLatched = true;
      strncpy(dispTrigger, webSosTrigger, sizeof(dispTrigger) - 1);
      dispTrigger[sizeof(dispTrigger) - 1] = '\0';
      lcdPage = 0;
      lastDisplayRefresh = millis();
      Serial.println("!!! WEB SOS LATCHED ON RECEIVER LCD !!!");
      renderLCD();
    }
  }

  if (pendingLoRaAck) {
    pendingLoRaAck = false;
    transmitLoRaAck();
    renderLCD();
  }

  if (loraOk) {
    int packetSize = LoRa.parsePacket();
    if (packetSize) {
      String packet = "";
      while (LoRa.available()) packet += (char)LoRa.read();

      int rssi = LoRa.packetRssi();
      float snr = LoRa.packetSnr();

      Serial.println("-------------------------");
      Serial.print("RECEIVED: ");  Serial.println(packet);
      Serial.print("RSSI: ");      Serial.print(rssi); Serial.println(" dBm");
      Serial.print("SNR: ");       Serial.print(snr);  Serial.println(" dB");

      if (packet.startsWith("KAVACH")) handlePacket(packet, rssi, snr);
    }
  }

  pollSerial();

  bool alarmActive = sosLatched || (millis() < alarmUntil);
  digitalWrite(BUZZER_PIN, alarmActive ? HIGH : LOW);
  digitalWrite(LED_PIN, alarmActive ? LED_ON : LED_OFF);

  if (millis() - lastDisplayRefresh >= 2000) {
    lastDisplayRefresh = millis();
    renderLCD();
  }
}