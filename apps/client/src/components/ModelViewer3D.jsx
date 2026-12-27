import { Component, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { Line, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { ThreeMFLoader } from 'three/examples/jsm/loaders/3MFLoader.js';
import { AlertTriangle, Box, Loader2, RotateCcw } from 'lucide-react';
import { PRINTER_BED_MM } from '@printshop/shared';

const BED_X = PRINTER_BED_MM.x;
const BED_Y = PRINTER_BED_MM.y;
const BED_Z = PRINTER_BED_MM.z;

function detectFormat(source, explicitFormat) {
  if (explicitFormat) {
    const clean = String(explicitFormat).toLowerCase().replace(/^\./, '');
    if (clean === '3mf' || clean === 'stl') {
      return clean;
    }
  }
  if (source && typeof source !== 'string' && typeof source.name === 'string') {
    const lower = source.name.toLowerCase();
    if (lower.endsWith('.3mf')) return '3mf';
    if (lower.endsWith('.stl')) return 'stl';
  }
  if (typeof source === 'string') {
    const cleanUrl = source.split('?')[0].split('#')[0].toLowerCase();
    if (cleanUrl.endsWith('.3mf')) return '3mf';
    if (cleanUrl.endsWith('.stl')) return 'stl';
  }
  return 'stl';
}

function disposeObjectResources(root, sharedMaterial = null) {
  if (!root) return;
  const disposedGeometries = new Set();
  const disposedMaterials = new Set();

  root.traverse((child) => {
    if (child.isMesh) {
      if (child.geometry && !disposedGeometries.has(child.geometry)) {
        disposedGeometries.add(child.geometry);
        child.geometry.dispose();
      }
      const materials = Array.isArray(child.material) ? child.material : [child.material];
      for (const mat of materials) {
        if (mat && mat !== sharedMaterial && !disposedMaterials.has(mat)) {
          disposedMaterials.add(mat);
          mat.dispose();
        }
      }
    }
  });
}

function computeMeshGeometryMetrics(root) {
  let triangleCount = 0;
  let signedVol6 = 0;
  let surfaceAreaMm2 = 0;
  let overhangAreaMm2 = 0;
  let originSet = false;
  let ox = 0;
  let oy = 0;
  let oz = 0;

  const p0 = new THREE.Vector3();
  const p1 = new THREE.Vector3();
  const p2 = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const cross = new THREE.Vector3();
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();

  root.updateMatrixWorld(true);

  root.traverse((child) => {
    if (!child.isMesh || !child.geometry?.attributes?.position) {
      return;
    }

    const pos = child.geometry.attributes.position;
    const index = child.geometry.index;
    const mat = child.matrixWorld;
    const triTotal = index ? Math.floor(index.count / 3) : Math.floor(pos.count / 3);

    for (let i = 0; i < triTotal; i += 1) {
      const i0 = index ? index.getX(i * 3) : i * 3;
      const i1 = index ? index.getX(i * 3 + 1) : i * 3 + 1;
      const i2 = index ? index.getX(i * 3 + 2) : i * 3 + 2;

      p0.fromBufferAttribute(pos, i0).applyMatrix4(mat);
      p1.fromBufferAttribute(pos, i1).applyMatrix4(mat);
      p2.fromBufferAttribute(pos, i2).applyMatrix4(mat);

      if (!originSet) {
        ox = p0.x;
        oy = p0.y;
        oz = p0.z;
        originSet = true;
      }

      triangleCount += 1;

      a.set(p0.x - ox, p0.y - oy, p0.z - oz);
      b.set(p1.x - ox, p1.y - oy, p1.z - oz);
      c.set(p2.x - ox, p2.y - oy, p2.z - oz);

      signedVol6 +=
        a.x * (b.y * c.z - b.z * c.y) +
        a.y * (b.z * c.x - b.x * c.z) +
        a.z * (b.x * c.y - b.y * c.x);

      e1.subVectors(p1, p0);
      e2.subVectors(p2, p0);
      cross.crossVectors(e1, e2);
      const twiceArea = cross.length();
      if (twiceArea > 0) {
        const areaMm2 = 0.5 * twiceArea;
        surfaceAreaMm2 += areaMm2;
        // Three.js Y-up space where build plate bottom rests at Y = 0
        const unitNy = cross.y / twiceArea;
        if (unitNy < -0.707 && Math.min(p0.y, p1.y, p2.y) > 1.0) {
          overhangAreaMm2 += areaMm2;
        }
      }
    }
  });

  return {
    volumeCm3: Number((Math.abs(signedVol6) / 6000).toFixed(4)),
    surfaceAreaCm2: Number((surfaceAreaMm2 / 100).toFixed(4)),
    overhangAreaCm2: Number((overhangAreaMm2 / 100).toFixed(4)),
    triangleCount,
  };
}

function buildNormalizedModel(buffer, format, material) {
  const wrapper = new THREE.Group();
  const zUpGroup = new THREE.Group();
  // Map Z-up CAD coordinates cleanly into Three.js Y-up space
  zUpGroup.rotation.x = -Math.PI / 2;

  let meshCount = 0;

  if (format === '3mf') {
    const loader = new ThreeMFLoader();
    const parsedGroup = loader.parse(buffer);
    parsedGroup.traverse((child) => {
      if (child.isMesh && child.geometry) {
        meshCount += 1;
        if (!child.geometry.attributes.normal) {
          child.geometry.computeVertexNormals();
        }
        const oldMaterials = Array.isArray(child.material)
          ? child.material
          : [child.material];
        for (const oldMat of oldMaterials) {
          if (oldMat && typeof oldMat.dispose === 'function') {
            oldMat.dispose();
          }
        }
        child.material = material;
        child.castShadow = true;
        child.receiveShadow = true;
      }
    });
    zUpGroup.add(parsedGroup);
  } else {
    const loader = new STLLoader();
    const geometry = loader.parse(buffer);
    if (!geometry.attributes.normal) {
      geometry.computeVertexNormals();
    }
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    meshCount = 1;
    zUpGroup.add(mesh);
  }

  if (meshCount === 0) {
    throw new Error('Fișierul 3D nu conține geometrie validă pentru afișare.');
  }

  wrapper.add(zUpGroup);
  wrapper.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(wrapper);
  if (box.isEmpty()) {
    disposeObjectResources(wrapper, material);
    throw new Error('Dimensiunile modelului 3D nu au putut fi calculate.');
  }

  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  if (size.x <= 0 && size.y <= 0 && size.z <= 0) {
    disposeObjectResources(wrapper, material);
    throw new Error('Modelul 3D este gol sau are dimensiuni invalide.');
  }

  // Center XY on (0, 0) and rest bottom flush on Y = 0
  zUpGroup.position.set(-center.x, -box.min.y, -center.z);
  wrapper.updateMatrixWorld(true);

  const baseMetrics = computeMeshGeometryMetrics(wrapper);

  return {
    object: wrapper,
    baseDimensions: {
      // Because zUpGroup maps CAD +Z -> Three +Y:
      x: size.x,
      y: size.z,
      z: size.y,
    },
    baseMetrics,
  };
}

class ViewerErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch() {
    if (this.props.onError) {
      this.props.onError('Nu s-a putut inițializa previzualizarea WebGL 3D.');
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-slate-100 p-6 text-center">
          <AlertTriangle className="h-8 w-8 text-rose-500" />
          <p className="text-sm font-semibold text-slate-800">
            Previzualizarea 3D nu a putut fi inițializată
          </p>
          <p className="max-w-xs text-xs text-slate-600">
            Verifică dacă browserul are WebGL activat și reîncarcă pagina.
          </p>
        </div>
      );
    }
    return this.props.children;
  }
}

function BuildPlate({ showVolumeWarning }) {
  const borderPoints = useMemo(
    () => [
      [-BED_X / 2, 0.08, -BED_Y / 2],
      [BED_X / 2, 0.08, -BED_Y / 2],
      [BED_X / 2, 0.08, BED_Y / 2],
      [-BED_X / 2, 0.08, BED_Y / 2],
      [-BED_X / 2, 0.08, -BED_Y / 2],
    ],
    [],
  );

  const axisOrigin = [-BED_X / 2, 0.25, BED_Y / 2];

  return (
    <group>
      {/* Solid build plate slab just below Y=0 */}
      <mesh position={[0, -0.5, 0]} receiveShadow>
        <boxGeometry args={[BED_X, 1, BED_Y]} />
        <meshStandardMaterial color="#e2e8f0" roughness={0.85} metalness={0.05} />
      </mesh>

      {/* Grid lines 220x220 mm (10 mm cell size) */}
      <gridHelper args={[BED_X, 22, '#64748b', '#cbd5e1']} position={[0, 0.05, 0]} />

      {/* Crisp build plate border */}
      <Line points={borderPoints} color="#475569" lineWidth={1.5} />

      {/* Subtle RGB axes at front-left corner of the bed */}
      <Line
        points={[axisOrigin, [axisOrigin[0] + 28, axisOrigin[1], axisOrigin[2]]]}
        color="#ef4444"
        lineWidth={2}
      />
      <Line
        points={[axisOrigin, [axisOrigin[0], axisOrigin[1] + 28, axisOrigin[2]]]}
        color="#2563eb"
        lineWidth={2}
      />
      <Line
        points={[axisOrigin, [axisOrigin[0], axisOrigin[1], axisOrigin[2] - 28]]}
        color="#10b981"
        lineWidth={2}
      />

      {/* Red printable-volume wireframe when model exceeds 220x220x250 mm */}
      {showVolumeWarning && (
        <mesh position={[0, BED_Z / 2, 0]}>
          <boxGeometry args={[BED_X, BED_Z, BED_Y]} />
          <meshBasicMaterial color="#dc2626" wireframe transparent opacity={0.55} />
        </mesh>
      )}
    </group>
  );
}

function SceneContent({
  modelObject,
  colorHex,
  scaleFactor,
  baseDimensions,
  resetSignal,
  fitsBed,
  onContextLost,
}) {
  const { camera, gl, invalidate } = useThree();
  const controlsRef = useRef(null);

  useEffect(() => {
    const canvas = gl.domElement;
    const handleLost = (event) => {
      event.preventDefault();
      onContextLost();
    };
    canvas.addEventListener('webglcontextlost', handleLost, false);
    return () => {
      canvas.removeEventListener('webglcontextlost', handleLost, false);
    };
  }, [gl, onContextLost]);

  const frameCamera = useCallback(() => {
    let targetY = 30;
    let dist = 290;

    if (baseDimensions) {
      const scaledX = baseDimensions.x * scaleFactor;
      const scaledY = baseDimensions.y * scaleFactor;
      const scaledZ = baseDimensions.z * scaleFactor;
      targetY = Math.max(scaledZ / 2, 12);
      const maxDim = Math.max(scaledX, scaledY, scaledZ, 90);
      dist = Math.min(Math.max(maxDim * 2.1, 160), 720);
    }

    camera.position.set(dist * 0.72, dist * 0.56 + targetY * 0.35, dist * 0.78);
    camera.updateProjectionMatrix();
    if (controlsRef.current) {
      controlsRef.current.target.set(0, targetY, 0);
      controlsRef.current.update();
    }
    invalidate();
  }, [baseDimensions, camera, invalidate, scaleFactor]);

  // Repaint on-demand whenever visual props change
  useEffect(() => {
    invalidate();
  }, [modelObject, colorHex, scaleFactor, fitsBed, resetSignal, invalidate]);

  // Re-frame only when a new model loads or reset button is clicked
  const modelIdRef = useRef(null);
  useEffect(() => {
    if (modelObject && modelIdRef.current !== modelObject) {
      modelIdRef.current = modelObject;
      frameCamera();
    }
  }, [modelObject, frameCamera]);

  useEffect(() => {
    if (resetSignal > 0) {
      frameCamera();
    }
  }, [resetSignal, frameCamera]);

  return (
    <>
      <color attach="background" args={['#eef2f7']} />

      <ambientLight intensity={0.65} />
      <hemisphereLight args={['#ffffff', '#cbd5e1', 0.6]} />
      <directionalLight
        position={[180, 260, 180]}
        intensity={0.95}
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-camera-near={50}
        shadow-camera-far={900}
        shadow-camera-left={-180}
        shadow-camera-right={180}
        shadow-camera-top={180}
        shadow-camera-bottom={-180}
      />
      <directionalLight position={[-160, 140, -140]} intensity={0.4} />

      <BuildPlate showVolumeWarning={Boolean(modelObject) && !fitsBed} />

      {modelObject && (
        <group scale={[scaleFactor, scaleFactor, scaleFactor]}>
          <primitive object={modelObject} />
        </group>
      )}

      <OrbitControls
        ref={controlsRef}
        makeDefault
        enableDamping
        dampingFactor={0.08}
        minDistance={30}
        maxDistance={900}
        maxPolarAngle={Math.PI / 2 - 0.02}
      />
    </>
  );
}

export default function ModelViewer3D({
  source,
  fileFormat,
  colorHex = '#1d4ed8',
  scalePercentage = 100,
  className = 'h-[380px] sm:h-[440px]',
  onDimensionsChange,
  onGeometryMetrics,
  onError,
  emptyMessage = 'Încarcă un fișier .STL sau .3MF pentru previzualizare 3D.',
}) {
  const [loadResult, setLoadResult] = useState({
    source: null,
    fileFormat: null,
    object: null,
    baseDimensions: null,
    baseMetrics: null,
    error: '',
  });
  const [webglError, setWebglError] = useState('');
  const [resetSignal, setResetSignal] = useState(0);

  const onErrorRef = useRef(onError);
  const onDimensionsChangeRef = useRef(onDimensionsChange);
  const onGeometryMetricsRef = useRef(onGeometryMetrics);
  const colorHexRef = useRef(colorHex);
  const sharedMaterialRef = useRef(null);
  const latestObjectRef = useRef(null);

  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);

  useEffect(() => {
    onDimensionsChangeRef.current = onDimensionsChange;
  }, [onDimensionsChange]);

  useEffect(() => {
    onGeometryMetricsRef.current = onGeometryMetrics;
  }, [onGeometryMetrics]);

  useEffect(() => {
    colorHexRef.current = colorHex;
  }, [colorHex]);

  // Create and dispose shared material cleanly inside ref
  useEffect(() => {
    const material = new THREE.MeshStandardMaterial({
      color: colorHexRef.current || '#1d4ed8',
      roughness: 0.48,
      metalness: 0.06,
    });
    sharedMaterialRef.current = material;
    return () => {
      sharedMaterialRef.current = null;
      material.dispose();
    };
  }, []);

  // Live filament color update without re-parsing geometry
  useEffect(() => {
    const material = sharedMaterialRef.current;
    if (!material) return;
    try {
      material.color.set(colorHex || '#1d4ed8');
      material.needsUpdate = true;
    } catch {
      material.color.set('#1d4ed8');
    }
  }, [colorHex]);

  const resolvedFormat = source ? detectFormat(source, fileFormat) : null;

  // Load and parse model source (.stl / .3mf)
  useEffect(() => {
    if (!source) {
      if (latestObjectRef.current) {
        disposeObjectResources(latestObjectRef.current, sharedMaterialRef.current);
        latestObjectRef.current = null;
      }
      if (onDimensionsChangeRef.current) {
        onDimensionsChangeRef.current(null);
      }
      if (onGeometryMetricsRef.current) {
        onGeometryMetricsRef.current(null);
      }
      return undefined;
    }

    let cancelled = false;
    const controller = new AbortController();

    const loadModel = async () => {
      try {
        let buffer;
        if (source instanceof Blob) {
          buffer = await source.arrayBuffer();
        } else if (typeof source === 'string') {
          const response = await fetch(source, {
            signal: controller.signal,
            credentials: source.startsWith('/api/admin') ? 'include' : 'same-origin',
          });
          if (!response.ok) {
            throw new Error('Nu am putut descărca modelul 3D de pe server.');
          }
          buffer = await response.arrayBuffer();
        } else {
          throw new Error('Sursa modelului 3D nu este suportată.');
        }

        if (cancelled) return;

        let material = sharedMaterialRef.current;
        if (!material) {
          material = new THREE.MeshStandardMaterial({
            color: colorHexRef.current || '#1d4ed8',
            roughness: 0.48,
            metalness: 0.06,
          });
          sharedMaterialRef.current = material;
        } else {
          try {
            material.color.set(colorHexRef.current || '#1d4ed8');
          } catch {
            material.color.set('#1d4ed8');
          }
        }

        const parsed = buildNormalizedModel(buffer, resolvedFormat, material);
        if (cancelled) {
          disposeObjectResources(parsed.object, sharedMaterialRef.current);
          return;
        }

        if (latestObjectRef.current) {
          disposeObjectResources(latestObjectRef.current, sharedMaterialRef.current);
        }
        latestObjectRef.current = parsed.object;

        setLoadResult({
          source,
          fileFormat: resolvedFormat,
          object: parsed.object,
          baseDimensions: parsed.baseDimensions,
          baseMetrics: parsed.baseMetrics,
          error: '',
        });
      } catch (err) {
        if (cancelled || err?.name === 'AbortError') return;
        const msg =
          err?.message ||
          `Fișierul .${resolvedFormat.toUpperCase()} nu a putut fi citit. Verifică dacă modelul este valid.`;
        if (latestObjectRef.current) {
          disposeObjectResources(latestObjectRef.current, sharedMaterialRef.current);
          latestObjectRef.current = null;
        }
        setLoadResult({
          source,
          fileFormat: resolvedFormat,
          object: null,
          baseDimensions: null,
          baseMetrics: null,
          error: msg,
        });
        if (onDimensionsChangeRef.current) {
          onDimensionsChangeRef.current(null);
        }
        if (onGeometryMetricsRef.current) {
          onGeometryMetricsRef.current(null);
        }
        if (onErrorRef.current) {
          onErrorRef.current(msg);
        }
      }
    };

    loadModel();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [source, resolvedFormat]);

  // Dispose active GPU geometry on unmount
  useEffect(() => {
    return () => {
      if (latestObjectRef.current) {
        disposeObjectResources(latestObjectRef.current, sharedMaterialRef.current);
        latestObjectRef.current = null;
      }
    };
  }, []);

  const isCurrentResult =
    Boolean(source) &&
    loadResult.source === source &&
    loadResult.fileFormat === resolvedFormat;

  const loading = Boolean(source) && !isCurrentResult && !webglError;
  const activeObject = isCurrentResult ? loadResult.object : null;
  const activeBaseDimensions = isCurrentResult ? loadResult.baseDimensions : null;
  const activeBaseMetrics = isCurrentResult ? loadResult.baseMetrics : null;
  const errorMessage = webglError || (isCurrentResult ? loadResult.error : '');

  useEffect(() => {
    if (onGeometryMetricsRef.current) {
      onGeometryMetricsRef.current(activeBaseMetrics);
    }
  }, [activeBaseMetrics]);

  const numericScale = Number(scalePercentage);
  const scaleFactor = Number.isFinite(numericScale) && numericScale > 0 ? numericScale / 100 : 1;

  const dimensionsInfo = useMemo(() => {
    if (!activeBaseDimensions) return null;
    const x = Number((activeBaseDimensions.x * scaleFactor).toFixed(1));
    const y = Number((activeBaseDimensions.y * scaleFactor).toFixed(1));
    const z = Number((activeBaseDimensions.z * scaleFactor).toFixed(1));
    const exceeds = {
      x: x > BED_X,
      y: y > BED_Y,
      z: z > BED_Z,
    };
    const fitsBed = !exceeds.x && !exceeds.y && !exceeds.z;
    return { x, y, z, fitsBed, exceeds };
  }, [activeBaseDimensions, scaleFactor]);

  useEffect(() => {
    if (onDimensionsChangeRef.current) {
      onDimensionsChangeRef.current(dimensionsInfo);
    }
  }, [dimensionsInfo]);

  const handleContextLost = useCallback(() => {
    const msg = 'Contextul grafic WebGL a fost întrerupt. Reîncarcă pagina.';
    setWebglError(msg);
    if (onErrorRef.current) {
      onErrorRef.current(msg);
    }
  }, []);

  return (
    <div
      className={`relative w-full overflow-hidden rounded-2xl border border-slate-200 bg-[#eef2f7] ${className}`}
    >
      <ViewerErrorBoundary
        onError={(msg) => {
          setWebglError(msg);
          if (onErrorRef.current) onErrorRef.current(msg);
        }}
      >
        <Canvas
          frameloop="demand"
          shadows
          dpr={[1, 2]}
          camera={{ position: [210, 175, 225], fov: 40, near: 1, far: 2500 }}
        >
          <SceneContent
            modelObject={activeObject}
            colorHex={colorHex}
            scaleFactor={scaleFactor}
            baseDimensions={activeBaseDimensions}
            resetSignal={resetSignal}
            fitsBed={dimensionsInfo ? dimensionsInfo.fitsBed : true}
            onContextLost={handleContextLost}
          />
        </Canvas>
      </ViewerErrorBoundary>

      {/* Top-Left Dimensions & Bed HUD */}
      <div className="pointer-events-none absolute top-3 left-3 flex flex-col gap-1.5">
        {dimensionsInfo && (
          <div className="tabular-nums inline-flex items-center gap-2 rounded-xl border border-slate-200/90 bg-white/92 px-3 py-1.5 text-xs font-semibold text-slate-800 shadow-xs backdrop-blur-xs">
            <span>
              {dimensionsInfo.x} × {dimensionsInfo.y} × {dimensionsInfo.z} mm
            </span>
          </div>
        )}
        <div className="inline-flex items-center gap-1.5 rounded-lg bg-white/80 px-2.5 py-1 text-[11px] font-medium text-slate-600 backdrop-blur-xs">
          Platan {BED_X}×{BED_Y}×{BED_Z} mm
        </div>
      </div>

      {/* Top-Right Camera Reset Button */}
      <button
        type="button"
        onClick={() => setResetSignal((prev) => prev + 1)}
        title="Resetează camera"
        className="absolute top-3 right-3 inline-flex items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white/92 px-2.5 py-1.5 text-xs font-semibold text-slate-700 shadow-xs backdrop-blur-xs transition hover:bg-white hover:text-brand-700"
      >
        <RotateCcw className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">Resetează camera</span>
      </button>

      {/* Bottom Warning Badge when Exceeding Printable Volume */}
      {dimensionsInfo && !dimensionsInfo.fitsBed && (
        <div className="pointer-events-none absolute right-3 bottom-3 left-3 flex justify-center">
          <div className="inline-flex items-center gap-2 rounded-xl border border-rose-300 bg-rose-600/95 px-3.5 py-2 text-xs font-semibold text-white shadow-sm backdrop-blur-xs">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              Depășește volumul de printare ({BED_X} × {BED_Y} × {BED_Z} mm)
            </span>
          </div>
        </div>
      )}

      {/* Subtle Controls Hint */}
      {activeObject && !loading && !errorMessage && (!dimensionsInfo || dimensionsInfo.fitsBed) && (
        <div className="pointer-events-none absolute bottom-3 left-3 hidden rounded-lg bg-white/75 px-2.5 py-1 text-[11px] font-medium text-slate-500 backdrop-blur-xs sm:block">
          Trage pentru rotire · Scroll pentru zoom
        </div>
      )}

      {/* Empty State Overlay */}
      {!source && !loading && !errorMessage && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-[#eef2f7]/60 px-6 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-slate-200 bg-white text-brand-600 shadow-xs">
            <Box className="h-6 w-6" />
          </div>
          <p className="max-w-xs text-sm font-medium text-slate-600">{emptyMessage}</p>
        </div>
      )}

      {/* Loading Spinner Overlay */}
      {loading && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-white/70 backdrop-blur-[2px]">
          <Loader2 className="h-7 w-7 animate-spin text-brand-600" />
          <span className="text-xs font-semibold text-slate-700">
            Se încarcă modelul 3D...
          </span>
        </div>
      )}

      {/* Error Overlay */}
      {errorMessage && !loading && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-100/95 px-6 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-100 text-rose-600">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <p className="max-w-sm text-sm font-semibold text-slate-800">{errorMessage}</p>
        </div>
      )}
    </div>
  );
}
