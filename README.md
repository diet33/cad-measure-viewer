# CAD 측정 뷰어

설치 없이 브라우저에서 CAD 3D 모델을 열고, 크기·거리·R 치수를 측정할 수 있는 웹 기반 CAD 유틸리티입니다.  
GitHub Pages에 올려 정적 웹앱으로 바로 실행할 수 있습니다.

## 프로그램 소개

Three.js 기반 3D 뷰어로 CAD 모델을 시각화하고, 솔리드/면/엣지/버텍스 선택, 전체 Bounding Box 측정, 두 점 간 거리 측정, 원형 엣지·곡면 R 추정 기능을 제공합니다.

IGES/STEP/STL/OBJ/GLB는 **브라우저에서 로컬로** 해석합니다.  
**x_t(.x_t)** 는 Parasolid 전용 포맷이라 로컬 **NX 변환 서버**(`127.0.0.1:8766`)로만 변환되며, 파일은 외부 인터넷으로 전송되지 않습니다.

## 지원 파일 형식 (우선순위)

| 순위 | 확장자 | 지원 상태 |
|------|--------|-----------|
| 1 | `.x_t` | **로컬 NX 변환 서버** → VRML(색상 포함) 자동 변환 |
| 2 | `.iges`, `.igs` | occt-import-js WASM |
| 3 | `.step`, `.stp` | occt-import-js WASM |
| 4 | `.stl` | Three.js STLLoader |
| 5 | `.obj` | Three.js OBJLoader |
| 6 | `.glb`, `.gltf` | Three.js GLTFLoader |

x_t는 **반드시 변환 서버를 실행한 상태**에서 업로드하면 자동으로 NX → VRML 변환 후 컬러 모델로 표시됩니다.  
서버 없이는 IGES(.iges/.igs)를 차선 형식으로 사용하세요.

### x_t 사용 방법 (Siemens NX 필요)

**원클릭 실행 (권장):**

```powershell
cd D:\3d_cad_viewer
start.bat
```

또는 한 터미널에서 두 서버를 함께 관리:

```powershell
python start.py
```

`start.bat`은 x_t 변환 서버(8766) + 웹 서버(8080)를 자동 시작하고 브라우저를 엽니다.

변환 서버만 따로 실행: `start_xt_server.bat`  
변환 서버 상태 확인: `http://127.0.0.1:8766/health`

## 주요 기능

### 3D 뷰어
- 회전 / 확대·축소 / 이동 (OrbitControls)
- 화면 맞춤, 솔리드 / 와이어프레임 / 반투명 보기
- 축·그리드 표시, 배경색 변경
- 모델 중심 자동 정렬, 전체 크기 자동 계산

### 선택
- 솔리드 / 서피스(면) / 엣지 / 버텍스 선택
- 클릭 선택, Shift+클릭 다중 선택
- 선택 요소 노란색/주황색 강조, 선택 목록 패널

### 측정
- **전체 사이즈**: X/Y/Z 길이, Min/Max/Center (mm 기본)
- **거리 측정**: 3D 거리, XY/XZ/YZ 2D 거리, ΔX/ΔY/ΔZ, 치수선·마커·라벨
- **R 측정**: 원형 엣지·곡면 3D 원 피팅 기반 반지름/직경 추정, 오차율 표시

### 측정 모드
1. 선택 모드
2. 거리 측정 모드
3. R 측정 모드
4. 전체 사이즈 모드
5. 화면 이동/회전 모드

## GitHub Pages 배포 방법

### 1. 저장소 생성 및 업로드

아래 파일을 저장소 루트에 업로드합니다.

```
cad-measure-viewer/   (또는 저장소 루트)
├─ index.html
├─ style.css
├─ app.js
├─ loaders/
│  └─ README.md
└─ README.md
```

### 2. GitHub Pages 활성화

#### 방법 A: GitHub Actions (권장)

`.github/workflows/deploy.yml` 이 포함되어 있습니다.

1. 저장소 **Settings** → **Pages**
2. **Source** 를 `GitHub Actions` 로 선택
3. `main` 브랜치에 push

```bash
git add .
git commit -m "Deploy CAD measure viewer"
git push origin main
```

#### 방법 B: 브랜치 직접 배포

1. **Settings** → **Pages**
2. Branch: `main`, Folder: `/ (root)`
3. Save

### 3. 접속

```
https://diet33.github.io/cad-measure-viewer/
```

### iPhone / iPad 사용

1. Safari에서 위 주소 접속
2. 공유 버튼 → **홈 화면에 추가** (PWA처럼 사용)
3. 하단 **도구 / 뷰어 / 측정** 탭으로 패널 전환
4. **파일 앱**에서 IGES/STEP/STL/OBJ/GLB 선택 → **공유** → Safari에서 열린 뷰어로 업로드

> **x_t는 PC 로컬 전용** (NX 변환 서버 필요). iPhone에서는 IGES/STEP/STL 등을 사용하세요.

### 로컬 테스트

```powershell
start.bat
```

또는 x_t 없이 웹만:

```bash
python -m http.server 8080
```

브라우저에서 `http://localhost:8080` 접속

> `file://` 로 직접 열면 WASM·ES Module이 차단될 수 있으므로 로컬 서버 사용을 권장합니다.

## 사용 방법

1. **파일 열기** 버튼 또는 드래그 앤 드롭으로 모델 업로드
2. 좌측 **측정 모드** 버튼으로 작업 모드 선택
3. **선택 대상**(솔리드/면/엣지/버텍스) 설정 후 모델 클릭
4. 우측 패널에서 모델 정보·선택·크기·거리·R 측정값 확인
5. **측정값 복사** 버튼으로 클립보드에 복사

### 거리 측정
- 거리 측정 모드에서 모델 위 두 점을 순서대로 클릭
- 2D 거리 기준(XY/XZ/YZ)은 좌측 하단에서 변경

### R 측정
- R 측정 모드에서 원형에 가까운 엣지 또는 곡면 선택
- 메시 기반 추정값이며, 오차가 크면 경고 메시지 표시

## x_t 변환 서버 구조

| 파일 | 역할 |
|------|------|
| `server/convert_server.py` | HTTP 서버 (포트 8766), `POST /convert/xt` |
| `server/xt_converter.py` | NX `run_journal.exe` 호출 래퍼 |
| `server/nx_export_step.py` | NX Journal: x_t → VRML(색상) / STL 폴백 |
| `start_xt_server.bat` | 변환 서버 원클릭 실행 |

**요구 사항:** Siemens NX 10 이상 (Windows, `C:\Program Files\Siemens\NX 10.0` 등)

GitHub Pages 정적 배포만으로는 x_t 변환 불가 — 로컬에서 변환 서버 + 웹 서버를 함께 실행해야 합니다.

## 향후 개선 방향

- [ ] NX 없는 환경용 대체 변환기 (FreeCAD/CadEx 등)
- [ ] IGES/STEP B-Rep 면·엣지 정확 선택 (occt-import-js brep_faces 활용 강화)
- [ ] 각도 측정, 면 간 치수
- [ ] 단위 자동 감지 (모델 메타데이터)
- [ ] 측정 결과 PDF/CSV보내기
- [ ] 대용량 모델 LOD / progressive loading

## 서버 변환 API (이미 연동됨)

`app.js`의 `loadXTFile()`이 `http://127.0.0.1:8766/convert/xt`로 x_t를 전송하고, VRML/STL 결과를 Three.js에 로드합니다.

## 사용 라이브러리

| 라이브러리 | 용도 |
|-----------|------|
| [Three.js](https://threejs.org/) | 3D 렌더링, 로더 |
| [occt-import-js](https://github.com/kovacsv/occt-import-js) | IGES/STEP WASM 해석 |

## 주의사항

- **파일 크기**: 150MB 이하 권장. 더 큰 모델은 브라우저 메모리 부족 가능성 있음
- **R 측정**: STL/OBJ 등 메시 파일은 근사 추정값이며, 정밀 CAD R값과 다를 수 있음
- **브라우저**: Chrome, Edge, Firefox 최신 버전 권장
- **WASM**: IGES/STEP 최초 로드 시 occt-import-js WASM 다운로드로 시간 소요

## 파일 구조

```
project-root/
├─ index.html
├─ style.css
├─ app.js
├─ start.bat
├─ start.py
├─ start_xt_server.bat
├─ server/
│  ├─ convert_server.py
│  ├─ xt_converter.py
│  └─ nx_export_step.py
├─ loaders/
│  └─ README.md
├─ README.md
├─ .nojekyll
└─ .github/workflows/deploy.yml
```

---

MIT License · 자유롭게 사용·수정·배포할 수 있습니다.