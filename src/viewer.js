/**
 * Imperative three.js scene owned by one mounted 3D document body.
 *
 * - Renders on demand: a frame is scheduled only while the camera is moving, an
 *   animation is playing, or something invalidated the view, so an idle preview
 *   costs no GPU time.
 * - Owns every GPU resource it creates; `dispose()` releases them and the context.
 * - Reads grid and default-material colors from the host theme tokens through a 2D
 *   canvas so any CSS color syntax resolves to sRGB bytes.
 */
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'

const MAX_PIXEL_RATIO = 2

/** Materials of one mesh, always as an array. */
export function materialsOf(object) {
  if (object.material === undefined || object.material === null) return []
  return Array.isArray(object.material) ? object.material : [object.material]
}

/**
 * Resolve a CSS variable's computed color to opaque sRGB bytes through a 2D canvas,
 * composited over the viewer's backdrop so translucent tokens keep their subtlety.
 * @param element - element whose computed style carries the variable.
 * @param token - CSS variable name including the leading `--`.
 * @param backdrop - CSS color the token is painted over.
 * @returns {r,g,b} in 0..255, or undefined when the variable is not a color.
 */
export function resolveToken(element, token, backdrop = '#000000') {
  const value = getComputedStyle(element).getPropertyValue(token).trim()
  if (value === '' || (typeof CSS !== 'undefined' && !CSS.supports('color', value))) return undefined
  const canvas = resolveToken.canvas ??= document.createElement('canvas')
  canvas.width = 1
  canvas.height = 1
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (context === null) return undefined
  context.fillStyle = backdrop
  context.fillRect(0, 0, 1, 1)
  context.fillStyle = value
  context.fillRect(0, 0, 1, 1)
  const [r, g, b] = context.getImageData(0, 0, 1, 1).data
  return { r, g, b }
}

/** The first opaque background among an element and its ancestors, as a CSS color. */
function backdropOf(element) {
  for (let node = element; node !== null && node instanceof Element; node = node.parentElement) {
    const color = getComputedStyle(node).backgroundColor
    if (color !== '' && color !== 'rgba(0, 0, 0, 0)' && color !== 'transparent') return color
  }
  return '#000000'
}

function colorFromToken(element, token, fallbackHex, backdrop) {
  const resolved = resolveToken(element, token, backdrop)
  if (resolved === undefined) return new THREE.Color(fallbackHex)
  return new THREE.Color().setRGB(resolved.r / 255, resolved.g / 255, resolved.b / 255, THREE.SRGBColorSpace)
}

/** A tidy grid size near `target`: 1, 2, 2.5, 5 × 10^n. */
function niceSize(target) {
  if (!(target > 0) || !Number.isFinite(target)) return 1
  const exponent = Math.floor(Math.log10(target))
  const base = Math.pow(10, exponent)
  const fraction = target / base
  const step = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 2.5 ? 2.5 : fraction <= 5 ? 5 : 10
  return step * base
}

/** Count geometry, materials and textures below one root. */
function collectStats(root, animations) {
  const materials = new Set()
  const textures = new Set()
  const stats = { meshes: 0, points: 0, lines: 0, vertices: 0, triangles: 0, materials: 0, textures: 0, animations: animations.length }
  const addTexture = (value) => { if (value && value.isTexture) textures.add(value) }
  root.traverse((object) => {
    if (object.isMesh) {
      stats.meshes++
      const geometry = object.geometry
      if (geometry?.attributes?.position) {
        stats.vertices += geometry.attributes.position.count
        stats.triangles += Math.floor((geometry.index ? geometry.index.count : geometry.attributes.position.count) / 3)
      }
    } else if (object.isPoints) {
      stats.points++
      if (object.geometry?.attributes?.position) stats.vertices += object.geometry.attributes.position.count
    } else if (object.isLine || object.isLineSegments) {
      stats.lines++
      if (object.geometry?.attributes?.position) stats.vertices += object.geometry.attributes.position.count
    }
    for (const material of materialsOf(object)) {
      if (materials.has(material)) continue
      materials.add(material)
      for (const key of Object.keys(material)) {
        const value = material[key]
        if (value && value.isTexture) addTexture(value)
        else if (Array.isArray(value)) for (const item of value) addTexture(item)
      }
    }
  })
  stats.materials = materials.size
  stats.textures = textures.size
  return stats
}

/** Release geometries, materials and textures below one root. */
function disposeTree(root) {
  const geometries = new Set()
  const materials = new Set()
  const textures = new Set()
  root.traverse((object) => {
    if (object.geometry) geometries.add(object.geometry)
    for (const material of materialsOf(object)) {
      if (materials.has(material)) continue
      materials.add(material)
      for (const key of Object.keys(material)) {
        const value = material[key]
        if (value && value.isTexture) textures.add(value)
        else if (Array.isArray(value)) for (const item of value) if (item && item.isTexture) textures.add(item)
      }
    }
  })
  for (const texture of textures) texture.dispose()
  for (const material of materials) material.dispose()
  for (const geometry of geometries) geometry.dispose()
}

export class Viewer3D {
  /**
   * @param element - container that receives the canvas; its CSS size drives the viewport.
   * @param options - `colorScheme` selects the initial palette until `setTheme` runs; `label` names the canvas.
   */
  constructor(element, { colorScheme = 'light', label = '3D model' } = {}) {
    this.el = element
    this._disposed = false
    this._raf = null
    this._needsRender = true
    this._last = undefined
    this._root = null
    this._mixer = null
    this._action = null
    this._animate = true
    this._gridVisible = true
    this._wireframe = false
    this._stats = null
    this._view = null

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO))
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.NeutralToneMapping ?? THREE.NoToneMapping
    this.renderer.toneMappingExposure = 1.0
    this.renderer.setClearColor(0x000000, 0)
    const canvas = this.renderer.domElement
    canvas.style.display = 'block'
    canvas.style.width = '100%'
    canvas.style.height = '100%'
    canvas.style.touchAction = 'none'
    canvas.setAttribute('aria-label', label)
    canvas.setAttribute('role', 'img')
    element.appendChild(canvas)

    this.scene = new THREE.Scene()
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.01, 1000)
    // A non-degenerate rest pose until a model is framed.
    this.camera.position.set(2, 1.4, 2)

    this.controls = new OrbitControls(this.camera, canvas)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.08
    this.controls.autoRotateSpeed = 1.6
    this.controls.zoomToCursor = true
    // Every camera change must also request a frame; damping keeps requesting until the camera rests.
    this.controls.addEventListener('change', () => this.invalidate())

    // Image-based lighting for PBR materials, generated locally without any asset.
    this.pmrem = new THREE.PMREMGenerator(this.renderer)
    const room = new RoomEnvironment()
    this.environment = this.pmrem.fromScene(room, 0.04).texture
    room.traverse((object) => {
      object.geometry?.dispose()
      for (const material of materialsOf(object)) material.dispose()
    })
    this.scene.environment = this.environment
    this.scene.environmentIntensity = 1.0

    // Direct lights for the many formats that arrive with Phong or Lambert materials.
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x8a8f98, 0.7)
    this.key = new THREE.DirectionalLight(0xffffff, 1.4)
    this.fill = new THREE.DirectionalLight(0xffffff, 0.5)
    this.keyTarget = new THREE.Object3D()
    this.key.target = this.keyTarget
    this.fill.target = this.keyTarget
    this.scene.add(this.hemi, this.key, this.fill, this.keyTarget)

    this.model = new THREE.Group()
    this.scene.add(this.model)
    this.grid = null
    this._gridSpec = null

    this._frame = this._frame.bind(this)
    this._onContextLost = (event) => { event.preventDefault(); this._contextLost = true }
    this._onContextRestored = () => { this._contextLost = false; this._needsRender = true; this._schedule() }
    canvas.addEventListener('webglcontextlost', this._onContextLost, false)
    canvas.addEventListener('webglcontextrestored', this._onContextRestored, false)

    this.setTheme(colorScheme)
    this._resizeObserver = new ResizeObserver(() => this.resize())
    this._resizeObserver.observe(element)
    this.resize()
    this._schedule()
  }

  /** Palette for the current color scheme; re-reads theme tokens from the container. */
  setTheme(colorScheme) {
    this.colorScheme = colorScheme === 'dark' ? 'dark' : 'light'
    const backdrop = backdropOf(this.el)
    this._palette = {
      gridCenter: colorFromToken(this.el, '--dsw-alias-border-l2', this.colorScheme === 'dark' ? 0x4b535e : 0xb2bcc8, backdrop),
      grid: colorFromToken(this.el, '--dsw-alias-border-l1', this.colorScheme === 'dark' ? 0x2f353d : 0xd6dce4, backdrop),
      material: this.colorScheme === 'dark' ? new THREE.Color(0xb4bcc6) : new THREE.Color(0x8e969f),
    }
    if (this._root) {
      this._root.traverse((object) => {
        for (const material of materialsOf(object)) {
          if (material.userData?.viewerDefault && material.color) material.color.copy(this._palette.material)
        }
      })
      this._needsRender = true
    }
    this._rebuildGrid()
    this._schedule()
  }

  /** True while the renderer's GL context is lost. */
  get contextLost() { return this._contextLost === true }

  /** Request one frame: the next animation frame re-renders, then the loop rests unless more is pending. */
  invalidate() {
    this._needsRender = true
    this._schedule()
  }

  /** Match the viewport to the container's CSS size. */
  resize() {
    const width = this.el.clientWidth
    const height = this.el.clientHeight
    this._empty = width < 2 || height < 2
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO))
    this.renderer.setSize(Math.max(width, 1), Math.max(height, 1), false)
    this.camera.aspect = width > 0 && height > 0 ? width / height : 1
    this.camera.updateProjectionMatrix()
    this._needsRender = true
    this._schedule()
  }

  /** Replace the shown model. @returns statistics of the loaded model. */
  show({ root, animations = [], format }) {
    this.clearModel()
    this._format = format
    this._root = root
    this._prune(root, format)
    if (format === '3ds') root.rotation.x = -Math.PI / 2 // 3DS files are authored Z-up; three.js is Y-up.
    this.model.add(root)
    const box = new THREE.Box3().setFromObject(root)
    if (box.isEmpty()) {
      this.clearModel()
      const error = new Error('empty')
      error.code = 'empty'
      throw error
    }
    const size = box.getSize(new THREE.Vector3())
    const center = box.getCenter(new THREE.Vector3())
    const radius = Math.max(size.length() / 2, 1e-9)
    this._radius = radius
    this._center = center
    this._scalePoints(root, radius)
    this._paintDefaults(root)

    const distance = radius / Math.sin(THREE.MathUtils.degToRad(this.camera.fov) / 2) * 1.08
    const direction = new THREE.Vector3(1, 0.62, 1).normalize()
    this._view = { center: center.clone(), direction, distance, radius }
    this.resetView()

    this.key.position.copy(center).add(new THREE.Vector3(0.9, 1.5, 0.9).normalize().multiplyScalar(radius * 4))
    this.fill.position.copy(center).add(new THREE.Vector3(-1.3, 0.4, -1).normalize().multiplyScalar(radius * 4))
    this.keyTarget.position.copy(center)
    this.keyTarget.updateMatrixWorld()

    this._gridSpec = { size: niceSize(radius * 4), center: center.clone(), y: box.min.y }
    this._rebuildGrid()

    this._mixer = animations.length > 0 ? new THREE.AnimationMixer(root) : null
    this._action = this._mixer ? this._mixer.clipAction(animations[0]) : null
    if (this._action && this._animate) this._action.play()
    this.applyWireframe(this._wireframe)
    this._stats = collectStats(root, animations)
    this._stats.size = size
    this._needsRender = true
    this._schedule()
    return this._stats
  }

  /** Remove and release the current model, its mixer and grid placement. */
  clearModel() {
    this._mixer?.stopAllAction()
    this._mixer = null
    this._action = null
    if (this._root) {
      this.model.remove(this._root)
      disposeTree(this._root)
      this._root = null
    }
    this._stats = null
    this._view = null
    this._needsRender = true
  }

  /** Statistics from the last `show`, or null. */
  stats() { return this._stats }

  /** Restore the framing computed for the current model. */
  resetView() {
    if (!this._view) return
    const { center, direction, distance, radius } = this._view
    this.camera.near = Math.max(radius / 200, 1e-6)
    this.camera.far = radius * 200
    this.camera.updateProjectionMatrix()
    this.camera.position.copy(center).addScaledVector(direction, distance)
    this.camera.up.set(0, 1, 0)
    this.controls.target.copy(center)
    this.controls.minDistance = radius * 0.02
    this.controls.maxDistance = radius * 50
    this.controls.update()
    this._needsRender = true
    this._schedule()
  }

  setAutoRotate(enabled) {
    this.controls.autoRotate = enabled === true
    this._schedule()
  }

  setGrid(visible) {
    this._gridVisible = visible === true
    if (this.grid) this.grid.visible = this._gridVisible
    this._needsRender = true
    this._schedule()
  }

  setWireframe(enabled) {
    this._wireframe = enabled === true
    this.applyWireframe(this._wireframe)
    this._needsRender = true
    this._schedule()
  }

  /** Play the clip from its current time, or freeze it there (AnimationAction has no pause(): it is a flag). */
  setAnimation(enabled) {
    this._animate = enabled === true
    if (this._action) {
      this._action.paused = !this._animate
      if (this._animate) this._action.play()
    }
    this._needsRender = true
    this._schedule()
  }

  /** @returns whether the current model carries animation clips. */
  hasAnimation() { return this._action !== null }

  applyWireframe(enabled) {
    if (!this._root) return
    this._root.traverse((object) => {
      for (const material of materialsOf(object)) if ('wireframe' in material) material.wireframe = enabled
    })
  }

  /** Release everything this viewer owns; the instance is unusable afterwards. */
  dispose() {
    if (this._disposed) return
    this._disposed = true
    if (this._raf !== null) {
      cancelAnimationFrame(this._raf)
      this._raf = null
    }
    this._resizeObserver.disconnect()
    const canvas = this.renderer.domElement
    canvas.removeEventListener('webglcontextlost', this._onContextLost)
    canvas.removeEventListener('webglcontextrestored', this._onContextRestored)
    this.controls.dispose()
    this.clearModel()
    if (this.grid) {
      this.scene.remove(this.grid)
      this.grid.geometry.dispose()
      this.grid.material.dispose()
      this.grid = null
    }
    this.scene.environment = null
    this.environment.dispose()
    this.pmrem.dispose()
    this.renderer.dispose()
    this.renderer.forceContextLoss()
    canvas.remove()
  }

  _frame() {
    this._raf = null
    if (this._disposed) return
    try {
      this._step()
    } catch (error) {
      const message = String(error?.message ?? error)
      if (this._reported?.has(message) !== true) {
        (this._reported ??= new Set()).add(message)
        console.error('[dsh-3d-viewer] frame failed:', error)
      }
      this._needsRender = false
    }
  }

  _step() {
    const now = performance.now()
    const dt = Math.min((now - (this._last ?? now)) / 1000, 0.1)
    this._last = now
    let again = false
    if (this._mixer && this._animate) {
      this._mixer.update(dt)
      again = true
    }
    const moved = this.controls.update(dt)
    if (moved) again = true
    if ((this._needsRender || again) && !this._empty && !this._contextLost) {
      this.renderer.render(this.scene, this.camera)
      this._needsRender = false
    }
    if (again) this._schedule()
  }

  _schedule() {
    if (this._disposed || this._raf !== null) return
    this._raf = requestAnimationFrame(this._frame)
  }

  _rebuildGrid() {
    if (this.grid) {
      this.scene.remove(this.grid)
      this.grid.geometry.dispose()
      this.grid.material.dispose()
      this.grid = null
    }
    if (!this._gridSpec || !this._palette) return
    const { size, center, y } = this._gridSpec
    this.grid = new THREE.GridHelper(size, 20, this._palette.gridCenter, this._palette.grid)
    this.grid.position.set(center.x, y, center.z)
    this.grid.visible = this._gridVisible
    this.grid.material.transparent = true
    this.grid.material.opacity = 0.9
    this.scene.add(this.grid)
    this._needsRender = true
  }

  /** Remove foreign lights and cameras; make faceted formats visible from both sides. */
  _prune(root, format) {
    const remove = []
    root.traverse((object) => {
      if (object.isLight || object.isCamera) remove.push(object)
      if (object.isSkinnedMesh) object.frustumCulled = false
    })
    for (const object of remove) object.parent?.remove(object)
    if (format !== 'glb' && format !== 'gltf') {
      root.traverse((object) => {
        if (!object.isMesh) return
        for (const material of materialsOf(object)) {
          // FBX, OBJ, DAE and 3DS carry no culling flag, so their faces must show from both sides.
          if ('side' in material && material.side === THREE.FrontSide) material.side = THREE.DoubleSide
        }
      })
    }
  }

  /** Point clouds arrive with hard-coded sizes; scale them to the model instead. */
  _scalePoints(root, radius) {
    root.traverse((object) => {
      if (!object.isPoints) return
      const material = object.material
      if (!material?.isPointsMaterial) return
      if (object.geometry?.attributes?.color) material.vertexColors = true
      material.size = radius * 0.006
      material.sizeAttenuation = true
      material.needsUpdate = true
    })
  }

  /** Default materials created by the loader adopt the theme's neutral tone. */
  _paintDefaults(root) {
    root.traverse((object) => {
      for (const material of materialsOf(object)) {
        if (material.userData?.viewerDefault && material.color) material.color.copy(this._palette.material)
      }
    })
  }
}
