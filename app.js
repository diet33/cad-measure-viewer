/**
 * CAD 측정 뷰어
 * Three.js 기반 웹 CAD 모델 뷰어 — GitHub Pages 정적 배포용
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VRMLLoader } from 'three/addons/loaders/VRMLLoader.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';

// ─── 상수 ───────────────────────────────────────────────────
const MAX_FILE_SIZE_MB = 150;
const CONVERT_SERVER = 'http://127.0.0.1:8766';
const IS_LOCAL_HOST =
  location.hostname === 'localhost' ||
  location.hostname === '127.0.0.1' ||
  location.hostname === '[::1]';
const IS_GITHUB_PAGES = location.hostname.endsWith('github.io');
const IS_MOBILE = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
const CAN_CONVERT_XT = IS_LOCAL_HOST && !IS_MOBILE;
const OCCT_CDN = 'https://cdn.jsdelivr.net/npm/occt-import-js@0.0.23/dist/';
const CAD_COLOR_PALETTE = [
  0x4a9eff, 0xff8c42, 0x66cc88, 0xe85d75, 0x9b7ede, 0xf4d35e,
  0x44cfc2, 0xff6b9d, 0x7cb342, 0x5c6bc0, 0xffa726, 0x26a69a,
];
const UNIT_SCALE = { mm: 1, cm: 10, m: 1000, inch: 25.4 };
const MODE_LABELS = {
  navigate: '화면 이동/회전',
  select: '선택 모드',
  distance: '거리 측정 모드',
  radius: 'R 측정 모드',
  overall: '전체 사이즈 모드',
};
const XT_MESSAGE =
  'x_t 파일은 로컬 NX 변환 서버를 통해 자동 변환됩니다.\n' +
  '변환 서버 실행: python server/convert_server.py (또는 start_xt_server.bat)\n' +
  '서버가 꺼져 있으면 IGES/STEP/STL 등 다른 형식을 사용해주세요.';

// ─── 상태 ───────────────────────────────────────────────────
const state = {
  mode: 'navigate',
  pickTarget: 'solid',
  unit: 'mm',
  viewStyle: 'solid',
  modelRoot: null,
  modelFileName: '',
  modelFormat: '',
  selectableItems: [],
  selectedItems: [],
  distancePoints: [],
  occtReady: false,
  occtModule: null,
  overallSize: null,
  distanceResult: null,
  radiusResult: null,
};

// ─── Three.js 객체 ────────────────────────────────────────────
let scene, camera, renderer, labelRenderer, controls;
let gridHelper, axesHelper;
let raycaster, mouse;
let dimensionGroup;
let highlightGroup;

const stlLoader = new STLLoader();
const objLoader = new OBJLoader();
const gltfLoader = new GLTFLoader();
const vrmlLoader = new VRMLLoader();

function paletteColor(index) {
  return new THREE.Color(CAD_COLOR_PALETTE[index % CAD_COLOR_PALETTE.length]);
}

function createCadMaterial(color, index = 0) {
  const c = color instanceof THREE.Color ? color : color ? new THREE.Color(color) : paletteColor(index);
  return new THREE.MeshPhysicalMaterial({
    color: c,
    metalness: 0.25,
    roughness: 0.45,
    clearcoat: 0.15,
    clearcoatRoughness: 0.3,
    side: THREE.DoubleSide,
  });
}

function applyVertexColorsByHeight(geometry, meshIndex = 0) {
  const pos = geometry.attributes.position;
  if (!pos) return false;

  let minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  const range = maxY - minY || 1;
  const base = paletteColor(meshIndex);
  const colors = new Float32Array(pos.count * 3);

  for (let i = 0; i < pos.count; i++) {
    const t = (pos.getY(i) - minY) / range;
    const c = base.clone().lerp(paletteColor(meshIndex + 3), t * 0.55);
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return true;
}

// ─── 유틸리티 ─────────────────────────────────────────────────
function $(id) {
  return document.getElementById(id);
}

function setStatus(msg, type = '') {
  const bar = $('status-bar');
  bar.textContent = msg;
  bar.className = 'status-bar' + (type ? ' ' + type : '');
}

function formatNum(n, digits = 2) {
  if (n == null || isNaN(n)) return '—';
  return Number(n).toFixed(digits);
}

function toDisplayUnit(mm) {
  const scale = UNIT_SCALE[state.unit] || 1;
  return mm / scale;
}

function unitLabel() {
  return state.unit;
}

function getExtension(name) {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

function showLoading(show, text = '모델 로딩 중...') {
  $('loading-overlay').classList.toggle('hidden', !show);
  $('loading-text').textContent = text;
}

function bboxToSizeInfo(box) {
  const min = box.min;
  const max = box.max;
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const u = unitLabel();
  const fmt = (v) => formatNum(toDisplayUnit(v));
  return {
    raw: { min, max, center, size },
    text:
      `모델 전체 크기\n` +
      `X: ${fmt(size.x)} ${u}\n` +
      `Y: ${fmt(size.y)} ${u}\n` +
      `Z: ${fmt(size.z)} ${u}\n\n` +
      `Min: X ${fmt(min.x)} / Y ${fmt(min.y)} / Z ${fmt(min.z)}\n` +
      `Max: X ${fmt(max.x)} / Y ${fmt(max.y)} / Z ${fmt(max.z)}\n` +
      `Center: X ${fmt(center.x)} / Y ${fmt(center.y)} / Z ${fmt(center.z)}`,
  };
}

function readFileAsArrayBuffer(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('파일을 읽을 수 없습니다.'));
    reader.readAsArrayBuffer(file);
  });
}

function readFileAsText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('파일을 읽을 수 없습니다.'));
    reader.readAsText(file);
  });
}

// ─── OCCT 초기화 ──────────────────────────────────────────────
async function initOcct() {
  if (state.occtModule) return state.occtModule;
  if (typeof occtimportjs === 'undefined') {
    throw new Error('occt-import-js 라이브러리를 불러오지 못했습니다.');
  }
  state.occtModule = await occtimportjs({
    locateFile: (path) => OCCT_CDN + path,
  });
  state.occtReady = true;
  return state.occtModule;
}

// ─── x_t / IGES 로더 (확장 구조) ──────────────────────────────
async function loadXTFile(file) {
  if (!CAN_CONVERT_XT) {
    const err = new Error(
      (IS_MOBILE
        ? 'iPhone/모바일에서는 x_t 변환 서버(NX)를 사용할 수 없습니다.\n'
        : 'GitHub Pages 등 원격 접속에서는 x_t 변환 서버에 연결할 수 없습니다.\n') +
        'IGES, STEP, STL, OBJ, GLB 파일을 사용해주세요.\n' +
        (IS_MOBILE
          ? '파일 앱에서 모델 선택 → 공유 → Safari에서 이 페이지를 연 뒤 업로드하세요.'
          : 'PC에서 x_t가 필요하면 start.bat으로 로컬 실행하세요.')
    );
    err.code = 'XT_UNSUPPORTED';
    throw err;
  }

  // 로컬 NX 변환 서버 (Siemens NX → VRML/STL, 색상 포함)
  showLoading(true, 'x_t 변환 중 (NX 로컬 서버)...');
  setStatus('x_t 파일을 NX로 변환 중입니다...', 'info');

  try {
    const health = await fetch(`${CONVERT_SERVER}/health`, { signal: AbortSignal.timeout(3000) });
    if (!health.ok) throw new Error('변환 서버 응답 없음');
    const info = await health.json();
    if (!info.nx_installed) {
      throw new Error('NX가 설치되어 있지 않습니다. Siemens NX 10 이상을 설치해주세요.');
    }
  } catch (e) {
    const err = new Error(
      'x_t 변환 서버가 실행되지 않았습니다.\n\n' +
        '해결 방법:\n' +
        '1. start.bat 더블클릭 (또는 python start.py)\n' +
        '2. 서버 실행 후 x_t 파일을 다시 업로드\n\n' +
        (e.message || '')
    );
    err.code = 'XT_SERVER_DOWN';
    throw err;
  }

  const formData = new FormData();
  formData.append('file', file);

  const response = await fetch(`${CONVERT_SERVER}/convert/xt`, {
    method: 'POST',
    body: formData,
    signal: AbortSignal.timeout(300000),
  });

  if (!response.ok) {
    let msg = 'x_t 변환 실패';
    try {
      const errJson = await response.json();
      msg = errJson.message || msg;
    } catch (_) {}
    throw new Error(msg);
  }

  const convertedFormat = response.headers.get('X-Converted-Format') || '';
  const blob = await response.blob();

  showLoading(true, '변환된 모델 로딩 중...');
  return loadConvertedBlob(blob, file.name, convertedFormat);
}

async function loadConvertedBlob(blob, originalName, formatHint = '') {
  const ext = formatHint.replace('.', '').toLowerCase() || 'wrl';
  const fakeName = originalName.replace(/\.[^.]+$/, '') + '_converted.' + ext;

  if (ext === 'wrl' || blob.type.includes('vrml')) {
    return loadVRMLFromBlob(blob, fakeName);
  }
  if (ext === 'stl') {
    const buffer = await blob.arrayBuffer();
    const file = new File([buffer], fakeName, { type: 'model/stl' });
    return loadSTLFile(file);
  }
  if (ext === 'stp' || ext === 'step') {
    const buffer = await blob.arrayBuffer();
    const file = new File([buffer], fakeName);
    return loadSTEPFile(file);
  }
  if (ext === 'igs' || ext === 'iges') {
    const buffer = await blob.arrayBuffer();
    const file = new File([buffer], fakeName);
    return loadIGESFile(file);
  }

  // MIME 기반 폴백
  const text = await blob.text();
  if (text.includes('#VRML') || text.includes('vrml')) {
    return loadVRMLFromBlob(blob, fakeName);
  }
  throw new Error('지원하지 않는 변환 결과 형식: ' + ext);
}

function extractMeshColor(material) {
  if (!material) return null;
  const mats = Array.isArray(material) ? material : [material];
  for (const m of mats) {
    if (m.color && (m.color.r > 0.01 || m.color.g > 0.01 || m.color.b > 0.01)) {
      return m.color.clone();
    }
    if (m.emissive && (m.emissive.r + m.emissive.g + m.emissive.b > 0.03)) {
      return m.emissive.clone();
    }
  }
  return null;
}

function applyVrmlMaterial(mesh, meshIndex) {
  const hasVertexColors = mesh.geometry?.attributes?.color;
  const srcColor = extractMeshColor(mesh.material);

  if (hasVertexColors) {
    const mat = createCadMaterial(srcColor, meshIndex);
    mat.vertexColors = true;
    mesh.material = mat;
    return;
  }

  if (srcColor) {
    mesh.material = createCadMaterial(srcColor, meshIndex);
    return;
  }

  if (mesh.geometry) {
    applyVertexColorsByHeight(mesh.geometry, meshIndex);
    const mat = createCadMaterial(null, meshIndex);
    mat.vertexColors = true;
    mesh.material = mat;
    return;
  }

  mesh.material = createCadMaterial(null, meshIndex);
}

async function loadVRMLFromBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  try {
    const obj = await new Promise((resolve, reject) => {
      vrmlLoader.load(url, resolve, undefined, reject);
    });

    const root = new THREE.Group();
    root.name = fileName;

    let idx = 0;
    const addColored = (node) => {
      if (node.isMesh) {
        const meshIdx = idx++;
        applyVrmlMaterial(node, meshIdx);
        node.userData = {
          type: 'solid',
          id: `vrml_${meshIdx}`,
          sourceFormat: 'x_t→VRML',
        };
        registerSelectable(node);
        buildEdgesForMesh(node, root);
        buildVerticesForMesh(node, root);
        buildFaceProxiesForMesh(node, root);
      }
      if (node.children) node.children.forEach(addColored);
    };

    if (obj.isMesh || obj.isGroup) {
      addColored(obj);
      root.add(obj);
    } else {
      root.add(obj);
    }

    return root;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function loadIGESFile(file) {
  // TODO:
  // IGES(.iges/.igs)를 브라우저에서 직접 읽기 어렵다면
  // occt-import-js 또는 서버 변환 API로 glTF/STL 변환 후 Three.js에 표시
  //
  // 서버 변환 API 연동 예시:
  // const formData = new FormData();
  // formData.append('file', file);
  // const response = await fetch('https://your-server.com/api/convert/iges-to-gltf', {
  //   method: 'POST',
  //   body: formData,
  // });
  // const glbBlob = await response.blob();
  // return loadGLTFFromBlob(glbBlob, file.name);

  try {
    const occt = await initOcct();
    const buffer = await readFileAsArrayBuffer(file);
    const result = occt.ReadIgesFile(new Uint8Array(buffer), {
      linearUnit: 'millimeter',
      linearDeflectionType: 'bounding_box_ratio',
      linearDeflection: 0.01,
      angularDeflection: 0.5,
    });
    if (!result.success) {
      throw new Error('IGES 파일 해석에 실패했습니다. 파일이 손상되었거나 지원되지 않는 형식일 수 있습니다.');
    }
    return buildFromOcctResult(result, file.name, 'IGES');
  } catch (e) {
    if (e.message && e.message.includes('occt-import-js')) throw e;
    throw new Error(
      'IGES 파일 로딩에 실패했습니다. occt-import-js WASM 로더를 확인하거나 STEP/STL/OBJ/GLB로 변환 후 업로드해주세요.\n' +
        (e.message || '')
    );
  }
}

async function loadSTEPFile(file) {
  try {
    const occt = await initOcct();
    const buffer = await readFileAsArrayBuffer(file);
    const result = occt.ReadStepFile(new Uint8Array(buffer), {
      linearUnit: 'millimeter',
      linearDeflectionType: 'bounding_box_ratio',
      linearDeflection: 0.01,
      angularDeflection: 0.5,
    });
    if (!result.success) {
      throw new Error('STEP 파일 해석에 실패했습니다. 파일이 손상되었거나 지원되지 않는 형식일 수 있습니다.');
    }
    return buildFromOcctResult(result, file.name, 'STEP');
  } catch (e) {
    throw new Error(
      'STEP 파일 로딩에 실패했습니다. STL/OBJ/GLB로 변환 후 업로드하거나 로컬 서버에서 다시 시도해주세요.\n' +
        (e.message || '')
    );
  }
}

// ─── OCCT → Three.js 변환 ───────────────────────────────────
function buildFromOcctResult(result, fileName, format) {
  const root = new THREE.Group();
  root.name = fileName;

  const meshes = result.meshes || [];
  meshes.forEach((meshData, meshIndex) => {
    const geo = new THREE.BufferGeometry();
    const pos = meshData.attributes?.position?.array;
    const norm = meshData.attributes?.normal?.array;
    const idx = meshData.index?.array;

    if (!pos || !idx) return;

    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    if (norm) geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
    geo.setIndex(idx);

    const baseColor = meshData.color
      ? new THREE.Color(meshData.color[0], meshData.color[1], meshData.color[2])
      : paletteColor(meshIndex);

    const hasFaces = meshData.brep_faces && meshData.brep_faces.length > 0;
    const solidGroup = new THREE.Group();
    solidGroup.name = meshData.name || `Mesh_${meshIndex}`;

    if (hasFaces) {
      // CAD 면별 색상 렌더링
      meshData.brep_faces.forEach((face, fi) => {
        const faceGeo = geo.clone();
        const indices = [];
        for (let t = face.first; t <= face.last; t++) {
          indices.push(idx[t * 3], idx[t * 3 + 1], idx[t * 3 + 2]);
        }
        faceGeo.setIndex(indices);
        faceGeo.computeVertexNormals();

        const faceColor = face.color
          ? new THREE.Color(face.color[0], face.color[1], face.color[2])
          : paletteColor(meshIndex + fi);

        const faceMesh = new THREE.Mesh(faceGeo, createCadMaterial(faceColor, meshIndex + fi));
        faceMesh.name = `${solidGroup.name}_Face_${fi}`;
        faceMesh.userData = {
          type: 'face',
          id: `face_${meshIndex}_${fi}`,
          parentMesh: faceMesh,
          faceIndex: fi,
          faceColor,
          sourceFormat: format,
        };
        solidGroup.add(faceMesh);
        registerSelectable(faceMesh);
      });

      const pickMesh = new THREE.Mesh(geo, createCadMaterial(baseColor, meshIndex));
      pickMesh.name = solidGroup.name;
      pickMesh.visible = false;
      pickMesh.userData = {
        type: 'solid',
        id: `solid_${meshIndex}`,
        meshIndex,
        brepFaces: meshData.brep_faces,
        sourceFormat: format,
      };
      solidGroup.add(pickMesh);
      registerSelectable(pickMesh);
      buildEdgesForMesh(pickMesh, solidGroup);
      buildVerticesForMesh(pickMesh, solidGroup);
    } else {
      const mesh = new THREE.Mesh(geo, createCadMaterial(baseColor, meshIndex));
      mesh.name = solidGroup.name;
      mesh.userData = {
        type: 'solid',
        id: `solid_${meshIndex}`,
        meshIndex,
        brepFaces: [],
        sourceFormat: format,
      };
      solidGroup.add(mesh);
      registerSelectable(mesh);
      buildEdgesForMesh(mesh, solidGroup);
      buildVerticesForMesh(mesh, solidGroup);
      buildFaceProxiesForMesh(mesh, solidGroup);
    }

    root.add(solidGroup);
  });

  return root;
}

function buildEdgesForMesh(mesh, parent) {
  const edgesGeo = new THREE.EdgesGeometry(mesh.geometry, 15);
  const lineMat = new THREE.LineBasicMaterial({ color: 0x556677 });
  const lines = new THREE.LineSegments(edgesGeo, lineMat);
  lines.name = mesh.name + '_Edges';
  lines.userData = {
    type: 'edge',
    id: mesh.userData.id + '_edges',
    parentMesh: mesh,
    sourceFormat: mesh.userData.sourceFormat,
  };
  lines.raycast = createLineRaycast(edgesGeo);
  parent.add(lines);
  registerSelectable(lines);
}

function buildVerticesForMesh(mesh, parent) {
  const pos = mesh.geometry.attributes.position;
  if (!pos) return;

  const step = Math.max(1, Math.floor(pos.count / 500));
  const points = [];
  const seen = new Set();

  for (let i = 0; i < pos.count; i += step) {
    const key = `${pos.getX(i).toFixed(4)}_${pos.getY(i).toFixed(4)}_${pos.getZ(i).toFixed(4)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    points.push(new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)));
  }

  const geo = new THREE.BufferGeometry().setFromPoints(points);
  const mat = new THREE.PointsMaterial({ color: 0x6688aa, size: 4, sizeAttenuation: true });
  const pts = new THREE.Points(geo, mat);
  pts.name = mesh.name + '_Vertices';
  pts.userData = {
    type: 'vertex',
    id: mesh.userData.id + '_vertices',
    parentMesh: mesh,
    vertexPositions: points,
    sourceFormat: mesh.userData.sourceFormat,
  };
  parent.add(pts);
  registerSelectable(pts);
}

function createLineRaycast(geometry) {
  return function (raycaster, intersects) {
    const threshold = raycaster.params.Line?.threshold || 1;
    const pos = geometry.attributes.position;
    if (!pos) return;

    const ray = raycaster.ray;
    const origin = ray.origin;
    const direction = ray.direction;

    for (let i = 0; i < pos.count; i += 2) {
      const a = new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i));
      const b = new THREE.Vector3(pos.getX(i + 1), pos.getY(i + 1), pos.getZ(i + 1));
      const closest = closestPointOnSegment(origin, direction, a, b);
      if (closest.distance < threshold * 2) {
        intersects.push({
          distance: origin.distanceTo(closest.point),
          point: closest.point.clone(),
          object: this,
        });
      }
    }
  };
}

function closestPointOnSegment(rayOrigin, rayDir, a, b) {
  const ab = new THREE.Vector3().subVectors(b, a);
  const ao = new THREE.Vector3().subVectors(a, rayOrigin);
  const t = Math.max(0, Math.min(1, -ao.dot(ab) / ab.lengthSq()));
  const pointOnSeg = a.clone().add(ab.multiplyScalar(t));
  const op = new THREE.Vector3().subVectors(pointOnSeg, rayOrigin);
  const proj = op.dot(rayDir);
  const closest = rayOrigin.clone().add(rayDir.clone().multiplyScalar(proj));
  return { point: pointOnSeg, distance: closest.distanceTo(pointOnSeg) };
}

// ─── STL / OBJ / GLTF 로더 ────────────────────────────────────
async function loadSTLFile(file) {
  const buffer = await readFileAsArrayBuffer(file);
  const geo = stlLoader.parse(buffer);
  geo.computeVertexNormals();
  applyVertexColorsByHeight(geo, 0);
  const mat = createCadMaterial(null, 0);
  mat.vertexColors = true;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = file.name;
  mesh.userData = { type: 'solid', id: 'stl_0', sourceFormat: 'STL' };

  const root = new THREE.Group();
  root.name = file.name;
  root.add(mesh);
  registerSelectable(mesh);
  buildEdgesForMesh(mesh, root);
  buildVerticesForMesh(mesh, root);
  buildFaceProxiesForMesh(mesh, root);
  return root;
}

async function loadOBJFile(file) {
  const text = await readFileAsText(file);
  const obj = objLoader.parse(text);
  const root = new THREE.Group();
  root.name = file.name;

  let idx = 0;
  obj.traverse((child) => {
    if (child.isMesh) {
      if (!child.material?.color) {
        child.material = createCadMaterial(null, idx);
      } else {
        child.material = createCadMaterial(child.material.color, idx);
      }
      child.userData = {
        type: 'solid',
        id: `obj_${idx++}`,
        sourceFormat: 'OBJ',
      };
      registerSelectable(child);
      buildEdgesForMesh(child, root);
      buildVerticesForMesh(child, root);
      buildFaceProxiesForMesh(child, root);
    }
  });
  root.add(obj);
  return root;
}

async function loadGLTFFile(file) {
  const buffer = await readFileAsArrayBuffer(file);
  const blob = new Blob([buffer]);
  const url = URL.createObjectURL(blob);
  try {
    const gltf = await new Promise((resolve, reject) => {
      gltfLoader.load(url, resolve, undefined, reject);
    });
    const root = gltf.scene;
    root.name = file.name;

    let idx = 0;
    root.traverse((child) => {
      if (child.isMesh) {
        if (child.material && !child.material.vertexColors) {
          const orig = child.material.color;
          if (orig) child.material = createCadMaterial(orig, idx);
        }
        child.userData = {
          type: 'solid',
          id: `gltf_${idx++}`,
          sourceFormat: 'GLTF',
        };
        registerSelectable(child);
        buildEdgesForMesh(child, root);
        buildVerticesForMesh(child, root);
        buildFaceProxiesForMesh(child, root);
      }
    });
    return root;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function buildFaceProxiesForMesh(mesh, parent) {
  const geo = mesh.geometry;
  if (!geo.index) {
    geo.computeVertexNormals();
    return;
  }

  const index = geo.index.array;
  const triCount = index.length / 3;
  const batch = Math.max(1, Math.floor(triCount / 50));

  for (let f = 0; f < triCount; f += batch) {
    const indices = [];
    const last = Math.min(f + batch, triCount);
    for (let t = f; t < last; t++) {
      indices.push(index[t * 3], index[t * 3 + 1], index[t * 3 + 2]);
    }
    const faceGeo = geo.clone();
    faceGeo.setIndex(indices);
    faceGeo.computeVertexNormals();

    const faceMesh = new THREE.Mesh(
      faceGeo,
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide })
    );
    faceMesh.name = `${mesh.name}_FaceProxy_${f}`;
    faceMesh.userData = {
      type: 'face',
      id: `face_proxy_${mesh.userData.id}_${f}`,
      parentMesh: mesh,
      faceIndex: f,
      sourceFormat: mesh.userData.sourceFormat,
    };
    parent.add(faceMesh);
    registerSelectable(faceMesh);
  }
}

// ─── 파일 라우터 ──────────────────────────────────────────────
async function loadModelFile(file) {
  if (file.size > MAX_FILE_SIZE_MB * 1024 * 1024) {
    throw new Error(
      `파일이 너무 큽니다 (${(file.size / 1024 / 1024).toFixed(1)} MB). ${MAX_FILE_SIZE_MB}MB 이하를 권장합니다. 브라우저 메모리 부족이 발생할 수 있습니다.`
    );
  }

  const ext = getExtension(file.name);
  const supported = ['x_t', 'xt', 'iges', 'igs', 'step', 'stp', 'stl', 'obj', 'glb', 'gltf', 'wrl'];
  if (!supported.includes(ext)) {
    throw new Error(
      `지원하지 않는 파일 형식입니다: .${ext}\n지원 형식: x_t, IGES, STEP, STL, OBJ, GLB, GLTF`
    );
  }

  clearModel();
  showLoading(true, `${file.name} 로딩 중...`);
  setStatus(`${file.name} 로딩 중...`, 'info');

  try {
    let root;
    switch (ext) {
      case 'x_t':
      case 'xt':
        root = await loadXTFile(file);
        break;
      case 'iges':
      case 'igs':
        showLoading(true, 'IGES 해석 중 (WASM)...');
        root = await loadIGESFile(file);
        break;
      case 'step':
      case 'stp':
        showLoading(true, 'STEP 해석 중 (WASM)...');
        root = await loadSTEPFile(file);
        break;
      case 'stl':
        root = await loadSTLFile(file);
        break;
      case 'obj':
        root = await loadOBJFile(file);
        break;
      case 'glb':
      case 'gltf':
        root = await loadGLTFFile(file);
        break;
      case 'wrl':
        root = await loadVRMLFromBlob(file, file.name);
        break;
      default:
        throw new Error('지원하지 않는 파일 형식입니다.');
    }

    state.modelRoot = root;
    state.modelFileName = file.name;
    state.modelFormat = ext.toUpperCase();
    if (ext === 'x_t' || ext === 'xt') state.modelFormat = 'X_T (NX변환)';

    scene.add(root);
    centerAndFitModel(root);
    computeOverallSize();
    applyViewStyle();

    $('viewer-hint').classList.add('hidden');
    setStatus(`${file.name} 로드 완료 (${state.modelFormat})`, 'success');
    updateModelInfo();
    updateSizePanel();
  } catch (err) {
    if (err.code === 'XT_UNSUPPORTED' || err.code === 'XT_SERVER_DOWN') {
      setStatus(err.code === 'XT_SERVER_DOWN' ? 'x_t 변환 서버를 먼저 실행해주세요.' : 'x_t 직접 로딩 불가', 'warning');
      $('model-info').innerHTML = `<p class="placeholder" style="white-space:pre-line;color:var(--warning)">${escapeHtml(err.message)}</p>`;
    } else {
      setStatus(err.message || '모델 로딩 실패', 'error');
    }
    throw err;
  } finally {
    showLoading(false);
  }
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

// ─── 선택 시스템 ──────────────────────────────────────────────
function registerSelectable(obj) {
  if (!state.selectableItems.includes(obj)) {
    state.selectableItems.push(obj);
  }
}

function clearModel() {
  clearSelection();
  clearDimensionGraphics();
  state.distancePoints = [];
  state.distanceResult = null;
  state.radiusResult = null;
  state.selectableItems = [];

  if (state.modelRoot) {
    scene.remove(state.modelRoot);
    disposeObject(state.modelRoot);
    state.modelRoot = null;
  }

  state.overallSize = null;
  $('viewer-hint').classList.remove('hidden');
  updateAllPanels();
}

function disposeObject(obj) {
  obj.traverse((child) => {
    if (child.geometry) child.geometry.dispose();
    if (child.material) {
      if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
      else child.material.dispose();
    }
  });
}

function clearSelection() {
  state.selectedItems.forEach((item) => removeHighlight(item));
  state.selectedItems = [];
  updateSelectionPanel();
}

function removeHighlight(item) {
  const obj = item.object;
  if (obj.userData._origMaterial) {
    obj.material = obj.userData._origMaterial;
    delete obj.userData._origMaterial;
  }
}

function addHighlight(obj) {
  if (!obj.userData._origMaterial) {
    obj.userData._origMaterial = obj.material;
  }
  const orig = obj.userData._origMaterial;
  const hl = orig.clone();
  hl.emissive = new THREE.Color(0xf59e0b);
  hl.emissiveIntensity = 0.6;
  if (hl.color) hl.color.lerp(new THREE.Color(0xf59e0b), 0.4);
  obj.material = hl;
}

function getSelectableObjects() {
  const target = state.pickTarget;
  return state.selectableItems.filter((obj) => {
    if (target === 'solid') return obj.userData.type === 'solid';
    if (target === 'face') return obj.userData.type === 'face';
    if (target === 'edge') return obj.userData.type === 'edge';
    if (target === 'vertex') return obj.userData.type === 'vertex';
    return false;
  });
}

function selectObject(obj, shiftKey) {
  const existing = state.selectedItems.findIndex((s) => s.object === obj);
  if (existing >= 0 && shiftKey) {
    removeHighlight(obj);
    state.selectedItems.splice(existing, 1);
  } else if (existing < 0) {
    if (!shiftKey) clearSelection();
    addHighlight(obj);
    state.selectedItems.push(buildSelectionInfo(obj));
  }
  updateSelectionPanel();
  handleModeSelectionUpdate();
}

function buildSelectionInfo(obj) {
  const box = new THREE.Box3().setFromObject(obj);
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const u = unitLabel();
  const fmt = (v) => formatNum(toDisplayUnit(v));

  return {
    object: obj,
    name: obj.name || obj.userData.id,
    type: obj.userData.type,
    center,
    size,
    display: {
      name: obj.name || obj.userData.id,
      type: typeLabel(obj.userData.type),
      center: `X ${fmt(center.x)} / Y ${fmt(center.y)} / Z ${fmt(center.z)} ${u}`,
      bbox: `X ${fmt(size.x)} × Y ${fmt(size.y)} × Z ${fmt(size.z)} ${u}`,
    },
  };
}

function typeLabel(t) {
  const map = { solid: '솔리드', face: '서피스(면)', edge: '엣지', vertex: '버텍스' };
  return map[t] || t;
}

function handleModeSelectionUpdate() {
  if (state.mode === 'distance') updateDistanceFromSelection();
  if (state.mode === 'radius') updateRadiusFromSelection();
}

// ─── 클릭 / 레이캐스트 ────────────────────────────────────────
function onPointerDown(event) {
  if (state.mode === 'navigate' && !event.shiftKey) return;
  if (!state.modelRoot) return;

  const rect = renderer.domElement.getBoundingClientRect();
  mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;

  raycaster.setFromCamera(mouse, camera);

  if (state.mode === 'distance') {
    handleDistanceClick(event);
    return;
  }

  if (state.mode === 'select' || state.mode === 'radius' || event.shiftKey) {
    const targets = getSelectableObjects();
    const intersects = raycaster.intersectObjects(targets, false);

    if (intersects.length === 0) {
      if (state.mode === 'vertex') {
        const vertexHit = pickClosestVertex(event);
        if (vertexHit) selectObject(vertexHit, event.shiftKey);
        else if (!event.shiftKey) setStatus('선택 가능한 요소가 없습니다.', 'warning');
      } else if (!event.shiftKey && state.mode === 'select') {
        setStatus('선택 가능한 요소가 없습니다.', 'warning');
      }
      return;
    }

    let hit = intersects[0].object;

    if (state.pickTarget === 'face' && hit.userData.type === 'face' && hit.userData.parentMesh) {
      // face proxy — 부모 메시 하이라이트
      const parent = hit.userData.parentMesh;
      hit = parent;
      hit.userData._faceHighlight = true;
    }

    if (state.mode === 'radius') {
      const rResult = measureRadius(hit, intersects[0].point);
      state.radiusResult = rResult;
      updateRadiusPanel();
      selectObject(hit, false);
      return;
    }

    selectObject(hit, event.shiftKey);
    setStatus(`${typeLabel(hit.userData.type)} 선택: ${hit.name || hit.userData.id}`, 'info');
  }
}

function pickClosestVertex(event) {
  const rect = renderer.domElement.getBoundingClientRect();
  const mx = event.clientX - rect.left;
  const my = event.clientY - rect.top;
  let best = null;
  let bestDist = 20;

  const targets = getSelectableObjects().filter((o) => o.userData.type === 'vertex');
  for (const pts of targets) {
    const positions = pts.userData.vertexPositions || [];
    for (const v of positions) {
      const projected = v.clone().project(camera);
      const sx = (projected.x * 0.5 + 0.5) * rect.width;
      const sy = (-projected.y * 0.5 + 0.5) * rect.height;
      const d = Math.hypot(sx - mx, sy - my);
      if (d < bestDist) {
        bestDist = d;
        best = pts;
      }
    }
  }
  return best;
}

function handleDistanceClick(event) {
  const rect = renderer.domElement.getBoundingClientRect();
  mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(mouse, camera);

  const allMeshes = [];
  state.modelRoot?.traverse((c) => {
    if (c.isMesh && c.userData.type !== 'face') allMeshes.push(c);
  });

  const hits = raycaster.intersectObjects(allMeshes, true);
  if (hits.length === 0) {
    setStatus('측정할 위치를 모델 위에서 클릭하세요.', 'warning');
    return;
  }

  const point = hits[0].point.clone();
  state.distancePoints.push(point);

  if (state.distancePoints.length >= 2) {
    const p1 = state.distancePoints[state.distancePoints.length - 2];
    const p2 = state.distancePoints[state.distancePoints.length - 1];
    state.distanceResult = computeDistance(p1, p2);
    drawDimensionGraphics(p1, p2, state.distanceResult);
    updateDistancePanel();
    setStatus('거리 측정 완료. 새 측정은 클릭을 이어서 진행하세요.', 'success');
  } else {
    setStatus('첫 번째 점 선택됨. 두 번째 점을 클릭하세요.', 'info');
  }
}

function updateDistanceFromSelection() {
  if (state.selectedItems.length < 2) return;
  const p1 = state.selectedItems[0].center;
  const p2 = state.selectedItems[1].center;
  state.distanceResult = computeDistance(p1, p2);
  state.distancePoints = [p1.clone(), p2.clone()];
  drawDimensionGraphics(p1, p2, state.distanceResult);
  updateDistancePanel();
}

// ─── 거리 계산 ────────────────────────────────────────────────
function computeDistance(p1, p2) {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const dz = p2.z - p1.z;
  const d3 = Math.sqrt(dx * dx + dy * dy + dz * dz);

  const plane = $('plane-2d-select').value;
  let d2;
  if (plane === 'xy') d2 = Math.sqrt(dx * dx + dy * dy);
  else if (plane === 'xz') d2 = Math.sqrt(dx * dx + dz * dz);
  else d2 = Math.sqrt(dy * dy + dz * dz);

  const u = unitLabel();
  const fmt = (v) => formatNum(toDisplayUnit(v));

  return {
    d3, d2, dx, dy, dz, plane,
    text:
      `거리 측정 결과\n` +
      `3D 거리: ${fmt(d3)} ${u}\n` +
      `${plane.toUpperCase()} 2D 거리: ${fmt(d2)} ${u}\n` +
      `ΔX: ${fmt(Math.abs(dx))} ${u}\n` +
      `ΔY: ${fmt(Math.abs(dy))} ${u}\n` +
      `ΔZ: ${fmt(Math.abs(dz))} ${u}`,
  };
}

// ─── 치수선 그래픽 ────────────────────────────────────────────
function clearDimensionGraphics() {
  while (dimensionGroup.children.length) {
    const c = dimensionGroup.children[0];
    dimensionGroup.remove(c);
    if (c.geometry) c.geometry.dispose();
    if (c.material) c.material.dispose();
  }
}

function drawDimensionGraphics(p1, p2, result) {
  clearDimensionGraphics();

  const lineMat = new THREE.LineBasicMaterial({ color: 0xf59e0b, linewidth: 2 });
  const deltaMat = new THREE.LineDashedMaterial({ color: 0x3b82f6, dashSize: 2, gapSize: 1 });
  const markerGeo = new THREE.SphereGeometry(0.5, 12, 12);
  const markerMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });

  const modelSize = state.overallSize?.raw?.size || new THREE.Vector3(100, 100, 100);
  const markerR = Math.max(modelSize.x, modelSize.y, modelSize.z) * 0.008;

  const m1 = new THREE.Mesh(new THREE.SphereGeometry(markerR, 12, 12), markerMat);
  m1.position.copy(p1);
  const m2 = new THREE.Mesh(new THREE.SphereGeometry(markerR, 12, 12), markerMat);
  m2.position.copy(p2);
  dimensionGroup.add(m1, m2);

  const mainLine = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([p1, p2]),
    lineMat
  );
  dimensionGroup.add(mainLine);

  const u = unitLabel();
  const fmt = (v) => formatNum(toDisplayUnit(v));
  const mid = p1.clone().add(p2).multiplyScalar(0.5);
  addLabel(mid, `${fmt(result.d3)} ${u}`, 'dim-label');

  const plane = result.plane;
  let proj1, proj2;
  if (plane === 'xy') {
    proj1 = new THREE.Vector3(p1.x, p1.y, Math.min(p1.z, p2.z));
    proj2 = new THREE.Vector3(p2.x, p2.y, Math.min(p1.z, p2.z));
  } else if (plane === 'xz') {
    proj1 = new THREE.Vector3(p1.x, Math.min(p1.y, p2.y), p1.z);
    proj2 = new THREE.Vector3(p2.x, Math.min(p1.y, p2.y), p2.z);
  } else {
    proj1 = new THREE.Vector3(Math.min(p1.x, p2.x), p1.y, p1.z);
    proj2 = new THREE.Vector3(Math.min(p1.x, p2.x), p2.y, p2.z);
  }

  const deltaLine = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([proj1, proj2]),
    deltaMat
  );
  deltaLine.computeLineDistances();
  dimensionGroup.add(deltaLine);
  addLabel(proj1.clone().lerp(proj2, 0.5), `2D: ${fmt(result.d2)} ${u}`, 'dim-label delta');

  addLabel(
    p1.clone().lerp(p2, 0.25),
    `ΔX:${fmt(Math.abs(result.dx))}`,
    'dim-label delta'
  );
}

function addLabel(position, text, className) {
  const div = document.createElement('div');
  div.className = className;
  div.textContent = text;
  const label = new CSS2DObject(div);
  label.position.copy(position);
  dimensionGroup.add(label);
}

// ─── R 측정 (원 피팅) ─────────────────────────────────────────
function measureRadius(obj, hitPoint) {
  let points = [];

  if (obj.userData.type === 'edge' && obj.geometry) {
    const pos = obj.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      points.push(new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)));
    }
  } else if (obj.isMesh && obj.geometry) {
    const pos = obj.geometry.attributes.position;
    const step = Math.max(1, Math.floor(pos.count / 80));
    for (let i = 0; i < pos.count; i += step) {
      points.push(new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)));
    }
    if (hitPoint) points.push(hitPoint);
  }

  if (points.length < 4) {
    return {
      success: false,
      text: 'R 추정 실패: 분석할 점이 부족합니다.',
      warn: '선택한 요소에서 충분한 곡선 점을 추출하지 못했습니다.',
    };
  }

  const fit = fitCircle3D(points);
  if (!fit) {
    return {
      success: false,
      text: 'R 추정 실패: 원형 피팅에 실패했습니다.',
      warn: '정확한 CAD R이 아니라 추정값입니다. 원형에 가까운 엣지/면을 선택해주세요.',
    };
  }

  const u = unitLabel();
  const r = toDisplayUnit(fit.radius);
  const errPct = (fit.rmsError / fit.radius) * 100;
  const warn =
    errPct > 15
      ? '정확한 CAD R이 아니라 추정값입니다. 오차가 큽니다.'
      : errPct > 5
        ? '메시 기반 추정값입니다. CAD 원본과 차이가 있을 수 있습니다.'
        : '';

  return {
    success: true,
    radius: fit.radius,
    diameter: fit.radius * 2,
    center: fit.center,
    error: fit.rmsError,
    errorPct: errPct,
    type: obj.userData.type === 'edge' ? 'Edge' : 'Face',
    text:
      `R 측정 결과\n` +
      `반지름 R: ${formatNum(r)} ${u}\n` +
      `직경 D: ${formatNum(r * 2)} ${u}\n` +
      `선택 타입: ${obj.userData.type === 'edge' ? 'Edge' : 'Face'}\n` +
      `피팅 오차: ${formatNum(errPct, 1)}%`,
    warn,
  };
}

function updateRadiusFromSelection() {
  if (state.selectedItems.length === 0) return;
  const item = state.selectedItems[state.selectedItems.length - 1];
  state.radiusResult = measureRadius(item.object, item.center);
  updateRadiusPanel();
}

function fitCircle3D(points) {
  const n = points.length;
  const centroid = new THREE.Vector3();
  points.forEach((p) => centroid.add(p));
  centroid.divideScalar(n);

  // PCA 평면 피팅
  let xx = 0, xy = 0, xz = 0, yy = 0, yz = 0, zz = 0;
  points.forEach((p) => {
    const dx = p.x - centroid.x;
    const dy = p.y - centroid.y;
    const dz = p.z - centroid.z;
    xx += dx * dx; xy += dx * dy; xz += dx * dz;
    yy += dy * dy; yz += dy * dz; zz += dz * dz;
  });

  const cov = [
    [xx, xy, xz],
    [xy, yy, yz],
    [xz, yz, zz],
  ];

  const normal = smallestEigenVector(cov);
  if (!normal) return null;

  const u = new THREE.Vector3(1, 0, 0);
  if (Math.abs(normal.dot(u)) > 0.9) u.set(0, 1, 0);
  const tangent = new THREE.Vector3().crossVectors(normal, u).normalize();
  const bitangent = new THREE.Vector3().crossVectors(normal, tangent).normalize();

  const pts2d = points.map((p) => {
    const d = p.clone().sub(centroid);
    return { x: d.dot(tangent), y: d.dot(bitangent) };
  });

  const circle2d = fitCircle2D(pts2d);
  if (!circle2d) return null;

  const center3d = centroid
    .clone()
    .add(tangent.clone().multiplyScalar(circle2d.cx))
    .add(bitangent.clone().multiplyScalar(circle2d.cy));

  let sumErr = 0;
  points.forEach((p) => {
    const d = p.distanceTo(center3d);
    sumErr += (d - circle2d.r) ** 2;
  });
  const rmsError = Math.sqrt(sumErr / n);

  return { center: center3d, radius: circle2d.r, rmsError, normal };
}

function fitCircle2D(points) {
  const n = points.length;
  if (n < 3) return null;

  let sumX = 0, sumY = 0, sumX2 = 0, sumY2 = 0, sumXY = 0, sumX3 = 0, sumY3 = 0, sumX1Y2 = 0, sumX2Y1 = 0;
  points.forEach(({ x, y }) => {
    const x2 = x * x, y2 = y * y;
    sumX += x; sumY += y;
    sumX2 += x2; sumY2 += y2; sumXY += x * y;
    sumX3 += x2 * x; sumY3 += y2 * y;
    sumX1Y2 += x * y2; sumX2Y1 += x2 * y;
  });

  const C = n * sumX2 - sumX * sumX;
  const D = n * sumXY - sumX * sumY;
  const E = n * sumX3 + n * sumX1Y2 - (sumX2 + sumY2) * sumX;
  const G = n * sumY2 - sumY * sumY;
  const H = n * sumX2Y1 + n * sumY3 - (sumX2 + sumY2) * sumY;

  const denom = C * G - D * D;
  if (Math.abs(denom) < 1e-10) return null;

  const cx = (E * G - H * D) / (2 * denom);
  const cy = (C * H - D * E) / (2 * denom);

  let rSum = 0;
  points.forEach(({ x, y }) => {
    rSum += Math.hypot(x - cx, y - cy);
  });
  const r = rSum / n;

  if (!isFinite(r) || r <= 0) return null;
  return { cx, cy, r };
}

function smallestEigenVector(cov) {
  let v = new THREE.Vector3(1, 1, 1).normalize();
  for (let i = 0; i < 20; i++) {
    const mv = multiplyMatVec3(cov, v);
    if (mv.lengthSq() < 1e-12) return null;
    v = mv.normalize();
  }
  return v;
}

function multiplyMatVec3(m, v) {
  return new THREE.Vector3(
    m[0][0] * v.x + m[0][1] * v.y + m[0][2] * v.z,
    m[1][0] * v.x + m[1][1] * v.y + m[1][2] * v.z,
    m[2][0] * v.x + m[2][1] * v.y + m[2][2] * v.z
  );
}

// ─── 모델 정렬 / 뷰 ───────────────────────────────────────────
function centerAndFitModel(root) {
  const box = new THREE.Box3().setFromObject(root);
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());

  root.position.sub(center);

  const maxDim = Math.max(size.x, size.y, size.z);
  const fov = camera.fov * (Math.PI / 180);
  let dist = maxDim / (2 * Math.tan(fov / 2));
  dist *= 1.4;

  camera.position.set(dist * 0.7, dist * 0.5, dist * 0.9);
  camera.lookAt(0, 0, 0);
  controls.target.set(0, 0, 0);
  controls.update();

  if (gridHelper) {
    const gridSize = Math.ceil(maxDim * 2 / 10) * 10 || 100;
    scene.remove(gridHelper);
    gridHelper = new THREE.GridHelper(gridSize, 20, 0x3b4252, 0x2e3440);
    scene.add(gridHelper);
  }
}

function computeOverallSize() {
  if (!state.modelRoot) return;
  const box = new THREE.Box3().setFromObject(state.modelRoot);
  state.overallSize = bboxToSizeInfo(box);
}

function applyViewStyle() {
  if (!state.modelRoot) return;

  state.modelRoot.traverse((child) => {
    if (!child.isMesh || child.userData.type === 'face') return;
    const mat = child.userData._origMaterial || child.material;
    if (!child.userData._origMaterial) child.userData._origMaterial = mat;

    const m = mat.clone();

    switch (state.viewStyle) {
      case 'wireframe':
        m.wireframe = true;
        m.transparent = false;
        m.opacity = 1;
        break;
      case 'transparent':
        m.wireframe = false;
        m.transparent = true;
        m.opacity = 0.45;
        break;
      default:
        m.wireframe = false;
        m.transparent = false;
        m.opacity = 1;
    }

    if (!state.selectedItems.find((s) => s.object === child)) {
      child.material = m;
    }
  });
}

// ─── UI 패널 업데이트 ─────────────────────────────────────────
function updateModelInfo() {
  const el = $('model-info');
  if (!state.modelRoot) {
    el.innerHTML = '<p class="placeholder">모델이 로드되지 않았습니다.</p>';
    return;
  }

  const count = { solid: 0, face: 0, edge: 0, vertex: 0 };
  state.selectableItems.forEach((o) => {
    if (count[o.userData.type] != null) count[o.userData.type]++;
  });

  el.innerHTML = `
    <div class="info-row"><span class="info-label">파일명</span><span class="info-value">${escapeHtml(state.modelFileName)}</span></div>
    <div class="info-row"><span class="info-label">형식</span><span class="info-value">${state.modelFormat}</span></div>
    <div class="info-row"><span class="info-label">솔리드</span><span class="info-value">${count.solid}</span></div>
    <div class="info-row"><span class="info-label">면</span><span class="info-value">${count.face}</span></div>
    <div class="info-row"><span class="info-label">엣지</span><span class="info-value">${count.edge}</span></div>
    <div class="info-row"><span class="info-label">버텍스</span><span class="info-value">${count.vertex}</span></div>
  `;
}

function updateSelectionPanel() {
  $('selection-count').textContent = state.selectedItems.length;
  const el = $('selection-info');

  if (state.selectedItems.length === 0) {
    el.innerHTML = '<p class="placeholder">선택된 요소가 없습니다.</p>';
    return;
  }

  el.innerHTML = state.selectedItems
    .map(
      (s, i) => `
    <div class="selection-item">
      <div class="item-name">#${i + 1} ${escapeHtml(s.display.name)}</div>
      <div class="item-meta">타입: ${s.display.type}</div>
      <div class="item-meta">중심: ${s.display.center}</div>
      <div class="item-meta">BBox: ${s.display.bbox}</div>
    </div>`
    )
    .join('');
}

function updateSizePanel() {
  const el = $('size-info');
  if (!state.overallSize) {
    el.innerHTML = '<p class="placeholder">모델을 불러오면 자동 계산됩니다.</p>';
    return;
  }
  el.textContent = state.overallSize.text;
}

function updateDistancePanel() {
  const el = $('distance-info');
  if (!state.distanceResult) {
    el.innerHTML = '<p class="placeholder">거리 측정 모드에서 두 점을 선택하세요.</p>';
    return;
  }
  el.textContent = state.distanceResult.text;
}

function updateRadiusPanel() {
  const el = $('radius-info');
  if (!state.radiusResult) {
    el.innerHTML = '<p class="placeholder">R 측정 모드에서 원형 엣지 또는 면을 선택하세요.</p>';
    return;
  }
  el.innerHTML = state.radiusResult.text + (state.radiusResult.warn ? `\n<span class="warn">${state.radiusResult.warn}</span>` : '');
}

function updateAllPanels() {
  updateModelInfo();
  updateSelectionPanel();
  updateSizePanel();
  updateDistancePanel();
  updateRadiusPanel();
}

function getCopyText() {
  const parts = [];
  if (state.modelFileName) parts.push(`[모델] ${state.modelFileName} (${state.modelFormat})`);
  if (state.overallSize) parts.push('[전체 크기]\n' + state.overallSize.text);
  if (state.selectedItems.length) {
    parts.push(`[선택] ${state.selectedItems.length}개`);
    state.selectedItems.forEach((s, i) => {
      parts.push(`  #${i + 1} ${s.display.name} (${s.display.type}) — ${s.display.bbox}`);
    });
  }
  if (state.distanceResult) parts.push('[거리]\n' + state.distanceResult.text);
  if (state.radiusResult?.success) parts.push('[R]\n' + state.radiusResult.text);
  return parts.join('\n\n');
}

// ─── Three.js 초기화 ──────────────────────────────────────────
function initThree() {
  const container = $('viewer-container');

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x1a1d24);

  const w = container.clientWidth;
  const h = container.clientHeight;
  camera = new THREE.PerspectiveCamera(45, w / h, 0.1, 100000);
  camera.position.set(100, 80, 120);

  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(w, h);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  container.appendChild(renderer.domElement);

  labelRenderer = new CSS2DRenderer();
  labelRenderer.setSize(w, h);
  labelRenderer.domElement.style.position = 'absolute';
  labelRenderer.domElement.style.top = '0';
  labelRenderer.domElement.style.pointerEvents = 'none';
  container.appendChild(labelRenderer.domElement);

  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.touches = {
    ONE: THREE.TOUCH.ROTATE,
    TWO: THREE.TOUCH.DOLLY_PAN,
  };
  if (IS_MOBILE) {
    controls.rotateSpeed = 0.6;
    controls.zoomSpeed = 0.8;
    controls.panSpeed = 0.6;
  }

  const ambient = new THREE.AmbientLight(0xffffff, 0.45);
  const hemi = new THREE.HemisphereLight(0xb1c8f0, 0x2a3040, 0.55);
  const dir1 = new THREE.DirectionalLight(0xffffff, 0.9);
  dir1.position.set(80, 120, 60);
  const dir2 = new THREE.DirectionalLight(0x8899bb, 0.4);
  dir2.position.set(-60, -40, -80);
  const dir3 = new THREE.DirectionalLight(0xffeedd, 0.25);
  dir3.position.set(0, -80, 100);
  scene.add(ambient, hemi, dir1, dir2, dir3);

  gridHelper = new THREE.GridHelper(200, 20, 0x3b4252, 0x2e3440);
  scene.add(gridHelper);

  axesHelper = new THREE.AxesHelper(50);
  scene.add(axesHelper);

  dimensionGroup = new THREE.Group();
  dimensionGroup.name = 'Dimensions';
  scene.add(dimensionGroup);

  highlightGroup = new THREE.Group();
  scene.add(highlightGroup);

  raycaster = new THREE.Raycaster();
  raycaster.params.Line = { threshold: IS_MOBILE ? 6 : 3 };
  raycaster.params.Points = { threshold: IS_MOBILE ? 5 : 2 };
  mouse = new THREE.Vector2();

  window.addEventListener('resize', onResize);
  renderer.domElement.addEventListener('pointerdown', onPointerDown);
}

function onResize() {
  const container = $('viewer-container');
  const w = container.clientWidth;
  const h = container.clientHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  labelRenderer.setSize(w, h);
}

function animate() {
  requestAnimationFrame(animate);
  controls.update();
  renderer.render(scene, camera);
  labelRenderer.render(scene, camera);
}

// ─── UI 이벤트 ────────────────────────────────────────────────
function setMobilePanel(panel) {
  document.body.classList.remove('mobile-panel-tools', 'mobile-panel-viewer', 'mobile-panel-info');
  document.body.classList.add(`mobile-panel-${panel}`);
  document.querySelectorAll('.mobile-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.panel === panel);
  });
  if (panel === 'viewer') {
    requestAnimationFrame(onResize);
  }
}

function initMobileUI() {
  if (!window.matchMedia('(max-width: 900px)').matches) return;

  setMobilePanel('viewer');
  document.querySelectorAll('.mobile-tab').forEach((btn) => {
    btn.addEventListener('click', () => setMobilePanel(btn.dataset.panel));
  });

  window.matchMedia('(max-width: 900px)').addEventListener('change', (e) => {
    if (e.matches) setMobilePanel('viewer');
    else {
      document.body.classList.remove('mobile-panel-tools', 'mobile-panel-viewer', 'mobile-panel-info');
    }
    onResize();
  });
}

function initUI() {
  initMobileUI();
  $('btn-open-file').addEventListener('click', () => $('file-input').click());

  $('file-input').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      await loadModelFile(file);
    } catch (_) {
      /* status already set */
    }
    e.target.value = '';
  });

  const dropZone = $('drop-zone');
  dropZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropZone.classList.add('dragover');
  });
  dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragover'));
  dropZone.addEventListener('drop', async (e) => {
    e.preventDefault();
    dropZone.classList.remove('dragover');
    const file = e.dataTransfer.files[0];
    if (!file) return;
    try {
      await loadModelFile(file);
    } catch (_) {}
  });

  document.querySelectorAll('.btn-mode').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.btn-mode').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.mode = btn.dataset.mode;
      $('current-mode-badge').textContent = MODE_LABELS[state.mode] || state.mode;

      if (state.mode === 'distance') {
        state.distancePoints = [];
        clearDimensionGraphics();
        setStatus('거리 측정: 모델 위 두 점을 클릭하세요.', 'info');
      } else if (state.mode === 'radius') {
        setStatus('R 측정: 원형 엣지 또는 곡면을 선택하세요.', 'info');
      } else if (state.mode === 'overall') {
        computeOverallSize();
        updateSizePanel();
        setStatus('전체 사이즈가 우측 패널에 표시됩니다.', 'info');
      } else if (state.mode === 'navigate') {
        setStatus('화면 이동/회전 모드 — 마우스 드래그로 회전, 휠로 확대/축소', 'info');
      } else {
        setStatus('선택 모드 — 클릭하여 요소를 선택하세요. Shift+클릭으로 다중 선택.', 'info');
      }
    });
  });

  document.querySelectorAll('input[name="pick-target"]').forEach((radio) => {
    radio.addEventListener('change', () => {
      state.pickTarget = document.querySelector('input[name="pick-target"]:checked').value;
    });
  });

  $('btn-clear-selection').addEventListener('click', () => {
    clearSelection();
    setStatus('선택이 해제되었습니다.', 'info');
  });

  $('btn-fit').addEventListener('click', () => {
    if (state.modelRoot) {
      centerAndFitModel(state.modelRoot);
      setStatus('화면 맞춤 완료', 'success');
    }
  });

  $('btn-solid').addEventListener('click', () => {
    state.viewStyle = 'solid';
    applyViewStyle();
    setActiveViewBtn('btn-solid');
  });

  $('btn-wireframe').addEventListener('click', () => {
    state.viewStyle = 'wireframe';
    applyViewStyle();
    setActiveViewBtn('btn-wireframe');
  });

  $('btn-transparent').addEventListener('click', () => {
    state.viewStyle = 'transparent';
    applyViewStyle();
    setActiveViewBtn('btn-transparent');
  });

  $('btn-axes').addEventListener('click', () => {
    axesHelper.visible = !axesHelper.visible;
    $('btn-axes').classList.toggle('active', axesHelper.visible);
  });

  $('btn-grid').addEventListener('click', () => {
    gridHelper.visible = !gridHelper.visible;
    $('btn-grid').classList.toggle('active', gridHelper.visible);
  });

  $('bg-color').addEventListener('input', (e) => {
    scene.background = new THREE.Color(e.target.value);
  });

  $('unit-select').addEventListener('change', (e) => {
    state.unit = e.target.value;
    computeOverallSize();
    updateAllPanels();
    if (state.distanceResult && state.distancePoints.length >= 2) {
      state.distanceResult = computeDistance(state.distancePoints[0], state.distancePoints[1]);
      updateDistancePanel();
    }
    if (state.selectedItems.length) {
      state.selectedItems = state.selectedItems.map((s) => buildSelectionInfo(s.object));
      updateSelectionPanel();
    }
  });

  $('plane-2d-select').addEventListener('change', () => {
    if (state.distanceResult && state.distancePoints.length >= 2) {
      state.distanceResult = computeDistance(state.distancePoints[0], state.distancePoints[1]);
      drawDimensionGraphics(state.distancePoints[0], state.distancePoints[1], state.distanceResult);
      updateDistancePanel();
    }
  });

  $('btn-copy-measurements').addEventListener('click', async () => {
    const text = getCopyText();
    if (!text) {
      setStatus('복사할 측정값이 없습니다.', 'warning');
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      setStatus('측정값이 클립보드에 복사되었습니다.', 'success');
    } catch {
      setStatus('클립보드 복사에 실패했습니다.', 'error');
    }
  });
}

function setActiveViewBtn(id) {
  ['btn-solid', 'btn-wireframe', 'btn-transparent'].forEach((bid) => {
    $(bid).classList.toggle('active', bid === id);
  });
}

// ─── 시작 ─────────────────────────────────────────────────────
initThree();
initUI();
animate();

// OCCT 백그라운드 프리로드
initOcct()
  .then(() => checkConvertServer())
  .catch(() => checkConvertServer());

async function checkConvertServer() {
  if (IS_GITHUB_PAGES || IS_MOBILE) {
    setStatus(
      IS_MOBILE
        ? '준비 완료. IGES/STEP/STL/OBJ/GLB 업로드 가능 (iPhone Safari)'
        : '준비 완료. IGES/STEP/STL/OBJ/GLB 지원 (x_t는 PC 로컬 전용)',
      'success'
    );
    return;
  }

  try {
    const r = await fetch(`${CONVERT_SERVER}/health`, { signal: AbortSignal.timeout(2000) });
    const info = await r.json();
    if (info.nx_installed) {
      setStatus('준비 완료. x_t 변환 서버 + IGES/STEP WASM 준비됨.', 'success');
    } else {
      setStatus('준비 완료. x_t 변환 서버 실행 중 (NX 미감지).', 'warning');
    }
  } catch {
    setStatus('준비 완료. x_t 사용 시: start.bat 또는 python start.py 실행', 'info');
  }
}