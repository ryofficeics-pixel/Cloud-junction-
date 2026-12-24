// Runs inside the page: these measure the finished scene, triangle by triangle.

/** Every piece of fixed scenery that reaches into the space the trains sweep through. */
export function findObstructions() {
  const { THREE, scene, trains, routes } = window.__CJ_DEBUG__;
  const STEP = 2.5;
  const CELL = 24;
  const [LOW, HIGH] = [0.9, 9.9];
  // Half width of the widest vehicle at each height, plus a small margin.
  const gauge = (y) => (y < 2 ? 3.35 : y < 7.2 ? 3.2 : y < 8 ? 3.05 : y < 9 ? 1.95 : 1.65);
  const rolling = new Set();
  trains.forEach((train) => train.parts.forEach((part) => part.root.traverse((object) => rolling.add(object))));
  const grid = new Map();
  routes.forEach((route, line) => {
    for (let distance = 0; distance < route.length; distance += STEP) {
      const point = route.curve.getPointAt(distance / route.length);
      const tangent = route.curve.getTangentAt(distance / route.length);
      const flat = Math.hypot(tangent.x, tangent.z);
      const key = `${Math.floor(point.x / CELL)},${Math.floor(point.z / CELL)}`;
      if (!grid.has(key)) grid.set(key, []);
      grid.get(key).push({ line, distance, point, x: tangent.x / flat, z: tangent.z / flat });
    }
  });
  const around = new Map();
  const near = (x, z) => {
    const key = `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
    if (!around.has(key)) {
      const found = [];
      for (let dx = -1; dx <= 1; dx += 1) for (let dz = -1; dz <= 1; dz += 1) found.push(...(grid.get(`${Math.floor(x / CELL) + dx},${Math.floor(z / CELL) + dz}`) || []));
      around.set(key, found);
    }
    return around.get(key);
  };
  const hits = new Set();
  const [a, b, c, probe] = [0, 1, 2, 3].map(() => new THREE.Vector3());
  const examine = (mesh, matrix, name) => {
    const { index, attributes: { position } } = mesh.geometry;
    const corner = (target, order) => target.fromBufferAttribute(position, index ? index.getX(order) : order).applyMatrix4(matrix);
    for (let order = 0; order < (index || position).count; order += 3) {
      corner(a, order); corner(b, order + 1); corner(c, order + 2);
      const longest = Math.max(a.distanceTo(b), b.distanceTo(c), a.distanceTo(c));
      if (longest > 400) continue;
      // Small triangles share one list of nearby track; only spanning ones look it up point by point.
      const small = longest < 20 ? near((a.x + b.x + c.x) / 3, (a.z + b.z + c.z) / 3) : null;
      if (small && !small.some((track) => Math.max(a.y, b.y, c.y) > track.point.y + LOW && Math.min(a.y, b.y, c.y) < track.point.y + HIGH && Math.hypot(track.point.x - a.x, track.point.z - a.z) < longest + 5)) continue;
      const parts = Math.min(40, Math.max(1, Math.ceil(longest / 1.2)));
      for (let u = 0; u <= parts; u += 1) {
        for (let v = 0; v <= parts - u; v += 1) {
          probe.copy(a).multiplyScalar(1 - (u + v) / parts).addScaledVector(b, u / parts).addScaledVector(c, v / parts);
          for (const track of small || near(probe.x, probe.z)) {
            const height = probe.y - track.point.y;
            if (height < LOW || height > HIGH) continue;
            const [dx, dz] = [probe.x - track.point.x, probe.z - track.point.z];
            if (Math.abs(dx * track.x + dz * track.z) > STEP * 0.6 || Math.abs(dx * track.z - dz * track.x) > gauge(height)) continue;
            hits.add(`line ${track.line} at ${Math.round(track.distance / 20) * 20} m: ${name}`);
            break;
          }
        }
      }
    }
  };
  const sphere = new THREE.Sphere();
  const instance = new THREE.Matrix4();
  const walk = (object) => {
    if (rolling.has(object) || object.isPoints || object.isSprite || object.isLine) return;
    if (object.isLOD) { walk(object.levels[0].object); return; }
    if (object.isMesh && object.geometry.attributes.position) {
      object.geometry.computeBoundingSphere();
      for (let copy = 0; copy < (object.isInstancedMesh ? object.count : 1); copy += 1) {
        const matrix = object.matrixWorld.clone();
        if (object.isInstancedMesh) { object.getMatrixAt(copy, instance); matrix.multiply(instance); }
        sphere.copy(object.geometry.boundingSphere).applyMatrix4(matrix);
        if (sphere.radius < 30 && !near(sphere.center.x, sphere.center.z).length) continue;
        examine(object, matrix, `${object.parent?.name || object.name} ${object.material.name}`);
      }
    }
    object.children.forEach(walk);
  };
  scene.updateMatrixWorld(true);
  walk(scene);
  return [...hits].sort();
}

/** Places above a tunnel portal where you would see daylight through the mountain. */
export function findTunnelHoles() {
  const { THREE, lands, scene } = window.__CJ_DEBUG__;
  scene.updateMatrixWorld(true);
  const holes = [];
  const ray = new THREE.Raycaster();
  lands.forEach((land) => {
    const ground = [];
    land.group.children.forEach((child) => { if (child.isLOD) child.levels[0].object.traverse((object) => { if (object.isMesh && object.geometry.attributes.cover) ground.push(object); }); });
    land.mouths.forEach((mouth, number) => {
      for (let across = -18; across <= 18; across += 3) {
        for (let up = 24; up <= 90; up += 3) {
          const start = new THREE.Vector3(mouth.x + mouth.outX * 40 + mouth.outZ * across, mouth.y + up, mouth.z + mouth.outZ * 40 - mouth.outX * across);
          const inside = Math.min(...[6, 12, 18].map((depth) => land.heightAt(mouth.x - mouth.outX * depth + mouth.outZ * across, mouth.z - mouth.outZ * depth - mouth.outX * across)));
          if (inside < start.y + 4) continue; // open sky really is above the hill here
          ray.set(start, new THREE.Vector3(-mouth.outX, 0, -mouth.outZ));
          ray.far = 60;
          if (land.heightAt(start.x, start.z) < start.y && !ray.intersectObjects(ground, false).length) holes.push(`${land.name} portal ${number}: ${across} m across, ${up} m up`);
        }
      }
    });
  });
  return holes;
}
