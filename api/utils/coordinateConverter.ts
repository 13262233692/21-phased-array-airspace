import { CONSTANTS, TargetSpherical, TargetCartesian, RadarSite } from '../../shared/types.js';

const {
  EARTH_RADIUS,
  EARTH_FLATTENING,
  COORDINATE_PRECISION,
} = CONSTANTS;

const ECCENTRICITY_SQUARED = 2 * EARTH_FLATTENING - EARTH_FLATTENING * EARTH_FLATTENING;

export function degToRad(deg: number): number {
  return deg * Math.PI / 180;
}

export function radToDeg(rad: number): number {
  return rad * 180 / Math.PI;
}

export function roundToPrecision(value: number, precision: number = COORDINATE_PRECISION): number {
  const factor = Math.pow(10, precision);
  return Math.round(value * factor) / factor;
}

export function computePrincipalRadiiOfCurvature(latRad: number): { N: number; M: number } {
  const sinLat = Math.sin(latRad);
  const sinLatSq = sinLat * sinLat;
  const denom = Math.sqrt(1 - ECCENTRICITY_SQUARED * sinLatSq);
  
  const N = EARTH_RADIUS / denom;
  const M = EARTH_RADIUS * (1 - ECCENTRICITY_SQUARED) / Math.pow(denom, 3);
  
  return { N, M };
}

export function geodeticToECEF(latDeg: number, lonDeg: number, alt: number): { x: number; y: number; z: number } {
  const latRad = degToRad(latDeg);
  const lonRad = degToRad(lonDeg);
  
  const sinLat = Math.sin(latRad);
  const cosLat = Math.cos(latRad);
  const sinLon = Math.sin(lonRad);
  const cosLon = Math.cos(lonRad);
  
  const { N } = computePrincipalRadiiOfCurvature(latRad);
  
  const x = (N + alt) * cosLat * cosLon;
  const y = (N + alt) * cosLat * sinLon;
  const z = (N * (1 - ECCENTRICITY_SQUARED) + alt) * sinLat;
  
  return {
    x: roundToPrecision(x),
    y: roundToPrecision(y),
    z: roundToPrecision(z),
  };
}

export function ecefToGeodetic(x: number, y: number, z: number): { lat: number; lon: number; alt: number } {
  const p = Math.sqrt(x * x + y * y);
  const lon = Math.atan2(y, x);
  
  let lat = Math.atan2(z, p * (1 - ECCENTRICITY_SQUARED));
  let alt = 0;
  let converged = false;
  const maxIterations = 10;
  const tolerance = 1e-12;
  
  for (let i = 0; i < maxIterations && !converged; i++) {
    const { N } = computePrincipalRadiiOfCurvature(lat);
    const newLat = Math.atan2(z + N * ECCENTRICITY_SQUARED * Math.sin(lat), p);
    alt = p / Math.cos(newLat) - N;
    
    if (Math.abs(newLat - lat) < tolerance) {
      converged = true;
    }
    lat = newLat;
  }
  
  return {
    lat: roundToPrecision(radToDeg(lat)),
    lon: roundToPrecision(radToDeg(lon)),
    alt: roundToPrecision(alt),
  };
}

export function computeENUTransform(latDeg: number, lonDeg: number): {
  east: { x: number; y: number; z: number };
  north: { x: number; y: number; z: number };
  up: { x: number; y: number; z: number };
} {
  const latRad = degToRad(latDeg);
  const lonRad = degToRad(lonDeg);
  
  const sinLat = Math.sin(latRad);
  const cosLat = Math.cos(latRad);
  const sinLon = Math.sin(lonRad);
  const cosLon = Math.cos(lonRad);
  
  return {
    east: { x: -sinLon, y: cosLon, z: 0 },
    north: { x: -sinLat * cosLon, y: -sinLat * sinLon, z: cosLat },
    up: { x: cosLat * cosLon, y: cosLat * sinLon, z: sinLat },
  };
}

export function sphericalToENU(
  range: number,
  azimuthDeg: number,
  elevationDeg: number
): { e: number; n: number; u: number } {
  const azimuthRad = degToRad(azimuthDeg);
  const elevationRad = degToRad(elevationDeg);
  
  const cosElev = Math.cos(elevationRad);
  const sinElev = Math.sin(elevationRad);
  const cosAz = Math.cos(azimuthRad);
  const sinAz = Math.sin(azimuthRad);
  
  const e = range * cosElev * sinAz;
  const n = range * cosElev * cosAz;
  const u = range * sinElev;
  
  return {
    e: roundToPrecision(e),
    n: roundToPrecision(n),
    u: roundToPrecision(u),
  };
}

export function enuToECEF(
  e: number,
  n: number,
  u: number,
  refECEF: { x: number; y: number; z: number },
  transform: ReturnType<typeof computeENUTransform>
): { x: number; y: number; z: number } {
  const { east, north, up } = transform;
  
  const x = refECEF.x + e * east.x + n * north.x + u * up.x;
  const y = refECEF.y + e * east.y + n * north.y + u * up.y;
  const z = refECEF.z + e * east.z + n * north.z + u * up.z;
  
  return {
    x: roundToPrecision(x),
    y: roundToPrecision(y),
    z: roundToPrecision(z),
  };
}

export function convertSphericalToCartesian(
  target: TargetSpherical,
  radar: RadarSite,
  timestamp: number,
  sequence: number
): TargetCartesian {
  const refECEF = geodeticToECEF(radar.lat, radar.lon, radar.alt);
  
  const enu = sphericalToENU(target.range, target.azimuth, target.elevation);
  
  const enuTransform = computeENUTransform(radar.lat, radar.lon);
  
  const targetECEF = enuToECEF(enu.e, enu.n, enu.u, refECEF, enuTransform);
  
  const geodetic = ecefToGeodetic(targetECEF.x, targetECEF.y, targetECEF.z);
  
  const confidence = Math.max(0, Math.min(1, 1 - (target.range / radar.maxRange) * 0.5));
  
  return {
    id: target.id,
    radarId: radar.id,
    timestamp,
    x: enu.e,
    y: enu.n,
    z: enu.u,
    lat: geodetic.lat,
    lon: geodetic.lon,
    alt: geodetic.alt,
    speed: target.speed,
    heading: target.heading,
    type: target.type,
    iff: target.iff,
    confidence: roundToPrecision(confidence, 3),
  };
}

export function convertSphericalToLocalCartesian(
  target: TargetSpherical,
  radarAltitude: number
): { x: number; y: number; z: number; alt: number } {
  const azimuthRad = degToRad(target.azimuth);
  const elevationRad = degToRad(target.elevation);
  
  const cosElev = Math.cos(elevationRad);
  const sinElev = Math.sin(elevationRad);
  const cosAz = Math.cos(azimuthRad);
  const sinAz = Math.sin(azimuthRad);
  
  const x = target.range * cosElev * sinAz;
  const y = target.range * cosElev * cosAz;
  const z = target.range * sinElev;
  const alt = z + radarAltitude;
  
  return {
    x: roundToPrecision(x),
    y: roundToPrecision(y),
    z: roundToPrecision(z),
    alt: roundToPrecision(alt),
  };
}

export function fastSphericalToCartesian(
  target: TargetSpherical,
  radar: RadarSite,
  timestamp: number
): TargetCartesian {
  const local = convertSphericalToLocalCartesian(target, radar.alt);
  
  const confidence = Math.max(0, Math.min(1, 1 - (target.range / radar.maxRange) * 0.5));
  
  return {
    id: target.id,
    radarId: radar.id,
    timestamp,
    x: local.x,
    y: local.y,
    z: local.z,
    alt: local.alt,
    speed: target.speed,
    heading: target.heading,
    type: target.type,
    iff: target.iff,
    confidence: roundToPrecision(confidence, 3),
  };
}
