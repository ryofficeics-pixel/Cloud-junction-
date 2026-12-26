import * as THREE from 'three';

// The film camera: a run of short shots around the moving train, each checked for a clear view before it is used.

const HOLD = 7.5;
const at = (object, x, y, z) => object.localToWorld(new THREE.Vector3(x, y, z));

/** Each shot returns { eye, look, fov } for `t` seconds since its cut; `side` is -1 or 1. */
const SHOTS = {
  passing: { hold: 9, plan(train, side, tools) {
    const ahead = Math.min(105, 34 + train.speed * 2.6);
    const frame = tools.frameAhead(train, ahead);
    const eye = frame.position.clone().addScaledVector(frame.right, side * 7.2);
    const ground = tools.terrainHeight(eye.x, eye.z);
    eye.y = Math.max(eye.y + 1.1, ground > -Infinity ? ground + 1.2 : -Infinity);
    return { eye };
  }, view(train, plan) {
    const root = train.parts[0].root;
    const along = new THREE.Vector3(0, 0, -1).applyQuaternion(root.quaternion);
    const gone = Math.max(0, root.position.clone().sub(plan.eye).dot(along));
    // Hold the engine as it comes, then let the carriages stream past.
    const look = root.position.clone().addScaledVector(along, -Math.min(gone, 34)).add(new THREE.Vector3(0, 4.6, 0));
    return { eye: plan.eye, look, fov: 46 };
  } },
  nose: { view(train, plan, t, side) {
    const { root } = train.parts[0];
    return { eye: at(root, side * (8.2 - t * 0.25), 3.4 + t * 0.12, -25 + t * 0.7), look: at(root, side * -0.6, 4.7, -4), fov: 42 };
  } },
  wheels: { view(train, plan, t, side) {
    const { root } = train.parts[Math.min(1, train.parts.length - 1)];
    return { eye: at(root, side * 5.6, 1.5, 9.5 - t * 0.9), look: at(root, side * 1.2, 2.5, -14), fov: 52 };
  } },
  across: { view(train, plan, t, side) {
    const { root } = train.parts[Math.min(1, train.parts.length - 1)];
    const eye = at(root, side * 74, 0, -10 + t * 3);
    eye.y = root.position.y + 7;
    return { eye, look: root.position.clone().add(new THREE.Vector3(0, 5, 0)), fov: 33 };
  } },
  shore: { hold: 11, plan(train, side, tools) {
    const lake = tools.lakeNear(train);
    if (!lake) return null;
    const reach = lake.width * 0.9;
    const eye = new THREE.Vector3(lake.x + lake.out.x * reach, lake.level + 1.5, lake.z + lake.out.z * reach);
    const ground = tools.terrainHeight(eye.x, eye.z);
    eye.y = Math.max(eye.y, ground + 0.9);
    return { eye, lake };
  }, view(train, plan) {
    const { lake, eye } = plan;
    const position = train.parts[Math.min(1, train.parts.length - 1)].root.position;
    const along = Math.max(-46, Math.min(46, (position.x - lake.x) * lake.along.x + (position.z - lake.z) * lake.along.z)) * 0.7;
    const look = new THREE.Vector3(lake.x - lake.out.x * lake.away + lake.along.x * along, lake.level + 4.4, lake.z - lake.out.z * lake.away + lake.along.z * along);
    return { eye, look, fov: 38 };
  } },
  trailing: { view(train, plan, t, side) {
    const { root } = train.parts[train.parts.length - 1];
    return { eye: at(root, side * (12 - t * 0.8), 27 - t * 2.2, 40 - t), look: at(root, 0, 3, -26), fov: 46 };
  } },
  roof: { view(train, plan, t, side) {
    const { root } = train.parts[train.parts.length - 1];
    return { eye: at(root, side * 6.6, 9.8 + t * 0.15, 15), look: at(train.parts[0].root, side * -2, 6.5, -10), fov: 50 };
  } },
};
const RUNNING_ORDER = ['nose', 'passing', 'across', 'wheels', 'trailing', 'passing', 'roof', 'across'];

export class FilmCamera {
  constructor(tools) { this.tools = tools; this.index = -1; this.shot = null; this.clock = 0; this.side = 1; }

  reset() { this.shot = null; }

  start(name, train, side) {
    const shot = SHOTS[name];
    return { name, side, hold: shot.hold || HOLD, plan: shot.plan?.(train, side, this.tools), view: shot.view };
  }

  /** Move on to the next shot in the running order that can see the train. */
  cut(train) {
    this.clock = 0;
    if (this.shot?.name !== 'shore' && this.tools.lakeNear(train)) {
      const shot = this.start('shore', train, 1);
      const { eye, look } = shot.view(train, shot.plan);
      if (this.tools.clear(look, eye)) { this.shot = shot; return; }
    }
    for (let attempt = 0; attempt < RUNNING_ORDER.length * 2; attempt += 1) {
      if (attempt % 2 === 0) this.index = (this.index + 1) % RUNNING_ORDER.length;
      const side = attempt % 2 ? -this.side : this.side;
      const shot = this.start(RUNNING_ORDER[this.index], train, side);
      const { eye, look } = shot.view(train, shot.plan, 0, side);
      if (this.tools.clear(look, eye)) { this.shot = shot; this.side = -side; return; }
    }
    this.shot = this.start('nose', train, 1);
  }

  /** Returns the framing, and whether this frame begins a new shot. */
  update(train, delta) {
    let fresh = false;
    if (!this.shot || this.train !== train || this.clock > this.shot.hold) { this.train = train; this.cut(train); fresh = true; }
    let framing = this.shot.view(train, this.shot.plan, this.clock, this.shot.side);
    // Leave early when a hill, a tree-lined cutting or a building closes the view.
    // Inside a tunnel the camera rides through the bore on one steady shot, and cuts once it is out.
    const covered = this.tools.covered(train);
    if (covered) { this.inside = true; return { ...this.start('nose', train, 1).view(train, null, 3, 1), fresh, name: 'tunnel' }; }
    this.blocked = this.tools.clear(framing.look, framing.eye) ? 0 : (this.blocked || 0) + delta;
    if (!fresh && (this.inside || this.blocked > 0.35 || this.tools.buried(framing.eye))) { this.blocked = 0; this.inside = false; this.cut(train); fresh = true; framing = this.shot.view(train, this.shot.plan, 0, this.shot.side); }
    this.clock += delta;
    return { ...framing, fresh, name: this.shot.name };
  }
}
