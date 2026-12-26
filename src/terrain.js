import * as THREE from 'three';
import { mirror } from './atmosphere.js';
import { getMaterial, getTexture, shared, spawn } from './assets.js';
import { cloudUniforms, NOISE } from './sky.js';
import world from './world.json';

// Large landmasses. Heights are eroded offline (tools/terrain/erode.py); here they are conformed to
// the railway: cut and fill beside open track, left alone over gorges, and bored through as tunnels.

const SPAN = 1.16;
const BORE = { half: 8, spring: 6, crown: 14 };
const CHUNK = 48;
const FORECOURT = 21; // half width of the level ground in front of a tunnel portal
const DECK = -1.55; // ground beside the track, relative to the rail

const smoothstep = (a, b, value) => { const t = Math.max(0, Math.min(1, (value - a) / (b - a))); return t * t * (3 - 2 * t); };
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

async function decode(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Missing terrain ${url}`);
  const bitmap = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(bitmap, 0, 0);
  return { size: bitmap.height, pixels: context.getImageData(0, 0, bitmap.width, bitmap.height).data };
}

export const lands = [];

export async function loadLands() {
  const sources = await Promise.all(world.lands.map((config) => decode(`${import.meta.env.BASE_URL}assets/terrain/${config.id}.png`)));
  lands.push(...world.lands.map((config, index) => new Land(config, sources[index])));
}

class Land {
  constructor(config, { size, pixels }) {
    Object.assign(this, config);
    [this.x, this.z] = config.centre;
    this.size = size;
    this.half = config.radius * SPAN;
    this.cell = (this.half * 2) / (size - 1);
    const count = size * size;
    this.heights = new Float32Array(count);
    this.shade = new Uint8Array(count);
    this.flow = new Uint8Array(count);
    this.grain = new Uint8Array(count);
    this.state = new Uint8Array(count); // 0 away from track, 1 open, 2 above a tunnel
    this.lateral = new Float32Array(count).fill(999);
    this.worn = new Uint8Array(count);
    for (let row = 0; row < size; row += 1) {
      for (let column = 0; column < size; column += 1) {
        const index = row * size + column;
        const left = (row * size * 2 + column) * 4;
        const right = left + size * 4;
        this.heights[index] = config.floor + ((pixels[left] * 256 + pixels[left + 1]) / 65535) * config.height;
        this.shade[index] = pixels[left + 2];
        this.flow[index] = pixels[right];
        this.grain[index] = pixels[right + 1];
      }
    }
    this.tunnelRanges = [];
    this.mouths = [];
    this.spanRanges = [];
    this.waters = [];
    this.lake = null;
  }

  sample(field, x, z) {
    const u = (x - this.x + this.half) / this.cell;
    const v = (z - this.z + this.half) / this.cell;
    if (u < 0 || v < 0 || u >= this.size - 1 || v >= this.size - 1) return null;
    const column = Math.floor(u);
    const row = Math.floor(v);
    const s = u - column;
    const t = v - row;
    const index = row * this.size + column;
    return (field[index] * (1 - s) + field[index + 1] * s) * (1 - t) + (field[index + this.size] * (1 - s) + field[index + this.size + 1] * s) * t;
  }

  heightAt(x, z) {
    const height = this.sample(this.heights, x, z);
    return height === null || height <= this.floor + 3 ? -Infinity : height;
  }

  normalAt(x, z, target = new THREE.Vector3()) {
    const step = this.cell;
    return target.set(this.heightAt(x - step, z) - this.heightAt(x + step, z), step * 2, this.heightAt(x, z - step) - this.heightAt(x, z + step)).normalize();
  }

  /** Trunks and boulders that people and animals walk around. */
  addObstacle(x, z, radius) {
    this.obstacles ??= new Map();
    const key = `${Math.floor(x / 10)},${Math.floor(z / 10)}`;
    if (!this.obstacles.has(key)) this.obstacles.set(key, []);
    this.obstacles.get(key).push({ x, z, radius });
  }

  /** Under the spread of a tree? */
  crownAt(x, z) {
    const list = [];
    for (let dx = -1; dx <= 1; dx += 1) for (let dz = -1; dz <= 1; dz += 1) list.push(...(this.obstacles?.get(`${Math.floor(x / 10) + dx},${Math.floor(z / 10) + dz}`) || []));
    return list.some((item) => item.radius > 1 && Math.hypot(item.x - x, item.z - z) < item.radius + 2.6);
  }

  blocked(x, z) {
    if (!this.obstacles) return false;
    const column = Math.floor(x / 10);
    const row = Math.floor(z / 10);
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dz = -1; dz <= 1; dz += 1) {
        const list = this.obstacles.get(`${column + dx},${row + dz}`);
        if (list?.some((item) => Math.hypot(item.x - x, item.z - z) < item.radius)) return true;
      }
    }
    return false;
  }

  /** Distance from the lake's centre in lake radii: below 1 is water. Infinity where there is no lake. */
  lakeAt(x, z) {
    const { lake } = this;
    if (!lake) return Infinity;
    const along = ((x - lake.x) * lake.along.x + (z - lake.z) * lake.along.z) / lake.length;
    const across = ((x - lake.x) * lake.out.x + (z - lake.z) * lake.out.z) / lake.width;
    const angle = Math.atan2(across, along);
    return Math.hypot(along, across) / (1 + 0.09 * Math.sin(angle * 3 + 1) + 0.06 * Math.sin(angle * 5));
  }

  /** Dig a lake beside the flattest open stretch of line away from the station. */
  digLake(stations) {
    const [length, width, away] = [84, 42, 66];
    let best = null;
    this.vergeSamples.forEach((sample, index) => {
      if (index % 8 || stations.some((station) => Math.hypot(sample.x - station.at[0], sample.z - station.at[1]) < 260) || this.mouths.some((mouth) => Math.hypot(sample.x - mouth.x, sample.z - mouth.z) < 190)) return;
      [-1, 1].forEach((side) => {
        const out = { x: sample.side.x * side, z: sample.side.z * side };
        const along = { x: -out.z, z: out.x };
        const level = sample.y + DECK - 1.7;
        const centre = { x: sample.x + out.x * away, z: sample.z + out.z * away };
        if (Math.hypot(centre.x - this.x, centre.z - this.z) > this.radius * 0.72) return;
        let cost = 0;
        for (let u = -1.4; u <= 1.41; u += 0.35) {
          for (let v = -1; v <= 1.8; v += 0.4) {
            const x = centre.x + along.x * u * length + out.x * v * width;
            const z = centre.z + along.z * u * length + out.z * v * width;
            const ground = this.heightAt(x, z);
            cost += ground === -Infinity ? 400 : Math.abs(ground - level - 1) ** 1.3;
            // The line itself must not bend round into the water.
            if (Math.hypot(u, v) < 1.15 && this.vergeSamples.some((other, at) => at % 6 === 0 && Math.hypot(other.x - x, other.z - z) < 15)) cost += 500;
          }
        }
        if (!best || cost < best.cost) best = { cost, x: centre.x, z: centre.z, out, along, level, length, width, away };
      });
    });
    if (!best) return;
    this.lake = best;
    const { size } = this;
    for (let row = 0; row < size; row += 1) {
      for (let column = 0; column < size; column += 1) {
        const x = this.x - this.half + column * this.cell;
        const z = this.z - this.half + row * this.cell;
        if (Math.abs(x - best.x) > 190 || Math.abs(z - best.z) > 190) continue;
        const rim = this.lakeAt(x, z);
        const index = row * size + column;
        if (rim > 2.2 || this.lateral[index] < 9.5) continue;
        const bed = best.level + 0.9 - 6.5 * (1 - smoothstep(0.35, 1.06, rim));
        if (this.lateral[index] >= 13) this.heights[index] = bed + (this.heights[index] - bed) * smoothstep(1.05, 2, rim);
        // Nothing on the railway's side of the water may hide the train or its reflection.
        const facing = (x - best.x) * best.out.x + (z - best.z) * best.out.z < 0;
        if (facing && rim > 1) this.heights[index] = Math.min(this.heights[index], best.level + 1.5);
      }
    }
  }

  buildLake(quality) {
    const { lake } = this;
    // The water reaches just past the shoreline, so it can never lie across the railway.
    const geometry = new THREE.CircleGeometry(1, 72).rotateX(-Math.PI / 2);
    const { position } = geometry.attributes;
    for (let index = 0; index < position.count; index += 1) {
      const [u, v] = [position.getX(index), position.getZ(index)];
      const angle = Math.atan2(-v, u); // the mesh is turned so that its -z points away from the railway
      const rim = u || v ? 1.12 * (1 + 0.09 * Math.sin(angle * 3 + 1) + 0.06 * Math.sin(angle * 5)) : 0;
      position.setXYZ(index, u * rim * lake.length, 0, v * rim * lake.width);
    }
    geometry.computeBoundingSphere();
    geometry.setAttribute('depth', new THREE.Float32BufferAttribute(new Float32Array(geometry.attributes.position.count * 2), 2));
    const mesh = new THREE.Mesh(geometry, seaMaterial(quality, { ...this, sea: lake.level, calm: true }));
    mesh.position.set(lake.x, lake.level, lake.z);
    mesh.rotation.y = Math.atan2(-lake.along.z, lake.along.x);
    mesh.receiveShadow = true;
    mesh.renderOrder = 2;
    this.group.add(mesh);
    this.waters.push({ mesh, x: lake.x, z: lake.z, radius: 100, level: lake.level, reach: 300 });
  }

  /** Is this spot in front of a tunnel portal, where planting would hide it? */
  beforePortal(x, z) {
    return this.mouths.some((mouth) => {
      const out = (x - mouth.x) * mouth.outX + (z - mouth.z) * mouth.outZ;
      return out > -4 && out < 52 && Math.abs((x - mouth.x) * mouth.outZ - (z - mouth.z) * mouth.outX) < FORECOURT;
    });
  }

  /** Shape the ground around the line and decide where it tunnels or needs a viaduct. */
  conform(route, stations) {
    const step = 3;
    const samples = [];
    const reach = this.radius * SPAN * 1.02;
    for (let distance = 0; distance <= route.length; distance += step) {
      const point = route.curve.getPointAt(distance / route.length);
      if (Math.abs(point.x - this.x) < reach && Math.abs(point.z - this.z) < reach) samples.push({ x: point.x, y: point.y, z: point.z, distance, ground: this.heightAt(point.x, point.z), core: 9, state: 1 });
    }
    if (!samples.length) return;
    samples.forEach((sample) => {
      if (sample.ground > sample.y + 17) sample.state = 2;
      else if (sample.ground < sample.y - 10) sample.state = 3;
      stations.forEach((station) => { sample.core = Math.max(sample.core, 9 + 27 * (1 - smoothstep(46, 95, Math.hypot(sample.x - station.at[0], sample.z - station.at[1])))); });
      if (sample.core > 12) sample.state = 1;
    });
    // Short bores and slivers of cutting are noise: merge or open them out.
    const runs = (state) => {
      const found = [];
      samples.forEach((sample, index) => {
        if (sample.state !== state) return;
        const last = found[found.length - 1];
        if (last && index - last[1] <= 12) last[1] = index; else found.push([index, index]);
      });
      return found;
    };
    runs(2).forEach(([from, to]) => { for (let index = from; index <= to; index += 1) samples[index].state = to - from >= 20 ? 2 : 1; });
    runs(3).forEach(([from, to]) => { for (let index = from; index <= to; index += 1) if (samples[index].state !== 2) samples[index].state = to - from >= 8 ? 3 : 1; });
    runs(2).forEach(([from, to]) => this.tunnelRanges.push({ routeIndex: route.index, from: samples[from].distance, to: samples[to].distance }));
    runs(3).forEach(([from, to]) => this.spanRanges.push({ routeIndex: route.index, from: samples[from].distance, to: samples[to].distance }));

    // Level the ground in front of each portal so its towers and wing walls stand on something.
    runs(2).forEach(([from, to]) => [[from, -1], [to, 1]].forEach(([end, outward]) => {
      for (let away = 1; away <= 12; away += 1) { const sample = samples[end + away * outward]; if (sample?.state === 1) sample.core = Math.max(sample.core, FORECOURT - Math.max(0, away - 9) * 4); }
      const mouth = samples[end];
      const beyond = samples[end + outward * 5];
      if (!beyond) return;
      const length = Math.hypot(beyond.x - mouth.x, beyond.z - mouth.z);
      this.mouths.push({ x: mouth.x, y: mouth.y, z: mouth.z, outX: (beyond.x - mouth.x) / length, outZ: (beyond.z - mouth.z) / length });
    }));

    this.vergeSamples = samples.map((sample, index) => {
      const next = samples[Math.min(samples.length - 1, index + 1)];
      const previous = samples[Math.max(0, index - 1)];
      const length = Math.hypot(next.x - previous.x, next.z - previous.z) || 1;
      return { ...sample, side: { x: (next.z - previous.z) / length, z: -(next.x - previous.x) / length } };
    }).filter((sample) => sample.state === 1);

    const cells = new Map();
    const cellSize = 40;
    samples.forEach((sample) => {
      const key = `${Math.floor(sample.x / cellSize)},${Math.floor(sample.z / cellSize)}`;
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(sample);
    });
    const { size } = this;
    for (let row = 0; row < size; row += 1) {
      for (let column = 0; column < size; column += 1) {
        const x = this.x - this.half + column * this.cell;
        const z = this.z - this.half + row * this.cell;
        const cellX = Math.floor(x / cellSize);
        const cellZ = Math.floor(z / cellSize);
        let near = null;
        let nearest = 118 * 118;
        for (let dx = -3; dx <= 3; dx += 1) {
          for (let dz = -3; dz <= 3; dz += 1) {
            const list = cells.get(`${cellX + dx},${cellZ + dz}`);
            if (!list) continue;
            for (const sample of list) {
              const gap = (sample.x - x) ** 2 + (sample.z - z) ** 2;
              if (gap < nearest) { nearest = gap; near = sample; }
            }
          }
        }
        if (!near) continue;
        const index = row * size + column;
        const lateral = Math.sqrt(nearest);
        const beyond = Math.max(0, lateral - near.core);
        const target = near.y + DECK;
        const height = this.heights[index];
        this.lateral[index] = lateral;
        if (near.state === 2) {
          this.state[index] = 2;
          this.heights[index] = Math.max(height, near.y + 20 - Math.max(0, lateral - 20) * 1.4);
        } else {
          this.state[index] = 1;
          const ceiling = target + beyond * 1.05 + (beyond * beyond) / 160;
          if (near.state === 3) this.heights[index] = Math.min(height, target - 7 + beyond * 1.05);
          else {
            this.heights[index] = clamp(height, target - beyond * 0.72 - (beyond * beyond) / 160, ceiling);
            this.worn[index] = Math.round(255 * (1 - smoothstep(near.core > 12 ? near.core - 12 : 5, near.core > 12 ? near.core : 13, lateral)));
          }
        }
      }
    }
    if (this.sea) this.fillPuddles();
    if (this.biome === 'pine') this.digLake(stations);
  }

  /** Raise hollows below sea level that the open sea cannot reach, so no stray water shows inland. */
  fillPuddles() {
    const { size, heights, sea } = this;
    const reached = new Uint8Array(size * size);
    const queue = [];
    const visit = (index) => { if (!reached[index] && heights[index] < sea + 0.3) { reached[index] = 1; queue.push(index); } };
    const rim = (this.radius * 0.72) / this.cell;
    for (let index = 0; index < size * size; index += 1) if (Math.hypot((index % size) - size / 2, Math.floor(index / size) - size / 2) > rim) visit(index);
    while (queue.length) {
      const index = queue.pop();
      const column = index % size;
      if (column > 0) visit(index - 1);
      if (column < size - 1) visit(index + 1);
      if (index >= size) visit(index - size);
      if (index < size * (size - 1)) visit(index + size);
    }
    for (let index = 0; index < size * size; index += 1) {
      const column = index % size;
      const row = Math.floor(index / size);
      const beside = reached[index] || (column && reached[index - 1]) || (column < size - 1 && reached[index + 1]) || (row && reached[index - size]) || (row < size - 1 && reached[index + size]);
      if (!beside && heights[index] < sea + 1.6) heights[index] = sea + 1.6 + Math.max(-1, (heights[index] - sea - 1.6) * 0.08);
    }
  }

  build(group, quality) {
    this.group = group;
    const material = terrainMaterial(this, quality);
    const base = quality === 'high' ? 1 : 2;
    const { size } = this;
    for (let row = 0; row < size - 1; row += CHUNK) for (let column = 0; column < size - 1; column += CHUNK) this.buildChunk(row, column, base, material, quality);
    if (this.sea) this.buildSea(quality);
    if (this.lake) this.buildLake(quality);
  }

  buildChunk(row, column, base, material, quality) {
    const { size, cell, heights } = this;
    const rows = Math.min(CHUNK, Math.floor((size - 1 - row) / base) * base);
    const columns = Math.min(CHUNK, Math.floor((size - 1 - column) / base) * base);
    if (rows < base || columns < base) return;
    const across = columns / base + 1;
    const down = rows / base + 1;
    const total = across * down;
    const edge = [];
    for (let c = 0; c < across; c += 1) edge.push(c);
    for (let r = 1; r < down; r += 1) edge.push(r * across + across - 1);
    for (let c = across - 2; c >= 0; c -= 1) edge.push((down - 1) * across + c);
    for (let r = down - 2; r >= 1; r -= 1) edge.push(r * across);
    const positions = new Float32Array((total + edge.length) * 3);
    const normals = new Float32Array((total + edge.length) * 3);
    const cover = new Uint8Array((total + edge.length) * 4);
    const extra = new Uint8Array((total + edge.length) * 4);
    const originX = this.x - this.half + column * cell;
    const originZ = this.z - this.half + row * cell;
    const at = (r, c) => heights[clamp(r, 0, size - 1) * size + clamp(c, 0, size - 1)];
    let top = -Infinity;
    let hasTrack = false;
    const slot = new Int32Array(total);
    for (let r = 0; r < down; r += 1) {
      for (let c = 0; c < across; c += 1) {
        const vertex = r * across + c;
        const gridRow = row + r * base;
        const gridColumn = column + c * base;
        const index = gridRow * size + gridColumn;
        slot[vertex] = index;
        const height = heights[index];
        top = Math.max(top, height);
        if (this.lateral[index] < 14) hasTrack = true;
        positions.set([c * base * cell, height, r * base * cell], vertex * 3);
        const nx = at(gridRow, gridColumn - 1) - at(gridRow, gridColumn + 1);
        const nz = at(gridRow - 1, gridColumn) - at(gridRow + 1, gridColumn);
        const length = Math.hypot(nx, 2 * cell, nz);
        normals.set([nx / length, (2 * cell) / length, nz / length], vertex * 3);
        this.coverAt(index, height, (2 * cell) / length, cover, extra, vertex * 4);
      }
    }
    if (top < this.floor + 6) return;
    const skirt = new Map();
    edge.forEach((source, order) => {
      const vertex = total + order;
      skirt.set(source, vertex);
      positions.set([positions[source * 3], positions[source * 3 + 1] - 14 * base, positions[source * 3 + 2]], vertex * 3);
      normals.set(normals.subarray(source * 3, source * 3 + 3), vertex * 3);
      cover.set(cover.subarray(source * 4, source * 4 + 4), vertex * 4);
      extra.set(extra.subarray(source * 4, source * 4 + 4), vertex * 4);
    });
    const attributes = { position: new THREE.BufferAttribute(positions, 3), normal: new THREE.BufferAttribute(normals, 3), cover: new THREE.BufferAttribute(cover, 4, true), extra: new THREE.BufferAttribute(extra, 4, true) };
    const triangle = (indices, a, b, c, cut) => {
      const [i, j, k] = [slot[a], slot[b], slot[c]];
      const floor = this.floor + 3;
      if (heights[i] < floor && heights[j] < floor && heights[k] < floor) return;
      // The slope that closes over a tunnel mouth is cut to the shape of the bore, never dropped whole.
      const over = (this.state[i] === 2 || this.state[j] === 2 || this.state[k] === 2) && (this.state[i] === 1 || this.state[j] === 1 || this.state[k] === 1);
      if (!over || !this.cutMouth(cut, [a, b, c], attributes, originX, originZ)) indices.push(a, b, c);
    };
    const level = (stride) => {
      const indices = [];
      const cut = { position: [], normal: [], cover: [], extra: [] };
      for (let r = 0; r + stride < down; r += stride) {
        for (let c = 0; c + stride < across; c += stride) {
          const a = r * across + c;
          const b = a + stride;
          const d = a + stride * across;
          const e = d + stride;
          if (Math.abs(heights[slot[a]] - heights[slot[e]]) < Math.abs(heights[slot[b]] - heights[slot[d]])) { triangle(indices, a, d, e, cut); triangle(indices, a, e, b, cut); }
          else { triangle(indices, a, d, b, cut); triangle(indices, b, d, e, cut); }
        }
      }
      for (let order = 0; order < edge.length; order += stride) {
        const a = edge[order];
        const b = edge[(order + stride) % edge.length];
        if (heights[slot[a]] < this.floor + 3 && heights[slot[b]] < this.floor + 3) continue;
        const [skirtA, skirtB] = [skirt.get(a), skirt.get(b)];
        indices.push(a, b, skirtA, b, skirtB, skirtA);
      }
      const geometry = new THREE.BufferGeometry();
      Object.entries(attributes).forEach(([name, attribute]) => geometry.setAttribute(name, attribute));
      geometry.setIndex(indices);
      geometry.computeBoundingSphere();
      const mesh = new THREE.Mesh(geometry, material);
      mesh.receiveShadow = true;
      mesh.castShadow = quality !== 'low' && stride <= 2;
      if (cut.position.length) {
        const trimmed = new THREE.BufferGeometry();
        ['position', 'normal'].forEach((name) => trimmed.setAttribute(name, new THREE.Float32BufferAttribute(cut[name], 3)));
        ['cover', 'extra'].forEach((name) => trimmed.setAttribute(name, new THREE.Uint8BufferAttribute(cut[name], 4, true)));
        const rim = new THREE.Mesh(trimmed, material);
        rim.receiveShadow = true;
        rim.castShadow = mesh.castShadow;
        mesh.add(rim);
      }
      return mesh;
    };
    const lod = new THREE.LOD();
    const centreX = (columns * cell) / 2;
    const centreZ = (rows * cell) / 2;
    lod.position.set(originX + centreX, 0, originZ + centreZ);
    const middle = heights[(row + (rows >> 1)) * size + column + (columns >> 1)];
    lod.position.y = middle;
    const add = (stride, distance) => {
      const mesh = level(stride);
      mesh.position.set(-centreX, -middle, -centreZ);
      lod.addLevel(mesh, distance);
    };
    add(1, 0);
    add(2, quality === 'high' ? 620 : 520);
    if (!hasTrack) { add(4, 1250); if (base === 1) add(8, 2400); }
    this.group.add(lod);
  }

  /** Subtract the bore from one terrain triangle. Returns false, adding nothing, if they do not meet. */
  cutMouth(cut, corners, attributes, originX, originZ) {
    const names = ['position', 'normal', 'cover', 'extra'];
    const vertex = (index) => names.map((name) => { const { array, itemSize } = attributes[name]; return Array.from(array.subarray(index * itemSize, (index + 1) * itemSize)); });
    let inside = corners.map(vertex);
    const centreX = originX + (inside[0][0][0] + inside[1][0][0] + inside[2][0][0]) / 3;
    const centreZ = originZ + (inside[0][0][2] + inside[1][0][2] + inside[2][0][2]) / 3;
    const mouth = this.mouths.reduce((best, item) => (!best || Math.hypot(item.x - centreX, item.z - centreZ) < Math.hypot(best.x - centreX, best.z - centreZ) ? item : best), null);
    if (!mouth) return false;
    const across = ([position]) => (originX + position[0] - mouth.x) * mouth.outZ - (originZ + position[2] - mouth.z) * mouth.outX;
    const half = BORE.half + 0.3;
    const planes = [(v) => across(v) - half, (v) => -across(v) - half, (v) => v[0][1] - mouth.y - BORE.crown - 0.3, (v) => mouth.y - 1.45 - v[0][1]];
    const pieces = [];
    for (const plane of planes) {
      const kept = [];
      const outside = [];
      inside.forEach((from, index) => {
        const to = inside[(index + 1) % inside.length];
        const [start, end] = [plane(from), plane(to)];
        (start > 0 ? outside : kept).push(from);
        if (start > 0 === end > 0) return;
        const t = start / (start - end);
        const split = from.map((values, field) => values.map((value, axis) => value + (to[field][axis] - value) * t));
        kept.push(split);
        outside.push(split);
      });
      if (outside.length > 2) pieces.push(outside);
      inside = kept;
      if (inside.length < 3) return false;
    }
    pieces.forEach((piece) => { for (let index = 1; index < piece.length - 1; index += 1) [piece[0], piece[index], piece[index + 1]].forEach((item) => names.forEach((name, field) => cut[name].push(...item[field]))); });
    return true;
  }

  /** cover: sand, snow, occlusion, variation. extra: water flow, gravel, lushness. */
  coverAt(index, height, up, cover, extra, offset) {
    const grain = this.grain[index] / 255;
    let sand = 0;
    let snow = 0;
    let lush = 0.5 + grain * 0.5;
    if (this.biome === 'beach') {
      const rise = height - this.sea;
      sand = 1 - smoothstep(7.4 + grain * 3, 11 + grain * 5, rise);
      if (rise < 3) lush = 0;
    } else if (this.biome === 'desert') { sand = 1; lush = 0; } else if (this.biome === 'frost') {
      snow = smoothstep(0.34, 0.56, up + (grain - 0.5) * 0.2 + smoothstep(650, 1100, height) * 0.06);
    } else if (this.biome === 'pine') snow = smoothstep(735, 800, height + grain * 70) * smoothstep(0.45, 0.66, up);
    else if (this.biome === 'storm') { lush *= 0.5; snow = smoothstep(735, 790, height + grain * 40) * smoothstep(0.55, 0.75, up); }
    cover[offset] = sand * 255;
    cover[offset + 1] = snow * 255;
    cover[offset + 2] = this.shade[index];
    cover[offset + 3] = this.grain[index];
    extra[offset] = this.flow[index];
    extra[offset + 1] = this.worn[index];
    extra[offset + 2] = lush * 255;
  }

  buildSea(quality) {
    const spokes = quality === 'low' ? 120 : 240;
    const rings = quality === 'low' ? 24 : 44;
    // The sea ends where the shelf drops away; the overflow falls into the clouds.
    const rim = Array.from({ length: spokes }, (_, spoke) => {
      const angle = (spoke / spokes) * Math.PI * 2;
      let radius = this.radius * 0.7;
      while (radius < this.half - 8 && this.heightAt(this.x + Math.cos(angle) * radius, this.z + Math.sin(angle) * radius) > this.sea - 62) radius += 4;
      return radius;
    });
    const smooth = rim.map((_, spoke) => (rim[(spoke + spokes - 1) % spokes] + rim[spoke] * 2 + rim[(spoke + 1) % spokes]) / 4);
    this.rim = smooth;
    const positions = [];
    const depths = [];
    const indices = [];
    for (let ring = 0; ring <= rings; ring += 1) {
      for (let spoke = 0; spoke < spokes; spoke += 1) {
        const angle = (spoke / spokes) * Math.PI * 2;
        const radius = smooth[spoke] * (ring / rings) ** 0.8;
        const x = Math.cos(angle) * radius;
        const z = Math.sin(angle) * radius;
        positions.push(x, 0, z);
        depths.push(clamp(this.sea - Math.max(this.sea - 60, this.heightAt(this.x + x, this.z + z)), -20, 60), ring / rings);
        if (ring === rings) continue;
        const a = ring * spokes + spoke;
        const b = ring * spokes + ((spoke + 1) % spokes);
        indices.push(a, b, a + spokes, b, b + spokes, a + spokes);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(positions.map((_, index) => (index % 3 === 1 ? 1 : 0)), 3));
    geometry.setAttribute('depth', new THREE.Float32BufferAttribute(depths, 2));
    geometry.setIndex(indices);
    const sea = new THREE.Mesh(geometry, seaMaterial(quality, this));
    sea.position.set(this.x, this.sea, this.z);
    sea.receiveShadow = true;
    sea.renderOrder = 2;
    this.group.add(sea);
    this.waters.push({ mesh: sea, x: this.x, z: this.z, radius: this.radius, level: this.sea, reach: quality === 'high' ? 60 : -1 });

    const fallPositions = [];
    const fallData = [];
    const fallIndices = [];
    const steps = 9;
    for (let spoke = 0; spoke <= spokes; spoke += 1) {
      const angle = (spoke / spokes) * Math.PI * 2;
      const radius = smooth[spoke % spokes];
      const wet = smoothstep(3, 9, this.sea - Math.max(-999, this.heightAt(this.x + Math.cos(angle) * (radius - 26), this.z + Math.sin(angle) * (radius - 26))));
      for (let step = 0; step <= steps; step += 1) {
        const t = step / steps;
        const out = radius + 3 + 34 * Math.sqrt(t);
        fallPositions.push(Math.cos(angle) * out, 0.1 - 230 * t ** 1.7, Math.sin(angle) * out);
        fallData.push((spoke / spokes) * 380, t, wet);
        if (spoke < spokes && step < steps) { const a = spoke * (steps + 1) + step; fallIndices.push(a, a + 1, a + steps + 1, a + 1, a + steps + 2, a + steps + 1); }
      }
    }
    const fall = new THREE.BufferGeometry();
    fall.setAttribute('position', new THREE.Float32BufferAttribute(fallPositions, 3));
    fall.setAttribute('data', new THREE.Float32BufferAttribute(fallData, 3));
    fall.setIndex(fallIndices);
    const curtain = new THREE.Mesh(fall, fallMaterial());
    curtain.position.copy(sea.position);
    curtain.renderOrder = 3;
    this.group.add(curtain);
  }
}

const TINTS = {
  beach: { grass: 'c9ef9a', rock: 'ffeccf', strata: 0 }, frost: { grass: 'b9cbb4', rock: 'c3cbd8', strata: 0, saturation: 0.25 }, pine: { grass: 'a8d08a', rock: 'dcdad2', strata: 0, saturation: 0.6 },
  desert: { grass: 'ffffff', rock: 'ee9a63', strata: 1, sand: 'f2ab6e' }, storm: { grass: 'aa9f8e', rock: '9aa2ac', strata: 0, saturation: 0.3 },
};

function terrainMaterial(land, quality) {
  const tint = TINTS[land.biome];
  const detailed = quality !== 'low';
  const material = new THREE.MeshStandardMaterial({ roughness: 0.95, envMapIntensity: 0.85, shadowSide: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      uGrass: { value: getTexture('grass') }, uRock: { value: getTexture('rock') }, uRockN: { value: getTexture('rock_n') }, uSand: { value: getTexture('sand') }, uSandN: { value: getTexture('sand_n') }, uSnow: { value: getTexture('snow') }, uGravel: { value: getTexture('ballast') },
      uGrassTint: { value: new THREE.Color(`#${tint.grass}`) }, uRockTint: { value: new THREE.Color(`#${tint.rock}`) }, uSandTint: { value: new THREE.Color(`#${tint.sand || 'ffffff'}`) }, uStrata: { value: tint.strata }, uRockSaturation: { value: tint.saturation ?? 1 }, uSeaLevel: { value: land.sea ?? -9999 }, uTime: shared.time,
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 cover;\nattribute vec4 extra;\nvarying vec4 vCover;\nvarying vec4 vExtra;\nvarying vec3 vWorldP;\nvarying vec3 vWorldN;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vCover = cover; vExtra = extra;
        vWorldP = (modelMatrix * vec4(position, 1.0)).xyz;
        vWorldN = normal;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uGrass, uRock, uRockN, uSand, uSandN, uSnow, uGravel; uniform vec3 uGrassTint, uRockTint, uSandTint; uniform float uStrata, uSeaLevel, uTime, uRockSaturation;
        varying vec4 vCover, vExtra; varying vec3 vWorldP, vWorldN;
        vec3 triWeights; float rockAmount, sandAmount, snowAmount, wetness;`)
      .replace('#include <map_fragment>', `
        vec3 groundN = normalize(vWorldN);
        triWeights = pow(abs(groundN), vec3(5.0)); triWeights /= triWeights.x + triWeights.y + triWeights.z;
        vec3 rp = vWorldP / 38.0;
        vec3 rockColor = texture2D(uRock, rp.zy).rgb * triWeights.x + texture2D(uRock, rp.xz).rgb * triWeights.y + texture2D(uRock, rp.xy).rgb * triWeights.z;
        ${detailed ? 'vec3 rf = vWorldP / 210.0; rockColor = mix(rockColor, texture2D(uRock, rf.zy).rgb * triWeights.x + texture2D(uRock, rf.xz).rgb * triWeights.y + texture2D(uRock, rf.xy).rgb * triWeights.z, 0.42);' : ''}
        float relief = rockColor.g;
        rockColor = mix(vec3(dot(rockColor, vec3(0.34, 0.4, 0.26))), rockColor, uRockSaturation) * mix(1.0, 0.72 + 0.6 * vCover.a, 0.6);
        if (uStrata > 0.5) {
          float band = vWorldP.y * 0.085 + vCover.a * 1.6;
          float layers = 0.5 + 0.5 * sin(band * 6.283) * 0.7 + 0.3 * sin(band * 17.0 + 1.0);
          rockColor *= mix(vec3(0.78, 0.6, 0.56), vec3(1.22, 1.12, 0.98), clamp(layers, 0.0, 1.0));
        }
        rockColor *= uRockTint * mix(0.82, 1.14, vCover.a);
        float steep = 1.0 - groundN.y;
        rockAmount = smoothstep(0.2, 0.36, steep + (relief - 0.45) * 0.34 + (vCover.a - 0.5) * 0.08);
        vec3 grassColor = mix(texture2D(uGrass, vWorldP.xz / 13.0).rgb, texture2D(uGrass, vWorldP.xz / 113.0 + 0.37).rgb, 0.55);
        grassColor *= uGrassTint * mix(vec3(1.02, 0.86, 0.62), vec3(0.94, 1.02, 0.86), vExtra.b) * mix(1.0, 0.8, vExtra.r * 0.8);
        vec3 sandColor = mix(texture2D(uSand, vWorldP.xz / 9.0).rgb, texture2D(uSand, vWorldP.xz / 71.0).rgb, 0.45) * uSandTint * mix(0.9, 1.08, vCover.a);
        vec3 snowColor = texture2D(uSnow, vWorldP.xz / 31.0).rgb * mix(vec3(0.86, 0.92, 1.0), vec3(1.0), vCover.b);
        sandAmount = smoothstep(0.3, 0.7, vCover.r + (relief - 0.45) * 0.4);
        vec3 surface = mix(grassColor, sandColor, sandAmount);
        surface = mix(surface, texture2D(uGravel, vWorldP.xz / 4.0).rgb * mix(vec3(1.0), uSandTint, 0.6) * 0.95, smoothstep(0.35, 0.75, vExtra.g + (relief - 0.45) * 0.5));
        surface = mix(surface, rockColor, rockAmount);
        snowAmount = smoothstep(0.34, 0.62, vCover.g + (0.45 - relief) * 0.5) * (1.0 - smoothstep(0.35, 0.8, vExtra.g) * 0.55);
        surface = mix(surface, snowColor, snowAmount);
        float swash = 0.55 * sin(uTime * 0.55 + vWorldP.x * 0.04) + 0.35 * sin(uTime * 0.9 + vWorldP.z * 0.05);
        wetness = 1.0 - smoothstep(0.1, 2.0, vWorldP.y - uSeaLevel - max(0.0, swash));
        surface *= mix(vec3(1.0), vec3(0.62, 0.56, 0.5), wetness);
        diffuseColor.rgb *= surface;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(roughnessFactor, 0.62, snowAmount), 0.28, wetness);')
      .replace('#include <normal_fragment_maps>', detailed ? `
        vec3 nx = texture2D(uRockN, rp.zy).xyz * 2.0 - 1.0; vec3 ny = texture2D(uRockN, rp.xz).xyz * 2.0 - 1.0; vec3 nz = texture2D(uRockN, rp.xy).xyz * 2.0 - 1.0;
        vec3 bump = (vec3(0.0, -nx.y, nx.x) * triWeights.x + vec3(ny.x, 0.0, -ny.y) * triWeights.y + vec3(nz.x, -nz.y, 0.0) * triWeights.z) * rockAmount * (1.0 - snowAmount * 0.75) * 1.3;
        vec3 ripple = texture2D(uSandN, vWorldP.xz / 9.0).xyz * 2.0 - 1.0;
        bump += vec3(ripple.x, 0.0, -ripple.y) * sandAmount * (1.0 - rockAmount) * (1.0 - snowAmount) * 0.7;
        normal = normalize(normal + (viewMatrix * vec4(bump, 0.0)).xyz);` : '')
      .replace('#include <aomap_fragment>', `
        float ambientOcclusion = mix(0.25, 1.0, vCover.b);
        reflectedLight.indirectDiffuse *= ambientOcclusion;
        reflectedLight.directDiffuse *= mix(1.0, ambientOcclusion, 0.25);
        reflectedLight.directDiffuse += reflectedLight.indirectDiffuse * snowAmount * vec3(0.06, 0.09, 0.14);`);
  };
  material.customProgramCacheKey = () => `terrain-${detailed}`;
  return material;
}

function seaMaterial(quality, land) {
  // Water depth per texel keeps the shoreline and foam crisp however coarse the sea mesh is.
  const { size, heights, sea, calm } = land;
  const texels = Uint16Array.from({ length: size * size }, (_, index) => THREE.DataUtils.toHalfFloat(clamp(sea - heights[index], -20, 60)));
  const depthMap = new THREE.DataTexture(texels, size, size, THREE.RedFormat, THREE.HalfFloatType);
  depthMap.minFilter = THREE.LinearFilter;
  depthMap.magFilter = THREE.LinearFilter;
  depthMap.needsUpdate = true;
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.09, metalness: 0, transparent: true, envMapIntensity: 1.15 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, mirror);
    shader.uniforms.uTime = shared.time;
    shader.uniforms.uDepth = { value: depthMap };
    shader.uniforms.uGrid = { value: new THREE.Vector4(land.x - land.half, land.z - land.half, 1 / (land.cell * size), 0.5 / size) };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 depth;\nvarying vec2 vDepth;\nvarying vec3 vWorldP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDepth = depth; vWorldP = (modelMatrix * vec4(position, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uTime;\nvarying vec2 vDepth;\nvarying vec3 vWorldP;\nuniform sampler2D uDepth, uMirror;\nuniform mat4 uMirrorMatrix;\nuniform float uMirrorOn;\nuniform vec4 uGrid;\n${NOISE}
        float swell(vec2 p){ return fbm(p * 0.045 + uTime * 0.05) * 1.6 + ${quality === 'low' ? 'noise(p * 0.3 - uTime * 0.4) * 0.3' : 'fbm(p * 0.19 - vec2(uTime * 0.16, uTime * 0.09)) * 0.55 + noise(p * 0.9 + uTime * 0.6) * 0.07'}; }`)
      .replace('#include <map_fragment>', `
        float under = texture2D(uDepth, (vWorldP.xz - uGrid.xy) * uGrid.z + uGrid.w).r;
        float deep = max(under, 0.0);
        vec3 shallow = ${calm ? 'vec3(0.2, 0.26, 0.15), mid = vec3(0.045, 0.13, 0.11), abyss = vec3(0.015, 0.06, 0.07)' : 'vec3(0.22, 0.78, 0.72), mid = vec3(0.03, 0.42, 0.52), abyss = vec3(0.012, 0.12, 0.26)'};
        vec3 water = mix(mix(shallow, mid, smoothstep(0.5, 9.0, deep)), abyss, smoothstep(8.0, 34.0, deep));
        float roll = sin(deep * 2.3 + uTime * 0.9 + 3.0 * noise(vWorldP.xz * 0.05));
        float lace = noise(vWorldP.xz * 0.55 + uTime * 0.15) * 0.6 + noise(vWorldP.xz * 1.7 - uTime * 0.2) * 0.4;
        float foam = smoothstep(0.45, 0.95, roll) * smoothstep(4.2, 0.6, deep) * smoothstep(0.28, 0.62, lace) + smoothstep(0.55, 0.05, deep) * smoothstep(0.2, 0.5, lace);
        ${calm ? 'foam = 0.0;' : ''}
        foam += smoothstep(0.965, 1.0, vDepth.y) * (0.35 + 0.65 * lace);
        diffuseColor.rgb = mix(water, vec3(0.95, 0.98, 1.0), clamp(foam, 0.0, 1.0));
        diffuseColor.a = max(smoothstep(-0.05, 0.9, under) * mix(0.62, 0.97, smoothstep(0.3, 11.0, deep)), clamp(foam, 0.0, 1.0) * step(0.0, under));`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.8, clamp(foam, 0.0, 1.0));')
      .replace('#include <normal_fragment_maps>', `
        float away = length(vViewPosition);
        float e = 0.6 + away * 0.004;
        float h0 = swell(vWorldP.xz);
        vec3 wave = vec3(h0 - swell(vWorldP.xz + vec2(e, 0.0)), e * 1.5, h0 - swell(vWorldP.xz + vec2(0.0, e)));
        normal = normalize((viewMatrix * vec4(normalize(mix(vec3(0.0, 1.0, 0.0), normalize(wave), ${calm ? '0.22 *' : ''} 1.0 / (1.0 + away * 0.0016))), 0.0)).xyz);`)
      .replace('#include <opaque_fragment>', `
        vec3 toEye = normalize(vViewPosition);
        float glance = 0.03 + 0.97 * pow(1.0 - clamp(dot(normal, toEye), 0.0, 1.0), 5.0);
        vec3 flatN = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
        vec4 seen = uMirrorMatrix * vec4(vWorldP, 1.0);
        vec2 ripple = (vec4(normal - flatN, 0.0) * viewMatrix).xz;
        vec3 image = texture2D(uMirror, clamp(seen.xy / seen.w + ripple * vec2(0.16, 0.34) * ${calm ? '1.0' : '0.55'}, 0.001, 0.999)).rgb;
        float mirrored = uMirrorOn * clamp(glance * ${calm ? '1.25 + 0.2' : '1.0'}, 0.0, 1.0) * (1.0 - clamp(foam, 0.0, 1.0));
        outgoingLight = mix(outgoingLight, image + totalSpecular * 0.35, mirrored);
        diffuseColor.a = max(diffuseColor.a, mirrored * smoothstep(-0.05, 0.4, under));
        #include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => `sea-${quality === 'low'}-${Boolean(calm)}`;
  return material;
}

function fallMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { ...cloudUniforms },
    vertexShader: 'attribute vec3 data; varying vec3 vData; varying float vD; void main(){ vData = data; vec4 m = modelViewMatrix * vec4(position, 1.0); vD = -m.z; gl_Position = projectionMatrix * m; }',
    fragmentShader: `
      uniform vec3 uSunColor, uSky, uHaze; uniform float uTime, uHazeDensity; varying vec3 vData; varying float vD;
      ${NOISE}
      void main() {
        float streak = fbm(vec2(vData.x * 1.3, vData.y * 7.0 - uTime * 0.9)) * 0.7 + noise(vec2(vData.x * 5.0, vData.y * 16.0 - uTime * 1.8)) * 0.4;
        float gaps = smoothstep(0.26, 0.5, noise(vec2(vData.x * 0.35, 3.0)) + 0.25 - vData.y * 0.28);
        float foam = smoothstep(0.32, 0.8, streak + 0.16);
        vec3 color = mix(vec3(0.09, 0.4, 0.46) * (uSky * 0.9 + uSunColor * 0.4), uSunColor * 0.55 + uSky * 0.85, foam);
        float alpha = vData.z * gaps * (0.45 + 0.55 * foam) * (1.0 - smoothstep(0.4, 1.0, vData.y + (streak - 0.5) * 0.35));
        gl_FragColor = vec4(mix(color, uHaze, 1.0 - exp(-vD * uHazeDensity)), alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

/** Terrain height under a point, or -Infinity away from every landmass. */
export function terrainHeight(x, z) {
  let height = -Infinity;
  for (const land of lands) if (Math.abs(x - land.x) < land.half && Math.abs(z - land.z) < land.half) height = Math.max(height, land.heightAt(x, z));
  return height;
}

export function landAt(x, z, margin = 1) { return lands.find((land) => Math.hypot(x - land.x, z - land.z) < land.radius * margin) || null; }

/** Lift a camera so that neither it nor its line of sight to the subject is buried in a hillside. */
export function clearTerrain(target, position, clearance = 6) {
  if (!landAt(position.x, position.z, 1.4) && !landAt(target.x, target.z, 1.4)) return;
  let lift = Math.max(0, terrainHeight(position.x, position.z) + clearance - position.y);
  for (let step = 2; step <= 9; step += 1) {
    const t = step / 10;
    const ground = terrainHeight(target.x + (position.x - target.x) * t, target.z + (position.z - target.z) * t) + 2.5;
    lift = Math.max(lift, Math.min(120, (ground - (target.y + (position.y - target.y) * t)) / t));
  }
  position.y += lift;
}

// --- tunnels ---------------------------------------------------------------------------------------
export const tunnels = [];

/** Metres inside the nearest tunnel (negative = metres outside its mouth). */
export function tunnelDepth(routeIndex, distance) {
  let depth = -Infinity;
  tunnels.forEach((tunnel) => { if (tunnel.routeIndex === routeIndex) depth = Math.max(depth, Math.min(distance - tunnel.from, tunnel.to - distance)); });
  return depth;
}

export function buildTunnels(routes, trackFrameAt, group, quality) {
  const overlap = quality === 'high' ? 8 : 15;
  lands.forEach((land) => land.tunnelRanges.forEach((range) => {
    const route = routes[range.routeIndex];
    const tunnel = { routeIndex: range.routeIndex, from: range.from - overlap, to: range.to + overlap, land };
    tunnels.push(tunnel);
    const length = tunnel.to - tunnel.from;
    const count = Math.ceil(length / 6);
    const profile = [[BORE.half, -1.4], [BORE.half, BORE.spring]];
    for (let step = 1; step < 12; step += 1) profile.push([BORE.half * Math.cos((Math.PI * step) / 12), BORE.spring + BORE.half * Math.sin((Math.PI * step) / 12)]);
    profile.push([-BORE.half, BORE.spring], [-BORE.half, -1.4], [BORE.half, -1.4]);
    const positions = [];
    const uvs = [];
    const indices = [];
    let girth = 0;
    const around = profile.map((point, index) => { if (index) girth += Math.hypot(point[0] - profile[index - 1][0], point[1] - profile[index - 1][1]); return girth; });
    for (let step = 0; step <= count; step += 1) {
      const distance = tunnel.from + (step / count) * length;
      const frame = trackFrameAt(range.routeIndex, distance / route.length);
      profile.forEach(([x, y], index) => {
        const point = frame.position.clone().addScaledVector(frame.right, x);
        positions.push(point.x, point.y + y, point.z);
        uvs.push((step / count) * length, around[index]);
        if (step === count || index === profile.length - 1) return;
        const a = step * profile.length + index;
        const b = a + profile.length;
        indices.push(a, a + 1, b, a + 1, b + 1, b);
      });
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    group.add(new THREE.Mesh(geometry, boreMaterial(length)));
    // Wall lamps, alternating sides.
    const spacing = 24;
    const lamps = Math.max(1, Math.floor((length - 20) / spacing));
    const lampMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.3, 0.7, 1.6), getMaterial('lamp'), lamps);
    const matrix = new THREE.Matrix4();
    for (let lamp = 0; lamp < lamps; lamp += 1) {
      const frame = trackFrameAt(range.routeIndex, (tunnel.from + (lamp + 0.5) * spacing) / route.length);
      const point = frame.position.clone().addScaledVector(frame.right, (BORE.half - 0.15) * (lamp % 2 ? 1 : -1));
      matrix.makeBasis(frame.right, frame.up, frame.tangent).setPosition(point.x, point.y + 5.6, point.z);
      lampMesh.setMatrixAt(lamp, matrix);
    }
    group.add(lampMesh);
    [[tunnel.from, 1], [tunnel.to, -1]].forEach(([distance, direction]) => {
      const frame = trackFrameAt(range.routeIndex, distance / route.length);
      const portal = spawn('tunnel_portal', { stone: { desert: 'f0b98a', frost: 'd3dbe6', storm: 'b4bac2' }[land.biome] || 'f1e6d0', paving: { desert: 'e8a878', frost: 'e2e9f2', storm: 'a5acb6' }[land.biome] || 'efe3cc' });
      const forward = frame.tangent.clone().setY(0).normalize().multiplyScalar(direction);
      portal.rotation.y = Math.atan2(forward.x, forward.z);
      portal.position.copy(frame.position).addScaledVector(forward, -0.6);
      group.add(portal);
    });
  }));
}

// Lamplight in the bore is painted by the shader, so tunnels cost no extra lights.
function boreMaterial(length) {
  const material = getMaterial('stone').clone();
  material.side = THREE.DoubleSide;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uLength = { value: length };
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vBore;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvBore = uv;').replace('#include <uv_vertex>', '#include <uv_vertex>\n#ifdef USE_MAP\nvMapUv /= 2.6;\n#endif\n#ifdef USE_NORMALMAP\nvNormalMapUv /= 2.6;\n#endif');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vBore;\nuniform float uLength;')
      .replace('#include <aomap_fragment>', `
        float inside = min(vBore.x, uLength - vBore.x);
        float daylight = exp(-max(inside, 0.0) / 16.0);
        reflectedLight.indirectDiffuse *= 0.04 + 0.8 * daylight; reflectedLight.indirectSpecular *= 0.05 + daylight; reflectedLight.directDiffuse *= 0.1 + 0.9 * daylight;
        float along = abs(fract(vBore.x / 24.0) - 0.5) * 24.0;
        float pool = exp(-along * along / 26.0);
        totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.68, 0.38) * (0.07 + 0.95 * pool) * smoothstep(-2.0, 7.0, 13.0 - abs(vBore.y - 14.0) * 0.55);`);
  };
  material.customProgramCacheKey = () => 'bore';
  return material;
}
