import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const GRID = 72;
const CELL_COUNT = GRID * GRID;
const HALF = GRID / 2;
const MOBILE = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);

function hasWebGL() {
  const probe = document.createElement('canvas');
  return Boolean(probe.getContext('webgl2') || probe.getContext('webgl'));
}

function idx(x, y) {
  return y * GRID + x;
}

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}

function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

export class TideVaultScene {
  constructor({ canvas, fallbackCanvas, onMetrics }) {
    this.canvas = canvas;
    this.fallbackCanvas = fallbackCanvas;
    this.onMetrics = onMetrics;
    this.params = { pressure: 1.05, viscosity: 0.62, memory: 0.42 };
    this.time = 0;
    this.frame = 0;
    this.paused = false;
    this.useFallback = !hasWebGL();

    this.height = new Float32Array(CELL_COUNT);
    this.velocity = new Float32Array(CELL_COUNT);
    this.sediment = new Float32Array(CELL_COUNT);
    this.memory = new Float32Array(CELL_COUNT);
    this.gates = new Float32Array(CELL_COUNT);
    this.nextHeight = new Float32Array(CELL_COUNT);
    this.nextVelocity = new Float32Array(CELL_COUNT);
    this.nextSediment = new Float32Array(CELL_COUNT);
    this.siltParticles = Array.from({ length: 180 }, (_, n) => ({
      x: (n % 18) / 17,
      y: Math.floor(n / 18) / 10,
      lane: (n * 37) % GRID,
      speed: 0.012 + ((n * 13) % 19) * 0.0009,
    }));

    this.seedFields();
    if (this.useFallback) {
      this.initFallback();
    } else {
      this.initThree();
    }
    this.resize();
    this.animate = this.animate.bind(this);
    this.last = performance.now();
    requestAnimationFrame(this.animate);
  }

  seedFields() {
    for (let y = 0; y < GRID; y += 1) {
      for (let x = 0; x < GRID; x += 1) {
        const i = idx(x, y);
        const nx = (x - HALF) / HALF;
        const ny = (y - HALF) / HALF;
        const basin = Math.exp(-(nx * nx * 1.6 + ny * ny * 0.75));
        const channel = Math.exp(-Math.abs(ny + Math.sin(nx * 3.1) * 0.18) * 7.5);
        const shelves = 0.5 + 0.5 * Math.sin(x * 0.31 + Math.cos(y * 0.19) * 2.0);
        this.height[i] = (basin * 0.26 + channel * 0.22 + shelves * 0.035) * (x < 8 ? 1.4 : 1);
        this.velocity[i] = 0;
        this.sediment[i] = clamp01(0.42 + channel * 0.38 + shelves * 0.12);
        this.memory[i] = channel * 0.22;
        const radial = Math.sqrt(nx * nx + ny * ny);
        this.gates[i] = smoothstep(0.92, 0.18, radial) * (0.55 + shelves * 0.45);
      }
    }
  }

  initThree() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x151610);
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 180);
    this.camera.position.set(0, 36, 49);

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: !MOBILE,
      alpha: false,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.94;

    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.enableDamping = true;
    this.controls.enablePan = false;
    this.controls.minDistance = 38;
    this.controls.maxDistance = 88;
    this.controls.maxPolarAngle = Math.PI * 0.47;
    this.controls.target.set(0, 0, 0);

    const ambient = new THREE.HemisphereLight(0xf0e4c8, 0x343326, 3.0);
    this.scene.add(ambient);
    const key = new THREE.DirectionalLight(0xf7e7bd, 2.8);
    key.position.set(-22, 38, 18);
    this.scene.add(key);
    const fill = new THREE.DirectionalLight(0xa9b08a, 1.15);
    fill.position.set(24, 18, -18);
    this.scene.add(fill);

    const plane = new THREE.PlaneGeometry(64, 64, GRID - 1, GRID - 1);
    plane.rotateX(-Math.PI / 2);
    const colors = new Float32Array(CELL_COUNT * 3);
    plane.setAttribute('vaultColor', new THREE.BufferAttribute(colors, 3));
    this.surfaceGeometry = plane;
    this.surfaceMaterial = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.74,
      metalness: 0.04,
      flatShading: false,
    });
    this.surface = new THREE.Mesh(plane, this.surfaceMaterial);
    this.surface.receiveShadow = true;
    this.scene.add(this.surface);

    const waterGeometry = new THREE.PlaneGeometry(63.4, 63.4, 1, 1);
    waterGeometry.rotateX(-Math.PI / 2);
    const waterMaterial = new THREE.MeshBasicMaterial({
      color: 0xa9b08a,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.waterSheet = new THREE.Mesh(waterGeometry, waterMaterial);
    this.waterSheet.position.y = 0.12;
    this.scene.add(this.waterSheet);

    const gateGeometry = new THREE.BoxGeometry(0.42, 1, 0.42);
    const gateMaterial = new THREE.MeshStandardMaterial({ color: 0xaaa58f, roughness: 0.82, metalness: 0.12 });
    this.gateMesh = new THREE.InstancedMesh(gateGeometry, gateMaterial, 256);
    this.gateMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(this.gateMesh);
    this.gateMatrix = new THREE.Matrix4();
    this.gatePosition = new THREE.Vector3();
    this.gateScale = new THREE.Vector3();
    this.gateQuaternion = new THREE.Quaternion();

    const ringGeometry = new THREE.RingGeometry(31.4, 32.0, 192);
    ringGeometry.rotateX(-Math.PI / 2);
    const ringMaterial = new THREE.MeshBasicMaterial({ color: 0x77705f, transparent: true, opacity: 0.42 });
    this.scene.add(new THREE.Mesh(ringGeometry, ringMaterial));

    const siltGeometry = new THREE.BufferGeometry();
    this.siltPositions = new Float32Array(this.siltParticles.length * 3);
    this.siltColors = new Float32Array(this.siltParticles.length * 3);
    siltGeometry.setAttribute('position', new THREE.BufferAttribute(this.siltPositions, 3));
    siltGeometry.setAttribute('color', new THREE.BufferAttribute(this.siltColors, 3));
    const siltMaterial = new THREE.PointsMaterial({
      size: MOBILE ? 0.24 : 0.18,
      vertexColors: true,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    this.siltPoints = new THREE.Points(siltGeometry, siltMaterial);
    this.scene.add(this.siltPoints);

    this.updateGeometry();
  }

  initFallback() {
    this.canvas.style.display = 'none';
    this.fallbackCanvas.style.display = 'block';
    this.ctx = this.fallbackCanvas.getContext('2d');
  }

  resize() {
    const rect = (this.canvas.parentElement || document.body).getBoundingClientRect();
    const width = Math.max(320, Math.floor(rect.width));
    const height = Math.max(420, Math.floor(rect.height));
    if (this.renderer) {
      this.camera.aspect = width / height;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(width, height, false);
    }
    if (this.ctx) {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.fallbackCanvas.width = Math.floor(width * dpr);
      this.fallbackCanvas.height = Math.floor(height * dpr);
      this.fallbackCanvas.style.width = `${width}px`;
      this.fallbackCanvas.style.height = `${height}px`;
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  }

  setParam(name, value) {
    this.params[name] = Number(value);
  }

  releasePulse() {
    const cy = Math.floor(GRID * (0.42 + Math.sin(this.time * 0.7) * 0.16));
    for (let y = Math.max(2, cy - 5); y < Math.min(GRID - 2, cy + 5); y += 1) {
      for (let x = 2; x < 10; x += 1) {
        const i = idx(x, y);
        this.velocity[i] += 0.55 * this.params.pressure;
        this.height[i] += 0.18;
        this.sediment[i] = clamp01(this.sediment[i] + 0.2);
      }
    }
  }

  reset() {
    this.seedFields();
    this.updateGeometry();
  }

  step(dt) {
    const pressure = this.params.pressure;
    const viscosity = this.params.viscosity;
    const memoryRate = this.params.memory;
    const waveSpeed = 0.9 + pressure * 0.7;
    const damping = 0.986 - viscosity * 0.045;
    const tide = Math.sin(this.time * 0.68) * 0.18 * pressure;
    const spring = Math.sin(this.time * 0.17 + 1.4) * 0.08;

    for (let y = 1; y < GRID - 1; y += 1) {
      for (let x = 1; x < GRID - 1; x += 1) {
        const i = idx(x, y);
        const lap = this.height[idx(x - 1, y)] + this.height[idx(x + 1, y)] + this.height[idx(x, y - 1)] + this.height[idx(x, y + 1)] - this.height[i] * 4;
        const gateDrag = 1 - this.gates[i] * (0.05 + this.memory[i] * 0.18);
        const inlet = x < 5 ? (tide + spring) * (1 - y / GRID * 0.3) : 0;
        const carved = Math.max(0.12, 1 - this.memory[i] * 0.5);
        const accel = lap * waveSpeed * carved + inlet;
        const v = (this.velocity[i] + accel * dt * 7.5) * damping * gateDrag;
        const h = this.height[i] + v * dt * 4.2;
        const shear = Math.abs(v) + Math.abs(lap) * 2.2;
        const deposit = Math.max(0, 0.035 - shear) * viscosity;
        const erosion = Math.max(0, shear - 0.045) * pressure * 0.85;
        const s = clamp01(this.sediment[i] + deposit * dt - erosion * dt * 0.7 + this.memory[i] * 0.006 * dt);
        const mem = clamp01(this.memory[i] * (1 - dt * (0.012 + viscosity * 0.006)) + shear * memoryRate * dt * 0.42 + s * dt * 0.006);
        this.nextVelocity[i] = v;
        this.nextHeight[i] = h;
        this.nextSediment[i] = s;
        this.memory[i] = mem;
      }
    }

    for (let x = 0; x < GRID; x += 1) {
      this.nextHeight[idx(x, 0)] = this.nextHeight[idx(x, 1)];
      this.nextHeight[idx(x, GRID - 1)] = this.nextHeight[idx(x, GRID - 2)];
      this.nextVelocity[idx(x, 0)] = this.nextVelocity[idx(x, 1)] * 0.4;
      this.nextVelocity[idx(x, GRID - 1)] = this.nextVelocity[idx(x, GRID - 2)] * 0.4;
      this.nextSediment[idx(x, 0)] = this.nextSediment[idx(x, 1)];
      this.nextSediment[idx(x, GRID - 1)] = this.nextSediment[idx(x, GRID - 2)];
    }
    for (let y = 0; y < GRID; y += 1) {
      this.nextHeight[idx(0, y)] = tide + 0.1;
      this.nextHeight[idx(GRID - 1, y)] = this.nextHeight[idx(GRID - 2, y)] * 0.96;
      this.nextVelocity[idx(0, y)] = pressure * 0.08;
      this.nextVelocity[idx(GRID - 1, y)] = this.nextVelocity[idx(GRID - 2, y)] * 0.7;
      this.nextSediment[idx(0, y)] = 0.72;
      this.nextSediment[idx(GRID - 1, y)] = this.nextSediment[idx(GRID - 2, y)];
    }

    [this.height, this.nextHeight] = [this.nextHeight, this.height];
    [this.velocity, this.nextVelocity] = [this.nextVelocity, this.velocity];
    [this.sediment, this.nextSediment] = [this.nextSediment, this.sediment];
  }

  updateGeometry() {
    if (!this.surfaceGeometry) return;
    const pos = this.surfaceGeometry.attributes.position;
    const colors = this.surfaceGeometry.attributes.vaultColor;
    for (let y = 0; y < GRID; y += 1) {
      for (let x = 0; x < GRID; x += 1) {
        const i = idx(x, y);
        const h = this.height[i];
        const s = this.sediment[i];
        const m = this.memory[i];
        pos.setY(i, h * 7.6 + m * 2.8 - 1.8);
        const wet = clamp01(0.35 + h * 1.25);
        colors.setXYZ(
          i,
          0.18 + s * 0.42 + m * 0.22,
          0.20 + wet * 0.28 + s * 0.18,
          0.17 + wet * 0.16 - m * 0.06,
        );
      }
    }
    pos.needsUpdate = true;
    colors.needsUpdate = true;
    if (this.waterSheet) {
      this.waterSheet.position.y = 0.22 + Math.sin(this.time * 0.68) * 0.42 * this.params.pressure;
      this.waterSheet.material.opacity = 0.11 + Math.min(0.12, this.params.pressure * 0.04);
    }
    if (this.frame % 3 === 0) this.surfaceGeometry.computeVertexNormals();

    if (this.gateMesh) {
      let c = 0;
      for (let gy = 8; gy < GRID - 8; gy += 7) {
        for (let gx = 10; gx < GRID - 10; gx += 7) {
          if (c >= this.gateMesh.count) break;
          const i = idx(gx, gy);
          const x = (gx / (GRID - 1) - 0.5) * 64;
          const z = (gy / (GRID - 1) - 0.5) * 64;
          const y = this.height[i] * 7.6 + this.memory[i] * 4.5 + 0.3;
          const scale = 0.45 + this.gates[i] * 0.9 + this.memory[i] * 1.8;
          this.gatePosition.set(x, y, z);
          this.gateScale.set(1, scale, 1);
          this.gateMatrix.compose(this.gatePosition, this.gateQuaternion, this.gateScale);
          this.gateMesh.setMatrixAt(c, this.gateMatrix);
          c += 1;
        }
      }
      this.gateMesh.count = c;
      this.gateMesh.instanceMatrix.needsUpdate = true;
    }

    if (this.siltPoints) {
      for (let p = 0; p < this.siltParticles.length; p += 1) {
        const particle = this.siltParticles[p];
        const gx = Math.max(1, Math.min(GRID - 2, Math.floor(particle.x * (GRID - 1))));
        const gy = Math.max(1, Math.min(GRID - 2, Math.floor((particle.y % 1) * (GRID - 1))));
        const i = idx(gx, gy);
        particle.x += particle.speed * (0.25 + this.params.pressure * 0.5 + this.velocity[i] * 0.8);
        particle.y += Math.sin(this.time * 0.8 + particle.lane) * 0.0007;
        if (particle.x > 1) particle.x -= 1;
        if (particle.y > 1) particle.y -= 1;
        if (particle.y < 0) particle.y += 1;
        const base = p * 3;
        this.siltPositions[base] = (particle.x - 0.5) * 64;
        this.siltPositions[base + 1] = this.height[i] * 7.6 + 0.35 + this.memory[i] * 1.4;
        this.siltPositions[base + 2] = ((particle.y % 1) - 0.5) * 64;
        this.siltColors[base] = 0.78 + this.sediment[i] * 0.18;
        this.siltColors[base + 1] = 0.64 + this.memory[i] * 0.18;
        this.siltColors[base + 2] = 0.38 + this.height[i] * 0.12;
      }
      this.siltPoints.geometry.attributes.position.needsUpdate = true;
      this.siltPoints.geometry.attributes.color.needsUpdate = true;
    }
  }

  drawFallback() {
    const ctx = this.ctx;
    if (!ctx) return;
    const width = this.fallbackCanvas.clientWidth;
    const height = this.fallbackCanvas.clientHeight;
    ctx.fillStyle = '#11120f';
    ctx.fillRect(0, 0, width, height);
    const cell = Math.max(3, Math.min(width, height) / GRID);
    const ox = (width - cell * GRID) * 0.5;
    const oy = (height - cell * GRID) * 0.5;
    for (let y = 0; y < GRID; y += 2) {
      for (let x = 0; x < GRID; x += 2) {
        const i = idx(x, y);
        const s = Math.floor(70 + this.sediment[i] * 120);
        const m = Math.floor(38 + this.memory[i] * 110);
        ctx.fillStyle = `rgb(${s},${m + 35},${m + 24})`;
        ctx.fillRect(ox + x * cell, oy + y * cell, cell * 2.1, cell * 2.1);
      }
    }
  }

  getMetrics() {
    let energy = 0;
    let silt = 0;
    let memory = 0;
    let minHeight = Infinity;
    let maxHeight = -Infinity;
    for (let i = 0; i < CELL_COUNT; i += 1) {
      energy += Math.abs(this.velocity[i]);
      silt += this.sediment[i];
      memory += this.memory[i];
      minHeight = Math.min(minHeight, this.height[i]);
      maxHeight = Math.max(maxHeight, this.height[i]);
    }
    return {
      energy: energy / CELL_COUNT,
      silt: silt / CELL_COUNT,
      memory: memory / CELL_COUNT,
      minHeight,
      maxHeight,
      frame: this.frame,
      fallback: this.useFallback,
    };
  }

  animate(now) {
    const dt = Math.min((now - this.last) / 1000, 0.05);
    this.last = now;
    if (!this.paused) {
      this.time += dt;
      for (let i = 0; i < 2; i += 1) this.step(dt * 0.5);
      this.updateGeometry();
    }
    if (this.controls?.update) this.controls.update(dt);
    if (this.renderer) this.renderer.render(this.scene, this.camera);
    if (this.ctx) this.drawFallback();
    this.frame += 1;
    if (this.frame % 12 === 0 && this.onMetrics) this.onMetrics(this.getMetrics());
    requestAnimationFrame(this.animate);
  }
}
