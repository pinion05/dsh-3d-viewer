# Samples

Every file here opens in the **3D viewer** from the DSH right Sidebar **Files** page (or as a chat file reference).

## Generated for this repo (committed)

| File | Format | Shows |
|---|---|---|
| `cube.obj` (+ `cube.mtl`, `checker.png`) | OBJ with a material library and an external texture | Side files read from the model's folder; the texture appears without interaction |
| `cube.stl`, `tetra.stl` | Binary and ASCII STL | Faceted mesh with the theme-adopting default material |
| `sphere-points.ply` | PLY without faces | Point cloud with vertex colours |
| `helix.xyz` | XYZ point cloud | Double helix rendered as points |

## Khronos glTF Sample Assets (downloaded, not committed)

```bash
npm run samples
```

| File (under `khronos/`) | Shows |
|---|---|
| `Duck.glb` | GLB with an embedded texture |
| `Duck-external/Duck.gltf` (+ `Duck0.bin`, `DuckCM.png`) | External buffer and texture resolved from the folder |
| `Box-draco/Box.gltf` (+ `Box.bin`) | Draco-compressed geometry, decoded by the plugin's embedded decoder |
| `DamagedHelmet.glb` | PBR materials with five embedded textures |
| `BrainStem.glb` | Skeletal animation clip |

Source: https://github.com/KhronosGroup/glTF-Sample-Assets — each model keeps its own license (see `khronos/LICENSE-*.md`): Duck © 2006 Sony (SCEA Shared Source License 1.0), Box © 2017 Cesium (CC BY 4.0), DamagedHelmet © 2018 ctxwing (CC BY 4.0), BrainStem © 2017 Smith Micro Software, Inc. (Poser EULA). They are local test inputs only.

## Validate from the shell

```bash
npm run test:samples
```

loads every sample through the same `loadModel` the browser chunk runs (the Draco decoder runs in a real worker thread), so a broken sample or a loader regression is reported per file.
