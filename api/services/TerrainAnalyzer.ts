import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import zlib from 'zlib';
import { promisify } from 'util';
import { fromArrayBuffer, GeoTIFF, fromFile } from 'geotiff';
import {
  CONSTANTS,
  RadarSite,
  TerrainGrid,
  ShadowZoneInterval,
  ShadowZoneMap,
  TerrainSamplePoint,
  LOSResult,
} from '../../shared/types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export class TerrainAnalyzer {
  private terrain: TerrainGrid | null = null;
  private radarShadowCache: Map<string, ShadowZoneMap> = new Map();
  private readonly AZIMUTH_RESOLUTION_DEG = 0.5;
  private readonly AZIMUTH_STEPS = Math.round(360 / this.AZIMUTH_RESOLUTION_DEG);
  private readonly RANGE_SAMPLE_COUNT = 256;

  constructor() {}

  async loadFromGeoTiff(filePath: string, radarSite: RadarSite): Promise<TerrainGrid> {
    try {
      const tiff: GeoTIFF = await fromFile(filePath);
      const image = await tiff.getImage();
      const width = image.getWidth();
      const height = image.getHeight();
      const bbox = image.getBoundingBox();
      const [minLon, minLat, maxLon, maxLat] = bbox;

      const rasters = await image.readRasters();
      const elevationBand = rasters[0] as Float32Array | number[];

      const gridSize = CONSTANTS.TERRAIN_GRID_SIZE;
      const realSize = CONSTANTS.TERRAIN_REAL_SIZE;
      const heights = new Float32Array(gridSize * gridSize);

      const radarE = realSize / 2;
      const radarN = realSize / 2;
      const radarLat = radarSite.lat;
      const radarLon = radarSite.lon;

      const latRad = (radarLat * Math.PI) / 180;
      const metersPerDegLat = 111320;
      const metersPerDegLon = 111320 * Math.cos(latRad);

      let minH = Infinity;
      let maxH = -Infinity;

      for (let gi = 0; gi < gridSize; gi++) {
        for (let gj = 0; gj < gridSize; gj++) {
          const localE = (gi / (gridSize - 1)) * realSize;
          const localN = (gj / (gridSize - 1)) * realSize;

          const dE = localE - radarE;
          const dN = localN - radarN;
          const dLat = dN / metersPerDegLat;
          const dLon = dE / metersPerDegLon;

          const targetLat = radarLat + dLat;
          const targetLon = radarLon + dLon;

          const u = (targetLon - minLon) / (maxLon - minLon);
          const v = (targetLat - minLat) / (maxLat - minLat);
          const iu = Math.max(0, Math.min(width - 1, Math.round(u * (width - 1))));
          const iv = Math.max(0, Math.min(height - 1, Math.round((1 - v) * (height - 1))));

          const idx = iv * width + iu;
          let h = Number(elevationBand[idx] || 0);

          if (h < -500 || isNaN(h) || !isFinite(h)) h = 0;

          heights[gj * gridSize + gi] = h;
          if (h < minH) minH = h;
          if (h > maxH) maxH = h;
        }
      }

      this.terrain = {
        gridSize,
        realSize,
        maxHeight: CONSTANTS.TERRAIN_MAX_HEIGHT,
        heightScale: maxH > minH ? 1 / (maxH - minH) : 1,
        centerE: radarE,
        centerN: radarN,
        heights,
      };

      return this.terrain;
    } catch (err) {
      console.error('[Terrain] GeoTiff 加载失败，将使用程序化地形:', err);
      throw err;
    }
  }

  setTerrainGrid(terrain: TerrainGrid): void {
    this.terrain = terrain;
    this.radarShadowCache.clear();
  }

  getTerrain(): TerrainGrid | null {
    return this.terrain;
  }

  sampleHeight(easting: number, northing: number): number {
    if (!this.terrain) return 0;

    const { gridSize, realSize, heights } = this.terrain;

    const u = easting / realSize;
    const v = northing / realSize;

    if (u < 0 || u > 1 || v < 0 || v > 1) return 0;

    const fx = u * (gridSize - 1);
    const fz = v * (gridSize - 1);
    const x0 = Math.floor(fx);
    const z0 = Math.floor(fz);
    const x1 = Math.min(gridSize - 1, x0 + 1);
    const z1 = Math.min(gridSize - 1, z0 + 1);
    const tx = fx - x0;
    const tz = fz - z0;

    const h00 = heights[z0 * gridSize + x0] || 0;
    const h10 = heights[z0 * gridSize + x1] || 0;
    const h01 = heights[z1 * gridSize + x0] || 0;
    const h11 = heights[z1 * gridSize + x1] || 0;

    const h0 = h00 * (1 - tx) + h10 * tx;
    const h1 = h01 * (1 - tx) + h11 * tx;
    const h = h0 * (1 - tz) + h1 * tz;

    return h;
  }

  sampleHeightFromRadarLocal(localX: number, localZ: number, radarAlt: number): number {
    if (!this.terrain) return 0;
    const e = this.terrain.centerE + localX;
    const n = this.terrain.centerN + localZ;
    return this.sampleHeight(e, n) - radarAlt;
  }

  computeLOS(
    radarE: number,
    radarN: number,
    radarAlt: number,
    targetE: number,
    targetN: number,
    targetAlt: number,
    curvatureRefraction: boolean = true
  ): LOSResult {
    if (!this.terrain) {
      return {
        visible: true,
        blockAzimuth: 0,
        blockDistance: 0,
        blockHeight: 0,
        clearanceAngle: 90,
        samplePoints: [],
      };
    }

    const dx = targetE - radarE;
    const dy = targetN - radarN;
    const distance2D = Math.sqrt(dx * dx + dy * dy);

    if (distance2D < 1) {
      return {
        visible: true,
        blockAzimuth: 0,
        blockDistance: 0,
        blockHeight: 0,
        clearanceAngle: 90,
        samplePoints: [],
      };
    }

    const azimuth = (Math.atan2(dx, dy) * 180) / Math.PI;
    const steps = Math.min(this.RANGE_SAMPLE_COUNT, Math.max(32, Math.ceil(distance2D / 50)));
    const R = 6371000;
    const R_eff = curvatureRefraction ? R * 4 / 3 : R;

    const startH = radarAlt + this.sampleHeight(radarE, radarN);
    const endH = targetAlt + this.sampleHeight(targetE, targetN);

    let maxClearanceRad = -Infinity;
    let blockDist = 0;
    let blockH = 0;
    let blocked = false;
    const samplePoints: TerrainSamplePoint[] = [];

    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const curE = radarE + dx * t;
      const curN = radarN + dy * t;
      const curDist = distance2D * t;

      const lineOfSightH = startH * (1 - t) + endH * t;

      const earthDrop = (curDist * curDist) / (2 * R_eff);
      const correctedLOS = lineOfSightH - earthDrop;

      const terrainH = this.sampleHeight(curE, curN);
      const clearance = correctedLOS - terrainH;
      const clearanceRad = clearance > 0 ? Math.atan2(clearance, curDist) : -Infinity;
      if (clearanceRad > maxClearanceRad) maxClearanceRad = clearanceRad;

      if (i <= steps - 1 && clearance < 0) {
        blocked = true;
        blockDist = curDist;
        blockH = terrainH;
        break;
      }

      samplePoints.push({
        easting: curE,
        northing: curN,
        elevation: terrainH,
      });
    }

    return {
      visible: !blocked,
      blockAzimuth: azimuth,
      blockDistance: blockDist,
      blockHeight: blockH,
      clearanceAngle: (maxClearanceRad * 180) / Math.PI,
      samplePoints,
    };
  }

  computeShadowZoneMap(radarSite: RadarSite): ShadowZoneMap {
    if (!this.terrain) {
      return {
        radarId: radarSite.id,
        timestamp: Date.now(),
        azimuthResolution: this.AZIMUTH_RESOLUTION_DEG,
        rangeResolution: radarSite.maxRange / this.RANGE_SAMPLE_COUNT,
        maxRange: radarSite.maxRange,
        intervals: [],
        blindElevationProfile: new Float32Array(this.AZIMUTH_STEPS),
      };
    }

    const radarE = this.terrain.centerE;
    const radarN = this.terrain.centerN;
    const radarAlt = radarSite.alt + this.sampleHeight(radarE, radarN);
    const maxRange = radarSite.maxRange;
    const minRange = 1000;
    const R = 6371000;
    const R_eff = (R * 4) / 3;

    const blindElevationDeg = new Float32Array(this.AZIMUTH_STEPS);
    const intervals: ShadowZoneInterval[] = [];

    for (let aziIdx = 0; aziIdx < this.AZIMUTH_STEPS; aziIdx++) {
      const azimuthDeg = aziIdx * this.AZIMUTH_RESOLUTION_DEG;
      const azimuthRad = (azimuthDeg * Math.PI) / 180;
      const dirE = Math.sin(azimuthRad);
      const dirN = Math.cos(azimuthRad);

      let minElevDeg = -90;
      let bestOccluderDist = 0;
      let bestOccluderH = 0;

      for (let r = 0; r <= this.RANGE_SAMPLE_COUNT; r++) {
        const t = r / this.RANGE_SAMPLE_COUNT;
        const dist = minRange + t * (maxRange - minRange);

        const curE = radarE + dirE * dist;
        const curN = radarN + dirN * dist;

        if (curE < 0 || curE > this.terrain.realSize || curN < 0 || curN > this.terrain.realSize) continue;

        const terrainH = this.sampleHeight(curE, curN);
        const earthDrop = (dist * dist) / (2 * R_eff);
        const relH = (terrainH + earthDrop) - radarAlt;
        const elevRad = Math.atan2(relH, dist);

        if (elevRad > minElevDeg * (Math.PI / 180)) {
          minElevDeg = (elevRad * 180) / Math.PI;
          bestOccluderDist = dist;
          bestOccluderH = terrainH;
        }
      }

      blindElevationDeg[aziIdx] = Math.max(0, minElevDeg);
    }

    let inInterval = false;
    let currentStart = 0;
    let currentMaxElev = 0;
    let currentMaxDist = 0;
    let currentMaxH = 0;

    const thresholdDeg = 1.0;

    for (let aziIdx = 0; aziIdx <= this.AZIMUTH_STEPS; aziIdx++) {
      const elev = aziIdx < this.AZIMUTH_STEPS ? blindElevationDeg[aziIdx] : 0;
      const overThreshold = elev > thresholdDeg;

      if (overThreshold && !inInterval) {
        inInterval = true;
        currentStart = aziIdx * this.AZIMUTH_RESOLUTION_DEG;
        currentMaxElev = elev;
        currentMaxDist = 0;
        currentMaxH = 0;
      }

      if (inInterval && elev > currentMaxElev) {
        currentMaxElev = elev;
        const azimuthRad = (aziIdx * this.AZIMUTH_RESOLUTION_DEG * Math.PI) / 180;
        const dirE = Math.sin(azimuthRad);
        const dirN = Math.cos(azimuthRad);
        for (let r = 0; r <= this.RANGE_SAMPLE_COUNT; r++) {
          const dist = minRange + (r / this.RANGE_SAMPLE_COUNT) * (maxRange - minRange);
          const curE = radarE + dirE * dist;
          const curN = radarN + dirN * dist;
          if (curE < 0 || curE > this.terrain.realSize || curN < 0 || curN > this.terrain.realSize) continue;
          const terrainH = this.sampleHeight(curE, curN);
          const earthDrop = (dist * dist) / (2 * R_eff);
          const relH = (terrainH + earthDrop) - radarAlt;
          const elevRad = Math.atan2(relH, dist);
          const elevDeg = (elevRad * 180) / Math.PI;
          if (elevDeg >= currentMaxElev - 0.1) {
            currentMaxDist = dist;
            currentMaxH = terrainH;
            break;
          }
        }
      }

      if (!overThreshold && inInterval) {
        inInterval = false;
        const endAz = aziIdx * this.AZIMUTH_RESOLUTION_DEG;
        intervals.push({
          azimuthStart: currentStart,
          azimuthEnd: endAz,
          minElevation: currentMaxElev,
          occluderHeight: currentMaxH,
          occluderDistance: currentMaxDist,
        });
      }
    }

    const map: ShadowZoneMap = {
      radarId: radarSite.id,
      timestamp: Date.now(),
      azimuthResolution: this.AZIMUTH_RESOLUTION_DEG,
      rangeResolution: maxRange / this.RANGE_SAMPLE_COUNT,
      maxRange,
      intervals,
      blindElevationProfile: blindElevationDeg,
    };

    this.radarShadowCache.set(radarSite.id, map);
    return map;
  }

  getCachedShadowZone(radarId: string): ShadowZoneMap | undefined {
    return this.radarShadowCache.get(radarId);
  }

  private async encodeGrayscalePng(gridSize: number, gray8: Uint8Array): Promise<Buffer> {
    const width = gridSize;
    const height = gridSize;
    const stride = width;
    const raw = Buffer.alloc((stride + 1) * height);

    for (let y = 0; y < height; y++) {
      raw[y * (stride + 1)] = 0;
      for (let x = 0; x < width; x++) {
        raw[y * (stride + 1) + 1 + x] = gray8[y * width + x];
      }
    }

    const deflate = promisify(zlib.deflate);
    const idatData = await deflate(raw, { level: 9 });

    const signature = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);

    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(width, 0);
    ihdr.writeUInt32BE(height, 4);
    ihdr[8] = 8;
    ihdr[9] = 0;
    ihdr[10] = 0;
    ihdr[11] = 0;
    ihdr[12] = 0;

    const buildChunk = (type: string, data: Buffer): Buffer => {
      const len = Buffer.alloc(4);
      len.writeUInt32BE(data.length, 0);
      const typeBuf = Buffer.from(type, 'ascii');
      const crcBuf = Buffer.alloc(4);
      const crc = crc32(Buffer.concat([typeBuf, data]));
      crcBuf.writeUInt32BE(crc >>> 0, 0);
      return Buffer.concat([len, typeBuf, data, crcBuf]);
    };

    const ihdrChunk = buildChunk('IHDR', ihdr);
    const idatChunk = buildChunk('IDAT', idatData);
    const iendChunk = buildChunk('IEND', Buffer.alloc(0));

    return Buffer.concat([signature, ihdrChunk, idatChunk, iendChunk]);
  }

  async generateDisplacementPng(): Promise<string | undefined> {
    if (!this.terrain) return undefined;

    const { gridSize, heights } = this.terrain;

    let minH = Infinity;
    let maxH = -Infinity;
    for (let i = 0; i < heights.length; i++) {
      if (heights[i] < minH) minH = heights[i];
      if (heights[i] > maxH) maxH = heights[i];
    }
    const range = maxH - minH > 0 ? maxH - minH : 1;

    const gray8 = new Uint8Array(gridSize * gridSize);
    for (let y = 0; y < gridSize; y++) {
      for (let x = 0; x < gridSize; x++) {
        const h = heights[y * gridSize + x];
        const normalized = (h - minH) / range;
        gray8[y * gridSize + x] = Math.max(0, Math.min(255, Math.round(normalized * 255)));
      }
    }

    const buffer = await this.encodeGrayscalePng(gridSize, gray8);
    const base64 = `data:image/png;base64,${buffer.toString('base64')}`;
    this.terrain.displacementPngBase64 = base64;
    return base64;
  }

  async exportDisplacementPng(outputPath: string): Promise<boolean> {
    if (!this.terrain) return false;

    const { gridSize, heights } = this.terrain;

    let minH = Infinity;
    let maxH = -Infinity;
    for (let i = 0; i < heights.length; i++) {
      if (heights[i] < minH) minH = heights[i];
      if (heights[i] > maxH) maxH = heights[i];
    }
    const range = maxH - minH > 0 ? maxH - minH : 1;

    const gray8 = new Uint8Array(gridSize * gridSize);
    for (let y = 0; y < gridSize; y++) {
      for (let x = 0; x < gridSize; x++) {
        const h = heights[y * gridSize + x];
        const normalized = (h - minH) / range;
        gray8[y * gridSize + x] = Math.max(0, Math.min(255, Math.round(normalized * 255)));
      }
    }

    const buffer = await this.encodeGrayscalePng(gridSize, gray8);
    await fs.promises.writeFile(outputPath, buffer);
    return true;
  }

  getStats() {
    if (!this.terrain) return { loaded: false };
    const { heights, gridSize } = this.terrain;
    let minH = Infinity, maxH = -Infinity, sum = 0;
    for (let i = 0; i < heights.length; i++) {
      const h = heights[i];
      if (h < minH) minH = h;
      if (h > maxH) maxH = h;
      sum += h;
    }
    return {
      loaded: true,
      gridSize,
      minHeight: minH,
      maxHeight: maxH,
      avgHeight: sum / heights.length,
      shadowIntervalCount: Array.from(this.radarShadowCache.values()).reduce(
        (n, m) => n + m.intervals.length, 0
      ),
    };
  }
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(data: Buffer | Uint8Array): number {
  let crc = 0xffffffff;
  const buf = data instanceof Buffer ? data : new Uint8Array(data);
  for (let i = 0; i < buf.length; i++) {
    crc = CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
