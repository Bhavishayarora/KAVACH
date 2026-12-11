import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  Filler,
} from 'chart.js';
import { Line } from 'react-chartjs-2';
import {
  Activity,
  MapPin,
  Compass,
  Waves,
  ShieldCheck,
  AlertOctagon,
  ArrowLeft,
  Sparkles,
  Heart,
  Droplets,
} from 'lucide-react';
import { getTelemetry } from '../services/api';

ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  Filler
);

export default function HealthMonitor() {
  const navigate = useNavigate();
  const [data, setData] = useState({
    LAT: 30.765278,
    LON: 76.785556,
    X: 120,
    Y: -45,
    Z: 980,
    bpm: null,
    spo2: null,
    status: 'NORMAL',
    trigger: 'NONE',
    sosLatch: null,
    sensors: null,
    vitals: null,
  });

  const [motion, setMotion] = useState(988);
  const [status, setStatus] = useState('SAFE 🟢');
  const [isAlert, setIsAlert] = useState(false);

  const [chartHistory, setChartHistory] = useState({
    labels: Array.from({ length: 10 }, (_, i) => `${10 - i}s ago`),
    values: Array(10).fill(988),
  });

  const updateTelemetry = async () => {
    try {
      const telemetry = await getTelemetry();
      if (!telemetry) return;

      setData((prev) => ({ ...prev, ...telemetry }));

      const x = Number(telemetry.X) || 0;
      const y = Number(telemetry.Y) || 0;
      const z = Number(telemetry.Z) || 0;
      const currentMotion = Math.round(Math.sqrt(x * x + y * y + z * z));
      setMotion(currentMotion);

      const hasLatchedSos = Boolean(telemetry.sosLatch) || telemetry.status === 'SOS';
      const activeTrigger = telemetry.sosLatch?.trigger || telemetry.trigger || 'BUTTON';
      const bpmNum = telemetry.bpm != null ? Number(telemetry.bpm) : null;
      const abnormalBpm = bpmNum != null && (bpmNum > 140 || bpmNum < 40);
      const jerkDetected = activeTrigger === 'JERK' || currentMotion >= 2500;

      if (hasLatchedSos) {
        setStatus(`SOS: ${activeTrigger} 🚨`);
        setIsAlert(true);
      } else if (abnormalBpm) {
        setStatus(bpmNum > 140 ? 'HIGH BPM (>140) 🚨' : 'LOW BPM (<40) 🚨');
        setIsAlert(true);
      } else if (jerkDetected) {
        setStatus('JERK DETECTED 🚨');
        setIsAlert(true);
      } else {
        setStatus('SAFE 🟢');
        setIsAlert(false);
      }

      const now = new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });

      setChartHistory((prev) => {
        const nextLabels = [...prev.labels.slice(1), now];
        const nextValues = [...prev.values.slice(1), currentMotion];
        return { labels: nextLabels, values: nextValues };
      });
    } catch (err) {
      setStatus('DEVICE OFFLINE 🔴');
    }
  };

  useEffect(() => {
    updateTelemetry();
    const interval = setInterval(updateTelemetry, 1500);
    return () => clearInterval(interval);
  }, []);

  const simulateFallImpact = () => {
    const highMotion = 2650; // 2.65g (> 2.5g MPU6050 jerk threshold)
    setMotion(highMotion);
    setStatus('JERK DETECTED 🚨');
    setIsAlert(true);
    setChartHistory((prev) => ({
      labels: [...prev.labels.slice(1), new Date().toLocaleTimeString()],
      values: [...prev.values.slice(1), highMotion],
    }));

    setTimeout(() => {
      setIsAlert(false);
      setStatus('SAFE 🟢');
    }, 4000);
  };

  const bpmValue = data.bpm != null ? Number(data.bpm) : null;
  const spo2Value = data.spo2 != null ? Number(data.spo2) : null;
  const isAbnormalBpm = bpmValue != null && (bpmValue > 140 || bpmValue < 40);
  const fingerDetected = data.sensors?.max30102?.finger;

  const chartData = {
    labels: chartHistory.labels,
    datasets: [
      {
        label: 'Motion Magnitude (mg)',
        data: chartHistory.values,
        borderColor: isAlert ? '#ef4444' : '#00eaff',
        backgroundColor: isAlert ? 'rgba(239, 68, 68, 0.2)' : 'rgba(0, 234, 255, 0.15)',
        borderWidth: 3,
        pointBackgroundColor: isAlert ? '#ef4444' : '#00eaff',
        pointBorderColor: '#ffffff',
        pointRadius: 4,
        fill: true,
        tension: 0.4,
      },
    ],
  };

  const chartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: {
        display: false,
      },
      tooltip: {
        backgroundColor: 'rgba(15, 23, 42, 0.9)',
        titleColor: '#00eaff',
        bodyColor: '#ffffff',
        borderColor: 'rgba(0, 234, 255, 0.3)',
        borderWidth: 1,
      },
    },
    scales: {
      x: {
        grid: { color: 'rgba(255, 255, 255, 0.08)' },
        ticks: { color: 'rgba(255, 255, 255, 0.6)', font: { size: 11 } },
      },
      y: {
        grid: { color: 'rgba(255, 255, 255, 0.08)' },
        ticks: { color: 'rgba(255, 255, 255, 0.6)', font: { size: 11 } },
      },
    },
  };

  return (
    <div
      className="min-h-screen w-full pt-28 md:pt-32 pb-12 px-4 md:px-8"
      style={{
        backgroundImage: "linear-gradient(rgba(10, 15, 30, 0.75), rgba(10, 15, 30, 0.85)), url('/HEALTH1.png')",
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        backgroundAttachment: 'fixed',
      }}
    >
      <div className="max-w-6xl mx-auto space-y-8">
        {/* Header Title */}
        <div className="text-center space-y-2">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-red-500/20 border border-red-500/40 text-red-400 text-xs font-semibold">
            <Activity className="w-3.5 h-3.5 animate-pulse" />
            <span>AI VIGILANCE TELEMETRY</span>
          </div>
          <h1 className="text-3xl md:text-5xl font-black text-white tracking-wide drop-shadow-[0_0_25px_#00eaff]">
            CHILD HEALTH AI
          </h1>
          <p className="text-sm text-gray-300 max-w-xl mx-auto">
            Live MAX30102 pulse oximetry, MPU6050 jerk detection, and latched SOS monitoring.
          </p>
        </div>

        {/* MAX30102 Vitals Row (Heart Rate & SpO2) */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Heart Rate Card */}
          <div
            className={`glass-panel p-6 flex items-center justify-between transition-all duration-300 ${
              isAbnormalBpm
                ? 'border-red-500/80 shadow-[0_0_40px_rgba(239,68,68,0.7)]'
                : 'hover:shadow-[0_0_35px_rgba(244,63,94,0.45)]'
            }`}
          >
            <div>
              <span className="text-xs uppercase tracking-widest text-gray-300 font-semibold block">
                Heart Rate (MAX30102)
              </span>
              <div className="mt-2 flex items-baseline gap-2">
                <span
                  className={`text-4xl font-black font-mono ${
                    isAbnormalBpm ? 'text-red-400 animate-pulse' : 'text-rose-400'
                  }`}
                >
                  {bpmValue != null ? bpmValue : '--'}
                </span>
                <span className="text-sm font-bold text-gray-300">BPM</span>
              </div>
              <span
                className={`text-xs mt-1.5 block font-semibold ${
                  isAbnormalBpm ? 'text-red-300' : 'text-gray-400'
                }`}
              >
                {isAbnormalBpm
                  ? bpmValue > 140
                    ? 'SOS Triggered: Heart rate exceeded 140 BPM!'
                    : 'SOS Triggered: Heart rate dropped below 40 BPM!'
                  : fingerDetected === false
                  ? 'Place finger on sensor (Safe Range: 40 – 140 BPM)'
                  : 'Safe Range: 40 – 140 BPM (SOS outside range)'}
              </span>
            </div>

            <div
              className={`w-14 h-14 rounded-2xl flex items-center justify-center border ${
                isAbnormalBpm
                  ? 'bg-red-500/30 border-red-400 text-red-400 animate-bounce'
                  : 'bg-rose-500/20 border-rose-400/40 text-rose-400 animate-pulse'
              }`}
            >
              <Heart className="w-7 h-7 fill-current" />
            </div>
          </div>

          {/* SpO2 Card */}
          <div className="glass-panel p-6 flex items-center justify-between hover:shadow-[0_0_35px_#00eaff] transition-all duration-300">
            <div>
              <span className="text-xs uppercase tracking-widest text-gray-300 font-semibold block">
                Blood Oxygen SpO2 (MAX30102)
              </span>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-4xl font-black font-mono text-cyan-300">
                  {spo2Value != null ? spo2Value : '--'}
                </span>
                <span className="text-sm font-bold text-gray-300">%</span>
              </div>
              <span className="text-xs text-gray-400 mt-1.5 block">
                {data.vitals?.spo2Source === 'LIVE'
                  ? 'Live optical SpO2 reading'
                  : 'Optimal saturation: 95% – 100%'}
              </span>
            </div>

            <div className="w-14 h-14 rounded-2xl bg-cyan-500/20 border border-cyan-400/40 flex items-center justify-center text-cyan-300">
              <Droplets className="w-7 h-7" />
            </div>
          </div>
        </div>

        {/* 4 Cards Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {/* Card 1: GPS */}
          <div className="glass-panel p-6 flex flex-col items-center justify-center text-center hover:-translate-y-2 transition-transform duration-300 hover:shadow-[0_0_35px_#00eaff]">
            <MapPin className="w-10 h-10 text-[#00eaff] mb-3" />
            <h3 className="text-xs uppercase tracking-widest text-gray-300 font-semibold">GPS Coordinates</h3>
            <div className="mt-3 text-lg font-bold text-white font-mono space-y-0.5">
              <div>LAT: <span className="text-cyan-300">{data.LAT ?? '--'}</span></div>
              <div>LON: <span className="text-cyan-300">{data.LON ?? '--'}</span></div>
            </div>
          </div>

          {/* Card 2: Accelerometer */}
          <div className="glass-panel p-6 flex flex-col items-center justify-center text-center hover:-translate-y-2 transition-transform duration-300 hover:shadow-[0_0_35px_#00eaff]">
            <Compass className="w-10 h-10 text-[#00eaff] mb-3" />
            <h3 className="text-xs uppercase tracking-widest text-gray-300 font-semibold">Accelerometer (MPU6050)</h3>
            <div className="mt-3 text-base font-bold text-white font-mono flex items-center justify-center gap-3">
              <div>X: <span className="text-cyan-300">{data.X ?? '--'}</span></div>
              <div>Y: <span className="text-cyan-300">{data.Y ?? '--'}</span></div>
              <div>Z: <span className="text-cyan-300">{data.Z ?? '--'}</span></div>
            </div>
          </div>

          {/* Card 3: Movement */}
          <div className="glass-panel p-6 flex flex-col items-center justify-center text-center hover:-translate-y-2 transition-transform duration-300 hover:shadow-[0_0_35px_#00eaff]">
            <Waves className="w-10 h-10 text-[#00eaff] mb-3" />
            <h3 className="text-xs uppercase tracking-widest text-gray-300 font-semibold">Movement Index</h3>
            <div className="mt-3 text-3xl font-extrabold text-white font-mono drop-shadow-[0_0_15px_#00eaff]">
              {motion} <span className="text-xs font-normal text-cyan-300">mg</span>
            </div>
          </div>

          {/* Card 4: Health / SOS Status */}
          <div
            className={`glass-panel p-6 flex flex-col items-center justify-center text-center hover:-translate-y-2 transition-transform duration-300 ${
              isAlert ? 'border-red-500/70 shadow-[0_0_40px_rgba(239,68,68,0.7)]' : 'hover:shadow-[0_0_35px_#10b981]'
            }`}
          >
            {isAlert ? (
              <AlertOctagon className="w-10 h-10 text-red-500 mb-3 animate-bounce" />
            ) : (
              <ShieldCheck className="w-10 h-10 text-emerald-400 mb-3" />
            )}
            <h3 className="text-xs uppercase tracking-widest text-gray-300 font-semibold">Status</h3>
            <div
              className={`mt-3 text-xl font-black font-mono ${
                isAlert ? 'text-red-400 animate-pulse' : 'text-emerald-400'
              }`}
            >
              {status}
            </div>
          </div>
        </div>

        {/* Real-Time Graph Section */}
        <div className="glass-panel p-6 md:p-8 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold text-white flex items-center gap-2">
                <Activity className="w-5 h-5 text-[#00eaff]" />
                Live Motion Dynamics
              </h2>
              <p className="text-xs text-gray-300">
                Continuous 1.5-second sampling of MPU6050 magnitude vector (SOS threshold: 2500 mg / 2.5g).
              </p>
            </div>

            <button
              onClick={simulateFallImpact}
              className="px-3.5 py-1.5 rounded-full bg-red-600/30 hover:bg-red-600/60 border border-red-500/60 text-xs font-semibold text-red-200 transition flex items-center gap-1.5 self-start sm:self-auto cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-red-400" />
              Simulate Jerk / Impact
            </button>
          </div>

          <div className="h-[280px] w-full">
            <Line data={chartData} options={chartOptions} />
          </div>
        </div>

        {/* Navigation & Controls */}
        <div className="flex justify-center">
          <button onClick={() => navigate('/dashboard')} className="btn-secondary-glass">
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Dashboard</span>
          </button>
        </div>
      </div>
    </div>
  );
}