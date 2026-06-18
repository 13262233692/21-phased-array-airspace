import { CONSTANTS, TargetCartesian, TrajectoryPoint, TargetType } from '../../shared/types.js';
import { AlphaBetaGammaFilter, TrackState } from './TrackFilter.js';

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
  rawCurrent: TargetCartesian;
  trajectory: RingBuffer<TrajectoryPoint>;
  filter: AlphaBetaGammaFilter;
  trackState: TrackState;
  firstSeen: number;
  lastSeen: number;
  updateCount: number;
  coastCount: number;
  lastInnovation: number;
}

export interface TrackerStats {
  activeTargets: number;
  totalTargets: number;
  totalUpdates: number;
  droppedTargets: number;
  coastingTargets: number;
  filteredUpdates: number;
}

export class TargetTracker {
  private targets: Map<string, TargetInfo> = new Map();
  private maxTargets: number;
  private trajectoryCapacity: number;
  private targetTimeout: number = 30000;
  private coastCheckInterval: number = 200;
  private stats: TrackerStats = {
    activeTargets: 0,
    totalTargets: 0,
    totalUpdates: 0,
    droppedTargets: 0,
    coastingTargets: 0,
    filteredUpdates: 0,
  };

  constructor(
    maxTargets: number = CONSTANTS.MAX_TARGETS,
    trajectoryCapacity: number = CONSTANTS.TRAJECTORY_MAX_POINTS
  ) {
    this.maxTargets = maxTargets;
    this.trajectoryCapacity = trajectoryCapacity;
  }

  update(rawTarget: TargetCartesian): TargetCartesian {
    const existing = this.targets.get(rawTarget.id);

    if (existing) {
      const filtered = existing.filter.update(rawTarget);

      existing.rawCurrent = rawTarget;
      existing.current = filtered;
      existing.lastSeen = rawTarget.timestamp;
      existing.updateCount++;
      existing.trackState = existing.filter.getTrackState();
      existing.coastCount = existing.filter.getCoastCount();
      existing.lastInnovation = existing.filter.getLastInnovation();

      const point: TrajectoryPoint = {
        id: `${filtered.id}-${filtered.timestamp}`,
        targetId: filtered.id,
        x: filtered.x,
        y: filtered.y,
        z: filtered.z,
        speed: filtered.speed,
        heading: filtered.heading,
        timestamp: filtered.timestamp,
      };
      existing.trajectory.push(point);

      this.stats.totalUpdates++;
      this.stats.filteredUpdates++;

      return filtered;
    } else {
      if (this.targets.size >= this.maxTargets) {
        this.evictOldestTarget();
      }

      const filter = new AlphaBetaGammaFilter(rawTarget.type);
      const filtered = filter.update(rawTarget);

      const trajectory = new RingBuffer<TrajectoryPoint>(this.trajectoryCapacity);
      const point: TrajectoryPoint = {
        id: `${filtered.id}-${filtered.timestamp}`,
        targetId: filtered.id,
        x: filtered.x,
        y: filtered.y,
        z: filtered.z,
        speed: filtered.speed,
        heading: filtered.heading,
        timestamp: filtered.timestamp,
      };
      trajectory.push(point);

      this.targets.set(rawTarget.id, {
        current: filtered,
        rawCurrent: rawTarget,
        trajectory,
        filter,
        trackState: filter.getTrackState(),
        firstSeen: rawTarget.timestamp,
        lastSeen: rawTarget.timestamp,
        updateCount: 1,
        coastCount: 0,
        lastInnovation: 0,
      });

      this.stats.totalTargets++;
      this.stats.activeTargets = this.targets.size;
      this.stats.filteredUpdates++;

      return filtered;
    }
  }

  performCoasting(now: number): TargetCartesian[] {
    const coastedTargets: TargetCartesian[] = [];

    for (const [id, info] of this.targets) {
      const timeSinceLastSeen = now - info.lastSeen;
      if (timeSinceLastSeen < this.coastCheckInterval) continue;
      if (info.trackState === 'lost') continue;
      if (info.trackState === 'init') continue;

      const coasted = info.filter.coast(now);
      if (coasted) {
        coasted.id = id;
        coasted.radarId = info.current.radarId;
        coasted.type = info.current.type;
        coasted.iff = info.current.iff;

        info.current = coasted;
        info.trackState = info.filter.getTrackState();
        info.coastCount = info.filter.getCoastCount();

        const point: TrajectoryPoint = {
          id: `${coasted.id}-${coasted.timestamp}`,
          targetId: coasted.id,
          x: coasted.x,
          y: coasted.y,
          z: coasted.z,
          speed: coasted.speed,
          heading: coasted.heading,
          timestamp: coasted.timestamp,
        };
        info.trajectory.push(point);

        coastedTargets.push(coasted);
      } else {
        info.trackState = 'lost';
      }
    }

    if (coastedTargets.length > 0) {
      this.stats.coastingTargets = Array.from(this.targets.values())
        .filter(t => t.trackState === 'coasting').length;
    }

    return coastedTargets;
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
      } else if (info.trackState === 'lost') {
        staleIds.push(id);
      }
    }

    for (const id of staleIds) {
      this.targets.delete(id);
    }

    if (staleIds.length > 0) {
      this.stats.activeTargets = this.targets.size;
      this.stats.coastingTargets = Array.from(this.targets.values())
        .filter(t => t.trackState === 'coasting').length;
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
    return { ...this.stats, activeTargets: this.targets.size };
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
      coastingTargets: 0,
      filteredUpdates: this.stats.filteredUpdates,
    };
  }
}
