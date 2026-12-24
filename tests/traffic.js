// Runs inside the page: drives the real trains for a long time and reports any two vehicles that touch.

/** style: 'auto' leaves every train alone; 'reckless' keeps grabbing the controls the way a careless player could. */
export function driveTrains({ minutes, style, seed, step: STEP = 0.05 }) {
  const { trains, routes, state, turnTrain, updateTrainPhysics } = window.__CJ_DEBUG__;
  const HALF_WIDTH = 3.25;
  const halfLength = (part) => (part.offset === 0 ? 8.8 : 7.5);
  let value = seed;
  const random = () => { value = (value * 16807) % 2147483647; return value / 2147483647; };
  const forward = (root) => { const { x, y, z, w } = root.quaternion; const [fx, fz] = [2 * (x * z + w * y), 1 - 2 * (x * x + y * y)]; const length = Math.hypot(fx, fz); return [fx / length, fz / length]; };
  // Separating-axis distance between two vehicles in plan; negative means they overlap.
  const gapBetween = (a, b) => {
    if (Math.abs(a.root.position.y - b.root.position.y) > 9.8) return Infinity;
    const [dx, dz] = [b.root.position.x - a.root.position.x, b.root.position.z - a.root.position.z];
    if (Math.hypot(dx, dz) > 60) return Infinity;
    const [fa, fb] = [forward(a.root), forward(b.root)];
    const reach = ([fx, fz], [ax, az], half) => Math.abs(fx * ax + fz * az) * half + Math.abs(fz * ax - fx * az) * HALF_WIDTH;
    return Math.max(...[fa, [fa[1], -fa[0]], fb, [fb[1], -fb[0]]].map((axis) => Math.abs(dx * axis[0] + dz * axis[1]) - reach(fa, axis, halfLength(a)) - reach(fb, axis, halfLength(b))));
  };
  const where = (train) => `${train.name} (${routes[train.routeIndex].name} ${Math.round(train.u * routes[train.routeIndex].length)} m, ${train.direction > 0 ? 'forward' : 'reverse'}, ${train.auto ? 'auto' : 'manual'}, ${train.speed.toFixed(1)} m/s)`;
  const touching = new Set();
  const crashes = [];
  let closest = Infinity;
  const travelled = trains.map((train) => train.distanceTravelled);
  const idle = trains.map(() => 0);
  let longestWait = 0;
  let worstJump = 0;
  const before = window.__CJ_DEBUG__.camera.position.clone();
  const steps = Math.round((minutes * 60) / STEP);
  for (let step = 0; step < steps; step += 1) {
    if (style === 'reckless' && step % Math.round(8 / STEP) === 0) {
      // The player drives one train at a time and may walk away from it in any state.
      if (random() < 0.12) { state.selectedTrain = Math.floor(random() * trains.length); state.pendingRoute = trains[state.selectedTrain].pendingRouteIndex; }
      const train = trains[state.selectedTrain];
      const choice = random();
      if (choice < 0.4) { train.auto = false; train.throttle = 1; train.brake = 0; }
      else if (choice < 0.6) { train.auto = false; train.throttle = 0; train.brake = 1; }
      else if (choice < 0.72) { if (train.speed <= 1.2) { turnTrain(train); updateTrainPhysics(train, 0); } } // the engine runs round to the other end
      else if (choice < 0.85) { state.pendingRoute = (state.pendingRoute + 1) % routes.length; train.pendingRouteIndex = state.pendingRoute; }
      else train.auto = true;
    }
    trains.forEach((train, index) => {
      const { root } = train.parts[0];
      before.copy(root.position);
      const turning = train.direction;
      updateTrainPhysics(train, STEP);
      if (turning === train.direction) worstJump = Math.max(worstJump, before.distanceTo(root.position) - train.speed * STEP);
      idle[index] = train.speed < 0.05 ? idle[index] + STEP : 0;
      longestWait = Math.max(longestWait, idle[index]);
    });
    if (step % 4) continue;
    for (let a = 0; a < trains.length; a += 1) {
      for (let b = a + 1; b < trains.length; b += 1) {
        let gap = Infinity;
        trains[a].parts.forEach((one) => trains[b].parts.forEach((other) => { gap = Math.min(gap, gapBetween(one, other)); }));
        closest = Math.min(closest, gap);
        const key = `${a}/${b}`;
        if (gap >= 0) touching.delete(key);
        else if (!touching.has(key)) { touching.add(key); crashes.push(`${Math.floor((step * STEP) / 60)} min: ${where(trains[a])} hits ${where(trains[b])}`); }
      }
    }
  }
  return { crashes, closest: Number(closest.toFixed(1)), longestWait: Math.round(longestWait), worstJump: Number(worstJump.toFixed(2)), kilometres: trains.map((train, index) => Number(((train.distanceTravelled - travelled[index]) / 1000).toFixed(1))) };
}
