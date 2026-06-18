import http from 'http';
import app from './app.js';
import { UdpMulticastReceiver } from './services/UdpMulticastReceiver.js';
import { WebSocketBroadcastService } from './services/WebSocketServer.js';
import { TargetTracker } from './services/TargetTracker.js';
import { TargetSimulator } from './services/TargetSimulator.js';
import { fastSphericalToCartesian } from './utils/coordinateConverter.js';
import { DEFAULT_RADAR_SITES, SYSTEM_CONFIG } from './config/radarSites.js';
import { RadarPacket, TargetSpherical, RadarSite, Alert, CONSTANTS } from '../shared/types.js';

const PORT = process.env.PORT || SYSTEM_CONFIG.httpPort;

const server = http.createServer(app);

const radarSites: RadarSite[] = JSON.parse(JSON.stringify(DEFAULT_RADAR_SITES));

const wsService = new WebSocketBroadcastService(SYSTEM_CONFIG.wsPort);
const targetTracker = new TargetTracker(SYSTEM_CONFIG.maxTargets, SYSTEM_CONFIG.trajectoryMaxPoints);
const udpReceiver = new UdpMulticastReceiver(SYSTEM_CONFIG.udpMulticastAddr, SYSTEM_CONFIG.udpPort);
const targetSimulator = new TargetSimulator(radarSites[0], SYSTEM_CONFIG.simulatorConfig);

const alerts: Alert[] = [];

wsService.start();
wsService.updateRadarSites(radarSites);

function processSphericalTargets(targets: TargetSpherical[], radarId: string, timestamp: number, sequence: number): void {
  const radar = radarSites.find(r => r.id === radarId) || radarSites[0];
  
  for (const sphericalTarget of targets) {
    const cartesianTarget = fastSphericalToCartesian(sphericalTarget, radar, timestamp);
    
    const filteredTarget = targetTracker.update(cartesianTarget);
    
    wsService.queueTargetUpdate(filteredTarget);
    
    checkForAlerts(filteredTarget);
  }
}

function checkForAlerts(target: any): void {
  if (target.iff === 'hostile' && target.range < 50000) {
    const existingAlert = alerts.find(
      a => a.targetId === target.id && !a.acknowledged && Date.now() - a.timestamp < 10000
    );
    
    if (!existingAlert) {
      const alert: Alert = {
        id: `ALERT-${Date.now()}-${target.id}`,
        type: 'incursion',
        severity: 'critical',
        targetId: target.id,
        title: '敌对目标侵入',
        message: `敌对目标侵入警戒区域！距离: ${(target.range / 1000).toFixed(1)}km`,
        timestamp: Date.now(),
        acknowledged: false,
      };
      alerts.push(alert);
      wsService.queueAlert(alert);
    }
  }
}

if (SYSTEM_CONFIG.enableUDPReceiver) {
  udpReceiver.on('packet', (packet: RadarPacket) => {
    processSphericalTargets(packet.targets, packet.radarId, packet.timestamp, packet.sequence);
  });
  
  udpReceiver.start().catch(err => {
    console.error('[Main] Failed to start UDP receiver:', err);
  });
}

if (SYSTEM_CONFIG.useSimulator) {
  targetSimulator.on('targets', (targets: TargetSpherical[], sequence: number) => {
    processSphericalTargets(targets, radarSites[0].id, Date.now(), sequence);
  });
  
  targetSimulator.start();
}

let scanTimer: NodeJS.Timeout;
function updateRadarScan(): void {
  for (const radar of radarSites) {
    radar.currentAzimuth = (radar.currentAzimuth + radar.scanSpeed * 0.05) % 360;
  }
  targetSimulator.updateRadarAzimuth(radarSites[0].currentAzimuth);
  wsService.updateRadarSites(radarSites);
}
scanTimer = setInterval(updateRadarScan, 50);

setInterval(() => {
  const now = Date.now();
  const coastedTargets = targetTracker.performCoasting(now);
  for (const coasted of coastedTargets) {
    wsService.queueTargetUpdate(coasted);
  }
}, 200);

setInterval(() => {
  targetTracker.cleanupStaleTargets();
}, 5000);

app.get('/api/targets', (req, res) => {
  res.json({
    success: true,
    data: targetTracker.getAllTargets(),
    timestamp: Date.now(),
  });
});

app.get('/api/targets/:id/history', (req, res) => {
  const trajectory = targetTracker.getTrajectory(req.params.id);
  res.json({
    success: true,
    data: trajectory,
    timestamp: Date.now(),
  });
});

app.get('/api/radars', (req, res) => {
  res.json({
    success: true,
    data: radarSites,
    timestamp: Date.now(),
  });
});

app.get('/api/alerts', (req, res) => {
  res.json({
    success: true,
    data: alerts.slice(-50),
    timestamp: Date.now(),
  });
});

app.get('/api/stats', (req, res) => {
  res.json({
    success: true,
    data: {
      udp: udpReceiver.getStats(),
      ws: wsService.getStats(),
      tracker: targetTracker.getStats(),
      simulator: {
        active: targetSimulator.isActive(),
        targetCount: targetSimulator.getTargetCount(),
      },
      radarSites: radarSites.length,
    },
    timestamp: Date.now(),
  });
});

const runningServer = server.listen(PORT, () => {
  console.log(`\n========== 相控阵雷达态势感知系统 ==========`);
  console.log(`HTTP Server: http://localhost:${PORT}`);
  console.log(`WebSocket: ws://localhost:${SYSTEM_CONFIG.wsPort}/ws`);
  console.log(`UDP Multicast: ${SYSTEM_CONFIG.udpMulticastAddr}:${SYSTEM_CONFIG.udpPort}`);
  console.log(`模拟模式: ${SYSTEM_CONFIG.useSimulator ? '开启' : '关闭'}`);
  console.log(`UDP接收: ${SYSTEM_CONFIG.enableUDPReceiver ? '开启' : '关闭'}`);
  console.log(`========================================\n`);
});

process.on('SIGTERM', () => {
  console.log('\n[SIGTERM] Shutting down gracefully...');
  clearInterval(scanTimer);
  targetSimulator.stop();
  udpReceiver.stop();
  wsService.stop();
  runningServer.close(() => {
    console.log('Server closed');
    process.exit(0);
  });
});

process.on('SIGINT', () => {
  console.log('\n[SIGINT] Shutting down gracefully...');
  clearInterval(scanTimer);
  targetSimulator.stop();
  udpReceiver.stop();
  wsService.stop();
  runningServer.close(() => {
    console.log('Server closed');
    process.exit(0);
  });
});

export default app;
