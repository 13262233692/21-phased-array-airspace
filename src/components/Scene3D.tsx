import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { useRadarStore, getTargetColor } from '../store/useRadarStore.js';
import { TargetCartesian, RadarSite, TrajectoryPoint, CONSTANTS, TrackState, ShadowZoneMap } from '../../shared/types.js';
import {
  toSceneCoords,
  createRadarBeam,
  createTargetMesh,
  createTrajectoryLine,
  updateTrajectoryLine,
  getTargetColorHex,
  createStars,
  createGroundGrid,
  createRadarDome,
  degToRad,
  createDisplacementTerrain,
  TerrainRenderData,
  createShadowZoneVolumes,
  updateShadowZoneVolumes,
} from '../utils/threeUtils.js';

interface TargetObject {
  mesh: THREE.Group;
  line: THREE.Line;
  target: TargetCartesian;
  lastUpdate: number;
}

interface RadarBeamObject {
  group: THREE.Group;
  radar: RadarSite;
}

interface ShadowZoneObject {
  group: THREE.Group;
  data: ShadowZoneMap;
}

export default function Scene3D() {
  const containerRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const animationIdRef = useRef<number | null>(null);
  const targetsMapRef = useRef<Map<string, TargetObject>>(new Map());
  const radarBeamsRef = useRef<Map<string, RadarBeamObject>>(new Map());
  const shadowZonesRef = useRef<Map<string, ShadowZoneObject>>(new Map());
  const terrainMeshRef = useRef<THREE.Mesh | null>(null);
  const terrainLoadedRef = useRef(false);
  const frameCountRef = useRef(0);
  const lastTimeRef = useRef(performance.now());
  
  const [fps, setFps] = useState(0);
  const [showTerrain, setShowTerrain] = useState(true);
  const [showShadowZones, setShowShadowZones] = useState(true);
  
  const { targets, trajectories, radarSites, selectedTargetId, selectTarget, updateFps, terrain, shadowZones } = useRadarStore();

  useEffect(() => {
    if (!containerRef.current) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0a0a1a);
    scene.fog = new THREE.FogExp2(0x0a0a1a, 0.002);
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(
      60,
      containerRef.current.clientWidth / containerRef.current.clientHeight,
      0.1,
      2000
    );
    camera.position.set(50, 80, 100);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.setSize(containerRef.current.clientWidth, containerRef.current.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.2;
    containerRef.current.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.05;
    controls.minDistance = 5;
    controls.maxDistance = 500;
    controls.maxPolarAngle = Math.PI / 2.1;
    controlsRef.current = controls;

    const ambientLight = new THREE.AmbientLight(0x404050, 0.5);
    scene.add(ambientLight);

    const directionalLight = new THREE.DirectionalLight(0xffffff, 0.8);
    directionalLight.position.set(50, 100, 50);
    scene.add(directionalLight);

    const hemisphereLight = new THREE.HemisphereLight(0x87ceeb, 0x1a1a2e, 0.4);
    scene.add(hemisphereLight);

    const stars = createStars(8000);
    scene.add(stars);

    const grid = createGroundGrid(400, 80);
    scene.add(grid);

    const radarDome = createRadarDome();
    scene.add(radarDome);

    const atmosphereGeom = new THREE.SphereGeometry(200, 64, 64);
    const atmosphereMat = new THREE.ShaderMaterial({
      vertexShader: `
        varying vec3 vNormal;
        void main() {
          vNormal = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec3 vNormal;
        void main() {
          float intensity = pow(0.7 - dot(vNormal, vec3(0.0, 0.0, 1.0)), 2.0);
          gl_FragColor = vec4(0.0, 0.6, 1.0, 1.0) * intensity;
        }
      `,
      blending: THREE.AdditiveBlending,
      side: THREE.BackSide,
      transparent: true,
    });
    const atmosphere = new THREE.Mesh(atmosphereGeom, atmosphereMat);
    atmosphere.position.y = -10;
    scene.add(atmosphere);

    const compassGroup = new THREE.Group();
    const axisHelper = new THREE.AxesHelper(10);
    compassGroup.add(axisHelper);
    scene.add(compassGroup);

    const raycaster = new THREE.Raycaster();
    const mouse = new THREE.Vector2();

    const handleClick = (event: MouseEvent) => {
      if (!containerRef.current || !camera) return;
      
      const rect = containerRef.current.getBoundingClientRect();
      mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      
      raycaster.setFromCamera(mouse, camera);
      
      const targetMeshes: THREE.Object3D[] = [];
      targetsMapRef.current.forEach((targetObj) => {
        targetMeshes.push(targetObj.mesh);
      });
      
      const intersects = raycaster.intersectObjects(targetMeshes, true);
      
      if (intersects.length > 0) {
        let obj: THREE.Object3D | null = intersects[0].object;
        while (obj && obj.parent && !targetsMapRef.current.has(obj.name)) {
          obj = obj.parent;
        }
        if (obj && targetsMapRef.current.has(obj.name)) {
          selectTarget(obj.name);
        }
      } else {
        selectTarget(null);
      }
    };

    renderer.domElement.addEventListener('click', handleClick);

    const animate = () => {
      animationIdRef.current = requestAnimationFrame(animate);
      
      controls.update();
      
      frameCountRef.current++;
      const now = performance.now();
      if (now - lastTimeRef.current >= 1000) {
        const currentFps = Math.round((frameCountRef.current * 1000) / (now - lastTimeRef.current));
        setFps(currentFps);
        updateFps(currentFps);
        frameCountRef.current = 0;
        lastTimeRef.current = now;
      }
      
      targetsMapRef.current.forEach((targetObj) => {
        const age = (now - targetObj.lastUpdate) / 1000;
        const isCoasting = targetObj.target.trackState === 'coasting';
        
        targetObj.mesh.children.forEach((child) => {
          if (child instanceof THREE.Mesh && child.material instanceof THREE.MeshStandardMaterial) {
            if (isCoasting) {
              const blink = Math.sin(now * 0.01) * 0.3 + 0.4;
              child.material.opacity = blink;
              child.material.transparent = true;
              child.material.emissiveIntensity = 0.6;
            } else {
              child.material.opacity = Math.max(0.3, 1 - age * 0.1);
              child.material.transparent = age > 3;
              child.material.emissiveIntensity = 0.3;
            }
          }
          if (child instanceof THREE.Mesh && child.material instanceof THREE.MeshBasicMaterial) {
            if (isCoasting) {
              const blink = Math.sin(now * 0.01) * 0.2 + 0.3;
              child.material.opacity = blink;
            } else {
              child.material.opacity = Math.max(0.2, 0.5 - age * 0.05);
            }
          }
          if (child instanceof THREE.PointLight) {
            child.intensity = isCoasting ? 0.5 : 1;
          }
        });
      });
      
      renderer.render(scene, camera);
    };
    animate();

    const handleResize = () => {
      if (!containerRef.current || !camera || !renderer) return;
      camera.aspect = containerRef.current.clientWidth / containerRef.current.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(containerRef.current.clientWidth, containerRef.current.clientHeight);
    };
    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      renderer.domElement.removeEventListener('click', handleClick);
      
      if (animationIdRef.current) {
        cancelAnimationFrame(animationIdRef.current);
      }
      
      targetsMapRef.current.forEach((targetObj) => {
        scene.remove(targetObj.mesh);
        scene.remove(targetObj.line);
        targetObj.mesh.traverse((child) => {
          if (child instanceof THREE.Mesh) {
            child.geometry.dispose();
            if (Array.isArray(child.material)) {
              child.material.forEach((m) => m.dispose());
            } else {
              child.material.dispose();
            }
          }
        });
        targetObj.line.geometry.dispose();
        (targetObj.line.material as THREE.Material).dispose();
      });
      targetsMapRef.current.clear();
      
      radarBeamsRef.current.forEach((beamObj) => {
        scene.remove(beamObj.group);
      });
      radarBeamsRef.current.clear();
      
      renderer.dispose();
      if (containerRef.current && renderer.domElement) {
        containerRef.current.removeChild(renderer.domElement);
      }
    };
  }, [selectTarget, updateFps]);

  useEffect(() => {
    if (!sceneRef.current) return;
    
    radarSites.forEach((radar) => {
      if (!radarBeamsRef.current.has(radar.id)) {
        const beamGroup = createRadarBeam(
          radar.maxRange,
          120,
          radar.elevationSpan,
          0x00ffff,
          0.12
        );
        beamGroup.position.y = 3;
        sceneRef.current!.add(beamGroup);
        radarBeamsRef.current.set(radar.id, { group: beamGroup, radar });
      }
      
      const beamObj = radarBeamsRef.current.get(radar.id);
      if (beamObj) {
        beamObj.group.rotation.y = -degToRad(radar.currentAzimuth);
        beamObj.radar = radar;
      }
    });
    
    radarBeamsRef.current.forEach((beamObj, id) => {
      if (!radarSites.find(r => r.id === id)) {
        sceneRef.current!.remove(beamObj.group);
        radarBeamsRef.current.delete(id);
      }
    });
  }, [radarSites]);

  useEffect(() => {
    if (!sceneRef.current || !terrain.loaded || terrainLoadedRef.current) return;
    const scene = sceneRef.current;

    (async () => {
      try {
        const renderData: TerrainRenderData = {
          gridSize: terrain.gridSize,
          realSize: terrain.realSize,
          maxHeight: terrain.maxHeight,
          heightScale: terrain.heightScale,
          heightsB64: terrain.heightsB64,
          displacementPngBase64: terrain.displacementPngBase64,
        };

        const mesh = await createDisplacementTerrain(renderData, false);
        terrainMeshRef.current = mesh;
        scene.add(mesh);
        terrainLoadedRef.current = true;
      } catch (e) {
        console.error('[Scene] 地形加载失败:', e);
      }
    })();

    return () => {
      if (terrainMeshRef.current) {
        scene.remove(terrainMeshRef.current);
        terrainMeshRef.current.geometry.dispose();
        const mat = terrainMeshRef.current.material as THREE.Material;
        if (Array.isArray(mat)) mat.forEach(m => m.dispose());
        else mat.dispose();
        terrainMeshRef.current = null;
        terrainLoadedRef.current = false;
      }
    };
  }, [terrain.loaded, terrain.gridSize, terrain.realSize, terrain.maxHeight, terrain.heightsB64, terrain.displacementPngBase64]);

  useEffect(() => {
    if (terrainMeshRef.current) {
      terrainMeshRef.current.visible = showTerrain;
    }
  }, [showTerrain]);

  useEffect(() => {
    if (!sceneRef.current || !radarSites.length) return;
    const scene = sceneRef.current;

    const siteIds = new Set(radarSites.map(r => r.id));

    for (const shadow of shadowZones) {
      let obj = shadowZonesRef.current.get(shadow.radarId);
      const radar = radarSites.find(r => r.id === shadow.radarId);

      if (!obj) {
        const group = createShadowZoneVolumes(
          shadow,
          radar?.maxRange || shadow.maxRange || CONSTANTS.RADAR_MAX_RANGE,
          radar?.alt || 10
        );
        scene.add(group);
        obj = { group, data: shadow };
        shadowZonesRef.current.set(shadow.radarId, obj);
      } else {
        updateShadowZoneVolumes(
          obj.group,
          shadow,
          radar?.maxRange || shadow.maxRange || CONSTANTS.RADAR_MAX_RANGE,
          radar?.alt || 10
        );
        obj.data = shadow;
      }

      obj.group.visible = showShadowZones;
    }

    shadowZonesRef.current.forEach((obj, id) => {
      if (!siteIds.has(id)) {
        scene.remove(obj.group);
        updateShadowZoneVolumes(obj.group, obj.data, 0, 0);
        shadowZonesRef.current.delete(id);
      }
    });
  }, [shadowZones, radarSites, showShadowZones]);

  useEffect(() => {
    if (!sceneRef.current) return;
    sceneRef.current.traverse((obj) => {
      if (obj instanceof THREE.Group && obj.name.startsWith('shadowZones_')) {
        obj.visible = showShadowZones;
      }
    });
  }, [showShadowZones]);

  useEffect(() => {
    if (!sceneRef.current) return;
    
    const scene = sceneRef.current;
    const targetIds = new Set<string>();
    
    targets.forEach((target) => {
      targetIds.add(target.id);
      
      const targetObj = targetsMapRef.current.get(target.id);
      const position = toSceneCoords(target.x, target.y, target.z);
      
      if (targetObj) {
        targetObj.mesh.position.copy(position);
        targetObj.mesh.rotation.y = -degToRad(target.heading);
        targetObj.target = target;
        targetObj.lastUpdate = performance.now();
        
        if (target.id === selectedTargetId) {
          targetObj.mesh.scale.setScalar(1.5);
        } else {
          targetObj.mesh.scale.setScalar(1);
        }
        
        const trajectory = trajectories.get(target.id);
        if (trajectory && trajectory.length > 1) {
          const points = trajectory.map((p: TrajectoryPoint) => 
            toSceneCoords(p.x, p.y, p.z)
          );
          updateTrajectoryLine(targetObj.line, points, 100);
        }
      } else {
        const newMesh = createTargetMesh(target, 1);
        newMesh.position.copy(position);
        newMesh.rotation.y = -degToRad(target.heading);
        newMesh.name = target.id;
        scene.add(newMesh);
        
        const trajectory = trajectories.get(target.id) || [];
        const points = trajectory.map((p: TrajectoryPoint) => 
          toSceneCoords(p.x, p.y, p.z)
        );
        const newLine = createTrajectoryLine(points, getTargetColorHex(target.iff), 100);
        scene.add(newLine);
        
        targetsMapRef.current.set(target.id, {
          mesh: newMesh,
          line: newLine,
          target,
          lastUpdate: performance.now(),
        });
      }
    });
    
    targetsMapRef.current.forEach((targetObj, id) => {
      if (!targetIds.has(id)) {
        const age = (performance.now() - targetObj.lastUpdate) / 1000;
        if (age > 10) {
          scene.remove(targetObj.mesh);
          scene.remove(targetObj.line);
          targetObj.mesh.traverse((child) => {
            if (child instanceof THREE.Mesh) {
              child.geometry.dispose();
              if (Array.isArray(child.material)) {
                child.material.forEach((m) => m.dispose());
              } else {
                child.material.dispose();
              }
            }
          });
          targetObj.line.geometry.dispose();
          (targetObj.line.material as THREE.Material).dispose();
          targetsMapRef.current.delete(id);
        } else {
          targetObj.mesh.children.forEach((child) => {
            if (child instanceof THREE.Mesh && child.material instanceof THREE.MeshStandardMaterial) {
              child.material.opacity = Math.max(0.2, 1 - age * 0.1);
              child.material.transparent = true;
            }
          });
        }
      }
    });
  }, [targets, trajectories, selectedTargetId]);

  return (
    <div className="relative w-full h-full">
      <div ref={containerRef} className="w-full h-full" />
      
      <div className="absolute bottom-4 left-4 bg-black/70 backdrop-blur-sm border border-cyan-500/30 rounded-lg px-4 py-2 text-xs font-mono">
        <div className="text-cyan-400 font-bold mb-1">敌我识别图例</div>
        <div className="grid grid-cols-2 gap-x-4 gap-y-1">
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-full bg-blue-500" />
            <span className="text-blue-400">友方</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-full bg-red-500" />
            <span className="text-red-400">敌方</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-full bg-yellow-500" />
            <span className="text-yellow-400">中立</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-full bg-gray-500" />
            <span className="text-gray-400">未知</span>
          </div>
        </div>
      </div>
      
      <div className="absolute top-4 right-4 bg-black/70 backdrop-blur-sm border border-cyan-500/30 rounded-lg px-4 py-2 text-xs font-mono max-w-[200px]">
        <div className="text-cyan-400 font-bold mb-1">操作说明</div>
        <div className="text-gray-300">
          <div>• 左键拖拽: 旋转视角</div>
          <div>• 右键拖拽: 平移</div>
          <div>• 滚轮: 缩放</div>
          <div>• 点击目标: 选中</div>
        </div>
      </div>

      <div className="absolute bottom-4 right-4 flex gap-2 z-20">
        <button
          onClick={() => setShowTerrain(!showTerrain)}
          className={`px-3 py-1.5 text-xs rounded-lg border transition-all ${
            showTerrain
              ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-400'
              : 'bg-slate-800/50 border-slate-600/50 text-gray-400 hover:border-emerald-500/50 hover:text-emerald-400'
          }`}
        >
          {showTerrain ? '隐藏地形' : '显示地形'}
        </button>
        <button
          onClick={() => setShowShadowZones(!showShadowZones)}
          className={`px-3 py-1.5 text-xs rounded-lg border transition-all ${
            showShadowZones
              ? 'bg-gray-500/20 border-gray-500/50 text-gray-300'
              : 'bg-slate-800/50 border-slate-600/50 text-gray-400 hover:border-gray-500/50 hover:text-gray-300'
          }`}
        >
          {showShadowZones ? '隐藏盲区' : '显示盲区'}
        </button>
      </div>

      <div className="absolute top-4 left-4 bg-black/70 backdrop-blur-sm border border-cyan-500/30 rounded-lg px-4 py-2 text-cyan-400 font-mono text-sm">
        <div>FPS: <span className={fps >= 50 ? 'text-green-400' : fps >= 30 ? 'text-yellow-400' : 'text-red-400'}>{fps}</span></div>
        <div>目标: {targets.size}</div>
        {shadowZones.length > 0 && (
          <div>盲区: {shadowZones.reduce((n, s) => n + s.intervals.length, 0)}片</div>
        )}
      </div>
    </div>
  );
}
