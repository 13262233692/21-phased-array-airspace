import * as THREE from 'three';
import { CONSTANTS, TargetCartesian } from '../../shared/types.js';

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
