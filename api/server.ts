import http from 'http';
import app from './app.js';
import { UdpMulticastReceiver } from './services/UdpMulticastReceiver.js';
import { WebSocketBroadcastService } from './services/WebSocketServer.js';
import { TargetTracker } from './services/TargetTracker.js';
import { TargetSimulator } from './services/TargetSimulator.js';
import { TerrainAnalyzer } from './services/TerrainAnalyzer.js';
import { TerrainGenerator, TerrainPreset } from './services/TerrainGenerator.js';
import { fastSphericalToCartesian } from './utils/coordinateConverter.js';
import { DEFAULT_RADAR_SITES, SYSTEM_CONFIG } from './config/radarSites.js';
import {
  RadarPacket,
  TargetSpherical,
  RadarSite,
  Alert,
  CONSTANTS,
  ApiResponse,
  ShadowZoneMap,
  TerrainGrid,
  LOSResult,
} from '../shared/types.js';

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

const terrainAnalyzer = new TerrainAnalyzer();
let terrainGenerator = new TerrainGenerator();

let currentTerrain: TerrainGrid | null = null;
let currentShadowZones: Map<string, ShadowZoneMap> = new Map();

async function initializeTerrain(preset: TerrainPreset = 'alpine') {
  const startTime = Date.now();
  const terrain = terrainGenerator.generate(preset, radarSites[0]);
  terrainAnalyzer.setTerrainGrid(terrain);

  try {
    await terrainAnalyzer.generateDisplacementPng();
  } catch (e) {
    console.warn('[Terrain] 位移贴图生成失败，前端将使用程序化噪声');
  }

  currentTerrain = terrainAnalyzer.getTerrain();

  for (const radar of radarSites) {
    const shadow = terrainAnalyzer.computeShadowZoneMap(radar);
    currentShadowZones.set(radar.id, shadow);
  }

  const stats = terrainGenerator.getStats(terrain);
  const shadowIntervals = Array.from(currentShadowZones.values()).reduce(
    (n, m) => n + m.intervals.length,
    0
  );
  console.log(
    `[Terrain] 地形生成完成 (${Date.now() - startTime}ms): ` +
    `${preset} | H:${stats.minHeight}~${stats.maxHeight}m | 盲区:${shadowIntervals}个`
  );
}

initializeTerrain('alpine');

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
  const terrainStats = terrainAnalyzer.getStats();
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
      terrain: terrainStats,
      shadowZones: Array.from(currentShadowZones.values()).map((sz) => ({
        radarId: sz.radarId,
        intervalCount: sz.intervals.length,
      })),
    },
    timestamp: Date.now(),
  });
});

app.get('/api/terrain', (req, res) => {
  const response: ApiResponse<
    Omit<TerrainGrid, 'heights'> & {
      heightsB64: string;
      shadowZones: ShadowZoneMap[];
    }
  > = {
    success: !!currentTerrain,
    timestamp: Date.now(),
    error: currentTerrain ? undefined : '地形尚未生成',
  };

  if (currentTerrain) {
    const u8buf = Buffer.from(currentTerrain.heights.buffer);
    response.data = {
      gridSize: currentTerrain.gridSize,
      realSize: currentTerrain.realSize,
      maxHeight: currentTerrain.maxHeight,
      heightScale: currentTerrain.heightScale,
      centerE: currentTerrain.centerE,
      centerN: currentTerrain.centerN,
      heightsB64: u8buf.toString('base64'),
      displacementPngBase64: currentTerrain.displacementPngBase64,
      shadowZones: Array.from(currentShadowZones.values()),
    };
  }

  res.json(response);
});

app.post('/api/terrain/regenerate', (req, res) => {
  const { preset, seed } = req.body as { preset?: TerrainPreset; seed?: number } || {};

  try {
    if (typeof seed === 'number') {
      terrainGenerator = new TerrainGenerator(seed);
    }
    const actualPreset: TerrainPreset = preset || 'alpine';
    const terrain = terrainGenerator.generate(actualPreset, radarSites[0]);
    terrainAnalyzer.setTerrainGrid(terrain);
    terrainAnalyzer.generateDisplacementPng().catch(() => {});

    currentTerrain = terrainAnalyzer.getTerrain();

    for (const radar of radarSites) {
      const shadow = terrainAnalyzer.computeShadowZoneMap(radar);
      currentShadowZones.set(radar.id, shadow);
    }

    const shadowZones = Array.from(currentShadowZones.values());
    wsService.broadcast({
      type: 'terrain_update',
      data: { regenerated: true, preset: actualPreset, shadowZones },
      timestamp: Date.now(),
    });
    wsService.broadcast({
      type: 'shadowzone_update',
      data: shadowZones,
      timestamp: Date.now(),
    });

    res.json({
      success: true,
      data: { preset: actualPreset, stats: terrainGenerator.getStats(terrain) },
      timestamp: Date.now(),
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: (err as Error).message,
      timestamp: Date.now(),
    });
  }
});

app.get('/api/terrain/shadow/:radarId', (req, res) => {
  const radarId = req.params.radarId;
  const shadow = currentShadowZones.get(radarId);

  if (!shadow) {
    return res.status(404).json({
      success: false,
      error: `找不到雷达站点 ${radarId} 的盲区数据`,
      timestamp: Date.now(),
    });
  }

  res.json({
    success: true,
    data: shadow,
    timestamp: Date.now(),
  });
});

app.get('/api/terrain/shadow/all', (req, res) => {
  res.json({
    success: true,
    data: Array.from(currentShadowZones.values()),
    timestamp: Date.now(),
  });
});

app.get('/api/terrain/los', (req, res) => {
  const {
    targetX,
    targetZ,
    targetAlt,
    radarId,
  } = req.query as unknown as {
    targetX: string;
    targetZ: string;
    targetAlt: string;
    radarId?: string;
  };

  if (!currentTerrain || !terrainAnalyzer.getTerrain()) {
    return res.json({
      success: true,
      data: { visible: true } as LOSResult,
      timestamp: Date.now(),
    });
  }

  const radar = radarSites.find((r) => r.id === (radarId || radarSites[0].id)) || radarSites[0];
  const tX = Number(targetX);
  const tZ = Number(targetZ);
  const tAlt = Number(targetAlt);

  if ([tX, tZ, tAlt].some(isNaN)) {
    return res.status(400).json({
      success: false,
      error: '坐标参数无效',
      timestamp: Date.now(),
    });
  }

  const terrain = currentTerrain;
  const radarE = terrain.centerE;
  const radarN = terrain.centerN;
  const targetE = terrain.centerE + tX;
  const targetN = terrain.centerN + tZ;

  const los = terrainAnalyzer.computeLOS(radarE, radarN, radar.alt, targetE, targetN, tAlt);

  res.json({
    success: true,
    data: los,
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
