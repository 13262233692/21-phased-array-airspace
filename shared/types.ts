export const CONSTANTS = {
  EARTH_RADIUS: 6378137.0,
  EARTH_FLATTENING: 1 / 298.257223563,
  LIGHT_SPEED: 299792458,
  MAX_TARGETS: 200,
  TRAJECTORY_MAX_POINTS: 500,
  UDP_MULTICAST_ADDR: '239.255.0.1',
  UDP_PORT: 41234,
  WS_PORT: 8080,
  COORDINATE_PRECISION: 6,
  SCALE_FACTOR: 0.001,
  RADAR_MAX_RANGE: 100000,
  RADAR_AZIMUTH_SPAN: 360,
  RADAR_ELEVATION_SPAN: 90,
  RADAR_SCAN_SPEED: 30,
  TERRAIN_GRID_SIZE: 512,
  TERRAIN_REAL_SIZE: 160000,
  TERRAIN_MAX_HEIGHT: 2500,
} as const;

export type TargetType = 'fighter' | 'bomber' | 'missile' | 'helicopter' | 'civil' | 'unknown';
export type IFFCode = 'friendly' | 'hostile' | 'neutral' | 'unknown';
export type RadarStatus = 'online' | 'offline' | 'error';
export type TrackState = 'init' | 'tracking' | 'coasting' | 'lost';
export type AlertType = 'incursion' | 'proximity' | 'lost' | 'new' | 'speed' | 'altitude' | 'heading' | 'ifff_change' | 'system';
export type AlertSeverity = 'critical' | 'warning' | 'info';
export type WSMessageType =
  | 'target_update'
  | 'radar_status'
  | 'alert'
  | 'batch_update'
  | 'config'
  | 'scan_update'
  | 'terrain_update'
  | 'shadowzone_update';

export interface TargetSpherical {
  id: string;
  range: number;
  azimuth: number;
  elevation: number;
  speed: number;
  heading: number;
  type: TargetType;
  iff: IFFCode;
}

export interface RadarPacket {
  radarId: string;
  timestamp: number;
  sequence: number;
  targets: TargetSpherical[];
}

export interface TargetCartesian {
  id: string;
  radarId: string;
  timestamp: number;
  x: number;
  y: number;
  z: number;
  lat?: number;
  lon?: number;
  alt: number;
  speed: number;
  heading: number;
  type: TargetType;
  iff: IFFCode;
  confidence: number;
  trackState?: TrackState;
}

export interface RadarSite {
  id: string;
  name: string;
  lat: number;
  lon: number;
  alt: number;
  maxRange: number;
  azimuthSpan: number;
  elevationSpan: number;
  scanSpeed: number;
  status: RadarStatus;
  currentAzimuth: number;
}

export interface TrajectoryPoint {
  id: string;
  targetId: string;
  x: number;
  y: number;
  z: number;
  speed: number;
  heading: number;
  timestamp: number;
}

export interface Alert {
  id: string;
  type: AlertType;
  severity: AlertSeverity;
  targetId?: string;
  title: string;
  message: string;
  timestamp: number;
  acknowledged: boolean;
}

export interface WSMessage<T> {
  type: WSMessageType;
  data: T;
  timestamp: number;
}

export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
  timestamp: number;
}

export const IFF_COLORS: Record<IFFCode, string> = {
  friendly: '#2196F3',
  hostile: '#F44336',
  neutral: '#FFC107',
  unknown: '#9E9E9E',
};

export const TARGET_TYPE_LABELS: Record<TargetType, string> = {
  fighter: '战斗机',
  bomber: '轰炸机',
  missile: '导弹',
  helicopter: '直升机',
  civil: '民航机',
  unknown: '未知',
};

export interface TerrainGrid {
  gridSize: number;
  realSize: number;
  maxHeight: number;
  heightScale: number;
  centerE: number;
  centerN: number;
  heights: Float32Array;
  displacementPngBase64?: string;
}

export interface ShadowZoneInterval {
  azimuthStart: number;
  azimuthEnd: number;
  minElevation: number;
  occluderHeight: number;
  occluderDistance: number;
}

export interface ShadowZoneMap {
  radarId: string;
  timestamp: number;
  azimuthResolution: number;
  rangeResolution: number;
  maxRange: number;
  intervals: ShadowZoneInterval[];
  blindElevationProfile: Float32Array;
}

export interface TerrainSamplePoint {
  easting: number;
  northing: number;
  elevation: number;
}

export interface LOSResult {
  visible: boolean;
  blockAzimuth: number;
  blockDistance: number;
  blockHeight: number;
  clearanceAngle: number;
  samplePoints: TerrainSamplePoint[];
}
