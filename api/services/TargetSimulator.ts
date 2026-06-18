import { EventEmitter } from 'events';
import { CONSTANTS, TargetSpherical, TargetType, IFFCode, RadarSite } from '../../shared/types.js';
import { degToRad } from '../utils/coordinateConverter.js';

export interface SimulatedTarget {
  id: string;
  currentAzimuth: number;
  currentElevation: number;
  currentRange: number;
  speed: number;
  heading: number;
  type: TargetType;
  iff: IFFCode;
  angularVelocity: number;
  radialVelocity: number;
  elevationChange: number;
}

export interface SimulatorConfig {
  targetCount: number;
  updateIntervalMs: number;
  maxRange: number;
  minRange: number;
}

export class TargetSimulator extends EventEmitter {
  private targets: Map<string, SimulatedTarget> = new Map();
  private updateTimer: NodeJS.Timeout | null = null;
  private isRunning: boolean = false;
  private sequence: number = 0;
  private config: SimulatorConfig;
  private radar: RadarSite;

  private readonly targetTypes: TargetType[] = ['fighter', 'bomber', 'missile', 'helicopter', 'civil', 'unknown'];
  private readonly iffCodes: IFFCode[] = ['friendly', 'hostile', 'neutral', 'unknown'];

  constructor(radar: RadarSite, config?: Partial<SimulatorConfig>) {
    super();
    this.radar = radar;
    this.config = {
      targetCount: 12,
      updateIntervalMs: 200,
      maxRange: radar.maxRange * 0.9,
      minRange: 5000,
      ...config,
    };
  }

  start(): void {
    if (this.isRunning) return;
    
    this.initializeTargets();
    this.isRunning = true;
    
    this.updateTimer = setInterval(() => {
      this.updateTargets();
      this.emitTargets();
    }, this.config.updateIntervalMs);
    
    console.log(`[TargetSimulator] Started with ${this.config.targetCount} simulated targets`);
    this.emit('started');
  }

  private initializeTargets(): void {
    for (let i = 0; i < this.config.targetCount; i++) {
      const target = this.createRandomTarget(i);
      this.targets.set(target.id, target);
    }
  }

  private createRandomTarget(index: number): SimulatedTarget {
    const type = this.targetTypes[Math.floor(Math.random() * this.targetTypes.length)];
    const iff = this.getIFFForType(type);
    
    const baseAzimuth = (index * 360 / this.config.targetCount + Math.random() * 30) % 360;
    const baseRange = this.config.minRange + Math.random() * (this.config.maxRange - this.config.minRange);
    const baseElevation = -5 + Math.random() * 50;
    
    return {
      id: `SIM-${Date.now()}-${index.toString().padStart(4, '0')}`,
      currentAzimuth: baseAzimuth,
      currentElevation: baseElevation,
      currentRange: baseRange,
      speed: this.getSpeedForType(type),
      heading: (baseAzimuth + 90 + (Math.random() - 0.5) * 60) % 360,
      type,
      iff,
      angularVelocity: (Math.random() - 0.5) * 0.5,
      radialVelocity: (Math.random() - 0.5) * 50,
      elevationChange: (Math.random() - 0.5) * 0.2,
    };
  }

  private getIFFForType(type: TargetType): IFFCode {
    if (type === 'civil') return 'neutral';
    if (type === 'unknown') return 'unknown';
    
    const rand = Math.random();
    if (rand < 0.5) return 'friendly';
    if (rand < 0.75) return 'hostile';
    return 'neutral';
  }

  private getSpeedForType(type: TargetType): number {
    switch (type) {
      case 'fighter': return 300 + Math.random() * 200;
      case 'bomber': return 200 + Math.random() * 100;
      case 'missile': return 500 + Math.random() * 300;
      case 'helicopter': return 50 + Math.random() * 80;
      case 'civil': return 200 + Math.random() * 100;
      default: return 150 + Math.random() * 150;
    }
  }

  private updateTargets(): void {
    const dt = this.config.updateIntervalMs / 1000;
    
    for (const target of this.targets.values()) {
      target.currentAzimuth = (target.currentAzimuth + target.angularVelocity * dt + 360) % 360;
      
      target.currentElevation += target.elevationChange * dt;
      target.currentElevation = Math.max(-10, Math.min(80, target.currentElevation));
      
      target.currentRange += target.radialVelocity * dt;
      
      if (target.currentRange > this.config.maxRange) {
        target.currentRange = this.config.maxRange;
        target.radialVelocity = -Math.abs(target.radialVelocity);
      } else if (target.currentRange < this.config.minRange) {
        target.currentRange = this.config.minRange;
        target.radialVelocity = Math.abs(target.radialVelocity);
      }
      
      if (Math.random() < 0.01) {
        target.angularVelocity += (Math.random() - 0.5) * 0.2;
        target.angularVelocity = Math.max(-1, Math.min(1, target.angularVelocity));
      }
      
      if (Math.random() < 0.005) {
        target.radialVelocity += (Math.random() - 0.5) * 20;
      }
    }
  }

  private emitTargets(): void {
    const sphericalTargets: TargetSpherical[] = [];
    
    for (const target of this.targets.values()) {
      const radarAzimuth = (this.radar.currentAzimuth + 360) % 360;
      const targetAzimuth = (target.currentAzimuth + 360) % 360;
      
      let azimuthDiff = Math.abs(radarAzimuth - targetAzimuth);
      if (azimuthDiff > 180) azimuthDiff = 360 - azimuthDiff;
      
      const beamWidth = 2;
      if (azimuthDiff > beamWidth) continue;
      
      const gain = Math.exp(-azimuthDiff * azimuthDiff / (2 * beamWidth * beamWidth));
      
      if (gain > 0.1) {
        sphericalTargets.push({
          id: target.id,
          range: target.currentRange + (Math.random() - 0.5) * 10,
          azimuth: target.currentAzimuth + (Math.random() - 0.5) * 0.1,
          elevation: target.currentElevation + (Math.random() - 0.5) * 0.1,
          speed: target.speed,
          heading: target.heading,
          type: target.type,
          iff: target.iff,
        });
      }
    }
    
    if (sphericalTargets.length > 0) {
      this.sequence++;
      this.emit('targets', sphericalTargets, this.sequence);
    }
  }

  updateRadarAzimuth(azimuth: number): void {
    this.radar.currentAzimuth = azimuth;
  }

  getTargetCount(): number {
    return this.targets.size;
  }

  getTargetIDs(): string[] {
    return Array.from(this.targets.keys());
  }

  setConfig(config: Partial<SimulatorConfig>): void {
    this.config = { ...this.config, ...config };
    
    if (config.targetCount !== undefined) {
      const diff = config.targetCount - this.targets.size;
      
      if (diff > 0) {
        for (let i = 0; i < diff; i++) {
          const target = this.createRandomTarget(this.targets.size + i);
          this.targets.set(target.id, target);
        }
      } else if (diff < 0) {
        const ids = Array.from(this.targets.keys()).slice(diff);
        for (const id of ids) {
          this.targets.delete(id);
        }
      }
    }
    
    if (config.updateIntervalMs !== undefined && this.updateTimer) {
      clearInterval(this.updateTimer);
      this.updateTimer = setInterval(() => {
        this.updateTargets();
        this.emitTargets();
      }, this.config.updateIntervalMs);
    }
  }

  stop(): void {
    if (!this.isRunning) return;
    
    if (this.updateTimer) {
      clearInterval(this.updateTimer);
      this.updateTimer = null;
    }
    
    this.isRunning = false;
    console.log('[TargetSimulator] Stopped');
    this.emit('stopped');
  }

  isActive(): boolean {
    return this.isRunning;
  }

  reset(): void {
    this.stop();
    this.targets.clear();
    this.sequence = 0;
  }
}
