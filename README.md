<div align="center">

# dsh-3d-viewer

**3D model viewer for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) — open GLB, GLTF, OBJ, STL, PLY, FBX, DAE, 3MF, VOX, PCD, XYZ and 3DS files right in the right Sidebar, rendered with [three.js](https://threejs.org/).**

[![Platform: DSH Web plugin](https://img.shields.io/badge/platform-DSH_Web_plugin-2563eb)](https://github.com/pinion05/dsh-3d-viewer)
[![DSH: ^0.3.0-rc.3](https://img.shields.io/badge/DSH-%5E0.3.0--rc.3-1f6feb)](./package.json)
[![Version: 1.1.0](https://img.shields.io/badge/version-1.1.0-blue)](../../releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-green)](./LICENSE)
[![Formats: 12](https://img.shields.io/badge/formats-12-8b5cf6)](#-supported-formats)

</div>

<table>
<tr>
<td width="360" valign="top"><img src="docs/screenshot.png" width="340" alt="DamagedHelmet.glb open in the DSH right Sidebar: PBR helmet on a grid, floating toolbar, details card"></td>
<td valign="top">

**Open a model the way you open any file** — from the workspace *Files* tree, a file reference in the chat, or a deliverable's *Open* action. The viewer claims every 3D suffix, so nothing else gets in the way.

**Orbit, pan, zoom** · auto-framed on open, zoom toward the cursor, drag to rotate, right-drag to pan.

**Floating toolbar** — reset view, auto-rotate, wireframe, grid, play animation, details.

**Details card** — format, file size, meshes, vertices, triangles, materials, textures, animations and model size.

**Side files just work** — glTF `.bin` buffers and textures, OBJ `.mtl` libraries and their textures are read from the model's folder and watched for changes; Draco and Meshopt compressed glTF decode locally with **no download**.

**Light on the page** — the three.js chunk (≈1.3 MB) loads only when the first 3D file opens, renders on demand (no GPU work while idle), follows the light/dark theme, and releases everything on close.

</td>
</tr>
</table>

## ✨ Features

- **12 formats**, one viewer: glTF 2.0 (`glb`/`gltf`), Wavefront OBJ (+MTL), STL, PLY, Autodesk FBX, Collada DAE, 3MF, MagicaVoxel VOX, PCD, XYZ, 3DS.
- **PBR out of the box** — image-based lighting, tone mapping, sRGB output; vertex colours and point clouds sized to the model; animation clips play with one click.
- **Missing files are warnings, not failures** — a texture the Host cannot read becomes a placeholder and is listed in a dismissible banner; KTX2 models get a clear message.
- **Localised UI** — English, 한국어, 中文, 日本語.
- **Read-only by design** — registers no agent tool and changes no files.

## 📦 Supported formats

| Format | Suffixes | Materials / textures | Notes |
|---|---|---|---|
| glTF 2.0 | `.glb` `.gltf` | PBR, embedded or external | Draco & Meshopt decoders embedded; external `.bin` and images read from the folder |
| Wavefront | `.obj` | `.mtl` Phong + textures | `mtllib` and texture files resolved from the folder |
| Stereolithography | `.stl` | — | Binary and ASCII; theme-adopting default material |
| Polygon File Format | `.ply` | vertex colours | Mesh with faces, point cloud without |
| Autodesk FBX | `.fbx` | Phong, embedded textures | External textures matched by file name; animations play |
| Collada | `.dae` | Phong + textures | Animations play |
| 3D Manufacturing | `.3mf` | — | |
| MagicaVoxel | `.vox` | palette colours | |
| Point clouds | `.pcd` `.xyz` | vertex colours | Rendered as points |
| 3D Studio | `.3ds` | textures | Z-up corrected |

Not supported yet: KTX2/Basis compressed textures (clear error), STEP and IGES.

## 📸 Screenshots

Taken from the running GUI while verifying the plugin (profile `web`, DSH 0.3.0-rc.3):

<img src="docs/verify/gui-verification.jpg" width="860" alt="Six viewer screenshots: Duck.glb, DamagedHelmet.glb, Duck.gltf with external buffer and texture, cube.obj with material library, Draco Box.gltf, sphere-points.ply">

## 🚀 Install

**Requirements:** DeepSeek Harness `^0.3.0-rc.3` with the Web GUI.

### With Plugin Manager

**Plugins → Add plugin**, then enter the Git spec:

```
github:pinion05/dsh-3d-viewer
```

The build outputs are committed, so the install needs no build step; approve the prompt, then reload the page if the Plugins page asks for it.

Or from a shell, without the Plugins page:

```bash
dsh plugin --profile web add https://github.com/pinion05/dsh-3d-viewer.git
```

### Manual (linked directory)

```bash
git clone https://github.com/pinion05/dsh-3d-viewer.git ~/dsh-3d-viewer
```

1. In `~/.dsh/profiles/web/package.json`:
   - `dependencies`: `"@local/dsh-3d-viewer": "link:~/dsh-3d-viewer"`
   - `dsh.profile.bundles`: add `"@local/dsh-3d-viewer"`
2. In the profile directory: `pnpm install`
3. `systemctl --user restart dsh-web`, then hard-refresh the browser.

### Together with `dsh-better-sidebar`

<img src="docs/verify/better-sidebar-integration.png" width="860" alt="The viewer inside a dsh-better-sidebar editor tab: four model tabs, the three.js toolbar and the DamagedHelmet details card">

When `dsh-better-sidebar` is installed, this plugin registers a **file viewer** through that plugin's public `ctx.betterSidebar.registerFileViewer` API. Opening a model from better-sidebar's Files tree (or a chat file link) renders it inside better-sidebar's browser editor tab: the editor's own header and reload button, plus this viewer's toolbar and details card. The viewer is listed in better-sidebar's file-previewer settings and can be switched off there.

While that viewer is registered, this plugin's own DSH tab type stands down, so better-sidebar keeps owning the file tab. Without better-sidebar (or if its service is switched off) the plugin falls back to its native DSH tab type, which claims 3D file addresses at the `extension` band with whole-address globs (`dsh-resource://file/**/*.glb`, …). A type that names the file kind outranks the built-in document preview (`fallback` band); if another plugin holds all file addresses at the same band, the longer matched pattern wins. Nothing is disabled, and every other file opens exactly as before.

<sub>Already-open tabs keep the view chosen at open time — close and reopen the model once after installing or updating.</sub>

## 🖱 Usage

1. Open a model file — *Files* page in the right Sidebar, a chat file reference, or a deliverable's *Open* action. The **3D viewer** opens automatically.
2. Drag to rotate · right-drag to pan · scroll to zoom (toward the cursor). **Reset view** restores the framing.
3. Toggle **Auto-rotate**, **Wireframe**, **Grid**, **Play animation** (when the model has clips) and **Details** in the floating toolbar.
4. Edit a texture or the model and save — the tab reloads it; **↻** in the header reloads by hand.

## 🧩 How it plugs into DSH

For plugin authors curious about the wiring:

- **better-sidebar viewer** — when `ctx.betterSidebar` is available, `registerFileViewer({ id, exts, fetchStrategy: 'custom', load, component })` is registered inside `ctx.inject(['betterSidebar'], …)`. The loader reads the model through `remote.workspaceFiles.readBytes` and the component renders the same lazy body; the viewer's theme subscription follows `theme/change`. Cleanup happens when the service or this plugin goes away.
- **Tab type** — without better-sidebar, `ctx.sidebarRightTabs.register({ kind: '3d-model', patterns: ['dsh-resource://file/**/*.glb', …], priority: 'extension' })`. A type that names the file kind outranks the built-in document preview (`fallback`) and editor plugins holding all addresses in the same band; ranking is band → matched-pattern length → registration order.
- **Document preview implementation** under the same id (`ctx.documentPreviews.register`, `loading: 'bytes-complete'`), so the built-in preview uses the same body where it owns the address.
- **Lazy package-local chunk** — `client.js` (16 KB) registers the bodies and requests `client.3d.js` (three.js + loaders + Draco/Meshopt decoders) through `require.async` on first use; the module system serves it from the package directory.
- **Side files** — the body pre-scans glTF manifests and MTL files, reads references through `remote.workspaceFiles.readBytes({ baseFile })`, publishes Blob URLs, and maps them synchronously with a `LoadingManager` URL modifier; each read file is registered as a preview dependency so the tab auto-refreshes.
- **Theme** — colours come from `--dsw-alias-*` tokens, composited over the backdrop, so the grid and default material follow light/dark.

## 🧪 Samples and development

```bash
npm install            # three, esbuild, react (dev only; React comes from the page's module table)
npm run build          # → client.js, client.3d.js (esbuild, wrapped as module-loader registrations)
npm run samples        # download the Khronos glTF sample models into samples/khronos/ (not committed)
npm test               # Node smoke test + every sample loaded through the plugin's own loadModel
```

The smoke test covers manifests, reference publishing, the URL modifier, Draco decoding in a real worker thread and every pure-JavaScript loader path; WebGL is not exercised there.

```
index.js            Host half (no-op: everything runs in the browser)
client.js           Client entry: locale, tab type, preview registration, slot registrations
client.3d.js        Lazy chunk: three.js, loaders, the document and tab bodies
src/                Sources (entry.js, gate.jsx, tab-gate.jsx, chunk-gate.jsx, body.jsx, tab-body.jsx,
                    viewer.js, load.js, shared/)
scripts/            fetch-samples.mjs
test/               smoke.mjs, samples.mjs
docs/               screenshot, verification sheet, Plugin Manager detail image
locale/             Plugin Manager titles (en, ko, zh, ja)
```

## ⚠️ Limitations

- Files above the workspace read cap (`maxFileBytes`, 32 MiB by default in `dsh-api-workspace-files`) are refused by the preview before reaching the viewer.
- FBX and DAE external textures are resolved by scanning the file for image names and matching on the file name — best effort, reported as warnings when missing.
- KTX2/Basis textures are not decoded; STEP/IGES are not parsed.
- The viewer is read-only; it registers no agent tool.

## 🇰🇷 한국어

**DSH 우측 사이드바에서 바로 3D 모델을 보는 플러그인.** 파일 트리·채팅 파일 참조·결과물의 열기 동작 어디서든 `.glb` `.gltf` `.obj` `.stl` `.ply` `.fbx` `.dae` `.3mf` `.vox` `.pcd` `.xyz` `.3ds` 파일을 열면 3D 뷰어가 자동으로 열립니다.

- 드래그 회전 · 오른쪽 드래그 이동 · 스크롤 줌, 열 때 자동 프레이밍
- 툴바: 보기 초기화 · 자동 회전 · 와이어프레임 · 그리드 · 애니메이션 재생 · 상세 정보(메시/정점/삼각형/재질/텍스처/크기)
- glTF 외부 버퍼·텍스처, OBJ 재질 라이브러리와 텍스처를 모델 폴더에서 읽고 변경 감시 · Draco/Meshopt 추가 다운로드 없이 디코딩
- three.js 청크는 3D 파일을 처음 열 때만 로드, 사용하지 않을 때 GPU 사용 0, 라이트/다크 테마 연동

**dsh-better-sidebar 설치 환경**: 이 플러그인은 better-sidebar의 공개 `registerFileViewer` API로 3D 파일 뷰어를 등록하므로, 모델이 better-sidebar 에디터 탭 안에서 열리고 설정 목록에서 켜고 끌 수 있습니다. 그동안 자체 DSH 탭 타입은 양보합니다. better-sidebar가 없으면 네이티브 탭 타입으로 대체합니다. 설치·업데이트 후 이미 열린 탭은 닫고 다시 여세요.

**설치**: Plugins → Add plugin 에 `github:pinion05/dsh-3d-viewer` 입력 (빌드 산물 포함이라 빌드 불필요). 수동 설치는 위의 Manual 항목 참조.
**한계**: KTX2 압축 텍스처·STEP/IGES 미지원, 워크스페이스 읽기 상한(기본 32 MiB) 초과 파일은 미리보기가 거부.

## 📝 Versions

- **1.1.0** (2026-12-23)
  - Integrates with `dsh-better-sidebar`: registers a 3D file viewer through its public `registerFileViewer` API when that plugin is present, and renders in its editor tab. Without better-sidebar the native DSH tab and document-preview seats remain.
  - Verified in an isolated DSH 0.3.0-rc.3 profile with `dsh-better-sidebar` 0.35.1 and again without it: GLB, GLTF, OBJ (+MTL+PNG), STL, PLY, XYZ, animation toggling and Draco decoding exercised; the Sketchfab `alphaMode: BLEND` surface issue and the animation-toggle blank-tab issue are covered by the 1.0.1 fixes.
- **1.0.1** (2026-12-19)
  - Surfaces no longer look transparent or torn on Sketchfab-style exports: materials declared `alphaMode: BLEND` whose pixels are actually opaque (fully transparent texels under 1%) are drawn opaque again, with depth writes. Genuinely transparent models are untouched.
  - Toggling **Play animation** while a clip plays no longer blanks the tab until reload (`AnimationAction` has no `pause()`); every viewer call now reports through a dismissable status instead of throwing into React, a body boundary offers Retry, and the frame loop survives a failing frame.
- **1.0.0** (2026-12-18): first release, verified in the running Web GUI.

## 📄 License

[MIT](./LICENSE) © 2026 pinion05

Bundled third-party software: [three.js](https://github.com/mrdoob/three.js) (MIT) with its example loaders, the [Draco](https://github.com/google/draco) decoder (Apache-2.0) and [fflate](https://github.com/101arrowz/fflate) (MIT). Sample models fetched by `npm run samples` keep their own licenses — see [samples/README.md](./samples/README.md).
