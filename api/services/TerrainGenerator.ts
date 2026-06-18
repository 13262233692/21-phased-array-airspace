import { CONSTANTS, TerrainGrid, RadarSite } from '../../shared/types.js';

export type TerrainPreset = 'mountains' | 'valley' | 'plateau' | 'hills' | 'alpine';

interface MountainPeak {
  x: number;
  y: number;
  height: number;
  radius: number;
  falloff: number;
}

interface NoiseOctave {
  frequency: number;
  amplitude: number;
  persistence: number;
}

export class TerrainGenerator {
  private gridSize: number = CONSTANTS.TERRAIN_GRID_SIZE;
  private realSize: number = CONSTANTS.TERRAIN_REAL_SIZE;
  private maxHeight: number = CONSTANTS.TERRAIN_MAX_HEIGHT;
  private seed: number = 42;

  constructor(seed?: number) {
    if (seed !== undefined) this.seed = seed;
  }

  private seededRandom(x: number, y: number, seedOffset: number = 0): number {
    const s = Math.sin(x * 12.9898 + y * 78.233 + this.seed * 37.719 + seedOffset * 91.121) * 43758.5453;
    return s - Math.floor(s);
  }

  private smoothNoise(x: number, y: number, seedOffset: number = 0): number {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;

    const a = this.seededRandom(ix, iy, seedOffset);
    const b = this.seededRandom(ix + 1, iy, seedOffset);
    const c = this.seededRandom(ix, iy + 1, seedOffset);
    const d = this.seededRandom(ix + 1, iy + 1, seedOffset);

    const u = fx * fx * (3 - 2 * fx);
    const v = fy * fy * (3 - 2 * fy);

    return a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + d * u * v;
  }

  private fbm(
    x: number,
    y: number,
    octaves: number = 6,
    seedOffset: number = 0,
    lacunarity: number = 2.0
  ): number {
    let value = 0;
    let amplitude = 0.5;
    let frequency = 1;
    let total = 0;

    for (let o = 0; o < octaves; o++) {
      value += this.smoothNoise(x * frequency, y * frequency, seedOffset + o * 17) * amplitude;
      total += amplitude;
      amplitude *= 0.5;
      frequency *= lacunarity;
    }

    return value / total;
  }

  generate(preset: TerrainPreset = 'alpine', radarSite?: RadarSite): TerrainGrid {
    const heights = new Float32Array(this.gridSize * this.gridSize);
    const presetConfig = this.getPresetConfig(preset);

    const cx = this.realSize / 2;
    const cy = this.realSize / 2;

    const radarIdx = radarSite ? {
      gi: Math.round((cx / this.realSize) * (this.gridSize - 1)),
      gj: Math.round((cy / this.realSize) * (this.gridSize - 1)),
    } : null;

    const peaks = this.generateMountainPeaks(presetConfig.peakCount, cx, cy, radarIdx);

    for (let gj = 0; gj < this.gridSize; gj++) {
      for (let gi = 0; gi < this.gridSize; gi++) {
        const wx = (gi / (this.gridSize - 1)) * this.realSize;
        const wy = (gj / (this.gridSize - 1)) * this.realSize;

        const nx = wx / this.realSize;
        const ny = wy / this.realSize;

        let height = 0;

        height += this.fbm(nx * presetConfig.noiseScale, ny * presetConfig.noiseScale, 7, 0, 2.1)
          * this.maxHeight * presetConfig.baseAmplitude;

        height += this.fbm(nx * presetConfig.noiseScale * 4 + 100, ny * presetConfig.noiseScale * 4 + 100, 4, 50, 2.3)
          * this.maxHeight * presetConfig.ridgedAmplitude;

        let ridgeNoise = this.fbm(nx * presetConfig.noiseScale * 2, ny * presetConfig.noiseScale * 2, 5, 100, 2.0);
        ridgeNoise = 1 - Math.abs(ridgeNoise - 0.5) * 2;
        ridgeNoise = ridgeNoise * ridgeNoise;
        height += ridgeNoise * this.maxHeight * presetConfig.ridgeAmplitude;

        for (const peak of peaks) {
          const dx = wx - peak.x;
          const dy = wy - peak.y;
          const dist = Math.sqrt(dx * dx + dy * dy);
          const t = Math.max(0, 1 - dist / peak.radius);
          const falloff = Math.pow(t, peak.falloff);
          height += peak.height * falloff;
        }

        if (presetConfig.valleyDepth > 0) {
          const valleyNoise = this.fbm(nx * 1.5 + 50, ny * 1.5 + 50, 3, 200, 1.8);
          const valleyFactor = 1 - Math.pow(Math.max(0, valleyNoise - 0.3) / 0.7, 1.5);
          height *= (1 - presetConfig.valleyDepth * (1 - valleyFactor));
        }

        const distFromCenter = Math.sqrt((wx - cx) ** 2 + (wy - cy) ** 2);
        const maxDist = Math.sqrt(2) * this.realSize / 2;
        const edgeFactor = Math.pow(Math.min(1, distFromCenter / maxDist), 0.8);
        height *= (1 - edgeFactor * 0.35);

        heights[gj * this.gridSize + gi] = Math.max(0, height);
      }
    }

    if (radarIdx) {
      this.flattenRadarArea(heights, radarIdx.gi, radarIdx.gj, presetConfig.flattenRadius);
    }

    let minH = Infinity, maxH = -Infinity;
    for (let i = 0; i < heights.length; i++) {
      if (heights[i] < minH) minH = heights[i];
      if (heights[i] > maxH) maxH = heights[i];
    }

    return {
      gridSize: this.gridSize,
      realSize: this.realSize,
      maxHeight: this.maxHeight,
      heightScale: maxH > minH ? 1 / (maxH - minH) : 1,
      centerE: cx,
      centerN: cy,
      heights,
    };
  }

  private getPresetConfig(preset: TerrainPreset) {
    switch (preset) {
      case 'mountains':
        return {
          noiseScale: 3.5,
          baseAmplitude: 0.55,
          ridgedAmplitude: 0.15,
          ridgeAmplitude: 0.4,
          peakCount: 14,
          valleyDepth: 0.35,
          flattenRadius: 6,
        };
      case 'valley':
        return {
          noiseScale: 2.5,
          baseAmplitude: 0.3,
          ridgedAmplitude: 0.1,
          ridgeAmplitude: 0.2,
          peakCount: 8,
          valleyDepth: 0.6,
          flattenRadius: 8,
        };
      case 'plateau':
        return {
          noiseScale: 2.0,
          baseAmplitude: 0.35,
          ridgedAmplitude: 0.08,
          ridgeAmplitude: 0.1,
          peakCount: 5,
          valleyDepth: 0.1,
          flattenRadius: 10,
        };
      case 'hills':
        return {
          noiseScale: 5.0,
          baseAmplitude: 0.3,
          ridgedAmplitude: 0.05,
          ridgeAmplitude: 0.12,
          peakCount: 20,
          valleyDepth: 0.15,
          flattenRadius: 5,
        };
      case 'alpine':
      default:
        return {
          noiseScale: 4.0,
          baseAmplitude: 0.5,
          ridgedAmplitude: 0.2,
          ridgeAmplitude: 0.5,
          peakCount: 18,
          valleyDepth: 0.45,
          flattenRadius: 7,
        };
    }
  }

  private generateMountainPeaks(count: number, cx: number, cy: number, avoid?: { gi: number; gj: number }): MountainPeak[] {
    const peaks: MountainPeak[] = [];
    const avoidGrid = avoid ? {
      wx: (avoid.gi / (this.gridSize - 1)) * this.realSize,
      wy: (avoid.gj / (this.gridSize - 1)) * this.realSize,
    } : null;

    for (let i = 0; i < count; i++) {
      let px: number, py: number;
      let attempts = 0;

      do {
        const angle = this.seededRandom(i, count, 200) * Math.PI * 2;
        const distRatio = Math.pow(this.seededRandom(i, count, 300), 0.6) * 0.45 + 0.15;
        const dist = distRatio * this.realSize / 2;
        px = cx + Math.cos(angle) * dist;
        py = cy + Math.sin(angle) * dist;
        attempts++;
      } while (
        avoidGrid &&
        Math.sqrt((px - avoidGrid.wx) ** 2 + (py - avoidGrid.wy) ** 2) < 5000 &&
        attempts < 10
      );

      const typeRoll = this.seededRandom(i, count, 400);
      let height, radius, falloff;

      if (typeRoll < 0.2) {
        height = this.maxHeight * (0.7 + this.seededRandom(i, count, 500) * 0.3);
        radius = 8000 + this.seededRandom(i, count, 600) * 5000;
        falloff = 1.8;
      } else if (typeRoll < 0.6) {
        height = this.maxHeight * (0.35 + this.seededRandom(i, count, 700) * 0.4);
        radius = 6000 + this.seededRandom(i, count, 800) * 6000;
        falloff = 2.2;
      } else {
        height = this.maxHeight * (0.1 + this.seededRandom(i, count, 900) * 0.3);
        radius = 4000 + this.seededRandom(i, count, 1000) * 4000;
        falloff = 2.5;
      }

      peaks.push({
        x: px,
        y: py,
        height,
        radius,
        falloff,
      });
    }

    return peaks;
  }

  private flattenRadarArea(heights: Float32Array, gi: number, gj: number, radius: number): void {
    const centerH = heights[gj * this.gridSize + gi];

    for (let dj = -radius; dj <= radius; dj++) {
      for (let di = -radius; di <= radius; di++) {
        const ni = gi + di;
        const nj = gj + dj;
        if (ni < 0 || ni >= this.gridSize || nj < 0 || nj >= this.gridSize) continue;

        const dist = Math.sqrt(di * di + dj * dj);
        if (dist > radius) continue;

        const t = dist / radius;
        const blend = t * t * (3 - 2 * t);
        const idx = nj * this.gridSize + ni;
        heights[idx] = centerH * (1 - blend) + heights[idx] * blend;
      }
    }
  }

  getStats(terrain: TerrainGrid) {
    let minH = Infinity, maxH = -Infinity, sum = 0;
    let over1000 = 0, over1500 = 0, over2000 = 0;

    for (let i = 0; i < terrain.heights.length; i++) {
      const h = terrain.heights[i];
      if (h < minH) minH = h;
      if (h > maxH) maxH = h;
      sum += h;
      if (h > 1000) over1000++;
      if (h > 1500) over1500++;
      if (h > 2000) over2000++;
    }

    const total = terrain.heights.length;

    return {
      minHeight: minH.toFixed(1),
      maxHeight: maxH.toFixed(1),
      avgHeight: (sum / total).toFixed(1),
      over1000m: `${((over1000 / total) * 100).toFixed(1)}%`,
      over1500m: `${((over1500 / total) * 100).toFixed(1)}%`,
      over2000m: `${((over2000 / total) * 100).toFixed(1)}%`,
    };
  }
}
