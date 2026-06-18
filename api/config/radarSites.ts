import { RadarSite, CONSTANTS } from '../../shared/types.js';

export const DEFAULT_RADAR_SITES: RadarSite[] = [
  {
    id: 'RADAR-001',
    name: '相控阵雷达站 A',
    lat: 39.9042,
    lon: 116.4074,
    alt: 500,
    maxRange: CONSTANTS.RADAR_MAX_RANGE,
    azimuthSpan: CONSTANTS.RADAR_AZIMUTH_SPAN,
    elevationSpan: CONSTANTS.RADAR_ELEVATION_SPAN,
    scanSpeed: CONSTANTS.RADAR_SCAN_SPEED,
    status: 'online',
    currentAzimuth: 0,
  },
];

export const SYSTEM_CONFIG = {
  useSimulator: true,
  enableUDPReceiver: false,
  udpMulticastAddr: CONSTANTS.UDP_MULTICAST_ADDR,
  udpPort: CONSTANTS.UDP_PORT,
  wsPort: CONSTANTS.WS_PORT,
  httpPort: 3001,
  targetTimeoutMs: 30000,
  trajectoryMaxPoints: CONSTANTS.TRAJECTORY_MAX_POINTS,
  maxTargets: CONSTANTS.MAX_TARGETS,
  simulatorConfig: {
    targetCount: 15,
    updateIntervalMs: 100,
  },
  coordinatePrecision: CONSTANTS.COORDINATE_PRECISION,
  scaleFactor: CONSTANTS.SCALE_FACTOR,
} as const;
