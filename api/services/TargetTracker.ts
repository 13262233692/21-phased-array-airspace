import { CONSTANTS, TargetCartesian, TrajectoryPoint } from '../../shared/types.js';

export class RingBuffer<T> {
  private buffer: T[];
  private capacity: number;
  private head: number = 0;
  private count: number = 0;

  constructor(capacity: number) {
    this.capacity = capacity;
    this.buffer = new Array<T>(capacity);
  }

  push(item: T): void {
    this.buffer[this.head] = item;
    this.head = (this.head + 1) % this.capacity;
    if (this.count < this.capacity) {
      this.count++;
    }
  }

  toArray(): T[] {
    const result: T[] = [];
    const start = this.count < this.capacity ? 0 : this.head;
    for (let i = 0; i < this.count; i++) {
      const idx = (start + i) % this.capacity;
      if (this.buffer[idx] !== undefined) {
        result.push(this.buffer[idx]);
      }
    }
    return result;
  }

  get latest(): T | null {
    if (this.count === 0) return null;
    const idx = this.head === 0 ? this.capacity - 1 : this.head - 1;
    return this.buffer[idx];
  }

  get size(): number {
    return this.count;
  }

  clear(): void {
    this.head = 0;
    this.count = 0;
    this.buffer = new Array<T>(this.capacity);
  }
}

export interface TargetInfo {
  current: TargetCartesian;
  trajectory: RingBuffer<TrajectoryPoint>;
  firstSeen: number;
  lastSeen: number;
  updateCount: number;
}

export interface TrackerStats {
  activeTargets: number;
  totalTargets: number;
  totalUpdates: number;
  droppedTargets: number;
}

export class TargetTracker {
  private targets: Map<string, TargetInfo> = new Map();
  private maxTargets: number;
  private trajectoryCapacity: number;
  private targetTimeout: number = 30000;
  private stats: TrackerStats = {
    activeTargets: 0,
    totalTargets: 0,
    totalUpdates: 0,
    droppedTargets: 0,
  };

  constructor(
    maxTargets: number = CONSTANTS.MAX_TARGETS,
    trajectoryCapacity: number = CONSTANTS.TRAJECTORY_MAX_POINTS
  ) {
    this.maxTargets = maxTargets;
    this.trajectoryCapacity = trajectoryCapacity;
  }

  update(target: TargetCartesian): void {
    const existing = this.targets.get(target.id);
    
    if (existing) {
      existing.current = target;
      existing.lastSeen = target.timestamp;
      existing.updateCount++;
      
      const point: TrajectoryPoint = {
        id: `${target.id}-${target.timestamp}`,
        targetId: target.id,
        x: target.x,
        y: target.y,
        z: target.z,
        speed: target.speed,
        heading: target.heading,
        timestamp: target.timestamp,
      };
      existing.trajectory.push(point);
      
      this.stats.totalUpdates++;
    } else {
      if (this.targets.size >= this.maxTargets) {
        this.evictOldestTarget();
      }
      
      const trajectory = new RingBuffer<TrajectoryPoint>(this.trajectoryCapacity);
      const point: TrajectoryPoint = {
        id: `${target.id}-${target.timestamp}`,
        targetId: target.id,
        x: target.x,
        y: target.y,
        z: target.z,
        speed: target.speed,
        heading: target.heading,
        timestamp: target.timestamp,
      };
      trajectory.push(point);
      
      this.targets.set(target.id, {
        current: target,
        trajectory,
        firstSeen: target.timestamp,
        lastSeen: target.timestamp,
        updateCount: 1,
      });
      
      this.stats.totalTargets++;
      this.stats.activeTargets = this.targets.size;
    }
  }

  private evictOldestTarget(): void {
    let oldestId: string | null = null;
    let oldestTime = Infinity;
    
    for (const [id, info] of this.targets) {
      if (info.lastSeen < oldestTime) {
        oldestTime = info.lastSeen;
        oldestId = id;
      }
    }
    
    if (oldestId) {
      this.targets.delete(oldestId);
      this.stats.droppedTargets++;
      this.stats.activeTargets = this.targets.size;
    }
  }

  cleanupStaleTargets(now: number = Date.now()): void {
    const staleIds: string[] = [];
    
    for (const [id, info] of this.targets) {
      if (now - info.lastSeen > this.targetTimeout) {
        staleIds.push(id);
      }
    }
    
    for (const id of staleIds) {
      this.targets.delete(id);
    }
    
    if (staleIds.length > 0) {
      this.stats.activeTargets = this.targets.size;
    }
  }

  getTarget(id: string): TargetInfo | undefined {
    return this.targets.get(id);
  }

  getAllTargets(): TargetCartesian[] {
    return Array.from(this.targets.values()).map((info) => info.current);
  }

  getTrajectory(id: string): TrajectoryPoint[] | null {
    const target = this.targets.get(id);
    return target ? target.trajectory.toArray() : null;
  }

  getStats(): TrackerStats {
    return { ...this.stats };
  }

  setTargetTimeout(timeout: number): void {
    this.targetTimeout = timeout;
  }

  clear(): void {
    this.targets.clear();
    this.stats = {
      activeTargets: 0,
      totalTargets: this.stats.totalTargets,
      totalUpdates: this.stats.totalUpdates,
      droppedTargets: this.stats.droppedTargets,
    };
  }
}
