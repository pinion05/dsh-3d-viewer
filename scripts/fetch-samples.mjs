/**
 * Download the Khronos glTF Sample Assets used by `npm run test:samples` into
 * `samples/khronos/`. Each model keeps its own license (recorded in the
 * LICENSE-*.md notes beside it), so these binaries are not committed.
 *
 *   node scripts/fetch-samples.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const BASE = 'https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models'
const FILES = [
  ['Duck/glTF-Binary/Duck.glb', 'khronos/Duck.glb'],
  ['Duck/glTF/Duck.gltf', 'khronos/Duck-external/Duck.gltf'],
  ['Duck/glTF/Duck0.bin', 'khronos/Duck-external/Duck0.bin'],
  ['Duck/glTF/DuckCM.png', 'khronos/Duck-external/DuckCM.png'],
  ['DamagedHelmet/glTF-Binary/DamagedHelmet.glb', 'khronos/DamagedHelmet.glb'],
  ['BrainStem/glTF-Binary/BrainStem.glb', 'khronos/BrainStem.glb'],
  ['Box/glTF-Draco/Box.gltf', 'khronos/Box-draco/Box.gltf'],
  ['Box/glTF-Draco/Box.bin', 'khronos/Box-draco/Box.bin'],
  ['Duck/README.md', 'khronos/LICENSE-Duck.md'],
  ['DamagedHelmet/README.md', 'khronos/LICENSE-DamagedHelmet.md'],
  ['BrainStem/README.md', 'khronos/LICENSE-BrainStem.md'],
  ['Box/README.md', 'khronos/LICENSE-Box.md'],
]

let failed = 0
for (const [remote, local] of FILES) {
  const target = resolve(root, 'samples', local)
  mkdirSync(dirname(target), { recursive: true })
  const response = await fetch(`${BASE}/${remote}`)
  if (!response.ok) {
    failed++
    console.error(`✗ ${remote}: HTTP ${response.status}`)
    continue
  }
  writeFileSync(target, Buffer.from(await response.arrayBuffer()))
  console.log(`✓ ${local}`)
}
console.log(failed === 0 ? 'samples ready — run `npm run test:samples`' : `${failed} download(s) failed`)
process.exit(failed === 0 ? 0 : 1)
