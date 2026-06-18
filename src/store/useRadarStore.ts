import { create } from 'zustand';
import { useEffect, useRef } from 'react';
import {
  TargetCartesian,
  RadarSite,
  Alert,
  TrajectoryPoint,
  IFF_COLORS,
  CONSTANTS,
  IFFCode,
  ShadowZoneMap,
} from '../../shared/types.js';

export interface TerrainData {
  loaded: boolean;
  gridSize: number;
  realSize: number;
  maxHeight: number;
  heightScale: number;
  displacementPngBase64?: string;
  heightsB64?: string;
}

export interface RadarStore {
  targets: Map<string, TargetCartesian>;
  trajectories: Map<string, TrajectoryPoint[]>;
  radarSites: RadarSite[];
  alerts: Alert[];
  selectedTargetId: string | null;
  isConnected: boolean;
  fps: number;
  terrain: TerrainData;
  shadowZones: ShadowZoneMap[];
  stats: {
    fps: number;
    targetCount: number;
    messagesReceived: number;
    packetsReceived: number;
    processingRate: number;
    trajectoryPoints: number;
    packetLoss: number;
    uptime: number;
    maxTargets: number;
    targetByIFF: Record<IFFCode, number>;
  };
  scaleFactor: number;
  
  addTarget: (target: TargetCartesian) => void;
  addTargets: (targets: TargetCartesian[]) => void;
  setRadarSites: (sites: RadarSite[]) => void;
  addAlert: (alert: Alert) => void;
  dismissAlert: (alertId: string) => void;
  selectTarget: (id: string | null) => void;
  setConnected: (connected: boolean) => void;
  updateFps: (fps: number) => void;
  setTerrain: (terrain: Partial<TerrainData>) => void;
  setShadowZones: (zones: ShadowZoneMap[]) => void;
  clearAll: () => void;
}

export function useUptimeTracker() {
  const startTimeRef = useRef(Date.now());
  
  useEffect(() => {
    const interval = setInterval(() => {
      const uptime = Math.floor((Date.now() - startTimeRef.current) / 1000);
      useRadarStore.setState((state) => ({
        stats: { ...state.stats, uptime },
      }));
    }, 1000);
    
    return () => clearInterval(interval);
  }, []);
}

export interface RadarStore {
  targets: Map<string, TargetCartesian>;
  trajectories: Map<string, TrajectoryPoint[]>;
  radarSites: RadarSite[];
  alerts: Alert[];
  selectedTargetId: string | null;
  isConnected: boolean;
  fps: number;
  stats: {
    fps: number;
    targetCount: number;
    messagesReceived: number;
    packetsReceived: number;
    processingRate: number;
    trajectoryPoints: number;
    packetLoss: number;
    uptime: number;
    maxTargets: number;
    targetByIFF: Record<IFFCode, number>;
  };
  scaleFactor: number;
  
  addTarget: (target: TargetCartesian) => void;
  addTargets: (targets: TargetCartesian[]) => void;
  setRadarSites: (sites: RadarSite[]) => void;
  addAlert: (alert: Alert) => void;
  dismissAlert: (alertId: string) => void;
  selectTarget: (id: string | null) => void;
  setConnected: (connected: boolean) => void;
  updateFps: (fps: number) => void;
  clearAll: () => void;
}

export const useRadarStore = create<RadarStore>((set, get) => ({
  targets: new Map(),
  trajectories: new Map(),
  radarSites: [],
  alerts: [],
  selectedTargetId: null,
  isConnected: false,
  fps: 0,
  terrain: {
    loaded: false,
    gridSize: 512,
    realSize: 160000,
    maxHeight: 2500,
    heightScale: 1,
  },
  shadowZones: [],
  stats: {
    fps: 0,
    targetCount: 0,
    messagesReceived: 0,
    packetsReceived: 0,
    processingRate: 0,
    trajectoryPoints: 0,
    packetLoss: 0,
    uptime: 0,
    maxTargets: CONSTANTS.MAX_TARGETS,
    targetByIFF: {
      friendly: 0,
      hostile: 0,
      neutral: 0,
      unknown: 0,
    },
  },
  scaleFactor: CONSTANTS.SCALE_FACTOR,

  addTarget: (target) => {
    const { targets, trajectories, stats } = get();
    const newTargets = new Map(targets);
    const newTrajectories = new Map(trajectories);
    
    newTargets.set(target.id, target);
    
    const existingTrajectory = newTrajectories.get(target.id) || [];
    const newPoint: TrajectoryPoint = {
      id: `${target.id}-${target.timestamp}`,
      targetId: target.id,
      x: target.x,
      y: target.y,
      z: target.z,
      speed: target.speed,
      heading: target.heading,
      timestamp: target.timestamp,
    };
    
    const updatedTrajectory = [...existingTrajectory, newPoint].slice(-CONSTANTS.TRAJECTORY_MAX_POINTS);
    newTrajectories.set(target.id, updatedTrajectory);
    
    const targetByIFF: Record<IFFCode, number> = {
      friendly: 0, hostile: 0, neutral: 0, unknown: 0,
    };
    newTargets.forEach((t) => { targetByIFF[t.iff]++; });
    
    let totalTrajectoryPoints = 0;
    newTrajectories.forEach((t) => { totalTrajectoryPoints += t.length; });
    
    set({
      targets: newTargets,
      trajectories: newTrajectories,
      stats: {
        ...stats,
        targetCount: newTargets.size,
        messagesReceived: stats.messagesReceived + 1,
        packetsReceived: stats.packetsReceived + 1,
        processingRate: stats.processingRate * 0.9 + 10,
        trajectoryPoints: totalTrajectoryPoints,
        targetByIFF,
      },
    });
  },

  addTargets: (newTargetsList) => {
    const { targets, trajectories, stats } = get();
    const newTargets = new Map(targets);
    const newTrajectories = new Map(trajectories);
    let newCount = 0;
    
    for (const target of newTargetsList) {
      newTargets.set(target.id, target);
      newCount++;
      
      const existingTrajectory = newTrajectories.get(target.id) || [];
      const newPoint: TrajectoryPoint = {
        id: `${target.id}-${target.timestamp}`,
        targetId: target.id,
        x: target.x,
        y: target.y,
        z: target.z,
        speed: target.speed,
        heading: target.heading,
        timestamp: target.timestamp,
      };
      
      const updatedTrajectory = [...existingTrajectory, newPoint].slice(-CONSTANTS.TRAJECTORY_MAX_POINTS);
      newTrajectories.set(target.id, updatedTrajectory);
    }
    
    const targetByIFF: Record<IFFCode, number> = {
      friendly: 0, hostile: 0, neutral: 0, unknown: 0,
    };
    newTargets.forEach((t) => { targetByIFF[t.iff]++; });
    
    let totalTrajectoryPoints = 0;
    newTrajectories.forEach((t) => { totalTrajectoryPoints += t.length; });
    
    set({
      targets: newTargets,
      trajectories: newTrajectories,
      stats: {
        ...stats,
        targetCount: newTargets.size,
        messagesReceived: stats.messagesReceived + newCount,
        packetsReceived: stats.packetsReceived + 1,
        processingRate: stats.processingRate * 0.9 + newCount * 10,
        trajectoryPoints: totalTrajectoryPoints,
        targetByIFF,
      },
    });
  },

  setRadarSites: (sites) => {
    set({ radarSites: sites });
  },

  addAlert: (alert) => {
    const { alerts } = get();
    set({ alerts: [...alerts, alert].slice(-100) });
  },

  dismissAlert: (alertId) => {
    const { alerts } = get();
    set({ alerts: alerts.filter(a => a.id !== alertId) });
  },

  selectTarget: (id) => {
    set({ selectedTargetId: id });
  },

  setConnected: (connected) => {
    set({ isConnected: connected });
  },

  updateFps: (fps) => {
    const { stats } = get();
    set({ fps, stats: { ...stats, fps } });
  },

  setTerrain: (terrain) => {
    const { terrain: current } = get();
    set({ terrain: { ...current, ...terrain, loaded: true } });
  },

  setShadowZones: (zones) => {
    set({ shadowZones: zones });
  },

  clearAll: () => {
    set({
      targets: new Map(),
      trajectories: new Map(),
      alerts: [],
      selectedTargetId: null,
    });
  },
}));

export const getTargetColor = (iff: TargetCartesian['iff']): string => {
  return IFF_COLORS[iff] || IFF_COLORS.unknown;
};
