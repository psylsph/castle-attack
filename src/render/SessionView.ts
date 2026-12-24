/**
 * Draws one {@link LevelSession} (stage 5). The session knows nothing about
 * this; the view reads its state every frame and is thrown away with it.
 */
import * as THREE from 'three';
import type { AmmoTable } from '../data/ammunition';
import type { LevelSession } from '../game/LevelSession';
import { TrajectoryPreview } from '../game/TrajectoryPreview';
import type { AssetLibrary } from './AssetLibrary';
import { CastleView } from './CastleView';
import { presetFor } from './environments/presets';
import { HillView } from './HillView';
import { TrebuchetView } from './TrebuchetView';

export class SessionView {
  readonly preview: TrajectoryPreview;
  private readonly root = new THREE.Group();
  private readonly session: LevelSession;
  private readonly castle: CastleView;
  private readonly trebuchet: TrebuchetView;
  private readonly hills: HillView[] = [];
  private readonly terrain = new THREE.BoxGeometry(1, 1, 1);

  constructor(
    parent: THREE.Object3D,
    assets: AssetLibrary,
    session: LevelSession,
    ammo: AmmoTable,
  ) {
    this.session = session;
    this.castle = new CastleView(this.root, assets, session.castle);
    this.trebuchet = new TrebuchetView(this.root, assets, session, ammo);
    const { environment } = session.level;
    this.preview = new TrajectoryPreview(this.root, {
      gravityY: environment.gravity.y,
      wind: environment.wind,
    });
    for (const piece of environment.terrain) {
      if (piece.collider === 'hill') {
        const preset = presetFor(environment.background);
        const hill = new HillView(piece, assets, preset);
        this.hills.push(hill);
        this.root.add(hill.mesh);
        continue;
      }
      const { position, scale, material } = piece;
      const known = assets.materials.has(material) ? material : 'rock';
      const mesh = new THREE.Mesh(this.terrain, assets.materials.get(known));
      mesh.position.copy(position);
      mesh.scale.copy(scale);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.root.add(mesh);
    }
    parent.add(this.root);
  }

  update(): void {
    this.trebuchet.update();
    this.castle.update(
      this.session.destruction.chunks,
      this.session.weakened,
      this.session.brittle,
    );
  }

  dispose(): void {
    this.root.removeFromParent();
    this.preview.dispose();
    this.castle.dispose();
    this.trebuchet.dispose();
    this.terrain.dispose();
    for (const hill of this.hills) hill.dispose();
  }
}
