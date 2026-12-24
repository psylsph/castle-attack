/** Draws the trebuchet, its sling and the shot (stage 5, T5.1). */
import * as THREE from 'three';
import type { AmmoDef, AmmoId } from '../data/ammunition';
import type { LevelSession } from '../game/LevelSession';
import type { BodyPose } from '../game/Trebuchet';
import type { AssetLibrary } from './AssetLibrary';
import { inRiver } from './environments/river';

const ROPE_RADIUS = 0.028;
const CHAIN_RADIUS = 0.045;
const UP = new THREE.Vector3(0, 1, 0);

export class TrebuchetView {
  private readonly root: THREE.Object3D;
  private readonly assets: AssetLibrary;
  private readonly session: LevelSession;
  private readonly ammo: Record<AmmoId, AmmoDef>;
  private readonly arm: THREE.Group;
  private readonly counterweight: THREE.Group;
  private readonly pouch: THREE.Group;
  private readonly ropes: THREE.Mesh[];
  private readonly chain: THREE.Mesh;
  /** Unit cylinder shared by the ropes and the chain. */
  private readonly strand = new THREE.CylinderGeometry(1, 1, 1, 6);
  private shot: { id: AmmoId; main: THREE.Group; second: THREE.Group } | null =
    null;

  /** The shot fell in the river and stays under until the next one. */
  private sunk = false;

  private readonly from = new THREE.Vector3();
  private readonly to = new THREE.Vector3();

  constructor(
    root: THREE.Object3D,
    assets: AssetLibrary,
    session: LevelSession,
    ammo: Record<AmmoId, AmmoDef>,
  ) {
    this.root = root;
    this.assets = assets;
    this.session = session;
    this.ammo = ammo;
    const wanted = session.level.trebuchet.model;
    const model = assets.has(`${wanted}_frame`) ? wanted : 'trebuchet_basic';
    const frame = assets.instantiate(`${model}_frame`);
    frame.position.copy(session.trebuchet.position);
    this.arm = assets.instantiate(`${model}_arm`);
    this.counterweight = assets.instantiate(`${model}_counterweight`);
    this.pouch = assets.instantiate('sling_pouch');
    this.ropes = [0, 1].map(() => this.makeStrand('rope'));
    this.chain = this.makeStrand('iron');
    root.add(frame, this.arm, this.counterweight, this.pouch);
  }

  update(): void {
    const { trebuchet, chainBody } = this.session;
    const { state, poses } = trebuchet;
    const shot = this.loadShot(this.session.selectedAmmo);
    applyPose(this.arm, poses.arm);
    applyPose(this.counterweight, poses.counterweight);
    applyPose(shot.main, poses.projectile);

    const held = state === 'loaded' || state === 'firing';
    const radius = trebuchet.projectileRadius;
    const { position } = poses.projectile;
    if (held) this.sunk = false;
    else if (position.y < 0.6 && inRiver(position.x, position.z)) {
      this.sunk = true;
    }
    shot.main.visible = held || (trebuchet.projectileIntact && !this.sunk);
    this.pouch.visible = held;
    this.pouch.position.copy(shot.main.position);
    this.pouch.scale.setScalar(radius);

    // The sling: taut to the shot while held, hanging loose afterwards.
    const tip = trebuchet.getArmTip();
    this.ropes.forEach((rope, i) => {
      const side = i === 0 ? -1 : 1;
      this.from.copy(tip);
      if (held) this.to.copy(shot.main.position);
      else this.to.copy(tip).setY(tip.y - 0.9);
      this.to.z += side * radius * (held ? 0.95 : 0.3);
      stretch(rope, this.from, this.to, ROPE_RADIUS);
    });

    shot.second.visible = chainBody !== null && !this.sunk;
    this.chain.visible = chainBody !== null && shot.main.visible;
    if (chainBody !== null) {
      applyPose(shot.second, {
        position: chainBody.translation(),
        rotation: chainBody.rotation(),
      });
      stretch(
        this.chain,
        shot.main.position,
        shot.second.position,
        CHAIN_RADIUS,
      );
    }
  }

  /** Only frees what this view made; models belong to the library. */
  dispose(): void {
    this.strand.dispose();
  }

  private loadShot(id: AmmoId): {
    main: THREE.Group;
    second: THREE.Group;
  } {
    if (this.shot?.id === id) return this.shot;
    this.shot?.main.removeFromParent();
    this.shot?.second.removeFromParent();
    const make = (): THREE.Group => {
      const { modelOf, color, radius } = this.ammo[id];
      const group =
        modelOf === undefined
          ? this.assets.instantiate(`ammo_${id}`)
          : this.assets.instantiate(`ammo_${modelOf}`, color);
      group.scale.setScalar(radius);
      this.root.add(group);
      return group;
    };
    this.shot = { id, main: make(), second: make() };
    return this.shot;
  }

  private makeStrand(material: string): THREE.Mesh {
    const mesh = new THREE.Mesh(
      this.strand,
      this.assets.materials.get(material),
    );
    mesh.castShadow = true;
    this.root.add(mesh);
    return mesh;
  }
}

function applyPose(object: THREE.Object3D, pose: BodyPose): void {
  object.position.copy(pose.position);
  object.quaternion.copy(pose.rotation);
}

/** Stretch a unit cylinder between two points. */
function stretch(
  mesh: THREE.Mesh,
  from: THREE.Vector3,
  to: THREE.Vector3,
  radius: number,
): void {
  const along = to.clone().sub(from);
  const length = Math.max(along.length(), 1e-3);
  mesh.position.copy(from).add(to).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(UP, along.divideScalar(length));
  mesh.scale.set(radius, length, radius);
}
