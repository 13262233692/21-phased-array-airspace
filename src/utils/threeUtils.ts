import * as THREE from 'three';
import { CONSTANTS, TargetCartesian, ShadowZoneMap, ShadowZoneInterval } from '../../shared/types.js';

export const SCALE_FACTOR = CONSTANTS.SCALE_FACTOR;

export function toSceneCoords(x: number, y: number, z: number): THREE.Vector3 {
  return new THREE.Vector3(
    x * SCALE_FACTOR,
    z * SCALE_FACTOR,
    -y * SCALE_FACTOR
  );
}

export function degToRad(deg: number): number {
  return deg * Math.PI / 180;
}

export function createFrustumGeometry(
  nearRadius: number,
  farRadius: number,
  height: number,
  radialSegments: number = 32,
  heightSegments: number = 1,
  openEnded: boolean = false,
  thetaStart: number = 0,
  thetaLength: number = Math.PI * 2
): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  
  const vertices: number[] = [];
  const indices: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  
  const halfHeight = height / 2;
  
  for (let y = 0; y <= heightSegments; y++) {
    const v = y / heightSegments;
    const radius = nearRadius + (farRadius - nearRadius) * v;
    
    for (let x = 0; x <= radialSegments; x++) {
      const u = x / radialSegments;
      const theta = thetaStart + u * thetaLength;
      
      const sinTheta = Math.sin(theta);
      const cosTheta = Math.cos(theta);
      
      const px = radius * sinTheta;
      const py = (v - 0.5) * height;
      const pz = radius * cosTheta;
      
      vertices.push(px, py, pz);
      normals.push(sinTheta, 0, cosTheta);
      uvs.push(u, v);
    }
  }
  
  for (let y = 0; y < heightSegments; y++) {
    for (let x = 0; x < radialSegments; x++) {
      const a = y * (radialSegments + 1) + x;
      const b = a + radialSegments + 1;
      const c = a + 1;
      const d = b + 1;
      
      indices.push(a, b, c);
      indices.push(b, d, c);
    }
  }
  
  if (!openEnded && thetaLength >= Math.PI * 2 - 0.001) {
    const baseIndex = (heightSegments + 1) * (radialSegments + 1);
    
    for (let x = 0; x <= radialSegments; x++) {
      const u = x / radialSegments;
      const theta = thetaStart + u * thetaLength;
      const sinTheta = Math.sin(theta);
      const cosTheta = Math.cos(theta);
      
      vertices.push(0, -halfHeight, 0);
      normals.push(0, -1, 0);
      uvs.push(u, 0);
      
      vertices.push(nearRadius * sinTheta, -halfHeight, nearRadius * cosTheta);
      normals.push(0, -1, 0);
      uvs.push(u, 1);
    }
    
    for (let x = 0; x < radialSegments; x++) {
      const a = baseIndex + x * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      
      indices.push(a, b, d);
      indices.push(a, d, c);
    }
    
    const farBaseIndex = baseIndex + (radialSegments + 1) * 2;
    
    for (let x = 0; x <= radialSegments; x++) {
      const u = x / radialSegments;
      const theta = thetaStart + u * thetaLength;
      const sinTheta = Math.sin(theta);
      const cosTheta = Math.cos(theta);
      
      vertices.push(0, halfHeight, 0);
      normals.push(0, 1, 0);
      uvs.push(u, 0);
      
      vertices.push(farRadius * sinTheta, halfHeight, farRadius * cosTheta);
      normals.push(0, 1, 0);
      uvs.push(u, 1);
    }
    
    for (let x = 0; x < radialSegments; x++) {
      const a = farBaseIndex + x * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      
      indices.push(a, d, b);
      indices.push(a, c, d);
    }
  }
  
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  
  geometry.computeVertexNormals();
  
  return geometry;
}

export function createRadarBeam(
  maxRange: number,
  azimuthSpan: number,
  elevationSpan: number,
  color: number = 0x00ffff,
  opacity: number = 0.15
): THREE.Group {
  const group = new THREE.Group();
  
  const beamHeight = maxRange * SCALE_FACTOR;
  const farRadius = beamHeight * Math.tan(degToRad(azimuthSpan / 2));
  const nearRadius = 0.1;
  
  const frustumGeom = createFrustumGeometry(
    nearRadius,
    farRadius,
    beamHeight,
    64,
    1,
    true,
    -degToRad(azimuthSpan / 2),
    degToRad(azimuthSpan)
  );
  
  const frustumMaterial = new THREE.MeshPhysicalMaterial({
    color: color,
    transparent: true,
    opacity: opacity,
    side: THREE.DoubleSide,
    transmission: 0.9,
    roughness: 0.1,
    metalness: 0.1,
    emissive: color,
    emissiveIntensity: 0.3,
  });
  
  const frustum = new THREE.Mesh(frustumGeom, frustumMaterial);
  frustum.rotation.x = Math.PI / 2;
  group.add(frustum);
  
  const edgeGeom = new THREE.EdgesGeometry(frustumGeom);
  const edgeMaterial = new THREE.LineBasicMaterial({
    color: color,
    transparent: true,
    opacity: 0.6,
  });
  const edges = new THREE.LineSegments(edgeGeom, edgeMaterial);
  edges.rotation.x = Math.PI / 2;
  group.add(edges);
  
  return group;
}

export function createTargetMesh(
  target: TargetCartesian,
  scale: number = 1
): THREE.Group {
  const group = new THREE.Group();
  
  const bodyGeom = new THREE.ConeGeometry(0.5 * scale, 2 * scale, 8);
  const bodyMat = new THREE.MeshStandardMaterial({
    color: getTargetColorHex(target.iff),
    emissive: getTargetColorHex(target.iff),
    emissiveIntensity: 0.3,
    metalness: 0.8,
    roughness: 0.2,
  });
  const body = new THREE.Mesh(bodyGeom, bodyMat);
  body.rotation.x = Math.PI / 2;
  group.add(body);
  
  const ringGeom = new THREE.RingGeometry(0.8 * scale, 1.2 * scale, 32);
  const ringMat = new THREE.MeshBasicMaterial({
    color: getTargetColorHex(target.iff),
    transparent: true,
    opacity: 0.5,
    side: THREE.DoubleSide,
  });
  const ring = new THREE.Mesh(ringGeom, ringMat);
  ring.rotation.x = Math.PI / 2;
  group.add(ring);
  
  const light = new THREE.PointLight(
    getTargetColorHex(target.iff),
    1,
    10
  );
  group.add(light);
  
  return group;
}

export function createTrajectoryLine(
  points: THREE.Vector3[],
  color: number = 0x00ffff,
  maxPoints: number = 200
): THREE.Line {
  const recentPoints = points.slice(-maxPoints);
  
  const positions = new Float32Array(recentPoints.length * 3);
  const colors = new Float32Array(recentPoints.length * 3);
  
  const baseColor = new THREE.Color(color);
  
  for (let i = 0; i < recentPoints.length; i++) {
    const alpha = i / recentPoints.length;
    const point = recentPoints[i];
    
    positions[i * 3] = point.x;
    positions[i * 3 + 1] = point.y;
    positions[i * 3 + 2] = point.z;
    
    colors[i * 3] = baseColor.r * alpha;
    colors[i * 3 + 1] = baseColor.g * alpha;
    colors[i * 3 + 2] = baseColor.b * alpha;
  }
  
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  
  const material = new THREE.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.8,
    linewidth: 2,
  });
  
  return new THREE.Line(geometry, material);
}

export function updateTrajectoryLine(
  line: THREE.Line,
  points: THREE.Vector3[],
  maxPoints: number = 200
): void {
  const recentPoints = points.slice(-maxPoints);
  const geometry = line.geometry;
  
  const positions = geometry.attributes.position.array as Float32Array;
  const colors = geometry.attributes.color.array as Float32Array;
  
  if (positions.length !== recentPoints.length * 3) {
    geometry.dispose();
    const newPositions = new Float32Array(recentPoints.length * 3);
    const newColors = new Float32Array(recentPoints.length * 3);
    geometry.setAttribute('position', new THREE.BufferAttribute(newPositions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(newColors, 3));
  }
  
  const posArray = geometry.attributes.position.array as Float32Array;
  const colorArray = geometry.attributes.color.array as Float32Array;
  const baseColor = new THREE.Color((line.material as THREE.LineBasicMaterial).color);
  
  for (let i = 0; i < recentPoints.length; i++) {
    const alpha = i / recentPoints.length;
    const point = recentPoints[i];
    
    posArray[i * 3] = point.x;
    posArray[i * 3 + 1] = point.y;
    posArray[i * 3 + 2] = point.z;
    
    colorArray[i * 3] = baseColor.r * alpha;
    colorArray[i * 3 + 1] = baseColor.g * alpha;
    colorArray[i * 3 + 2] = baseColor.b * alpha;
  }
  
  geometry.attributes.position.needsUpdate = true;
  geometry.attributes.color.needsUpdate = true;
  geometry.computeBoundingSphere();
}

export function getTargetColorHex(iff: TargetCartesian['iff']): number {
  const colors: Record<TargetCartesian['iff'], number> = {
    friendly: 0x2196f3,
    hostile: 0xf44336,
    neutral: 0xffc107,
    unknown: 0x9e9e9e,
  };
  return colors[iff] || colors.unknown;
}

export function createStars(count: number = 5000): THREE.Points {
  const geometry = new THREE.BufferGeometry();
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  
  for (let i = 0; i < count; i++) {
    const radius = 500 + Math.random() * 500;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    
    positions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = radius * Math.sin(phi) * Math.sin(theta);
    positions[i * 3 + 2] = radius * Math.cos(phi);
    
    const brightness = 0.5 + Math.random() * 0.5;
    colors[i * 3] = brightness;
    colors[i * 3 + 1] = brightness;
    colors[i * 3 + 2] = brightness * (0.8 + Math.random() * 0.2);
    
    sizes[i] = 0.5 + Math.random() * 1.5;
  }
  
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute('size', new THREE.BufferAttribute(sizes, 1));
  
  const material = new THREE.PointsMaterial({
    size: 1,
    vertexColors: true,
    transparent: true,
    opacity: 0.8,
    sizeAttenuation: true,
  });
  
  return new THREE.Points(geometry, material);
}

export function createGroundGrid(size: number = 200, divisions: number = 50): THREE.GridHelper {
  const grid = new THREE.GridHelper(size, divisions, 0x006666, 0x003333);
  grid.position.y = -0.01;
  return grid;
}

export function createRadarDome(): THREE.Group {
  const group = new THREE.Group();
  
  const baseGeom = new THREE.CylinderGeometry(3, 4, 2, 32);
  const baseMat = new THREE.MeshStandardMaterial({
    color: 0x333333,
    metalness: 0.8,
    roughness: 0.3,
  });
  const base = new THREE.Mesh(baseGeom, baseMat);
  base.position.y = 1;
  group.add(base);
  
  const domeGeom = new THREE.SphereGeometry(3, 32, 32, 0, Math.PI * 2, 0, Math.PI / 2);
  const domeMat = new THREE.MeshPhysicalMaterial({
    color: 0x666666,
    transparent: true,
    opacity: 0.3,
    transmission: 0.5,
    roughness: 0.1,
    metalness: 0.9,
  });
  const dome = new THREE.Mesh(domeGeom, domeMat);
  dome.position.y = 2;
  group.add(dome);
  
  const antennaGeom = new THREE.CylinderGeometry(0.1, 0.1, 4, 8);
  const antennaMat = new THREE.MeshStandardMaterial({
    color: 0x00ffff,
    emissive: 0x00ffff,
    emissiveIntensity: 0.5,
    metalness: 0.9,
    roughness: 0.1,
  });
  const antenna = new THREE.Mesh(antennaGeom, antennaMat);
  antenna.position.y = 5;
  group.add(antenna);
  
  return group;
}

export interface TerrainRenderData {
  displacementPngBase64?: string;
  heightsB64?: string;
  gridSize: number;
  realSize: number;
  maxHeight: number;
  heightScale: number;
}

export async function createDisplacementTerrain(
  data: TerrainRenderData,
  wireframe: boolean = false
): Promise<THREE.Mesh> {
  const { gridSize, realSize, maxHeight } = data;
  const sceneSize = realSize * SCALE_FACTOR;

  const geometry = new THREE.PlaneGeometry(
    sceneSize,
    sceneSize,
    gridSize - 1,
    gridSize - 1
  );
  geometry.rotateX(-Math.PI / 2);

  let displacementTexture: THREE.DataTexture | null = null;

  if (data.heightsB64) {
    try {
      const raw = atob(data.heightsB64);
      const u8 = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) u8[i] = raw.charCodeAt(i);
      const f32 = new Float32Array(u8.buffer);

      let minH = Infinity, maxH = -Infinity;
      for (let i = 0; i < f32.length; i++) {
        if (f32[i] < minH) minH = f32[i];
        if (f32[i] > maxH) maxH = f32[i];
      }
      const range = maxH - minH > 0 ? maxH - minH : 1;

      const imgData = new Uint8Array(gridSize * gridSize * 4);
      for (let i = 0; i < f32.length; i++) {
        const v = Math.max(0, Math.min(255, Math.round(((f32[i] - minH) / range) * 255)));
        imgData[i * 4] = v;
        imgData[i * 4 + 1] = v;
        imgData[i * 4 + 2] = v;
        imgData[i * 4 + 3] = 255;
      }

      displacementTexture = new THREE.DataTexture(
        imgData,
        gridSize,
        gridSize,
        THREE.RGBAFormat,
        THREE.UnsignedByteType
      );
      displacementTexture.needsUpdate = true;

      const positions = geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < positions.count; i++) {
        const y = f32[i] * SCALE_FACTOR;
        positions.setY(i, y);
      }
      positions.needsUpdate = true;
      geometry.computeVertexNormals();
    } catch (e) {
      console.warn('[Terrain] 高度数据加载失败，将使用程序化噪声:', e);
    }
  }

  if (!displacementTexture) {
    generateFractalTerrain(geometry, gridSize, maxHeight * SCALE_FACTOR, 7);
  }

  const heightsFromGeom = (geometry.attributes.position as THREE.BufferAttribute).array as Float32Array;
  const colorAttr = new Float32Array(heightsFromGeom.length);
  let yMin = Infinity, yMax = -Infinity;
  for (let i = 1; i < heightsFromGeom.length; i += 3) {
    const y = heightsFromGeom[i];
    if (y < yMin) yMin = y;
    if (y > yMax) yMax = y;
  }
  const yRange = yMax - yMin > 0 ? yMax - yMin : 1;
  for (let i = 0; i < heightsFromGeom.length / 3; i++) {
    const y = heightsFromGeom[i * 3 + 1];
    const t = Math.max(0, Math.min(1, (y - yMin) / yRange));
    const c = terrainHeightToColor(t);
    colorAttr[i * 3] = c.r;
    colorAttr[i * 3 + 1] = c.g;
    colorAttr[i * 3 + 2] = c.b;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colorAttr, 3));

  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    metalness: 0.1,
    roughness: 0.85,
    displacementMap: displacementTexture || undefined,
    displacementScale: maxHeight * SCALE_FACTOR,
    wireframe,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.name = 'terrain';

  return mesh;
}

function terrainHeightToColor(t: number): { r: number; g: number; b: number } {
  if (t < 0.08) return { r: 0.20, g: 0.45, b: 0.25 };
  if (t < 0.25) return { r: 0.34, g: 0.55, b: 0.28 };
  if (t < 0.45) return { r: 0.55, g: 0.50, b: 0.30 };
  if (t < 0.65) return { r: 0.50, g: 0.42, b: 0.35 };
  if (t < 0.82) return { r: 0.62, g: 0.58, b: 0.52 };
  return { r: 0.95, g: 0.97, b: 1.00 };
}

function generateFractalTerrain(
  geometry: THREE.PlaneGeometry,
  gridSize: number,
  maxHeight: number,
  octaves: number = 7
): void {
  const positions = geometry.attributes.position as THREE.BufferAttribute;
  const arr = positions.array as Float32Array;
  const seed = 1337;

  const hash = (x: number, y: number): number => {
    const s = Math.sin(x * 12.9898 + y * 78.233 + seed * 37.719) * 43758.5453;
    return s - Math.floor(s);
  };
  const smooth = (t: number): number => t * t * (3 - 2 * t);
  const valNoise = (x: number, y: number): number => {
    const ix = Math.floor(x), iy = Math.floor(y);
    const fx = x - ix, fy = y - iy;
    const a = hash(ix, iy), b = hash(ix + 1, iy);
    const c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
    const u = smooth(fx), v = smooth(fy);
    return a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + d * u * v;
  };
  const fbm = (x: number, y: number): number => {
    let v = 0, amp = 0.5, freq = 1;
    for (let o = 0; o < octaves; o++) {
      v += valNoise(x * freq, y * freq) * amp;
      amp *= 0.5;
      freq *= 2.07;
    }
    return v;
  };

  for (let i = 0; i < positions.count; i++) {
    const gx = (i % gridSize) / (gridSize - 1);
    const gy = Math.floor(i / gridSize) / (gridSize - 1);
    const dx = gx - 0.5;
    const dy = gy - 0.5;
    const distFromCenter = Math.sqrt(dx * dx + dy * dy);
    const edgeFactor = Math.pow(Math.min(1, distFromCenter / 0.707), 0.8);

    let h = 0;
    h += fbm(gx * 5, gy * 5) * maxHeight * 0.55;
    let ridge = fbm(gx * 2 + 100, gy * 2 + 100);
    ridge = 1 - Math.abs(ridge - 0.5) * 2;
    h += ridge * ridge * maxHeight * 0.5;
    h *= 1 - edgeFactor * 0.4;

    arr[i * 3 + 1] = Math.max(0, h);
  }
  positions.needsUpdate = true;
  geometry.computeVertexNormals();
}

export function createShadowZoneVolumes(
  shadowMap: ShadowZoneMap,
  maxRangeMeters: number,
  radarHeightMeters: number = 10
): THREE.Group {
  const group = new THREE.Group();
  group.name = `shadowZones_${shadowMap.radarId}`;

  const maxRange = maxRangeMeters * SCALE_FACTOR;
  const radarH = radarHeightMeters * SCALE_FACTOR;

  for (const interval of shadowMap.intervals) {
    const volume = createSingleShadowVolume(interval, maxRange, radarH);
    group.add(volume);
  }

  const ring = createShadowAzimuthRings(shadowMap, maxRange, radarH);
  group.add(ring);

  return group;
}

function createSingleShadowVolume(
  interval: ShadowZoneInterval,
  maxRange: number,
  radarH: number
): THREE.Group {
  const group = new THREE.Group();

  const azStart = degToRad(-interval.azimuthStart);
  const azEnd = degToRad(-interval.azimuthEnd);
  const azMid = (azStart + azEnd) * 0.5;
  const azSpan = Math.abs(azEnd - azStart);
  const minElevRad = degToRad(Math.max(1.0, interval.minElevation));
  const occDist = Math.max(500, interval.occluderDistance) * SCALE_FACTOR;
  const occH = interval.occluderHeight * SCALE_FACTOR;

  if (azSpan < 0.001) return group;

  const coneGeom = createShadowFrustumGeometry(
    Math.min(maxRange * 0.98, occDist * 3.5),
    azStart,
    azEnd,
    radarH,
    Math.max(radarH + 0.1, occH),
    24
  );

  const coneMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Color(0x555555) },
    },
    vertexShader: `
      varying vec3 vPos;
      varying float vAlpha;
      void main() {
        vPos = position;
        float dist = length(position.xz);
        vAlpha = 0.35 * max(0.0, 1.0 - dist / 120.0);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      varying vec3 vPos;
      varying float vAlpha;
      void main() {
        float dist = length(vPos.xz);
        float stripe = fract(dist * 0.25) < 0.5 ? 1.0 : 0.0;
        float alpha = vAlpha * stripe * 0.45;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });

  const cone = new THREE.Mesh(coneGeom, coneMat);
  cone.position.y = radarH;
  group.add(cone);

  const edgeGeom = createShadowEdgeLineGeometry(
    maxRange,
    azStart,
    azEnd,
    radarH,
    Math.max(radarH + 0.1, occH)
  );
  const edgeMat = new THREE.LineDashedMaterial({
    color: 0x888888,
    dashSize: 0.5,
    gapSize: 0.3,
    transparent: true,
    opacity: 0.7,
  });
  const edgeLine = new THREE.LineSegments(edgeGeom, edgeMat);
  edgeLine.computeLineDistances();
  edgeLine.position.y = radarH;
  group.add(edgeLine);

  return group;
}

function createShadowFrustumGeometry(
  maxRange: number,
  azStart: number,
  azEnd: number,
  radarH: number,
  minHeightFar: number,
  radialSeg: number
): THREE.BufferGeometry {
  const vertices: number[] = [];
  const indices: number[] = [];

  const heightSegs = 4;
  let idx = 0;

  for (let h = 0; h <= heightSegs; h++) {
    const t = h / heightSegs;
    const y = t * t * (minHeightFar - radarH);
    const r = maxRange * t;

    for (let a = 0; a <= radialSeg; a++) {
      const af = a / radialSeg;
      const az = azStart + (azEnd - azStart) * af;
      const x = Math.sin(az) * r;
      const z = Math.cos(az) * r;
      vertices.push(x, y, z);
      idx++;
    }
  }

  for (let h = 0; h < heightSegs; h++) {
    for (let a = 0; a < radialSeg; a++) {
      const i0 = h * (radialSeg + 1) + a;
      const i1 = i0 + 1;
      const i2 = i0 + (radialSeg + 1);
      const i3 = i2 + 1;
      indices.push(i0, i2, i1, i1, i2, i3);
    }
  }

  for (let a = 0; a < radialSeg; a++) {
    const iA = heightSegs * (radialSeg + 1) + a;
    const iB = iA + 1;
    const origin = idx;
    vertices.push(0, 0, 0);
    vertices.push(vertices[iA * 3], vertices[iA * 3 + 1], vertices[iA * 3 + 2]);
    vertices.push(vertices[iB * 3], vertices[iB * 3 + 1], vertices[iB * 3 + 2]);
    indices.push(origin, origin + 1, origin + 2);
    idx += 3;
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

function createShadowEdgeLineGeometry(
  maxRange: number,
  azStart: number,
  azEnd: number,
  radarH: number,
  minHeightFar: number
): THREE.BufferGeometry {
  const points: number[] = [];
  const radialSeg = 40;
  const heightSegs = 2;

  for (let h = 0; h <= heightSegs; h++) {
    const t = h / heightSegs;
    const y = t * t * (minHeightFar - radarH);
    const r = maxRange * t;
    for (let a = 0; a <= radialSeg; a++) {
      const af = a / radialSeg;
      const az = azStart + (azEnd - azStart) * af;
      const x = Math.sin(az) * r;
      const z = Math.cos(az) * r;
      points.push(x, y, z);
    }
  }

  const indices: number[] = [];
  for (let h = 0; h <= heightSegs; h++) {
    const base = h * (radialSeg + 1);
    for (let a = 0; a < radialSeg; a++) {
      indices.push(base + a, base + a + 1);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geom.setIndex(indices);
  return geom;
}

function createShadowAzimuthRings(
  shadowMap: ShadowZoneMap,
  maxRange: number,
  radarH: number
): THREE.Group {
  const group = new THREE.Group();
  group.position.y = radarH;

  if (!shadowMap.blindElevationProfile || shadowMap.blindElevationProfile.length === 0) {
    return group;
  }

  const profile = shadowMap.blindElevationProfile;
  const steps = profile.length;
  const ringPoints: number[] = [];

  for (let i = 0; i <= steps; i++) {
    const idx = i % steps;
    const azDeg = (i / steps) * 360;
    const azRad = degToRad(-azDeg);
    const elevDeg = profile[idx] || 0;
    const elevRad = degToRad(elevDeg);

    if (elevDeg > 0.3) {
      const r = maxRange * Math.cos(elevRad);
      const y = maxRange * Math.sin(elevRad);
      const x = Math.sin(azRad) * r;
      const z = Math.cos(azRad) * r;
      ringPoints.push(x, y, z);
    } else {
      const r = maxRange;
      const x = Math.sin(azRad) * r;
      const z = Math.cos(azRad) * r;
      ringPoints.push(x, 0, z);
    }
  }

  const ringGeom = new THREE.BufferGeometry();
  ringGeom.setAttribute('position', new THREE.Float32BufferAttribute(ringPoints, 3));
  const ringMat = new THREE.LineDashedMaterial({
    color: 0x666666,
    dashSize: 0.3,
    gapSize: 0.2,
    transparent: true,
    opacity: 0.4,
  });
  const ringLine = new THREE.Line(ringGeom, ringMat);
  ringLine.computeLineDistances();
  group.add(ringLine);

  return group;
}

export function updateShadowZoneVolumes(
  group: THREE.Group,
  shadowMap: ShadowZoneMap,
  maxRangeMeters: number,
  radarHeightMeters: number = 10
): void {
  while (group.children.length > 0) {
    const child = group.children[0];
    if (child instanceof THREE.Mesh) {
      child.geometry.dispose();
      if (child.material instanceof THREE.ShaderMaterial) child.material.dispose();
    } else if (child instanceof THREE.LineSegments || child instanceof THREE.Line) {
      child.geometry.dispose();
      if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
      else child.material.dispose();
    } else if (child instanceof THREE.Group) {
      updateShadowZoneVolumes(child, shadowMap, maxRangeMeters, radarHeightMeters);
    }
    group.remove(child);
  }

  const newVolumes = createShadowZoneVolumes(shadowMap, maxRangeMeters, radarHeightMeters);
  while (newVolumes.children.length > 0) {
    group.add(newVolumes.children[0]);
  }
}
