# 🛡️ KAVACH
### Kids' Autonomous Vigilance and Communication Hub

**Safety • Security • Connectivity**

*Technology that protects. Connectivity that cares.*

KAVACH is an intelligent child-safety wearable designed to provide real-time monitoring, emergency alerts, and reliable communication. Developed with the needs of rural and semi-urban communities in mind, the project aims to address the challenges of affordability, limited cellular connectivity, and delayed emergency response.

By integrating embedded systems, LoRa-based wireless communication, GPS tracking, sensor-based monitoring, and a web-based parental dashboard, KAVACH proposes an accessible approach to child safety.

---

## 📌 Table of Contents

- [Overview](#-overview)
- [Problem Statement](#-problem-statement)
- [Key Features](#-key-features)
- [System Architecture](#-system-architecture)
- [Hardware Implementation](#-hardware-implementation)
- [Hardware Components](#-hardware-components)
- [Software Architecture](#-software-architecture)
- [How It Works](#-how-it-works)
- [Web Dashboard](#-web-dashboard)
- [Getting Started](#-getting-started)
- [Market Research](#-market-research)
- [Challenges and Limitations](#-challenges-and-limitations)
- [Future Scope](#-future-scope)
- [Team](#-team)

---

## 🌍 Overview

Child safety remains a significant concern, particularly in rural and semi-urban regions where access to reliable communication infrastructure and affordable tracking solutions can be limited.

Conventional GPS trackers often depend on GSM connectivity, making them less dependable in areas with poor cellular coverage.

KAVACH explores an alternative approach by using LoRa communication between a child's wearable device and a dedicated receiver gateway.

The system is designed around three primary objectives:

- **Accessibility:** Develop a cost-conscious child-safety solution.
- **Reliability:** Reduce dependence on continuous cellular connectivity.
- **Awareness:** Provide parents with timely location information and emergency alerts.

---

## 🚨 Problem Statement

How might we design an affordable and reliable child-safety wearable for school-going children that remains functional in areas with poor GSM coverage?

### Key Problems Identified

| Problem | Description |
|---|---|
| Child gets lost | Parents lack reliable location awareness. |
| Route deviation | Limited visibility during school commutes. |
| Emergency situations | No immediate mechanism for children to request help. |
| Poor connectivity | GSM-dependent devices may fail in low-network areas. |
| Physical distress | Injuries and abnormal physical activity may go unnoticed. |

KAVACH aims to bridge these gaps through an integrated wearable and receiver-based communication system.

---

## ⚡ Key Features

- **GPS Tracking:** Obtains geographical location information.
- **LoRa Communication:** Enables long-range wireless communication without requiring a SIM card in the wearable.
- **SOS Emergency Button:** Allows children to manually trigger an emergency alert.
- **Fall Detection:** Uses motion sensors to identify potential falls or unusual movement.
- **Heart Rate Monitoring:** Uses optical sensing to monitor heart-rate information.
- **Emergency Notifications:** Communicates emergency information to the receiver and parental interface.
- **Audible and Visual Alerts:** Uses a buzzer and LED to indicate emergency conditions.
- **Parental Dashboard:** Provides a centralized interface for monitoring and location information.

---

## 🏗️ System Architecture

KAVACH follows a wearable-to-gateway communication architecture.

### 1. Child Wearable (Transmitter)

The wearable collects information through multiple sensors and processes it using an ESP32 microcontroller.

- GPS module
- Motion sensor
- Heart-rate sensor
- SOS button
- LoRa transmitter

### 2. Receiver Gateway

A second ESP32-based unit receives information through LoRa.

It performs the following operations:

- Receives wireless packets.
- Validates incoming data.
- Identifies emergency conditions.
- Activates local alerts.
- Forwards information to the backend using Wi-Fi and HTTP.

### 3. Backend Server

The Node.js backend receives information from the gateway through REST APIs and handles communication with the frontend.

### 4. Parent Dashboard

The React-based interface provides a centralized view of location information and emergency-related data.

### Architecture Diagram

```text
       CHILD WEARABLE
              |
     +------------------+
     |      ESP32       |
     +------------------+
              |
       +--------------+
       | GPS / MPU    |
       | MAX30102     |
       | SOS Button   |
       +--------------+
              |
        LoRa (SX1278)
              |
              v
       RECEIVER GATEWAY
              |
     +------------------+
     |      ESP32       |
     +------------------+
              |
       +--------------+
       | LED / Buzzer |
       | LCD Display  |
       +--------------+
              |
         Wi-Fi / HTTP
              |
              v
        NODE.JS SERVER
              |
          REST API
              |
              v
       REACT DASHBOARD
              |
       PARENT INTERFACE
```

---

## 🔧 Hardware Implementation

The physical prototype of KAVACH was developed using an ESP32-based architecture, with separate transmitter and receiver units communicating through LoRa.

The implementation focused on sensor integration, wireless data transmission, emergency detection, and hardware-to-software communication.

### 1. Wearable Transmitter Unit

<details>
<summary><strong>Hardware components and functionality</strong></summary>

| Component | Implementation |
|---|---|
| ESP32 DevKit V1 | Main processing and control unit |
| SX1278 LoRa (Ra-02) | Transmits sensor and emergency data wirelessly |
| NEO-6M GPS | Acquires geographical coordinates |
| MPU6050 / MPU6500 | Detects motion and potential fall events |
| MAX30102 | Acquires optical heart-rate readings |
| Push Button | Manual SOS activation |

</details>

The ESP32 collects sensor readings, processes emergency conditions, and prepares data packets for wireless transmission.

The SX1278 LoRa module transmits these packets to the receiver unit.

### 2. Receiver Gateway Unit

<details>
<summary><strong>Hardware components and functionality</strong></summary>

| Component | Implementation |
|---|---|
| ESP32 DevKit V1 | Receives and processes incoming data |
| SX1278 LoRa (Ra-02) | Receives wireless packets |
| 16×2 I2C LCD | Displays emergency status and relevant information |
| Buzzer | Provides audible emergency alerts |
| LED | Provides visual emergency indication |
| Wi-Fi | Connects the gateway to the backend server |

</details>

The receiver acts as the communication bridge between the wearable and the software interface.

On receiving an emergency packet, the ESP32 processes the information, activates the buzzer and LED, and forwards the data to the Node.js backend using an HTTP request.

### 3. Hardware Communication

The communication workflow is:

1. Sensors collect information from the wearable.
2. The transmitter ESP32 processes the sensor readings.
3. Data packets are transmitted through the SX1278 LoRa module.
4. The receiver ESP32 receives and validates the packets.
5. Emergency conditions trigger the local buzzer, LED, and LCD.
6. The gateway forwards relevant information to the backend through Wi-Fi.

### 4. Firmware and Embedded Programming

The embedded implementation uses C/C++ with the Arduino framework.

The firmware handles:

- Sensor interfacing and data acquisition.
- GPS data processing.
- LoRa packet transmission and reception.
- SOS and motion-based emergency detection.
- Receiver-side alert management.
- Wi-Fi connectivity and HTTP communication.
- Concurrent processing of communication and alert-related tasks.


## 🔌 Hardware Components

### Physical Prototype

| Component | Function |
|---|---|
| ESP32 DevKit V1 | Microcontroller |
| SX1278 LoRa Module | Long-range wireless communication |
| NEO-6M GPS | Location tracking |
| MPU6050 / MPU6500 | Motion and fall detection |
| MAX30102 | Optical heart-rate sensing |
| Push Button | SOS activation |
| Buzzer | Audible alert |
| LED | Visual alert |
| 16×2 I2C LCD | Emergency status display |

### Proposed Next-Generation Hardware

The following components represent a potential optimized hardware architecture for a more compact, power-efficient production version.

| Component | Function |
|---|---|
| MSPM0L1116 | Low-power microcontroller |
| LSM6DSOQTR | 6-axis accelerometer and gyroscope |
| SX1262 | LoRa communication |
| ATGM336H-7N-22 | GPS/GNSS module |
| FSR402 | Tamper detection |
| TI AFE4404 | Optical biosensing front-end |
| TL3305 Series | SOS tactile switch |
| SIMCom A7670C | Cellular communication backup |

**Estimated proposed component cost: ₹1,638.24**

---

## 💻 Software Architecture

KAVACH uses a separate frontend and backend architecture.

### Frontend

Built using React 19 and Vite, the frontend provides the parental interface for viewing location information and emergency-related updates.

Technologies:
- React 19
- Vite
- JavaScript
- HTML and CSS

### Backend

The backend is developed using Node.js and Express.js.

Its primary responsibilities include:
- Receiving hardware data.
- Processing incoming HTTP requests.
- Managing emergency-related information.
- Providing REST API endpoints to the frontend.
- Handling communication between hardware and the dashboard.

Technologies:
- Node.js
- Express.js
- REST APIs

### Communication Protocols

| Protocol | Purpose |
|---|---|
| LoRa | Wearable-to-receiver communication |
| Wi-Fi | Gateway-to-server connectivity |
| HTTP | Data transmission to the backend |
| REST API | Frontend-backend communication |

---

## 🔄 How It Works

The complete workflow can be understood in the following steps:

**Step 1 — Data Acquisition**

The wearable collects GPS coordinates, motion readings, and heart-rate information through its integrated sensors.

**Step 2 — Processing**

The ESP32 processes the sensor readings and checks for emergency conditions, including SOS activation and potential falls.

**Step 3 — Wireless Transmission**

The transmitter sends the relevant information to the receiver through LoRa communication.

**Step 4 — Emergency Detection**

The receiver validates incoming packets and activates its alert mechanisms when an emergency is detected.

**Step 5 — Backend Communication**

The receiver forwards the relevant data to the Node.js backend using Wi-Fi and HTTP.

**Step 6 — Parental Monitoring**

The React frontend communicates with the backend to present the available information through the parental dashboard.

---

## 🖥️ Web Dashboard

KAVACH includes a React-based web application designed to provide parents and guardians with a centralized monitoring interface.

The frontend communicates with the Node.js backend through REST APIs.

### Dashboard Capabilities

- Child location visualization.
- Emergency information.
- Safety monitoring interface.
- Centralized access to available device information.

### Interface and Hardware

[Kavach Dashboard](./Pictures/dashboard.jpeg)

[Child side](./pictures/transmitter.jpeg)

[Parent side](./pictures/receiver.jpeg)

[Low level Prototype](./pictures/device.jpeg)



The application can be executed locally using the instructions below. No public deployment URL is currently claimed.

---

## 🚀 Getting Started

### Prerequisites

- Node.js
- npm
- Git
- Visual Studio Code (recommended)

### 1. Clone the Repository

```bash
git clone https://github.com/Bhavishayarora/KAVACH/
cd KAVACH
```

### 2. Install Dependencies

```bash
npm install
```

### 3. Start the Application

Run both frontend and backend concurrently:

```bash
npm run dev
```

Alternatively, run them independently.

**Frontend:**

```bash
npm run dev:client
```

Available at:

`http://localhost:5173`

**Backend:**

```bash
npm run dev:server
```

Available at:

`http://localhost:3000`

### 4. Production Build

```bash
npm run build
npm start
```

The Express server serves the production frontend build from the `/dist` directory.

### Hardware Setup

For hardware testing, the transmitter and receiver units must be powered and configured with compatible LoRa communication settings.

The receiver also requires Wi-Fi credentials and backend server configuration.

Configure the required credentials in the firmware's `secrets.h` file before uploading the receiver firmware.

---

## 📊 Market Research

A Google Forms survey was conducted with 40+ parent and guardian responses to understand expectations and purchasing preferences.

| Parameter | Finding |
|---|---|
| Preferred device type | ID Card Pendant – 40% |
| Second preference | Wristband – 32.5% |
| Tracking preference | 40% preferred all-day tracking |
| Most requested feature | Live GPS Tracking – 62.5% |
| Preferred price range | ₹1,500–₹3,000 |
| Major concerns | Privacy and affordability |

**Key Insight:** Parents prioritize real-time visibility, emergency notifications, and affordability when considering child-safety solutions.

---

## ⚠️ Challenges and Limitations

| Challenge | Description |
|---|---|
| Connectivity | LoRa communication requires a suitable receiver gateway within communication range. |
| Power Consumption | Continuous GPS and wireless communication increase battery requirements. |
| Affordability | Component costs need further optimization for large-scale deployment. |
| Privacy | Children's location and personal information require secure handling. |
| Scalability | Large-scale deployment requires gateway infrastructure and institutional cooperation. |
| Sensor Reliability | Motion and heart-rate readings require further validation under real-world conditions. |

---

## 🔮 Future Scope

KAVACH provides a foundation for further development in embedded child-safety technology.

Potential improvements include:

- Migration to a low-power microcontroller architecture.
- Improved battery management and power optimization.
- Dedicated LoRa gateway deployment.
- GSM/LTE fallback communication.
- Advanced geo-fencing and route-deviation detection.
- Improved fall-detection algorithms.
- Tamper detection and device-removal alerts.
- More accurate health-monitoring capabilities.
- Secure cloud-based data storage and notifications.
- Compact PCB design and wearable enclosure development.
- Pilot deployment through schools and community institutions.

### Deployment Strategy

The proposed deployment model uses shared LoRa gateway infrastructure across multiple children, reducing the effective infrastructure cost per user.

A CSR and Public-Private Partnership (PPP) model is also being explored to make the technology accessible to low-income families.

---

## 👥 Team

| Team Member | Contribution |
|---|---|
| Agrima Adarsh | Prototype Implementation and Software Interface |
| Gona Meghna | Power Analysis |
| Siya Talwar | Market Analysis and Launch Strategy |
| Taufika | Success Criteria and Simulation |
| Priya | Ideation and Simulation |

---

## 🌱 Our Vision

KAVACH aims to make child-safety technology accessible beyond urban boundaries.

By combining affordable embedded systems, long-range wireless communication, and intelligent monitoring, we envision a future where a child's safety is not limited by geographical location or economic background.

**KAVACH — A small wearable. A bigger promise. A safer tomorrow.**

---

*Built with purpose. Engineered for protection.*
