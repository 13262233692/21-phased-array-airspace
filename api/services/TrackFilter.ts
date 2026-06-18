import { TargetCartesian, TargetType, TrackState as TrackStateType } from '../../shared/types.js';

export type TrackState = TrackStateType;

interface StateVector {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  ax: number; ay: number; az: number;
}

interface FilterParams {
  alpha: number;
  beta: number;
  gamma: number;
  maxCoastFrames: number;
  innovationGate: number;
}

const FILTER_PROFILES: Record<TargetType, FilterParams> = {
  fighter:    { alpha: 0.55, beta: 0.18, gamma: 0.08, maxCoastFrames: 12, innovationGate: 4.0 },
  bomber:     { alpha: 0.35, beta: 0.10, gamma: 0.04, maxCoastFrames: 15, innovationGate: 3.5 },
  missile:    { alpha: 0.65, beta: 0.25, gamma: 0.12, maxCoastFrames: 8,  innovationGate: 5.0 },
  helicopter: { alpha: 0.40, beta: 0.12, gamma: 0.05, maxCoastFrames: 14, innovationGate: 3.5 },
  civil:      { alpha: 0.30, beta: 0.08, gamma: 0.03, maxCoastFrames: 18, innovationGate: 3.0 },
  unknown:    { alpha: 0.45, beta: 0.14, gamma: 0.06, maxCoastFrames: 10, innovationGate: 4.0 },
};

const DEFAULT_PARAMS: FilterParams = FILTER_PROFILES.unknown;

export class AlphaBetaGammaFilter {
  private state: TrackState = 'init';
  private filterState: TrackState = 'init';
  private est: StateVector;
  private params: FilterParams;
  private prevTimestamp: number = 0;
  private coastCount: number = 0;
  private updateCount: number = 0;
  private innovationSigma: number = 0;
  private lastInnovation: number = 0;
  private predicted: StateVector | null = null;

  constructor(targetType: TargetType = 'unknown') {
    this.params = { ...FILTER_PROFILES[targetType] || DEFAULT_PARAMS };
    this.est = {
      x: 0, y: 0, z: 0,
      vx: 0, vy: 0, vz: 0,
      ax: 0, ay: 0, az: 0,
    };
  }

  update(measurement: TargetCartesian): TargetCartesian {
    const now = measurement.timestamp;

    if (this.filterState === 'init') {
      this.est.x = measurement.x;
      this.est.y = measurement.y;
      this.est.z = measurement.z;
      this.est.vx = 0;
      this.est.vy = 0;
      this.est.vz = 0;
      this.est.ax = 0;
      this.est.ay = 0;
      this.est.az = 0;
      this.prevTimestamp = now;
      this.filterState = 'tracking';
      this.state = 'tracking';
      this.updateCount = 1;
      this.innovationSigma = 1;
      this.predicted = null;
      return this.buildOutput(measurement, 1.0, false);
    }

    const dt = (now - this.prevTimestamp) / 1000;
    if (dt <= 0 || dt > 10) {
      this.est.x = measurement.x;
      this.est.y = measurement.y;
      this.est.z = measurement.z;
      this.est.vx = 0;
      this.est.vy = 0;
      this.est.vz = 0;
      this.est.ax = 0;
      this.est.ay = 0;
      this.est.az = 0;
      this.prevTimestamp = now;
      this.filterState = 'tracking';
      this.state = 'tracking';
      this.predicted = null;
      return this.buildOutput(measurement, 1.0, false);
    }

    const predX = this.est.x + this.est.vx * dt + 0.5 * this.est.ax * dt * dt;
    const predY = this.est.y + this.est.vy * dt + 0.5 * this.est.ay * dt * dt;
    const predZ = this.est.z + this.est.vz * dt + 0.5 * this.est.az * dt * dt;

    this.predicted = { x: predX, y: predY, z: predZ, vx: 0, vy: 0, vz: 0, ax: 0, ay: 0, az: 0 };

    const resX = measurement.x - predX;
    const resY = measurement.y - predY;
    const resZ = measurement.z - predZ;
    const innovation = Math.sqrt(resX * resX + resY * resY + resZ * resZ);

    this.lastInnovation = innovation;

    this.innovationSigma = this.innovationSigma * 0.95 + innovation * 0.05;
    if (this.innovationSigma < 1) this.innovationSigma = 1;

    const gateThreshold = this.params.innovationGate * this.innovationSigma * Math.sqrt(dt);
    const isGated = innovation > gateThreshold;

    let alpha = this.params.alpha;
    let beta = this.params.beta;
    let gamma = this.params.gamma;

    if (isGated) {
      const scaleFactor = gateThreshold / innovation;
      alpha *= scaleFactor;
      beta *= scaleFactor * scaleFactor;
      gamma *= scaleFactor * scaleFactor * scaleFactor;
    }

    this.est.x = predX + alpha * resX;
    this.est.y = predY + alpha * resY;
    this.est.z = predZ + alpha * resZ;

    this.est.vx = this.est.vx + this.est.ax * dt + (beta / dt) * resX;
    this.est.vy = this.est.vy + this.est.ay * dt + (beta / dt) * resY;
    this.est.vz = this.est.vz + this.est.az * dt + (beta / dt) * resZ;

    this.est.ax = this.est.ax + (gamma / (0.5 * dt * dt)) * resX;
    this.est.ay = this.est.ay + (gamma / (0.5 * dt * dt)) * resY;
    this.est.az = this.est.az + (gamma / (0.5 * dt * dt)) * resZ;

    this.clampAcceleration();

    this.prevTimestamp = now;
    this.filterState = 'tracking';
    this.state = 'tracking';
    this.coastCount = 0;
    this.updateCount++;

    const confidence = this.computeConfidence(innovation, dt, isGated);

    return this.buildOutput(measurement, confidence, isGated);
  }

  coast(now: number): TargetCartesian | null {
    if (this.filterState === 'init') return null;

    const dt = (now - this.prevTimestamp) / 1000;
    if (dt <= 0 || dt > 30) return null;

    this.coastCount++;
    if (this.coastCount > this.params.maxCoastFrames) {
      this.filterState = 'lost';
      this.state = 'lost';
      return null;
    }

    const decayFactor = Math.max(0, 1 - (this.coastCount / this.params.maxCoastFrames));

    this.est.ax *= 0.85;
    this.est.ay *= 0.85;
    this.est.az *= 0.85;

    this.est.x = this.est.x + this.est.vx * dt + 0.5 * this.est.ax * dt * dt;
    this.est.y = this.est.y + this.est.vy * dt + 0.5 * this.est.ay * dt * dt;
    this.est.z = this.est.z + this.est.vz * dt + 0.5 * this.est.az * dt * dt;

    this.est.vx = this.est.vx + this.est.ax * dt;
    this.est.vy = this.est.vy + this.est.ay * dt;
    this.est.vz = this.est.vz + this.est.az * dt;

    this.prevTimestamp = now;
    this.filterState = 'coasting';
    this.state = 'coasting';

    const confidence = decayFactor * 0.6;

    const ghost: TargetCartesian = {
      id: '',
      radarId: '',
      timestamp: now,
      x: this.est.x,
      y: this.est.y,
      z: this.est.z,
      alt: this.est.z,
      speed: Math.sqrt(this.est.vx ** 2 + this.est.vy ** 2 + this.est.vz ** 2),
      heading: (Math.atan2(this.est.vx, this.est.vy) * 180) / Math.PI,
      type: 'unknown',
      iff: 'unknown',
      confidence,
      trackState: 'coasting',
    };

    return this.buildOutput(ghost, confidence, false);
  }

  private clampAcceleration(): void {
    const MAX_ACCEL = 150;
    const mag = Math.sqrt(this.est.ax ** 2 + this.est.ay ** 2 + this.est.az ** 2);
    if (mag > MAX_ACCEL) {
      const scale = MAX_ACCEL / mag;
      this.est.ax *= scale;
      this.est.ay *= scale;
      this.est.az *= scale;
    }
  }

  private computeConfidence(innovation: number, dt: number, isGated: boolean): number {
    const normalizedInnovation = innovation / (this.innovationSigma * Math.sqrt(Math.max(dt, 0.01)));
    let conf = Math.exp(-normalizedInnovation * normalizedInnovation / 2);

    if (isGated) {
      conf *= 0.7;
    }

    if (this.updateCount < 5) {
      conf *= 0.3 + 0.14 * this.updateCount;
    }

    return Math.max(0.05, Math.min(1.0, conf));
  }

  private buildOutput(original: TargetCartesian, confidence: number, wasGated: boolean): TargetCartesian {
    const speed = Math.sqrt(this.est.vx ** 2 + this.est.vy ** 2 + this.est.vz ** 2);
    const heading = (Math.atan2(this.est.vx, this.est.vy) * 180) / Math.PI;

    return {
      id: original.id,
      radarId: original.radarId,
      timestamp: original.timestamp,
      x: this.est.x,
      y: this.est.y,
      z: this.est.z,
      alt: this.est.z,
      speed,
      heading: heading < 0 ? heading + 360 : heading,
      type: original.type,
      iff: original.iff,
      confidence: Math.min(original.confidence || 1, confidence),
      trackState: this.state,
    };
  }

  getTrackState(): TrackState {
    return this.state;
  }

  isCoasting(): boolean {
    return this.filterState === 'coasting';
  }

  isLost(): boolean {
    return this.filterState === 'lost';
  }

  getCoastCount(): number {
    return this.coastCount;
  }

  getEstimatedVelocity(): { vx: number; vy: number; vz: number } {
    return { vx: this.est.vx, vy: this.est.vy, vz: this.est.vz };
  }

  getEstimatedAcceleration(): { ax: number; ay: number; az: number } {
    return { ax: this.est.ax, ay: this.est.ay, az: this.est.az };
  }

  getLastInnovation(): number {
    return this.lastInnovation;
  }

  getInnovationSigma(): number {
    return this.innovationSigma;
  }

  getUpdateCount(): number {
    return this.updateCount;
  }

  setTargetType(type: TargetType): void {
    this.params = { ...FILTER_PROFILES[type] || DEFAULT_PARAMS };
  }

  getParams(): FilterParams {
    return { ...this.params };
  }

  reset(): void {
    this.filterState = 'init';
    this.state = 'init';
    this.est = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, ax: 0, ay: 0, az: 0 };
    this.prevTimestamp = 0;
    this.coastCount = 0;
    this.updateCount = 0;
    this.innovationSigma = 1;
    this.lastInnovation = 0;
    this.predicted = null;
  }
}
