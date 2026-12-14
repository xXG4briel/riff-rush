import {
  BoxGeometry,
  BufferGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  LineBasicMaterial,
  LineSegments,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Shape,
  SphereGeometry,
  Vector3,
} from 'three';
import { mat, mesh } from './rig';
import { ampPanel, grille, kickHead, sunburst } from './textures';

export interface Instrument {
  group: Group;
  /** Where the picking hand strums, in the instrument's own space. */
  strum: Vector3;
  /** Point on the neck at position 0 (nut side, far) … 1 (body side), in the instrument's own space. */
  fret: (at: number) => Vector3;
}

/** A generic double-cutaway body, neck along +X, top facing +Z. Original outline. */
function bodyShape(): Shape {
  const s = new Shape();
  s.moveTo(-0.23, 0);
  s.bezierCurveTo(-0.23, 0.17, -0.09, 0.2, 0.0, 0.13);
  s.bezierCurveTo(0.06, 0.1, 0.1, 0.17, 0.19, 0.16);
  s.bezierCurveTo(0.25, 0.15, 0.21, 0.08, 0.13, 0.045);
  s.lineTo(0.13, -0.04);
  s.bezierCurveTo(0.18, -0.07, 0.18, -0.13, 0.12, -0.14);
  s.bezierCurveTo(0.05, -0.15, 0.03, -0.1, -0.04, -0.15);
  s.bezierCurveTo(-0.13, -0.21, -0.23, -0.16, -0.23, 0);
  return s;
}

export function makeGuitar(options: { burst?: [string, string, string]; color?: number; neck?: number; strings?: number } = {}): Instrument {
  const group = new Group();
  const neckLength = options.neck ?? 0.6;
  const strings = options.strings ?? 6;
  const body = new ExtrudeGeometry(bodyShape(), { depth: 0.045, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 2, curveSegments: 10 });
  body.translate(0, 0, -0.0225);
  let finish: MeshPhysicalMaterial;
  if (options.burst) {
    const map = sunburst(...options.burst);
    // Cap UVs are the shape's own coordinates: stretch the texture over the body's bounds.
    map.repeat.set(1 / 0.5, 1 / 0.38);
    map.offset.set(0.24 / 0.5, 0.19 / 0.38);
    finish = new MeshPhysicalMaterial({ map, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.08 });
  } else {
    finish = new MeshPhysicalMaterial({ color: options.color ?? 0x111111, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.1 });
  }
  group.add(mesh(body, finish));

  const chrome = new MeshStandardMaterial({ color: 0xdddddd, roughness: 0.2, metalness: 1 });
  const black = mat(0x0a0a0a, 0.5);
  const wood = mat(0x3a2414, 0.6);
  const maple = mat(0xc89a5e, 0.5);
  const top = 0.03;
  // Neck and fretboard, from the body joint out along +X.
  group.add(mesh(new BoxGeometry(neckLength, 0.05, 0.026), maple, 0.12 + neckLength / 2, 0, 0.012));
  group.add(mesh(new BoxGeometry(neckLength, 0.052, 0.006), wood, 0.12 + neckLength / 2, 0, top));
  for (let i = 1; i < 16; i++) {
    const x = 0.12 + neckLength - neckLength * (1 - Math.pow(0.94, i));
    group.add(mesh(new BoxGeometry(0.003, 0.052, 0.003), chrome, x, 0, top + 0.004));
  }
  const headstock = mesh(new BoxGeometry(0.18, 0.075, 0.018), finish, 0.12 + neckLength + 0.09, 0.008, 0.008);
  headstock.rotation.y = 0.12;
  group.add(headstock);
  for (let i = 0; i < strings; i++) {
    group.add(mesh(new CylinderGeometry(0.006, 0.006, 0.03, 6), chrome, 0.12 + neckLength + 0.03 + i * 0.024, 0.04, 0.0));
  }
  // Pickups, bridge and knobs.
  for (const x of [-0.06, 0.05]) group.add(mesh(new BoxGeometry(0.035, 0.075, 0.012), black, x, 0, top));
  group.add(mesh(new BoxGeometry(0.03, 0.08, 0.012), chrome, -0.13, 0, top));
  for (let i = 0; i < 3; i++) {
    const knob = mesh(new CylinderGeometry(0.011, 0.012, 0.016, 8), black, -0.15 + i * 0.04, -0.1 - i * 0.012, top);
    knob.rotation.x = Math.PI / 2;
    group.add(knob);
  }
  // Strings: thin lines from the bridge to the nut.
  const points: number[] = [];
  for (let i = 0; i < strings; i++) {
    const y = (i - (strings - 1) / 2) * 0.0075;
    points.push(-0.13, y, top + 0.008, 0.12 + neckLength, y * 1.15, top + 0.007);
  }
  const lines = new BufferGeometry();
  lines.setAttribute('position', new Float32BufferAttribute(points, 3));
  group.add(new LineSegments(lines, new LineBasicMaterial({ color: 0xe8e8e8 })));

  return {
    group,
    strum: new Vector3(0.0, 0.0, 0.05),
    fret: (at: number) => new Vector3(0.12 + neckLength * (1 - at) * 0.92 + 0.03, 0.0, 0.0),
  };
}

export function makeAmpStack(): Group {
  const group = new Group();
  const tolex = mat(0x0c0b0b, 0.85);
  const front = new MeshStandardMaterial({ map: grille(), roughness: 0.9 });
  for (let i = 0; i < 2; i++) {
    const y = 0.38 + i * 0.76;
    group.add(mesh(new BoxGeometry(0.76, 0.75, 0.36), [tolex, tolex, tolex, tolex, front, tolex], 0, y, 0));
  }
  const panel = new MeshStandardMaterial({ map: ampPanel(), roughness: 0.5, metalness: 0.2 });
  group.add(mesh(new BoxGeometry(0.76, 0.27, 0.3), [tolex, tolex, tolex, tolex, panel, tolex], 0, 1.66, -0.02));
  return group;
}

export interface DrumKit {
  group: Group;
  /** Places the sticks hit, in the kit's space (the drummer sits at the origin facing +Z). */
  hihat: Vector3;
  snare: Vector3;
  tomL: Vector3;
  tomR: Vector3;
  floorTom: Vector3;
  crash: Vector3;
  ride: Vector3;
  kickPedal: Vector3;
  hatPedal: Vector3;
  /** Cymbals, so they can wobble when hit. */
  cymbals: { crash: Group; ride: Group; hihat: Group };
}

export function makeDrumKit(): DrumKit {
  const group = new Group();
  const shell = new MeshPhysicalMaterial({ color: 0x5a0a0e, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.1 });
  const headMat = mat(0xe6e0d2, 0.6);
  const chrome = new MeshStandardMaterial({ color: 0xcccccc, roughness: 0.25, metalness: 1 });
  const bronze = new MeshStandardMaterial({ color: 0xc9a046, roughness: 0.28, metalness: 1, flatShading: true });

  const drum = (radius: number, depth: number, x: number, y: number, z: number, tilt = 0.25) => {
    const d = new Group();
    d.position.set(x, y, z);
    d.rotation.x = tilt;
    d.add(mesh(new CylinderGeometry(radius, radius, depth, 16), shell, 0, -depth / 2, 0));
    d.add(mesh(new CylinderGeometry(radius * 1.01, radius * 1.01, 0.006, 16), headMat, 0, 0, 0));
    group.add(d);
    return new Vector3(x, y + 0.01, z);
  };
  const cymbal = (radius: number, x: number, y: number, z: number, tilt: number) => {
    const c = new Group();
    c.position.set(x, y, z);
    c.rotation.x = tilt;
    c.add(mesh(new CylinderGeometry(radius * 0.08, radius, 0.012, 18), bronze));
    group.add(c);
    group.add(mesh(new CylinderGeometry(0.008, 0.008, y, 6), chrome, x, y / 2, z));
    return c;
  };

  // Kick drum lying on its side, front head to the audience.
  const kick = new Group();
  kick.position.set(0, 0.28, 0.5);
  kick.rotation.x = Math.PI / 2;
  kick.add(mesh(new CylinderGeometry(0.28, 0.28, 0.42, 20), shell));
  const head = mesh(new CylinderGeometry(0.281, 0.281, 0.005, 20), new MeshStandardMaterial({ map: kickHead(), roughness: 0.6 }), 0, 0.212, 0);
  kick.add(head);
  group.add(kick);

  const snare = drum(0.18, 0.13, 0.22, 0.66, 0.36);
  const tomL = drum(0.13, 0.15, 0.13, 0.86, 0.55, 0.45);
  const tomR = drum(0.14, 0.16, -0.15, 0.86, 0.55, 0.45);
  const floorTom = drum(0.21, 0.4, -0.42, 0.56, 0.32, 0.1);
  for (const leg of [-1, 1]) group.add(mesh(new CylinderGeometry(0.008, 0.008, 0.36, 6), chrome, -0.42 + leg * 0.17, 0.18, 0.32));
  const hihat = cymbal(0.18, 0.46, 0.88, 0.32, 0.05);
  const crash = cymbal(0.24, 0.48, 1.32, 0.62, 0.35);
  const ride = cymbal(0.27, -0.58, 1.14, 0.55, 0.3);
  // Stool.
  group.add(mesh(new CylinderGeometry(0.17, 0.15, 0.08, 12), mat(0x111111, 0.8), 0, 0.5, -0.05));
  group.add(mesh(new CylinderGeometry(0.02, 0.02, 0.46, 6), chrome, 0, 0.23, -0.05));

  const lift = new Vector3(0, 0.02, 0);
  return {
    group,
    hihat: new Vector3(0.38, 0.9, 0.3),
    snare: snare.add(lift),
    tomL,
    tomR,
    floorTom,
    crash: new Vector3(0.38, 1.34, 0.52),
    ride: new Vector3(-0.48, 1.16, 0.45),
    kickPedal: new Vector3(0.08, 0.05, 0.25),
    hatPedal: new Vector3(0.32, 0.05, 0.18),
    cymbals: { crash, ride, hihat },
  };
}

export function makeMicStand(height: number): { group: Group; mic: Vector3 } {
  const group = new Group();
  const black = mat(0x0b0b0b, 0.4, 0.4);
  group.add(mesh(new CylinderGeometry(0.16, 0.18, 0.025, 12), black, 0, 0.012, 0));
  group.add(mesh(new CylinderGeometry(0.009, 0.009, height, 6), black, 0, height / 2, 0));
  const mic = mesh(new CylinderGeometry(0.016, 0.011, 0.16, 8), black, 0, height + 0.05, 0.06);
  mic.rotation.x = 1.1;
  group.add(mic);
  group.add(mesh(new SphereGeometry(0.026, 8, 6), new MeshStandardMaterial({ color: 0x999999, metalness: 1, roughness: 0.4 }), 0, height + 0.08, 0.13));
  return { group, mic: new Vector3(0, height + 0.06, 0.08) };
}

/** A floor monitor wedge at the stage front, angled up toward the band. */
export function makeWedge(): Group {
  const group = new Group();
  const box = mesh(new BoxGeometry(0.6, 0.32, 0.45), [mat(0x0b0b0b, 0.8), mat(0x0b0b0b, 0.8), mat(0x0b0b0b, 0.8), mat(0x0b0b0b, 0.8), new MeshStandardMaterial({ map: grille(), roughness: 0.9 }), mat(0x0b0b0b, 0.8)]);
  box.rotation.x = -0.5;
  box.rotation.y = Math.PI;
  box.position.y = 0.18;
  group.add(box);
  return group;
}
