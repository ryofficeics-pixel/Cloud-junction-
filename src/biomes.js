import * as THREE from 'three';
import { assetReach, spawn } from './assets.js';
import { addGrove } from './climate.js';

// Plants, buildings and landmarks for each landmass, placed by slope, height and distance to the line.

const TILE = 400;
export const BLOSSOM_TINTS = [{ leaves: 'f7bccb', leafcore: 'c98495' }, { leaves: 'fbd3dc', leafcore: 'd49aa8' }, { leaves: 'f3a9bf', leafcore: 'b87086' }];
export const MAPLE_TINTS = [{ leaves: 'd8432a', leafcore: '8c2a20' }, { leaves: 'e9782c', leafcore: 'a34a1e' }, { leaves: 'f0a838', leafcore: 'b06c22' }, { leaves: 'c4342c', leafcore: '7a221f' }];

export function furnishLand(land, tools) {
  const { batch, group, range, random, quality, trackDistance, registerOccluder, stations } = tools;
  const density = { low: 0.22, medium: 0.55, high: 1 }[quality];
  const tiles = new Map();
  const tile = (x, z) => {
    const key = `${Math.floor(x / TILE)},${Math.floor(z / TILE)}`;
    if (!tiles.has(key)) { const holder = new THREE.Group(); group.add(holder); tiles.set(key, holder); }
    return tiles.get(key);
  };
  const place = (x, y, z, yaw, sx, sy = sx) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(sx, sy, sx));
  const put = (name, x, z, scale, tints = {}, options = {}, sink = 0.2, stretch = 1) => {
    const yaw = range(0, 6.283);
    if (land.lakeAt(x, z) < 1.12) return;
    if (!/^(tuft|bush)/.test(name)) {
      // Whole crowns, not just trunks, stay out of the trains' way and off the tunnel portals.
      if (trackDistance(x, land.heightAt(x, z) + 3, z, 60, 60) < assetReach(name) * scale + 4.4 || land.beforePortal(x, z)) return;
      land.addObstacle(x, z, name.startsWith('crag') || name === 'rock_arch' ? 7 * scale : name.startsWith('rock') ? 1.6 * scale : 1.7);
    }
    batch.add(tile(x, z), name, place(x, land.heightAt(x, z) - sink, z, yaw, scale, scale * stretch), tints, options);
  };
  // Keep tall planting off the platforms so the station stays in view.
  const atStation = (x, z, clearance) => clearance >= 10 && stations.some(({ position, tangent, side }) => Math.abs((x - position.x) * tangent.x + (z - position.z) * tangent.z) < 105 && Math.abs((x - position.x) * side.x + (z - position.z) * side.z) < 42);
  const near = quality === 'high' ? 210 : quality === 'medium' ? 130 : 30;
  /** Try `count` random spots; `accept(x, y, z, up, track)` decides, `use` places. */
  const scatter = (count, clearance, accept, use) => {
    const tries = Math.round(count * density);
    for (let index = 0; index < tries; index += 1) {
      // Favour the ground travellers actually see.
      const angle = range(0, Math.PI * 2);
      const distance = Math.sqrt(random()) * land.radius * 0.98;
      const x = land.x + Math.cos(angle) * distance;
      const z = land.z + Math.sin(angle) * distance;
      const y = land.heightAt(x, z);
      if (y === -Infinity) continue;
      const up = land.normalAt(x, z).y;
      const track = trackDistance(x, y + 3, z, 60, 160);
      if (track < clearance || atStation(x, z, clearance)) continue;
      if (accept(x, y, z, up, track)) use(x, y, z, track, index);
    }
  };
  /** Dense dressing in a band beside the line. */
  const verge = (count, from, to, accept, use) => {
    const samples = land.vergeSamples;
    if (!samples.length) return;
    const tries = Math.round(count * density);
    for (let index = 0; index < tries; index += 1) {
      const sample = samples[Math.floor(random() * samples.length)];
      const reach = from + (to - from) * random() ** 1.6;
      const side = random() > 0.5 ? 1 : -1;
      const x = sample.x + sample.side.x * reach * side + range(-3, 3);
      const z = sample.z + sample.side.z * reach * side + range(-3, 3);
      const y = land.heightAt(x, z);
      if (y === -Infinity || trackDistance(x, y + 3, z, 60, 80) < from * 0.9 || atStation(x, z, from)) continue;
      if (accept(x, y, z, land.normalAt(x, z).y, reach)) use(x, y, z, index);
    }
  };
  const grain = (x, z) => (land.sample(land.grain, x, z) || 0) / 255;
  const flow = (x, z) => (land.sample(land.flow, x, z) || 0) / 255;
  const home = stations.find((station) => Math.hypot(station.position.x - land.x, station.position.z - land.z) < land.radius);
  const village = (asset, spots, options) => {
    const { position, tangent, side } = home;
    spots.forEach(([along, across, scale = 1], index) => {
      const x = position.x + tangent.x * along + side.x * across;
      const z = position.z + tangent.z * along + side.z * across;
      const y = land.heightAt(x, z);
      if (y === -Infinity || (land.sea && y < land.sea + 1.5) || land.normalAt(x, z).y < 0.82 || trackDistance(x, y + 3, z, 50, 60) < 17) return;
      const yaw = Math.atan2(position.x - x, position.z - z) + range(-0.35, 0.35);
      const corner = Math.min(...[[-5, -5], [5, -5], [-5, 5], [5, 5]].map(([dx, dz]) => land.heightAt(x + dx, z + dz)));
      batch.add(group, typeof asset === 'function' ? asset(index) : asset, place(x, corner - 0.15, z, yaw, scale), options(index), { range: 1900 });
      registerOccluder(x, z, 9 * scale, y - 4, y + 18 * scale);
    });
  };

  telegraph(land, home, tools);
  if (land.biome === 'beach') {
    const { sea } = land;
    // Beyond the station the coast turns to cherry groves; before it, palms.
    const spring = (x, z) => (x - home.position.x) * home.tangent.x + (z - home.position.z) * home.tangent.z > 95;
    const cherry = (x, y, z, track, index) => put(`tree_${index % 2}`, x, z, range(0.75, 1.15), BLOSSOM_TINTS[index % 3], { far: 'tree_far', range: near * 1.3 });
    verge(1500, 10.5, 58, (x, y, z, up) => up > 0.72 && y > sea + 3.4 && spring(x, z), (x, y, z, index) => cherry(x, y, z, 0, index));
    verge(1500, 5.6, 20, (x, y, z, up) => up > 0.74 && y > sea + 3 && spring(x, z), (x, y, z) => put('tuft_1', x, z, range(1.1, 1.9), { blade: '9aa83c', flowerA: 'f6c81e' }, { range: 240, shadow: false }, 0));
    land.vergeSamples.filter((sample, index) => index % 60 === 0 && spring(sample.x, sample.z)).forEach((sample) => addGrove(sample.x, sample.z, 95, 'blossom'));
    const palms = (x, y, z, track, index) => put(`palm_${index % 2}`, x, z, range(0.75, 1.2), { frond: ['6f9f3e', '86ab48', '5f9440'][index % 3] }, { far: 'palm_far', range: near }, 0.3);
    verge(720, 10, 90, (x, y, z, up) => up > 0.86 && y > sea + 2.6 && !spring(x, z) && random() < 0.35 + grain(x, z) * 0.6, (x, y, z, index) => palms(x, y, z, 0, index));
    scatter(2600, 12, (x, y, z, up) => up > 0.84 && y > sea + 2.5 && y < sea + 70 && grain(x, z) > 0.42, palms);
    scatter(3400, 12, (x, y, z, up) => up > 0.68 && y > sea + 16 && grain(x, z) < 0.62, (x, y, z, track, index) => (spring(x, z) && track < 400 && index % 3) ? cherry(x, y, z, track, index) : put(`tree_${index % 2}`, x, z, range(0.6, 1.05), { leaves: ['86b548', '6fa34c'][index % 2], leafcore: '456f2e' }, { far: 'tree_far', range: near }));
    verge(1500, 6, 60, (x, y, z, up) => up > 0.85 && y > sea + 4, (x, y, z, index) => put(`tuft_${index % 5 === 0 ? 1 : 0}`, x, z, range(0.8, 1.6), index % 5 === 0 ? { blade: 'c2bd6a', flowerA: 'f58fb0' } : { blade: 'c2bd6a' }, { range: 190, shadow: false }, 0));
    scatter(420, 14, (x, y, z, up) => y > sea - 7 && y < sea + 9 && up > 0.8, (x, y, z, track, index) => put(index % 9 === 0 ? 'crag_0' : `rock_${index % 2}`, x, z, index % 9 === 0 ? range(0.35, 0.8) : range(0.8, 2.6), { rock: 'fbe7c8' }, { range: 900 }, 0.6));
    scatter(90, 200, (x, y) => y > sea - 40 && y < sea - 9, (x, y, z, track, index) => { if (index % 3 === 0) put('crag_1', x, z, range(1.6, 3), { rock: 'f6e2c4' }, {}, 6, range(1.4, 2)); });
    village('beach_hut', [[-46, 36], [-74, 40], [-104, 44], [52, 38], [84, 42], [116, 46], [150, 48], [-138, 48]].flatMap(([a, b]) => [[a, -b], [a, b]]).filter((_, index) => index % 2 === 0 || index % 4 === 1), (index) => ({ thatch: ['f0cf86', 'e2b96c'][index % 2], shutter: ['4fa098', 'e8743c', '3f7fb0'][index % 3], door: ['e8743c', '3f8f88'][index % 2] }));
    // The jetty, parasols, boats and lighthouse face the open sea.
    const { position, tangent, side } = home;
    const seaward = land.heightAt(position.x + side.x * 90, position.z + side.z * 90) < land.heightAt(position.x - side.x * 90, position.z - side.z * 90) ? 1 : -1;
    const out = side.clone().multiplyScalar(seaward);
    const shore = (along) => {
      for (let reach = 20; reach < 420; reach += 2) { const x = position.x + tangent.x * along + out.x * reach; const z = position.z + tangent.z * along + out.z * reach; if (land.heightAt(x, z) < sea + 0.4) return { x, z, reach }; }
      return null;
    };
    const yawOut = Math.atan2(out.x, out.z);
    const jetty = shore(26);
    if (jetty) batch.add(group, 'pier', place(jetty.x - out.x * 9, sea + 2.6, jetty.z - out.z * 9, yawOut, 1), { shutter: '3f7fb0' });
    for (let index = 0; index < 26; index += 1) {
      const along = (index - 13) * 17 + range(-4, 4);
      const spot = shore(along);
      if (!spot || Math.abs(along - 26) < 12) continue;
      const back = range(9, 24);
      const x = spot.x - out.x * back;
      const z = spot.z - out.z * back;
      if (trackDistance(x, sea + 6, z, 40, 60) > 9) batch.add(group, 'parasol', place(x, land.heightAt(x, z), z, yawOut + range(-0.4, 0.4), 1.15), { red: ['d8483a', '2f8fa8', 'e8a13c'][index % 3] }, { range: 900 });
    }
    for (let index = 0; index < 11; index += 1) {
      const along = range(-520, 520);
      const reach = range(150, 520);
      const x = position.x + tangent.x * along + out.x * reach;
      const z = position.z + tangent.z * along + out.z * reach;
      if (land.heightAt(x, z) > sea - 5 || Math.hypot(x - land.x, z - land.z) > land.radius * 0.8) continue;
      const boat = spawn('sailboat', { sail: ['e8743c', 'f3efe2', '2f8fa8', 'd8483a'][index % 4], red: ['b8382a', '23595c'][index % 2] });
      boat.position.set(x, sea + 0.1, z);
      boat.scale.setScalar(range(0.9, 1.5));
      boat.rotation.y = range(0, 6.28);
      boat.userData = { phase: range(0, 6), x, z, sea };
      group.add(boat);
      tools.boats.push(boat);
    }
    let best = null;
    for (let along = -640; along <= 640; along += 20) {
      const spot = shore(along);
      if (!spot || Math.abs(along) < 230 || Math.hypot(spot.x - land.x, spot.z - land.z) > land.radius * 0.86) continue;
      const x = spot.x - out.x * 16;
      const z = spot.z - out.z * 16;
      if (trackDistance(x, sea + 6, z, 40, 60) > 26 && (!best || spot.reach > best.reach)) best = { x, z, reach: spot.reach };
    }
    if (best) { batch.add(group, 'lighthouse', place(best.x, land.heightAt(best.x, best.z) - 0.4, best.z, yawOut, 1.25), {}); registerOccluder(best.x, best.z, 12, sea, sea + 60); }
  } else if (land.biome === 'frost') {
    const pines = (x, y, z, track, index) => put('snowpine_0', x, z, range(0.6, 1.25), { needles: ['4b7f68', '5d8f78'][index % 2] }, { far: 'snowpine_far', range: near }, 0.4, range(0.9, 1.2));
    verge(620, 13, 110, (x, y, z, up) => up > 0.76 && random() < 0.25 + grain(x, z), (x, y, z, index) => pines(x, y, z, 0, index));
    scatter(4200, 14, (x, y, z, up, track) => up > 0.7 && y < 800 && grain(x, z) > 0.38 + (track > 150 ? 0.08 : 0), pines);
    scatter(520, 12, (x, y, z, up) => up > 0.5, (x, y, z, track, index) => put(index % 6 === 0 ? 'crag_0' : `rock_${index % 2}`, x, z, index % 6 === 0 ? range(0.6, 1.5) : range(1, 3), { rock: 'aeb8c4' }, { range: 1200 }, 1));
    verge(90, 9, 40, (x, y, z, up) => up > 0.7, (x, y, z) => put('ice_shard', x, z, range(0.35, 0.95), {}, { range: 700 }, 0.3));
    village((index) => `house_${index % 3}`, [[-52, 34, 1.05], [-84, 40], [48, 38, 1.1], [80, 34], [112, 44], [-20, 58], [24, 62], [-60, -44], [58, -46], [92, -52], [-96, -50]], (index) => ({ roof: ['f3f8ff', 'e9f1fb'][index % 2], plaster: ['e9d6bd', 'd9bfa0'][index % 2], timber: '6d4a34' }));
    cableway(land, home, tools);
  } else if (land.biome === 'pine') {
    const pines = (x, y, z, track, index) => put(y > 735 ? 'snowpine_0' : 'pine_0', x, z, range(0.65, 1.3), y > 735 ? { needles: '5d8f78' } : { needles: ['5d9672', '6d9f6a', '4f8763'][index % 3], leafcore: '2f5a44' }, { far: y > 735 ? 'snowpine_far' : 'pine_far', range: near }, 0.4, range(0.9, 1.2));
    // Maples line the railway and the lake; dark conifers stand behind them.
    const maple = (x, y, z, track, index) => put(`tree_${index % 2}`, x, z, range(0.72, 1.18), MAPLE_TINTS[Math.floor(random() * 4)], { far: 'tree_far', range: near * 1.3 });
    const { lake } = land;
    if (lake) {
      // A solid bank of colour behind the train, seen across the water, and an open near shore.
      const wall = Math.round(150 * Math.max(0.5, density));
      for (let index = 0; index < wall; index += 1) {
        const along = range(-105, 105);
        const reach = lake.away + range(12, 34);
        const x = lake.x + lake.along.x * along + lake.out.x * -reach;
        const z = lake.z + lake.along.z * along + lake.out.z * -reach;
        if (land.heightAt(x, z) < 735) maple(x, 0, z, 0, index);
      }
    }
    verge(1500, 11, 48, (x, y, z, up) => up > 0.72 && y < 720 && random() < 0.35 + grain(x, z) && land.lakeAt(x, z) > 1.7, (x, y, z, index) => maple(x, y, z, 0, index));
    verge(560, 30, 100, (x, y, z, up) => up > 0.72 && random() < 0.2 + grain(x, z), (x, y, z, index) => pines(x, y, z, 0, index));
    scatter(6800, 13, (x, y, z, up) => up > 0.66 && grain(x, z) > 0.32 && flow(x, z) < 0.75, pines);
    verge(1700, 6, 55, (x, y, z, up) => up > 0.8, (x, y, z, index) => put(`tuft_${index % 4 === 0 ? 1 + (index % 8) / 4 : 0}`, x, z, range(0.8, 1.7), index % 8 === 0 ? { blade: '7fa355', flowerA: '9d7fd0' } : { blade: '7fa355' }, { range: 190, shadow: false }, 0));
    scatter(460, 12, (x, y, z, up) => up > 0.5, (x, y, z, track, index) => put(index % 7 === 0 ? 'crag_0' : `rock_${index % 2}`, x, z, index % 7 === 0 ? range(0.6, 1.4) : range(1, 2.8), { rock: 'cfcabd' }, { range: 1100 }, 1));
    village((index) => `house_${index % 3}`, [[-50, 36, 1.05], [-82, 44], [50, 38], [84, 46, 1.1], [18, 60], [-26, 64], [-58, -44], [60, -46], [94, -54]], (index) => ({ roof: ['3f7a5c', '7a4a34'][index % 2], plaster: ['e9d0a8', 'd8b48c'][index % 2], timber: '5f4230' }));
  } else if (land.biome === 'desert') {
    verge(210, 10, 90, (x, y, z, up) => up > 0.88, (x, y, z, index) => put(`cactus_${index % 2}`, x, z, range(0.6, 1.25), { cactus: ['5f8a4a', '6f9250'][index % 2] }, { range: 900 }));
    scatter(950, 12, (x, y, z, up) => up > 0.9 && grain(x, z) > 0.4, (x, y, z, track, index) => put(index % 6 === 0 ? 'deadtree' : `cactus_${index % 2}`, x, z, range(0.6, 1.3), {}, { range: 900 }));
    verge(900, 7, 60, (x, y, z, up) => up > 0.86, (x, y, z, index) => put(index % 4 === 0 ? `bush_${(index / 4) % 2}` : 'tuft_0', x, z, index % 4 === 0 ? range(0.45, 0.9) : range(0.8, 1.6), index % 4 === 0 ? { leaves: 'b3a45c', leafcore: '7c6a3c', flowerA: 'f0b44c' } : { blade: 'd2b368' }, { range: 220, shadow: index % 4 === 0 }, 0));
    scatter(900, 13, (x, y, z, up) => up > 0.55, (x, y, z, track, index) => put(index % 8 === 0 ? `crag_${(index / 8) % 2}` : `rock_${index % 2}`, x, z, index % 8 === 0 ? range(0.5, 1.5) : range(1, 3.2), { rock: 'e59460' }, { range: 1200 }, 1));
    let arches = 0;
    scatter(400 / density, 48, (x, y, z, up, track) => up > 0.95 && track < 130 && arches < 4 && land.lateral[0] > 0, (x, y, z) => { if (tools.arches.every((other) => Math.hypot(other.x - x, other.z - z) > 260)) { tools.arches.push({ x, z }); arches += 1; put('rock_arch', x, z, range(1.1, 1.9), { rock: 'e88f5a' }, {}, 1); registerOccluder(x, z, 22, y, y + 34); } });
    village('adobe', [[-48, 34], [-78, 40, 1.1], [46, 36, 1.05], [76, 34], [108, 42], [-14, 56], [22, 60, 1.15], [56, -40], [-60, -42], [90, -46]], (index) => ({ plaster: ['f0bd8c', 'e8a878', 'f6d3a8'][index % 3], door: ['2f8f9c', 'b8483a'][index % 2], shutter: '2f8f9c' }));
  } else {
    verge(360, 13, 110, (x, y, z, up) => up > 0.72 && random() < 0.15 + grain(x, z) * 0.7, (x, y, z, index) => put(index % 5 === 0 ? 'deadtree' : 'pine_0', x, z, range(0.6, 1.1), index % 5 === 0 ? { driftwood: '7f7a74' } : { needles: '4c6f64', leafcore: '2a4640' }, index % 5 === 0 ? { range: 700 } : { far: 'pine_far', range: near }, 0.4));
    scatter(2300, 14, (x, y, z, up) => up > 0.7 && grain(x, z) > 0.52, (x, y, z, track, index) => put('pine_0', x, z, range(0.6, 1.15), { needles: ['4c6f64', '58786a'][index % 2], leafcore: '2a4640' }, { far: 'pine_far', range: near }, 0.4));
    verge(1500, 6, 60, (x, y, z, up) => up > 0.8, (x, y, z, index) => put(index % 5 === 0 ? 'tuft_1' : 'tuft_0', x, z, range(0.9, 1.8), index % 5 === 0 ? { blade: '8a9a66', flowerA: 'a884c8' } : { blade: '8a9a66' }, { range: 190, shadow: false }, 0));
    scatter(900, 12, (x, y, z, up) => up > 0.45, (x, y, z, track, index) => put(index % 5 === 0 ? `crag_${index % 2}` : `rock_${index % 2}`, x, z, index % 5 === 0 ? range(0.7, 2) : range(1, 3), { rock: '858d96' }, { range: 1300 }, 1));
    village((index) => `house_${index % 3}`, [[-52, 36], [-86, 42, 1.05], [52, 38], [88, 42], [20, 62], [-62, -46], [62, -48]], (index) => ({ roof: ['4a5864', '5d6f7c'][index % 2], plaster: ['cfc8bd', 'bdb8b0'][index % 2] }));
    let lookout = null;
    for (let index = 0; index < 400; index += 1) {
      const x = home.position.x + range(-330, 330);
      const z = home.position.z + range(-330, 330);
      const y = land.heightAt(x, z);
      if (y > home.position.y + 24 && land.normalAt(x, z).y > 0.86 && trackDistance(x, y, z, 200, 120) > 60 && (!lookout || y > lookout.y)) lookout = { x, y, z };
    }
    if (lookout) { batch.add(group, 'observatory', place(lookout.x, lookout.y - 1.5, lookout.z, 0.6, 1), { roof: '5d6f7c', plaster: 'cfc8bd' }); registerOccluder(lookout.x, lookout.z, 18, lookout.y, lookout.y + 40); }
  }
}

/** Telegraph poles and drooping wires beside the line. */
function telegraph(land, home, { group, trackDistance, getMaterial, quality }) {
  const wire = [];
  let last = null;
  land.vergeSamples.forEach((sample) => {
    if (last && sample.distance - last.distance < 42) return;
    const reach = 8.6;
    const x = sample.x - sample.side.x * reach;
    const z = sample.z - sample.side.z * reach;
    const y = land.heightAt(x, z);
    if (y === -Infinity || y < sample.y - 6 || y > sample.y + 6 || (land.sea && y < land.sea + 1) || land.beforePortal(x, z) || land.lakeAt(x, z) < 1.1
      || trackDistance(x, sample.y + 3, z, 40, 40) < 7.4 || Math.hypot(x - home.position.x, z - home.position.z) < 110) { last = null; return; }
    const top = sample.y + 8.4;
    const yaw = Math.atan2(sample.side.x, sample.side.z);
    const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    group.userData.poles ??= [];
    group.userData.poles.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y - 0.6, z), turn, new THREE.Vector3(1, (top - y + 1.4) / 10, 1)));
    land.addObstacle(x, z, 0.8);
    const pole = { x, z, top, distance: sample.distance, side: sample.side };
    if (last && sample.distance - last.distance < 48) {
      [-1, -0.45, 0.45, 1].forEach((offset) => {
        const point = (t) => [last.x + (x - last.x) * t + sample.side.x * offset, last.top + (top - last.top) * t - 0.3 - 3.4 * t * (1 - t), last.z + (z - last.z) * t + sample.side.z * offset];
        for (let step = 0; step < 6; step += 1) wire.push(...point(step / 6), ...point((step + 1) / 6));
      });
    }
    last = pole;
  });
  const { poles } = group.userData;
  if (!poles?.length) return;
  const iron = getMaterial('wood', '6b5645');
  const shapes = [new THREE.CylinderGeometry(0.13, 0.19, 10, 7).translate(0, 5, 0), new THREE.BoxGeometry(0.14, 0.14, 2.5).translate(0, 8.95, 0), new THREE.BoxGeometry(0.12, 0.12, 1.5).translate(0, 8.4, 0)];
  shapes.forEach((shape, index) => {
    const mesh = new THREE.InstancedMesh(shape, iron, poles.length);
    poles.forEach((matrix, slot) => mesh.setMatrixAt(slot, matrix));
    mesh.castShadow = quality !== 'low' && index === 0;
    mesh.computeBoundingSphere();
    group.add(mesh);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(wire, 3));
  group.add(new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: 0x1d1b1a, transparent: true, opacity: 0.55 })));
}

/** Gondola line from the alpine station up to the best nearby summit. */
function cableway(land, home, { batch, group, range, trackDistance, gondolas, getMaterial }) {
  const start = home.position.clone().addScaledVector(home.side, 66);
  start.y = land.heightAt(start.x, start.z);
  let summit = null;
  for (let index = 0; index < 900; index += 1) {
    const angle = range(0, Math.PI * 2);
    const reach = range(260, 520);
    const x = start.x + Math.cos(angle) * reach;
    const z = start.z + Math.sin(angle) * reach;
    const y = land.heightAt(x, z);
    if (y > start.y + 90 && y < start.y + 330 && Math.hypot(x - land.x, z - land.z) < land.radius * 0.85 && trackDistance(x, y, z, 300, 120) > 90 && [0, 1, 2, 3, 4, 5].every((step) => trackDistance(start.x + ((x - start.x) * step) / 6, y, start.z + ((z - start.z) * step) / 6, 700, 120) > 40) && (!summit || y > summit.y)) summit = new THREE.Vector3(x, y, z);
  }
  if (!summit) return;
  const along = summit.clone().sub(start);
  const yaw = Math.atan2(along.x, along.z);
  const supports = [];
  const spans = 6;
  for (let index = 0; index <= spans; index += 1) {
    const point = start.clone().addScaledVector(along, index / spans);
    const ground = land.heightAt(point.x, point.z);
    supports.push(new THREE.Vector3(point.x, ground + 26, point.z));
    batch.add(group, 'cable_pylon', new THREE.Matrix4().compose(new THREE.Vector3(point.x, ground + 26, point.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(1, 1, 1)));
  }
  const curve = new THREE.CatmullRomCurve3(supports, false, 'catmullrom', 0.2);
  const cable = new THREE.Mesh(new THREE.TubeGeometry(curve, 90, 0.16, 5, false), getMaterial('iron'));
  group.add(cable);
  for (let index = 0; index < 5; index += 1) {
    const cabin = spawn('gondola_cabin', { paint: ['d8483a', '2f8583'][index % 2], roofpaint: 'f3f8ff' });
    group.add(cabin);
    gondolas.push({ cabin, curve, offset: index / 5 });
  }
}
