# CAD 모델 로더 확장 가이드

이 폴더는 향후 커스텀 파일 로더 및 변환 모듈을 추가하기 위한 확장 지점입니다.

현재 버전에서는 `app.js` 내에 로더가 통합되어 있으며, 아래 우선순위로 파일을 처리합니다.

## 지원 우선순위

1. `.x_t` / Parasolid — 로컬 NX 변환 서버 → VRML(색상 포함)
2. `.iges` / `.igs` — occt-import-js (WASM)
3. `.step` / `.stp` — occt-import-js (WASM)
4. `.stl` — Three.js STLLoader
5. `.obj` — Three.js OBJLoader
6. `.glb` / `.gltf` — Three.js GLTFLoader

## x_t (Parasolid) 연동 — 구현 완료

`app.js`의 `loadXTFile()`이 `http://127.0.0.1:8766/convert/xt` 로컬 서버를 호출합니다.

1. `python server/convert_server.py` 실행 (또는 `start_xt_server.bat`)
2. Siemens NX가 x_t → VRML(.wrl, 재질/색상 포함)로 변환
3. Three.js `VRMLLoader`로 컬러 모델 표시

서버 코드: `server/convert_server.py`, `server/xt_converter.py`, `server/nx_export_step.py`

## IGES 연동

`app.js`의 `loadIGESFile(file)` 함수는 기본적으로 occt-import-js WASM을 사용합니다.

WASM 로딩이 실패하는 환경에서는 서버 변환 API로 대체할 수 있습니다.

```javascript
async function loadIGESFile(file) {
  const formData = new FormData();
  formData.append('file', file);

  const response = await fetch('https://your-server.com/api/convert/iges-to-gltf', {
    method: 'POST',
    body: formData,
  });

  const glbBlob = await response.blob();
  return loadGLTFFromBlob(glbBlob, file.name);
}
```

## 커스텀 로더 추가 예시

`loaders/my-loader.js` 파일을 추가한 뒤 `index.html`에서 import 하거나 `app.js`에 통합합니다.

```javascript
// loaders/my-loader.js
export async function loadCustomFormat(arrayBuffer, fileName) {
  // 1. 파싱 또는 변환
  // 2. THREE.Group 반환
  const root = new THREE.Group();
  root.name = fileName;
  return root;
}
```

## occt-import-js 배포 참고

GitHub Pages에서 WASM 파일은 CDN 경로가 필요합니다.

```javascript
occtimportjs({
  locateFile: (path) =>
    `https://cdn.jsdelivr.net/npm/occt-import-js@0.0.23/dist/${path}`,
});
```

로컬 테스트 시 `python -m http.server` 로 정적 서버를 사용하세요. `file://` 프로토콜에서는 WASM 로딩이 차단될 수 있습니다.