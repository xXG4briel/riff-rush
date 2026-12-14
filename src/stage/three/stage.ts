import {
  ACESFilmicToneMapping,
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  FogExp2,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  Points,
  PointsMaterial,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  SpotLight,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  Vector2,
  Vector3,
  WebGLRenderer,
  type Texture,
} from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import type { Shot } from '../director';
import { approach, noise, pulse, smoothstep, wobble, type StageQuality, type StageScene } from '../types';
import { makeAmpStack, makeDrumKit, makeGuitar, makeMicStand, makeWedge, type DrumKit, type Instrument } from './props';
import { makeRig, mat, mesh, reach, turn, type Rig } from './rig';
import { banner, curtain, planks, puff, truss } from './textures';

/** Height of the stage deck above the audience floor, in metres. The stage front edge is at z = 0. */
const DECK = 1.2;
const POWER_RIM = 0x3fd8ff;
const RED = 0xff2a12;
const AMBER = 0xffa33a;
const WARM_WHITE = 0xfff1dc;

/** A fake volumetric light cone: bright at the lamp, fading along its length and toward its edges. */
function beamMaterial(color: number): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { color: { value: new Color(color) }, opacity: { value: 0.35 } },
    vertexShader: /* glsl */ `
      varying float vAlong;
      varying vec3 vNormal;
      varying vec3 vView;
      void main() {
        vAlong = uv.y;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vView = -mv.xyz;
        vNormal = normalMatrix * normal;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 color;
      uniform float opacity;
      varying float vAlong;
      varying vec3 vNormal;
      varying vec3 vView;
      void main() {
        float facing = abs(dot(normalize(vNormal), normalize(vView)));
        float glow = pow(facing, 2.2) * pow(vAlong, 1.7) * opacity;
        gl_FragColor = vec4(color * glow, 1.0);
      }`,
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
    side: DoubleSide,
  });
}

interface Beam {
  fixture: Group;
  cone: Mesh;
  material: ShaderMaterial;
  light?: SpotLight;
  /** Where the beam points, recomputed every frame. */
  aim: Vector3;
  phase: number;
}

/** A lamp hanging from the truss: a black can with a glowing lens and an optional real light. */
function makeBeam(color: number, length: number, spread: number, withLight: boolean, phase: number): Beam {
  const fixture = new Group();
  const can = mesh(new CylinderGeometry(0.14, 0.11, 0.3, 10), mat(0x0a0a0a, 0.5, 0.4));
  can.rotation.x = Math.PI / 2;
  fixture.add(can);
  const lens = new Mesh(new CylinderGeometry(0.12, 0.12, 0.01, 12), new MeshBasicMaterial({ color: new Color(color).multiplyScalar(4) }));
  lens.rotation.x = Math.PI / 2;
  lens.position.z = 0.15;
  fixture.add(lens);
  const geometry = new CylinderGeometry(0.1, spread, length, 32, 1, true);
  geometry.translate(0, -length / 2, 0);
  geometry.rotateX(-Math.PI / 2);
  const material = beamMaterial(color);
  const cone = new Mesh(geometry, material);
  cone.position.z = 0.15;
  fixture.add(cone);
  let light: SpotLight | undefined;
  if (withLight) {
    light = new SpotLight(color, 90, 18, Math.atan(spread / length) * 1.1, 0.5, 1.6);
    fixture.add(light);
    fixture.add(light.target);
    light.target.position.set(0, 0, 1);
  }
  return { fixture, cone, material, light, aim: new Vector3(), phase };
}

interface Spark {
  position: Vector3;
  velocity: Vector3;
  life: number;
}

/** Frame time above which `high` quality steps down by itself (pixel ratio and bloom), in ms. */
const SLOW_FRAME_MS = 26;
/** How long frames must stay that slow before the step down, in seconds. */
const SLOW_FOR = 3;

/**
 * The stage in real 3D (three.js): a four-piece band with low-poly figures, lights through
 * the haze, and seven camera takes chosen by the Director. The highway covers the middle and
 * bottom of the screen, so every take keeps its subject to a side or in the upper half.
 */
export class ThreeStage implements StageScene {
  private readonly renderer: WebGLRenderer;
  private readonly composer: EffectComposer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(40, 1, 0.05, 80);
  private readonly bloom: UnrealBloomPass | null;
  private readonly quality: StageQuality;
  private readonly onResize = () => this.resize();

  private readonly guitarist: Rig;
  private readonly guitar: Instrument;
  private readonly vocalist: Rig;
  private readonly mic: Vector3;
  private readonly bassist: Rig;
  private readonly bass: Instrument;
  private readonly drummer: Rig;
  private readonly kit: DrumKit;
  private readonly kitGroup: Group;

  private readonly key: SpotLight;
  private readonly rims: SpotLight[] = [];
  private readonly front: Beam[] = [];
  private readonly back: Beam[] = [];
  private readonly smoke: Sprite[] = [];
  private readonly crowd: { body: Group; armL: Object3D; armR: Object3D; phase: number; base: number }[] = [];

  private readonly sparks: Spark[] = [];
  private readonly sparkPoints: Points;
  private readonly sparkPositions: Float32Array;
  private readonly emitters = [new Vector3(-3.7, DECK, -0.15), new Vector3(-1.1, DECK, -0.6), new Vector3(1.6, DECK, -0.15), new Vector3(4.2, DECK, -0.15)];

  private last = 0;
  private strumSide = 1;
  private strum = 0;
  private hitGlow = 0;
  private fretJitter = 0;
  private laggedHead = 0;
  private powered = false;
  private powerAt = -Infinity;
  private bassFret = 0.55;
  private vocalStep = 0;
  /** Seconds of slow frames in a row, and the wall-clock time of the last frame (for the frame rate only, never for the music). */
  private slowFor = 0;
  private lastFrame = 0;
  private degraded = false;

  constructor(host: HTMLElement, quality: StageQuality = 'high') {
    this.quality = quality;
    const high = quality === 'high';
    this.renderer = new WebGLRenderer({ antialias: high, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(high ? Math.min(window.devicePixelRatio, 1.5) : Math.min(window.devicePixelRatio, 1) * 0.75);
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.shadowMap.enabled = high;
    this.renderer.shadowMap.type = PCFShadowMap;
    host.append(this.renderer.domElement);

    this.scene.background = new Color(0x020103);
    this.scene.fog = new FogExp2(0x050306, 0.04);
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = high ? new UnrealBloomPass(new Vector2(256, 256), 0.65, 0.45, 0.9) : null;
    if (this.bloom) this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    this.buildVenue();

    // The band: guitarist stage left of the singer, bass on the other side, drums on the riser.
    this.guitarist = makeRig({ skin: 0xd9a07a, shirt: 0x111111, pants: 0x1d2635, shoes: 0x0b0b0b, hair: 0x1a120c, hairStyle: 'long', bulk: 0.95 });
    this.guitarist.root.position.set(-2.1, DECK, -1.4);
    this.guitarist.root.rotation.y = 0.28;
    this.guitar = makeGuitar({ burst: ['#ffb347', '#c0201a', '#3a0806'] });
    this.guitar.group.position.set(-0.05, 0.12, 0.17);
    this.guitarist.chest.add(this.guitar.group);
    this.scene.add(this.guitarist.root);

    this.vocalist = makeRig({ skin: 0xe8b896, shirt: 0x6e0f12, sleeves: 'long', pants: 0x0c0c0c, shoes: 0x2a1a10, hair: 0xd8b25a, hairStyle: 'spiky', bulk: 1.05 });
    this.vocalist.root.position.set(0.4, DECK, -0.9);
    this.scene.add(this.vocalist.root);
    const stand = makeMicStand(1.62);
    stand.group.position.set(0.4, DECK, -0.62);
    stand.group.rotation.y = Math.PI;
    this.scene.add(stand.group);
    this.mic = stand.group.localToWorld(stand.mic.clone());

    this.bassist = makeRig({ skin: 0x8a5a3c, shirt: 0xd8d4c8, sleeves: 'short', pants: 0x111111, shoes: 0x0b0b0b, hair: 0x0c0806, hairStyle: 'short', size: 1.05 });
    this.bassist.root.position.set(2.7, DECK, -1.7);
    this.bassist.root.rotation.y = -0.3;
    this.bass = makeGuitar({ color: 0x0c0c0c, neck: 0.8, strings: 4 });
    this.bass.group.position.set(-0.05, 0.08, 0.17);
    this.bassist.chest.add(this.bass.group);
    this.scene.add(this.bassist.root);

    this.kit = makeDrumKit();
    this.kitGroup = this.kit.group;
    this.kitGroup.position.set(0, DECK + 0.45, -4.7);
    this.scene.add(this.kitGroup);
    this.drummer = makeRig({ skin: 0xd6a080, shirt: 0x3a3a3a, pants: 0x262626, shoes: 0x0b0b0b, hair: 0x111111, hairStyle: 'cap', bulk: 1.1 });
    this.drummer.root.position.set(0, DECK + 0.45, -4.75);
    this.scene.add(this.drummer.root);
    for (const hand of [this.drummer.armL, this.drummer.armR]) {
      const stick = mesh(new CylinderGeometry(0.007, 0.01, 0.4, 6), mat(0xd9b77a, 0.6));
      stick.rotation.x = Math.PI / 2;
      stick.position.z = 0.16;
      hand.end.add(stick);
    }

    // Light: a white key on the guitarist, coloured rims from behind, and a dim fill.
    this.scene.add(new HemisphereLight(0x3a3050, 0x0a0505, 0.5));
    this.key = new SpotLight(WARM_WHITE, 160, 20, 0.32, 0.55, 1.6);
    this.key.position.set(-1.4, 7.4, 1.4);
    this.key.target.position.set(-2.1, DECK + 1.2, -1.4);
    this.key.castShadow = this.quality === 'high';
    this.key.shadow.mapSize.set(1024, 1024);
    this.key.shadow.bias = -0.0004;
    this.scene.add(this.key, this.key.target);
    for (const [x, color] of [[-3.2, RED], [-0.9, AMBER], [2.2, RED]] as const) {
      const rim = new SpotLight(color, 220, 20, 0.42, 0.6, 1.6);
      rim.position.set(x, 6.6, -5.6);
      rim.target.position.set(x * 0.6, DECK, -1.0);
      this.scene.add(rim, rim.target);
      this.rims.push(rim);
    }
    // A warm spot on the drum riser, so the drummer reads in his own take.
    const drums = new SpotLight(AMBER, 38, 14, 0.38, 0.6, 1.6);
    drums.position.set(1.5, 6.6, -1.2);
    drums.target.position.set(0, DECK + 0.9, -4.8);
    this.scene.add(drums, drums.target);
    const fill = new SpotLight(0x6070a0, 40, 20, 0.6, 0.8, 1.6);
    fill.position.set(3, 5, 4);
    fill.target.position.set(0, DECK, -2);
    this.scene.add(fill, fill.target);

    // Sparks from the stage-front fountains.
    this.sparkPositions = new Float32Array(900 * 3);
    const sparkGeometry = new BufferGeometry();
    sparkGeometry.setAttribute('position', new BufferAttribute(this.sparkPositions, 3));
    sparkGeometry.setDrawRange(0, 0);
    this.sparkPoints = new Points(
      sparkGeometry,
      new PointsMaterial({ color: new Color(0xffc870).multiplyScalar(3), size: 0.06, map: puff(), transparent: true, depthWrite: false, blending: AdditiveBlending }),
    );
    this.sparkPoints.frustumCulled = false;
    this.scene.add(this.sparkPoints);

    this.resize();
    window.addEventListener('resize', this.onResize);
  }

  dispose(): void {
    window.removeEventListener('resize', this.onResize);
    this.scene.traverse((node) => {
      if (node instanceof Mesh || node instanceof Points || node instanceof Sprite) {
        node.geometry.dispose();
        const materials = Array.isArray(node.material) ? node.material : [node.material];
        for (const material of materials) {
          for (const value of Object.values(material)) if (value && (value as Texture).isTexture) (value as Texture).dispose();
          material.dispose();
        }
      }
    });
    this.composer.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }

  private resize(): void {
    const width = window.innerWidth;
    const height = window.innerHeight;
    this.renderer.setSize(width, height);
    this.composer.setSize(width, height);
    this.bloom?.resolution.set(width / 2, height / 2);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  private buildVenue(): void {
    const scene = this.scene;
    // Audience floor and the stage deck.
    scene.add(mesh(new PlaneGeometry(60, 40).rotateX(-Math.PI / 2), mat(0x060506, 0.95), 0, 0, 8));
    const floor = planks();
    floor.repeat.set(4, 2);
    const deckTop = new MeshStandardMaterial({ map: floor, roughness: 0.45, metalness: 0.1 });
    const skirt = mat(0x050505, 0.95);
    scene.add(mesh(new BoxGeometry(16, DECK, 8.5), [skirt, skirt, deckTop, skirt, skirt, skirt], 0, DECK / 2, -4.25));
    // Drum riser.
    scene.add(mesh(new BoxGeometry(3.2, 0.45, 2.6), [skirt, skirt, deckTop, skirt, mat(0x111111, 0.6, 0.3), skirt], 0, DECK + 0.225, -4.9));

    // Back curtain and the band's banner.
    const cloth = curtain();
    cloth.repeat.set(3, 1);
    scene.add(mesh(new PlaneGeometry(22, 11), new MeshStandardMaterial({ map: cloth, roughness: 1 }), 0, 5, -7.6));
    const sign = new Mesh(new PlaneGeometry(6.4, 2), new MeshStandardMaterial({ map: banner(), roughness: 0.8, emissive: 0xffffff, emissiveMap: banner(), emissiveIntensity: 0.35 }));
    sign.position.set(0, 5.6, -7.45);
    scene.add(sign);

    // Backline: amp stacks either side of the drums.
    for (const x of [-4.1, -3.3, 3.3, 4.1]) {
      const stack = makeAmpStack();
      stack.position.set(x, DECK, -6.4);
      scene.add(stack);
    }
    for (const x of [-0.9, 1.6, 3.6]) {
      const wedge = makeWedge();
      wedge.position.set(x, DECK, -0.35);
      scene.add(wedge);
    }

    // Truss: a front and a back bar with towers at the sides.
    const lattice = (texture: Texture, length: number) => {
      texture.repeat.set(length / 1.2, 1);
      return new MeshStandardMaterial({ map: texture, alphaTest: 0.5, metalness: 0.8, roughness: 0.35, side: DoubleSide });
    };
    for (const z of [-0.7, -6]) {
      scene.add(mesh(new BoxGeometry(15, 0.35, 0.35), lattice(truss(), 15), 0, 7, z));
    }
    for (const x of [-7.4, 7.4]) {
      const tower = mesh(new BoxGeometry(0.35, 7.2, 0.35), lattice(truss(), 6), x, 3.6, -0.7);
      tower.rotation.z = 0;
      scene.add(tower);
    }
    // PA hangs at the sides.
    for (const x of [-6.4, 6.4]) {
      for (let i = 0; i < 6; i++) {
        const box = mesh(new BoxGeometry(1.1, 0.32, 0.6), mat(0x0b0b0b, 0.8), x, 6.3 - i * 0.34, 0.4);
        box.rotation.x = i * 0.05;
        scene.add(box);
      }
    }

    // Moving heads on the front truss (real lights), fans of beams from the back truss (glow only).
    [-5, -2.6, 0.2, 2.8, 5.2].forEach((x, i) => {
      const beam = makeBeam([AMBER, WARM_WHITE, RED, WARM_WHITE, AMBER][i]!, 7, 0.9, i % 2 === 1, i * 1.3);
      beam.fixture.position.set(x, 6.75, -0.7);
      scene.add(beam.fixture);
      this.front.push(beam);
    });
    for (let i = 0; i < 8; i++) {
      const x = -5.6 + i * 1.6;
      const beam = makeBeam(i % 3 === 0 ? WARM_WHITE : i % 2 ? RED : AMBER, 12, 1.1, false, i * 0.7);
      beam.fixture.position.set(x, 6.75, -6);
      scene.add(beam.fixture);
      this.back.push(beam);
    }

    // Haze: soft puffs drifting over the stage.
    const smokeMap = puff();
    for (let i = 0; i < (this.quality === 'high' ? 46 : 20); i++) {
      const sprite = new Sprite(new SpriteMaterial({ map: smokeMap, color: 0x8e8698, transparent: true, opacity: 0.05 + noise(i) * 0.09, depthWrite: false }));
      sprite.position.set(-8 + noise(i + 1) * 16, DECK + 0.2 + noise(i + 2) * 3.2, -7 + noise(i + 3) * 7.4);
      const size = 2 + noise(i + 4) * 3.5;
      sprite.scale.set(size, size * 0.7, 1);
      scene.add(sprite);
      this.smoke.push(sprite);
    }

    // The front rows, as silhouettes between the camera and the stage.
    const black = new MeshStandardMaterial({ color: 0x050505, roughness: 1 });
    const spots: [number, number][] = [[-5.2, 1.0], [-4.6, 1.9], [-3.9, 0.9], [-0.2, 1.3], [0.6, 2.0], [1.4, 1.1], [2.2, 1.7], [-5.3, 2.3], [3.0, 1.2], [-2.6, 2.6]];
    spots.forEach(([x, z], i) => {
      const body = new Group();
      body.position.set(x, 0, z);
      const height = 1.55 + noise(i + 20) * 0.25;
      body.add(mesh(new CylinderGeometry(0.2, 0.17, height - 0.3, 8), black, 0, (height - 0.3) / 2, 0));
      body.add(mesh(new SphereGeometry(0.12, 8, 6), black, 0, height - 0.12, 0));
      const arm = (side: number) => {
        const pivot = new Group();
        pivot.position.set(side * 0.2, height - 0.36, 0);
        const geometry = new CylinderGeometry(0.045, 0.04, 0.62, 6);
        geometry.translate(0, 0.31, 0);
        pivot.add(mesh(geometry, black));
        body.add(pivot);
        return pivot;
      };
      const armL = arm(1);
      const armR = arm(-1);
      this.scene.add(body);
      this.crowd.push({ body, armL, armR, phase: noise(i + 30), base: 0 });
    });
  }

  hit(time: number, mask: number): void {
    this.strumSide = -this.strumSide;
    this.hitGlow = 1;
    this.fretJitter = (noise(time * 13.1 + mask) - 0.5) * 0.08;
  }

  reset(): void {
    this.powered = false;
    this.powerAt = -Infinity;
    this.sparks.length = 0;
    this.last = 0;
  }

  power(on: boolean, time: number): void {
    this.powered = on;
    if (on) this.powerAt = time;
  }

  update(time: number, beat: number, shot: Shot): void {
    const dt = Math.min(0.05, Math.max(0, time - this.last));
    this.last = time;
    this.watchFrameRate();
    const bar = beat / 4;
    // Every fourth bar the guitarist leans back and raises the neck for a few beats;
    // switching Star Power on does the same, the classic move.
    const cycle = ((beat % 16) + 16) % 16;
    const cyclePose = smoothstep((cycle - 12) / 0.7) * (1 - smoothstep((cycle - 15.2) / 0.6));
    const sincePower = time - this.powerAt;
    const powerPose = sincePower >= 0 ? smoothstep(sincePower / 0.3) * (1 - smoothstep((sincePower - 1.6) / 0.5)) : 0;
    const pose = Math.max(cyclePose, powerPose);

    this.animateGuitarist(beat, dt, pose);
    this.animateVocalist(time, beat, dt);
    this.animateBassist(beat, dt);
    this.animateDrummer(beat);
    this.animateLights(time, beat, dt, pose);
    this.animateCrowd(beat);
    this.animateSparks(time, beat, dt);
    for (const [i, sprite] of this.smoke.entries()) {
      sprite.position.x += dt * (0.12 + noise(i + 5) * 0.15);
      if (sprite.position.x > 8.5) sprite.position.x = -8.5;
    }
    this.shoot(time, bar, pose, shot);
    this.composer.render();
  }

  /** `high` quality steps down once if the machine cannot keep up: lower resolution, no bloom. */
  private watchFrameRate(): void {
    const now = performance.now();
    const frame = now - this.lastFrame;
    this.lastFrame = now;
    if (this.degraded || this.quality !== 'high' || frame > 250) return;
    this.slowFor = frame > SLOW_FRAME_MS ? this.slowFor + frame / 1000 : Math.max(0, this.slowFor - frame / 1000);
    if (this.slowFor < SLOW_FOR) return;
    this.degraded = true;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1) * 0.75);
    if (this.bloom) this.bloom.enabled = false;
    this.resize();
  }

  /** Points the camera for the take on air. `age` is seconds since the cut, for the camera's own drift. */
  private shoot(time: number, bar: number, pose: number, shot: Shot): void {
    const camera = this.camera;
    const age = Math.max(0, time - shot.since);
    let fov = 40;
    camera.up.set(0, 1, 0);
    switch (shot.take) {
      case 'wide': {
        // The whole stage from the back of the room, dollying slowly sideways.
        const side = Math.sin(shot.since * 1.7) > 0 ? 1 : -1;
        camera.position.set(side * (2.2 - age * 0.1), 2.6, 8.2 - age * 0.08);
        camera.lookAt(0, DECK + 1.2, -2.5);
        // Tilted down so the band sits above the far end of the highway.
        camera.rotateX(-0.17);
        fov = 44;
        break;
      }
      case 'top': {
        // A crane over the front rows, looking down on the stage as it swings across.
        const swing = Math.sin(age * 0.18 + shot.since) * 2.4;
        camera.position.set(swing, 6.4, 2.6);
        camera.lookAt(swing * 0.4, DECK + 0.8, -2.6);
        camera.rotateX(-0.22);
        fov = 48;
        break;
      }
      case 'front': {
        // In the crowd, the front rows as silhouettes, the band above their heads.
        const drift = Math.sin(age * 0.25 + shot.since * 2.3) * 1.6;
        camera.position.set(drift, 1.75 + 0.06 * Math.sin(time * 1.3), 4.6);
        camera.lookAt(drift * 0.5, DECK + 2.1, -2.5);
        fov = 44;
        break;
      }
      case 'guitarist': {
        // A medium shot from the front, the guitarist in the left third.
        const subject = this.guitarist.root.position;
        const arc = 0.5 + 0.12 * Math.sin(age * 0.3);
        camera.position.set(subject.x + Math.sin(arc) * 2.6, DECK + 1.75, subject.z + Math.cos(arc) * 2.6);
        camera.lookAt(subject.x, DECK + 1.25, subject.z);
        camera.rotateY(-0.3);
        camera.rotateX(-0.08);
        fov = 38;
        break;
      }
      case 'guitaristHard': {
        // From the pit, below the deck, looking up at the guitarist, slowly arcing round him.
        const subject = this.guitarist.root.position;
        const arc = -0.42 + 0.2 * Math.sin(time * 0.22);
        const radius = 2.7 - 0.3 * pose;
        camera.position.set(subject.x + Math.sin(arc) * radius, DECK + 0.1 + 0.08 * Math.sin(time * 0.31), subject.z + Math.cos(arc) * radius);
        camera.lookAt(subject.x, DECK + 1.3 + 0.08 * pose, subject.z);
        // Turn right so the guitarist sits in the left third; a little roll for drama.
        camera.rotateY(-0.32);
        camera.rotateZ(0.05 + wobble(time * 0.7, 3) * 0.012);
        fov = 40 - 1.6 * pulse(bar, 5);
        break;
      }
      case 'vocalist': {
        // Close on the singer at the mic, head in the upper part of the frame.
        const subject = this.vocalist.root.position;
        const slide = 0.5 * Math.sin(age * 0.2 + 1);
        camera.position.set(subject.x + 0.9 + slide, DECK + 1.75, subject.z + 2.3);
        camera.lookAt(subject.x, DECK + 1.5, subject.z);
        camera.rotateX(-0.12);
        camera.rotateY(0.18);
        fov = 34;
        break;
      }
      case 'drummer': {
        // From the side of the riser, pushing in slowly, the drummer in the right third.
        const subject = this.drummer.root.position;
        const push = Math.min(1, age * 0.06);
        camera.position.set(subject.x - 2.0 + push * 0.3, DECK + 2.0, subject.z + 2.3 - push * 0.3);
        camera.lookAt(subject.x, DECK + 1.35, subject.z);
        camera.rotateY(0.22);
        camera.rotateX(-0.1);
        fov = 42;
        break;
      }
    }
    // Handheld shake, a touch more with Star Power.
    const shake = this.powered ? 2 : 1;
    camera.rotateX(wobble(time * 0.9, 5) * 0.006 * shake);
    camera.rotateY(wobble(time * 0.8, 9) * 0.006 * shake);
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }

  private animateGuitarist(beat: number, dt: number, pose: number): void {
    const rig = this.guitarist;
    const bang = Math.pow(0.5 + 0.5 * Math.cos(2 * Math.PI * beat), 2);
    rig.hips.position.y = rig.hipHeight - 0.08 - 0.05 * bang + 0.04 * pose;
    turn(rig.hips, 0, 0.12 * Math.sin(Math.PI * beat * 0.5));
    turn(rig.chest, 0.16 * bang - 0.34 * pose, 0, 0.05 * Math.sin(Math.PI * beat * 0.5));
    const head = 0.5 * bang - 0.12 - 0.35 * pose;
    turn(rig.head, head);
    // Long hair trails behind the head movement.
    this.laggedHead = approach(this.laggedHead, head, 7, dt);
    turn(rig.hair, -(head - this.laggedHead) * 1.2 - head * 0.3);

    this.guitar.group.rotation.set(-0.12, -0.2, 0.45 + 0.55 * pose);
    rig.root.updateMatrixWorld(true);

    // Picking hand: flips at every note, so fast passages make it tremble.
    this.strum = approach(this.strum, this.strumSide * 0.045, 45, dt);
    const pick = this.guitar.group.localToWorld(this.guitar.strum.clone().add(new Vector3(0, this.strum, 0.03)));
    reach(rig.armR, pick, this.chestDirection(rig, -1, -0.4, -0.5));
    // Fretting hand slides along the neck.
    const along = Math.min(0.95, Math.max(0.05, 0.5 + 0.35 * Math.sin((beat * Math.PI) / 8) + this.fretJitter));
    const fret = this.guitar.group.localToWorld(this.guitar.fret(along).add(new Vector3(0, -0.035, -0.015)));
    reach(rig.armL, fret, this.chestDirection(rig, 0.6, -1, -0.3));
    // Wide stance, knees out.
    this.plantFeet(rig, 0.3, 0.12, -0.28, -0.04);
  }

  private animateVocalist(time: number, beat: number, dt: number): void {
    const rig = this.vocalist;
    const bob = Math.pow(0.5 + 0.5 * Math.cos(2 * Math.PI * beat), 2);
    // Sings for three bars, then steps back from the mic for one and works the crowd.
    const phrase = ((beat % 16) + 16) % 16;
    const away = phrase >= 12.5 && phrase < 15.5;
    this.vocalStep = approach(this.vocalStep, away ? 1 : 0, 5, dt);
    const step = this.vocalStep;
    rig.root.position.z = -0.9 - 0.35 * step;
    rig.hips.position.y = rig.hipHeight - 0.03 - 0.03 * bob;
    turn(rig.chest, 0.12 + 0.05 * bob - 0.2 * step);
    turn(rig.head, 0.1 * bob - 0.05 - 0.15 * step);
    const singing = 1 - step;
    rig.mouth.scale.y = 1 + 4 * singing * Math.abs(Math.sin(time * 7.3)) * (0.6 + 0.4 * Math.sin(time * 1.3));
    rig.root.updateMatrixWorld(true);
    // The mic hand stays on the mic; away from it, it hangs by the side.
    const mic = this.mic.clone().add(new Vector3(-0.04, -0.06, -0.03));
    const rest = rig.chest.localToWorld(new Vector3(-0.3, 0.05, 0.12));
    reach(rig.armR, mic.lerp(rest, step), this.chestDirection(rig, -1, -1, 0));
    // The free arm pumps the air on the beat now and then, and goes up high to the crowd when away.
    const pump = (((beat % 8) + 8) % 8) > 4 ? 1 : 0;
    const fist = rig.chest.localToWorld(new Vector3(0.35, 0.95 + 0.12 * bob * pump - 0.55 * (1 - pump), 0.2));
    const high = rig.chest.localToWorld(new Vector3(0.3, 1.15 + 0.08 * bob, 0.15));
    reach(rig.armL, fist.lerp(high, step), this.chestDirection(rig, 1, -0.5, -0.5));
    this.plantFeet(rig, 0.16, 0.05, -0.16, 0.0);
  }

  private animateBassist(beat: number, dt: number): void {
    const rig = this.bassist;
    const bob = Math.pow(0.5 + 0.5 * Math.cos(Math.PI * beat), 2);
    rig.hips.position.y = rig.hipHeight - 0.05 - 0.04 * bob;
    turn(rig.chest, 0.08 + 0.06 * bob);
    turn(rig.head, 0.2 * bob);
    // Turns toward the drummer for the last bar of every four, to lock in with him.
    const phrase = ((beat % 16) + 16) % 16;
    rig.root.rotation.y = approach(rig.root.rotation.y, phrase >= 12 ? -0.75 : -0.3, 3, dt);
    this.bass.group.rotation.set(-0.1, -0.15, 0.3);
    rig.root.updateMatrixWorld(true);
    // Fingers pluck in eighths, alternating; the fretting hand moves to a new root every bar.
    const eighth = beat * 2;
    const finger = Math.floor(eighth) % 2 ? 1 : -1;
    const pluck = finger * 0.02 * (1 - Math.exp(-6 * (eighth - Math.floor(eighth))));
    const roots = [0.55, 0.4, 0.62, 0.48];
    this.bassFret = approach(this.bassFret, roots[((Math.floor(beat / 4) % 4) + 4) % 4]!, 14, dt);
    reach(rig.armR, this.bass.group.localToWorld(this.bass.strum.clone().add(new Vector3(0.02, pluck, 0.03))), this.chestDirection(rig, -1, -0.4, -0.5));
    reach(rig.armL, this.bass.group.localToWorld(this.bass.fret(this.bassFret).add(new Vector3(0, -0.035, -0.015))), this.chestDirection(rig, 0.6, -1, -0.3));
    this.plantFeet(rig, 0.22, 0.08, -0.22, -0.02);
  }

  private animateDrummer(beat: number): void {
    const rig = this.drummer;
    const kit = this.kit;
    rig.hips.position.y = 0.6 + 0.015 * Math.cos(Math.PI * 2 * beat);
    turn(rig.chest, 0.15);
    turn(rig.head, (this.powered ? 0.4 : 0.25) * Math.pow(0.5 + 0.5 * Math.cos(2 * Math.PI * beat), 2));
    rig.root.updateMatrixWorld(true);
    const world = (local: Vector3) => this.kitGroup.localToWorld(local.clone());
    // Each stroke goes from one drum up and down onto the next, in eighths.
    const stroke = (from: Vector3, to: Vector3, f: number) =>
      from.clone().lerp(to, smoothstep(f)).add(new Vector3(0, 0.2 * Math.sin(Math.PI * f), -0.05 * Math.sin(Math.PI * f)));
    const eighth = Math.floor(beat * 2);
    const f = beat * 2 - eighth;
    // Right hand: hi-hat, a crash on the first beat of every fourth bar, toms in the last beat.
    const crashEvery = this.powered ? 8 : 32;
    const right = (n: number) => (n % crashEvery === 0 ? kit.crash : n % 8 >= 6 ? (n % 2 ? kit.floorTom : kit.tomR) : kit.hihat);
    // Left hand: snare on 2 and 4, resting just above it otherwise; tom fill with the right.
    const left = (n: number) => (n % 8 >= 6 ? kit.tomL : n % 4 === 2 ? kit.snare : kit.snare.clone().add(new Vector3(0, 0.08, 0)));
    reach(rig.armR, world(stroke(right(eighth), right(eighth + 1), f)), this.chestDirection(rig, -1, -0.6, 0));
    reach(rig.armL, world(stroke(left(eighth), left(eighth + 1), f)), this.chestDirection(rig, 1, -0.6, 0));
    // Counted from the last crash; the lead-in has negative beats, hence the double modulo.
    const sinceCrash = ((eighth % crashEvery) + crashEvery) % crashEvery;
    const crash = sinceCrash < 2 ? Math.exp(-f * 3 - sinceCrash * 3) : 0;
    kit.cymbals.crash.rotation.z = 0.12 * crash * Math.sin(beat * 30);
    kit.cymbals.hihat.rotation.z = 0.03 * Math.exp(-f * 8);
    // Feet on the pedals; the kick foot taps on 1 and 3.
    const kickTap = eighth % 4 === 0 ? Math.sin(Math.PI * Math.min(1, f * 2)) : 0;
    reach(rig.legR, world(kit.kickPedal.clone().add(new Vector3(0, 0.06 + 0.05 * kickTap, 0))), new Vector3(0, 0.3, 1));
    reach(rig.legL, world(kit.hatPedal.clone().add(new Vector3(0, 0.06, 0))), new Vector3(0, 0.3, 1));
  }

  private animateLights(time: number, beat: number, dt: number, pose: number): void {
    this.hitGlow = approach(this.hitGlow, 0, 10, dt);
    const barFlash = pulse(beat / 4, 4);
    const surge = Math.max(0, 1 - (time - this.powerAt) / 0.8);
    this.key.intensity = 50 + 18 * this.hitGlow + 25 * pose;
    const rimBeat = pulse(beat, 5);
    for (const [i, rim] of this.rims.entries()) {
      rim.color.set(this.powered ? POWER_RIM : i === 1 ? AMBER : RED);
      rim.intensity = 160 + 140 * rimBeat + 300 * surge;
    }
    // Front moving heads sweep across the stage, faster in the hero pose and with Star Power.
    const speed = this.powered ? 1.6 : 1;
    for (const beam of this.front) {
      const sweep = Math.sin(time * 0.9 * speed + beam.phase);
      beam.aim.set(beam.fixture.position.x + sweep * 2.5, DECK, -2 + Math.cos(time * 0.7 * speed + beam.phase) * 1.5);
      beam.fixture.lookAt(beam.aim);
      beam.material.uniforms.opacity!.value = 0.22 + 0.25 * barFlash + 0.2 * pose;
      if (beam.light) beam.light.intensity = 70 + 60 * barFlash;
    }
    // Back fans open and close toward the audience, flashing on every bar.
    for (const [i, beam] of this.back.entries()) {
      const fan = Math.sin(time * 0.6 * speed + (i % 2 ? Math.PI : 0)) * 0.5 + (i - 3.5) * 0.25;
      beam.aim.set(beam.fixture.position.x + Math.sin(fan) * 6, 0, 4 + Math.cos(time * 0.5 + i) * 2);
      beam.fixture.lookAt(beam.aim);
      const color = this.powered ? POWER_RIM : i % 3 === 0 ? WARM_WHITE : i % 2 ? RED : AMBER;
      beam.material.uniforms.color!.value.set(color);
      beam.material.uniforms.opacity!.value = 0.12 + 0.45 * barFlash + 0.25 * pose + 0.4 * surge;
    }
  }

  private animateCrowd(beat: number): void {
    const jump = this.powered ? 1 : 0.5;
    for (const person of this.crowd) {
      const b = beat + person.phase * 0.3;
      const hop = Math.max(0, Math.sin(Math.PI * 2 * b));
      person.body.position.y = 0.08 * hop * jump;
      // Fists pumping on the beat, both hands up with Star Power.
      const pump = 0.25 + 0.35 * Math.pow(0.5 + 0.5 * Math.cos(2 * Math.PI * b), 3);
      person.armR.rotation.z = -0.25 - pump * 0.3;
      person.armR.rotation.x = -0.2;
      person.armL.rotation.z = this.powered || person.phase > 0.5 ? 0.25 + pump * 0.3 : 2.6;
      person.armL.rotation.x = -0.2;
    }
  }

  private animateSparks(time: number, beat: number, dt: number): void {
    // Fountains fire for two beats every two bars, all the time with Star Power.
    const firing = this.powered || beat % 8 < 2;
    if (firing) {
      for (const emitter of this.emitters) {
        for (let i = 0; i < 6; i++) {
          if (this.sparks.length >= 900) break;
          const angle = noise(time * 91 + i * 7 + emitter.x) * Math.PI * 2;
          const spread = noise(time * 37 + i * 3 + emitter.x) * 0.6;
          this.sparks.push({
            position: emitter.clone(),
            velocity: new Vector3(Math.cos(angle) * spread, 5.2 + noise(time * 53 + i) * 1.6, Math.sin(angle) * spread),
            life: 0.9 + noise(time * 17 + i) * 0.5,
          });
        }
      }
    }
    let n = 0;
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const spark = this.sparks[i]!;
      spark.life -= dt;
      if (spark.life <= 0) {
        this.sparks.splice(i, 1);
        continue;
      }
      spark.velocity.y -= 9.8 * dt;
      spark.position.addScaledVector(spark.velocity, dt);
      this.sparkPositions.set([spark.position.x, spark.position.y, spark.position.z], n * 3);
      n++;
    }
    this.sparkPoints.geometry.attributes.position!.needsUpdate = true;
    this.sparkPoints.geometry.setDrawRange(0, n);
  }

  /** A direction given in the figure's chest space, in world space: used as the elbow or knee pole. */
  private chestDirection(rig: Rig, x: number, y: number, z: number): Vector3 {
    return rig.chest.localToWorld(new Vector3(x, y, z)).sub(rig.chest.getWorldPosition(new Vector3()));
  }

  /** Keeps both feet on the floor at fixed spots (figure space) while the hips move. */
  private plantFeet(rig: Rig, leftX: number, leftZ: number, rightX: number, rightZ: number): void {
    const knees = rig.root.localToWorld(new Vector3(0, 0, 1)).sub(rig.root.position);
    reach(rig.legL, rig.root.localToWorld(new Vector3(leftX, 0.09, leftZ)), knees.clone().add(new Vector3(0.3, 0, 0)));
    reach(rig.legR, rig.root.localToWorld(new Vector3(rightX, 0.09, rightZ)), knees.clone().add(new Vector3(-0.3, 0, 0)));
  }
}
