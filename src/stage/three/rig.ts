import {
  BoxGeometry,
  Euler,
  CapsuleGeometry,
  ConeGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  SphereGeometry,
  Vector3,
  type BufferGeometry,
  type Material,
} from 'three';

/** Low-poly, flat-shaded material: the look of a 2000s console game. */
export function mat(color: number, roughness = 0.75, metalness = 0): MeshStandardMaterial {
  return new MeshStandardMaterial({ color, roughness, metalness, flatShading: true });
}

export function mesh(geometry: BufferGeometry, material: Material | Material[], x = 0, y = 0, z = 0): Mesh {
  const m = new Mesh(geometry, material);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/** A limb segment hanging down (-Y) from its joint. */
function segment(length: number, radius: number, material: Material): Mesh {
  const geometry = new CapsuleGeometry(radius, Math.max(0.001, length - radius * 2), 3, 8);
  geometry.translate(0, -length / 2, 0);
  return mesh(geometry, material);
}

export interface Limb {
  /** Shoulder or hip joint. */
  root: Object3D;
  /** Elbow or knee joint, a child of `root`. */
  mid: Object3D;
  /** Hand or foot. */
  end: Object3D;
  upper: number;
  lower: number;
}

/**
 * The skeleton every band member shares, in metres for a figure of size 1. Locked: the
 * animation (grips on the guitar, feet on the floor, sticks on the drums) is tuned to these
 * joints, so a visual pass on faces, clothes and hair must build around them, not move them.
 */
export const BODY = {
  /** Hip joint above the floor, at rest. */
  hipHeight: 0.96,
  /** Leg sockets, from the hips. */
  legX: 0.09,
  legY: -0.04,
  thigh: 0.47,
  shin: 0.47,
  /** Ankle above the floor when the foot is planted. */
  ankle: 0.09,
  /** Chest joint above the hips. */
  chestY: 0.06,
  /** Shoulder sockets, from the chest joint. */
  shoulderX: 0.22,
  shoulderY: 0.46,
  upperArm: 0.28,
  forearm: 0.26,
  /** Neck joint (head pivot) above the chest joint. */
  neckY: 0.58,
} as const;

export interface Look {
  skin: number;
  shirt: number;
  /** Arms in the shirt colour up to the elbow (jacket) or to mid upper arm (t-shirt); bare arms if absent. */
  sleeves?: 'long' | 'short';
  pants: number;
  shoes: number;
  hair: number;
  hairStyle: 'long' | 'spiky' | 'short' | 'cap';
  /** Height multiplier. */
  size?: number;
  /** Shirt cut away at the shoulders, for a vest or tank top. */
  bulk?: number;
}

export interface Rig {
  root: Object3D;
  hips: Object3D;
  chest: Object3D;
  head: Object3D;
  /** Swings behind the head with a lag, for long hair. */
  hair: Object3D;
  armL: Limb;
  armR: Limb;
  legL: Limb;
  legR: Limb;
  mouth: Object3D;
  /** Hip height at rest. */
  hipHeight: number;
}

function limb(upper: number, lower: number, radius: number, upperMat: Material, lowerMat: Material, endMesh: Mesh, sleeve?: { mat: Material; length: number }): Limb {
  const root = new Group();
  const mid = new Group();
  const end = new Group();
  root.add(segment(upper, radius, upperMat));
  if (sleeve) root.add(segment(sleeve.length, radius * 1.25, sleeve.mat));
  mid.position.y = -upper;
  mid.add(segment(lower, radius * 0.88, lowerMat));
  end.position.y = -lower;
  end.add(endMesh);
  mid.add(end);
  root.add(mid);
  return { root, mid, end, upper, lower };
}

/** A band member, standing at the origin, facing +Z. Right hand on the -X side. */
export function makeRig(look: Look): Rig {
  const s = look.size ?? 1;
  const skin = mat(look.skin, 0.6);
  const shirt = mat(look.shirt, 0.8);
  const pants = mat(look.pants, 0.9);
  const shoes = mat(look.shoes, 0.5);
  const hairMat = mat(look.hair, 0.7);
  const thigh = BODY.thigh * s;
  const shin = BODY.shin * s;
  const hipHeight = BODY.hipHeight * s;
  const root = new Group();
  const hips = new Group();
  hips.position.y = hipHeight;
  root.add(hips);

  // Pelvis and belt.
  const pelvis = mesh(new CylinderGeometry(0.16 * s, 0.15 * s, 0.2 * s, 8), pants, 0, -0.02 * s, 0);
  pelvis.scale.z = 0.68;
  hips.add(pelvis);
  const belt = mesh(new CylinderGeometry(0.163 * s, 0.163 * s, 0.04 * s, 8), mat(0x161210, 0.4, 0.3), 0, 0.07 * s, 0);
  belt.scale.z = 0.68;
  hips.add(belt);

  const chest = new Group();
  chest.position.y = BODY.chestY * s;
  hips.add(chest);
  const bulk = look.bulk ?? 1;
  const torso = mesh(new CylinderGeometry(0.205 * s * bulk, 0.155 * s, 0.5 * s, 8), shirt, 0, 0.26 * s, 0);
  torso.scale.z = 0.62;
  chest.add(torso);
  // Shoulders: a rounded cap so the arms do not look stuck on.
  for (const side of [-1, 1]) {
    const cap = mesh(new SphereGeometry(0.075 * s, 8, 6), look.sleeves ? shirt : skin, side * 0.2 * s, 0.47 * s, 0);
    chest.add(cap);
  }
  const neck = mesh(new CylinderGeometry(0.05 * s, 0.06 * s, 0.1 * s, 7), skin, 0, 0.55 * s, 0);
  chest.add(neck);

  const head = new Group();
  head.position.y = BODY.neckY * s;
  chest.add(head);
  const skull = mesh(new SphereGeometry(0.115 * s, 10, 8), skin, 0, 0.12 * s, 0.005 * s);
  skull.scale.set(0.9, 1.08, 1);
  head.add(skull);
  const jaw = mesh(new BoxGeometry(0.15 * s, 0.07 * s, 0.13 * s), skin, 0, 0.045 * s, 0.03 * s);
  head.add(jaw);
  const dark = mat(0x0b0807, 0.5);
  for (const side of [-1, 1]) {
    head.add(mesh(new BoxGeometry(0.03 * s, 0.014 * s, 0.01 * s), dark, side * 0.04 * s, 0.135 * s, 0.108 * s));
    head.add(mesh(new BoxGeometry(0.045 * s, 0.012 * s, 0.012 * s), hairMat, side * 0.042 * s, 0.163 * s, 0.106 * s));
  }
  head.add(mesh(new BoxGeometry(0.022 * s, 0.045 * s, 0.03 * s), skin, 0, 0.11 * s, 0.118 * s));
  const mouth = mesh(new BoxGeometry(0.05 * s, 0.012 * s, 0.01 * s), mat(0x2a0806, 0.6), 0, 0.06 * s, 0.098 * s);
  head.add(mouth);

  // Hair: a cap on the skull plus a style.
  const hair = new Group();
  hair.position.set(0, 0.2 * s, -0.04 * s);
  head.add(hair);
  if (look.hairStyle !== 'cap') {
    const top = mesh(new SphereGeometry(0.125 * s, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.42), hairMat, 0, 0.125 * s, -0.02 * s);
    top.scale.set(0.95, 1.05, 1.05);
    head.add(top);
  }
  if (look.hairStyle === 'long') {
    // Strands hanging from the back and sides, past the shoulders.
    for (let i = 0; i < 9; i++) {
      const angle = Math.PI * (-0.05 + (i / 8) * 1.1);
      const length = (0.42 + (i % 3) * 0.06) * s;
      const strand = new BoxGeometry(0.06 * s, length, 0.04 * s);
      strand.translate(0, -length / 2, 0);
      const m = mesh(strand, hairMat, Math.cos(angle) * 0.11 * s, 0, -Math.sin(angle) * 0.07 * s + 0.02 * s);
      m.rotation.z = Math.cos(angle) * 0.25;
      m.rotation.x = -Math.sin(angle) * 0.12;
      hair.add(m);
    }
  } else if (look.hairStyle === 'spiky') {
    for (let i = 0; i < 9; i++) {
      const spike = mesh(new ConeGeometry(0.03 * s, 0.11 * s, 4), hairMat, (i % 3 - 1) * 0.06 * s, 0.02 * s, (Math.floor(i / 3) - 0.6) * 0.06 * s);
      spike.rotation.set((Math.floor(i / 3) - 1) * -0.5, 0, (i % 3 - 1) * -0.5);
      hair.add(spike);
    }
  } else if (look.hairStyle === 'cap') {
    const cap = mesh(new SphereGeometry(0.128 * s, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.5), hairMat, 0, 0.13 * s, 0);
    head.add(cap);
    const brim = mesh(new BoxGeometry(0.15 * s, 0.012 * s, 0.1 * s), hairMat, 0, 0.14 * s, -0.15 * s);
    head.add(brim);
  }

  const hand = () => mesh(new SphereGeometry(0.048 * s, 7, 5), skin);
  const armMat = look.sleeves === 'long' ? shirt : skin;
  const sleeve = look.sleeves === 'short' ? { mat: shirt, length: 0.15 * s } : undefined;
  const armR = limb(BODY.upperArm * s, BODY.forearm * s, 0.048 * s, armMat, armMat, hand(), sleeve);
  const armL = limb(BODY.upperArm * s, BODY.forearm * s, 0.048 * s, armMat, armMat, hand(), sleeve);
  armR.root.position.set(-BODY.shoulderX * s, BODY.shoulderY * s, 0);
  armL.root.position.set(BODY.shoulderX * s, BODY.shoulderY * s, 0);
  chest.add(armR.root, armL.root);

  const boot = () => {
    const geometry = new BoxGeometry(0.11 * s, 0.09 * s, 0.26 * s);
    geometry.translate(0, -0.02 * s, 0.06 * s);
    return mesh(geometry, shoes);
  };
  const legR = limb(thigh, shin, 0.07 * s, pants, pants, boot());
  const legL = limb(thigh, shin, 0.07 * s, pants, pants, boot());
  legR.root.position.set(-BODY.legX * s, BODY.legY * s, 0);
  legL.root.position.set(BODY.legX * s, BODY.legY * s, 0);
  hips.add(legR.root, legL.root);

  return { root, hips, chest, head, hair, armL, armR, legL, legR, mouth, hipHeight };
}

const q = new Quaternion();
const euler = new Euler();
const a = new Vector3();
const b = new Vector3();
const c = new Vector3();
const d = new Vector3();
const r = new Vector3();

/** Rotates a joint from its rest pose by these angles (radians, in its own axes). Joints rest at identity. */
export function turn(joint: Object3D, x: number, y = 0, z = 0): void {
  joint.quaternion.setFromEuler(euler.set(x, y, z));
}

/**
 * Rotates a joint so its child (`towards`, the next joint) lies along `direction`, given in
 * world space, by the smallest rotation from rest.
 */
function aim(bone: Object3D, towards: Object3D, direction: Vector3): void {
  bone.parent!.getWorldQuaternion(q).invert();
  a.copy(direction).applyQuaternion(q).normalize();
  r.copy(towards.position).normalize();
  bone.quaternion.setFromUnitVectors(r, a);
}

/**
 * Two-bone inverse kinematics: bends the limb so its end reaches `target` (world space),
 * with the elbow or knee pushed toward `pole` (a world direction).
 */
export function reach(limb: Limb, target: Vector3, pole: Vector3): void {
  limb.root.parent!.updateWorldMatrix(true, false);
  const start = limb.root.getWorldPosition(b);
  const toTarget = c.copy(target).sub(start);
  const length = Math.min(Math.max(toTarget.length(), 0.01), (limb.upper + limb.lower) * 0.999);
  toTarget.normalize();
  const cos = (limb.upper ** 2 + length ** 2 - limb.lower ** 2) / (2 * limb.upper * length);
  const sin = Math.sqrt(Math.max(0, 1 - cos * cos));
  // The pole, made perpendicular to the reach direction.
  d.copy(pole).addScaledVector(toTarget, -pole.dot(toTarget));
  if (d.lengthSq() < 1e-6) d.set(0, 0, 1);
  d.normalize();
  const elbow = new Vector3().copy(start).addScaledVector(toTarget, limb.upper * cos).addScaledVector(d, limb.upper * sin);
  aim(limb.root, limb.mid, c.copy(elbow).sub(start));
  limb.root.updateWorldMatrix(false, true);
  aim(limb.mid, limb.end, c.copy(target).sub(elbow));
}
