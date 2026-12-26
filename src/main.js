import * as THREE from 'three';
import './styles.css';
import { createSkyLife, isNearWhaleRoute } from './life.js';
import { Batcher, assetReach, getMaterial, groundMaterial, loadAssets, shared, spawn, updateGlow } from './assets.js';
import { CloudField, SkyEnvironment, Steam, createCloudFloor, createSkyMaterial, createWaterfall, updateCloudLight } from './sky.js';
import { RenderPipeline } from './render.js';
import { buildTunnels, clearTerrain, landAt, lands, loadLands, terrainHeight, tunnelDepth, tunnels } from './terrain.js';
import { Precipitation, addGrove, climate, updateClimate } from './climate.js';
import { WaterMirror, updateMist } from './atmosphere.js';
import { BLOSSOM_TINTS, MAPLE_TINTS, furnishLand } from './biomes.js';
import { FilmCamera } from './cinema.js';
import { Wake } from './wake.js';
import { Cab, cabNight, loadCab } from './cab.js';
import world from './world.json';

window.__CJ_MODULE_READY__ = true;
clearTimeout(window.__CJ_WATCHDOG__);

const $ = (id) => document.getElementById(id);
const dom = {
  hint: document.querySelector('.desktop-hint'), world: $('world'), loading: $('loading'), progress: $('progressBar'), status: $('loadingStatus'), start: $('startButton'),
  startupError: $('startupError'), retry: $('retryButton'), hud: $('hud'), fatal: $('fatalError'), fatalMessage: $('fatalMessage'),
  trainName: $('trainName'), region: $('regionName'), altitude: $('altitudeValue'), fps: $('fpsValue'), speed: $('speedValue'),
  trainCounter: $('trainCounter'), operationMode: $('operationMode'), nextStation: $('nextStation'), stationDistance: $('stationDistance'),
  stationEta: $('stationEta'), routeProgress: $('routeProgress'), power: $('powerControl'), brake: $('brakeControl'),
  powerValue: $('powerValue'), brakeValue: $('brakeValue'), cameraButton: $('cameraButton'), cameraLabel: $('cameraLabel'),
  mapButton: $('mapButton'), settingsButton: $('settingsButton'), previousTrain: $('previousTrain'), nextTrain: $('nextTrain'),
  reverseButton: $('reverseButton'), autoButton: $('autoButton'), switchButton: $('switchButton'), switchLabel: $('switchLabel'),
  hornButton: $('hornButton'), leanButton: $('leanButton'), mapPanel: $('mapPanel'), settingsPanel: $('settingsPanel'), routeMap: $('routeMap'),
  destinationList: $('destinationList'), quality: $('qualitySelect'), weather: $('weatherSelect'), time: $('timeSelect'),
  cinematic: $('cinematicToggle'), audio: $('audioToggle'), eventBanner: $('eventBanner'), eventTitle: $('eventTitle'), eventLabel: $('eventLabel'),
};

const isMobile = matchMedia('(pointer: coarse)').matches || /Android|iPhone|iPad/i.test(navigator.userAgent);
const weakDevice = (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4) || (navigator.deviceMemory && navigator.deviceMemory <= 4);
const initialQuality = isMobile ? (weakDevice ? 'low' : 'medium') : 'high';
const qualityProfiles = {
  low: { pixelRatio: 1, shadows: false, shadowSize: 512, clouds: 170, farIslands: 14, treeLimit: 260, grass: 0.12, trackStep: 14, weatherParticles: 260, drawDistance: 6000 },
  medium: { pixelRatio: 1.3, shadows: true, shadowSize: 1024, clouds: 320, farIslands: 28, treeLimit: 460, grass: 0.4, trackStep: 10, weatherParticles: 520, drawDistance: 8000 },
  high: { pixelRatio: 1.75, shadows: true, shadowSize: 2048, clouds: 560, farIslands: 44, treeLimit: 820, grass: 1, trackStep: 8, weatherParticles: 850, drawDistance: 9500 },
};

const cameraModes = ['CHASE', 'LOCOMOTIVE POV', 'PASSENGER WINDOW', 'SIDE CINEMATIC', 'ORBIT', "BIRD'S-EYE", 'MAP', 'SKY CINEMATIC', 'FILM'];
const cameraShortLabels = ['CHASE', 'CAB', 'WINDOW', 'SIDE', 'ORBIT', 'AERIAL', 'MAP', 'SKY', 'FILM'];
const routeNames = world.routes.map((route) => route.name);

const CAB_FOV = 66;
const state = {
  cabZoom: CAB_FOV, grip: null, sliding: null, leaning: false,
  quality: initialQuality, started: false, paused: false, selectedTrain: 0, cameraMode: 0, orbitYaw: Math.PI, orbitPitch: 0.26,
  orbitDistance: 56, dragging: false, pointerX: 0, pointerY: 0, weather: 'auto', timeMode: 'cycle', timeOfDay: 0.66,
  cinematics: true, audioEnabled: true, pendingRoute: 0, lastFrame: performance.now(), elapsed: 0, frames: 0, fpsFrames: 0, fpsTime: 0,
  mapOpen: false, settingsOpen: false, lastScenicKey: '', eventTimer: 0, cameraShake: 0, lightning: 0, bannerTimeout: 0,
};

let renderer;
let scene;
let camera;
let clock;
let sun;
let hemisphere;
let skyMaterial;
let skyDome;
let starField;
let cloudField;
let steam;
let pipeline;
let environment;
const batch = new Batcher();
let precipitation;
let waterMirror;
let wake;
let film;
let framing = null;
let routes = [];
let trains = [];
let signals = [];
let stations = [];
let aurelion;
let audioSystem;
let skyLife;
const platformRecords = [];
let activeHorn;

const worldGroups = {
  world: new THREE.Group(), tracks: new THREE.Group(), islands: new THREE.Group(), buildings: new THREE.Group(),
  vegetation: new THREE.Group(), clouds: new THREE.Group(), details: new THREE.Group(), creatures: new THREE.Group(),
};

let randomSeed = 93617;
function random() {
  randomSeed = (randomSeed * 16807) % 2147483647;
  return (randomSeed - 1) / 2147483646;
}
function range(min, max) { return min + (max - min) * random(); }
function clamp(value, min, max) { return Math.max(min, Math.min(max, value)); }
function lerp(a, b, t) { return a + (b - a) * t; }
function smoothstep(a, b, value) { const t = clamp((value - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
function wrap01(value) { return ((value % 1) + 1) % 1; }

function setProgress(percent, message) {
  dom.progress.style.width = `${percent}%`;
  dom.status.textContent = message;
}

function showFatal(error) {
  console.error(error);
  const message = error instanceof Error ? error.message : String(error);
  dom.fatalMessage.textContent = message || 'Unknown rendering error.';
  dom.fatal.classList.remove('hidden');
  dom.status.textContent = 'The journey could not be prepared.';
  dom.startupError.textContent = message;
  dom.startupError.classList.remove('hidden');
  dom.retry.classList.remove('hidden');
}

function canUseWebGL() {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(window.WebGLRenderingContext && (canvas.getContext('webgl2') || canvas.getContext('webgl')));
  } catch { return false; }
}

const materials = {};
function createMaterials() {
  Object.assign(materials, {
    railTop: getMaterial('steel'), sleeper: getMaterial('wood', '9a7a5e'), ballast: getMaterial('ballast'), stone: getMaterial('stone'),
    brass: getMaterial('brass'), rail: getMaterial('iron'), signalDark: getMaterial('iron'),
    redLight: new THREE.MeshBasicMaterial({ color: 0xff4f3e }), yellowLight: new THREE.MeshBasicMaterial({ color: 0xffc75c }), greenLight: new THREE.MeshBasicMaterial({ color: 0x66e38e }),
  });
  // Signal lamps are bright enough to bloom.
  ['redLight', 'yellowLight', 'greenLight'].forEach((name) => materials[name].color.multiplyScalar(2.4));
}

// Metre-scaled UVs for generated boxes so they match the tiling of the Blender models.
function boxGeometry(width, height, depth, tile) {
  const geometry = new THREE.BoxGeometry(width, height, depth);
  const { position, normal, uv } = geometry.attributes;
  for (let index = 0; index < position.count; index += 1) {
    const flat = Math.abs(normal.getY(index)) > 0.5;
    const alongX = Math.abs(normal.getX(index)) > 0.5;
    uv.setXY(index, (alongX ? position.getZ(index) : position.getX(index)) / tile, (flat ? position.getZ(index) : position.getY(index)) / tile);
  }
  return geometry;
}

function placement(x, y, z, yaw = 0, sx = 1, sy = sx, sz = sx) {
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0)), new THREE.Vector3(sx, sy, sz));
}

// Grand Cloud Junction is a through station on a straight east–west main line at HUB_TRACK_Y.
// Every route leaves the east throat and re-enters the west throat on that same line, so trains
// switch routes through turnouts outside the platforms. In plan the loops nest (Crown outside
// Meadow in the north, Tempest in the south), so no two lines ever cross at grade.
const HUB_TRACK_Y = 338;
const HUB_GROUND_Y = 336.35;
const ISLAND_DROP = -2; // station islands sit just under the track deck
const TURF = 0.45; // grass surface above an island's origin

// Floating station islands: [routeIndex, u, radius, biome, houses, trees, landmark, lateral]. Filled from
// world.json once the lines are laid; the large landmasses live in terrain.js.
const islandDefinitions = [];

function nearestOnCurve(curve, [x, z], samples) {
  let best = 0;
  let gap = Infinity;
  for (let index = 0; index <= samples; index += 1) {
    const point = curve.getPointAt(index / samples);
    const distance = Math.hypot(point.x - x, point.z - z);
    if (distance < gap) { gap = distance; best = index / samples; }
  }
  return best;
}

function levelRouteAtStations(points, routeIndex) {
  // Lay the railway flat through every station and the hub, easing grades in over 260 m, so no part
  // of a station's track can dip below the ground around it.
  const rough = new THREE.CatmullRomCurve3(points, false, 'centripetal');
  rough.arcLengthDivisions = 2400;
  const length = rough.getLength();
  const flats = world.stations.filter((station) => station.route === routeIndex && station.size !== 'grand').map((station) => {
    const u = nearestOnCurve(rough, station.at, 1200);
    return { at: u * length, half: station.island ? station.island[0] * 1.2 + 25 : 130, y: rough.getPointAt(u).y };
  });
  flats.push({ at: 0, half: 420, y: HUB_TRACK_Y }, { at: length, half: 420, y: HUB_TRACK_Y });
  const count = Math.ceil(length / 10);
  const samples = [];
  for (let index = 0; index <= count; index += 1) {
    const point = rough.getPointAt(index / count);
    const distance = (index / count) * length;
    flats.forEach((flat) => { point.y = lerp(point.y, flat.y, 1 - smoothstep(flat.half, flat.half + 260, Math.abs(distance - flat.at))); });
    samples.push(point);
  }
  const curve = new THREE.CatmullRomCurve3(samples, false, 'centripetal');
  curve.arcLengthDivisions = count * 2;
  return curve;
}

function createRouteDefinitions() {
  const v = (x, y, z) => new THREE.Vector3(x, y, z);
  const y = HUB_TRACK_Y;
  const eastTrunk = [v(0, y, 0), v(120, y, 0), v(240, y, 0)];
  const westTrunk = [v(-240, y, 0), v(-120, y, 0), v(0, y, 0)];
  const laid = world.routes.map((definition, index) => {
    const curve = levelRouteAtStations([...eastTrunk, ...definition.points.map((point) => v(...point)), ...westTrunk], index);
    const length = curve.getLength();
    return { ...definition, index, curve, length, blocks: Math.max(10, Math.round(length / 620)) };
  });
  world.stations.forEach((station) => {
    station.u = station.size === 'grand' ? 0 : nearestOnCurve(laid[station.route].curve, station.at, 2400);
    if (!station.island) return;
    const [radius, houses, trees, lateral] = station.island;
    islandDefinitions.push([station.route, station.u, radius, station.biome, houses, trees, station.name.toUpperCase(), lateral]);
  });
  return laid;
}

function trackCantAt(route, u) {
  const sampleDistance = 24 / route.length;
  const before = route.curve.getTangentAt(clamp(u - sampleDistance, 0, 1)).normalize();
  const after = route.curve.getTangentAt(clamp(u + sampleDistance, 0, 1)).normalize();
  const signedTurn = new THREE.Vector3().crossVectors(before, after).y;
  return clamp(-signedTurn * 9.5, -0.095, 0.095);
}

function trackFrameAt(routeIndex, u) {
  const route = routes[routeIndex];
  const safeU = clamp(u, 0, 1);
  const position = route.curve.getPointAt(safeU);
  const tangent = route.curve.getTangentAt(safeU).normalize();
  const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), tangent).normalize();
  if (right.lengthSq() < 0.001) right.set(1, 0, 0);
  const cant = trackCantAt(route, safeU);
  right.applyAxisAngle(tangent, cant).normalize();
  const up = new THREE.Vector3().crossVectors(tangent, right).normalize();
  return { position, tangent, right, up, cant };
}

function trackQuaternion(frame) {
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(frame.right, frame.up, frame.tangent));
}

function vehicleQuaternion(frame, direction) {
  const localX = frame.right.clone().multiplyScalar(-direction);
  const localZ = frame.tangent.clone().multiplyScalar(-direction);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(localX, frame.up, localZ));
}

function poseOnRoute(routeIndex, u, lateral = 0, vertical = 0) {
  const route = routes[routeIndex];
  const safeU = clamp(u, 0, 1);
  const position = route.curve.getPointAt(safeU);
  const tangent = route.curve.getTangentAt(safeU).normalize();
  const side = new THREE.Vector3(tangent.z, 0, -tangent.x).normalize();
  position.addScaledVector(side, lateral);
  position.y += vertical;
  return { position, tangent, side };
}

// Horizontal spatial hash of track centreline samples, used to keep scenery and cameras clear of the railway.
const trackIndex = { cell: 40, buckets: new Map() };
function buildTrackIndex() {
  trackIndex.buckets.clear();
  routes.forEach((route) => {
    const count = Math.ceil(route.length / 4);
    for (let index = 0; index <= count; index += 1) {
      const point = route.curve.getPointAt(index / count);
      const key = `${Math.floor(point.x / trackIndex.cell)},${Math.floor(point.z / trackIndex.cell)}`;
      if (!trackIndex.buckets.has(key)) trackIndex.buckets.set(key, []);
      trackIndex.buckets.get(key).push(point);
    }
  });
}

function addTrackIndexPoints(points) {
  points.forEach((point) => {
    const key = `${Math.floor(point.x / trackIndex.cell)},${Math.floor(point.z / trackIndex.cell)}`;
    if (!trackIndex.buckets.has(key)) trackIndex.buckets.set(key, []);
    trackIndex.buckets.get(key).push(point);
  });
}

function horizontalTrackDistance(x, y, z, verticalWindow = 45, searchRadius = 80) {
  const span = Math.ceil(searchRadius / trackIndex.cell);
  const cellX = Math.floor(x / trackIndex.cell);
  const cellZ = Math.floor(z / trackIndex.cell);
  let nearest = Infinity;
  for (let dx = -span; dx <= span; dx += 1) {
    for (let dz = -span; dz <= span; dz += 1) {
      const bucket = trackIndex.buckets.get(`${cellX + dx},${cellZ + dz}`);
      if (!bucket) continue;
      for (const point of bucket) {
        if (Math.abs(point.y - y) > verticalWindow) continue;
        nearest = Math.min(nearest, Math.hypot(point.x - x, point.z - z));
      }
    }
  }
  return nearest;
}

// Vertical cylinders that the camera must not pass through (towers, houses, stations).
const cameraOccluders = [];
function registerOccluder(x, z, radius, bottom, top) { cameraOccluders.push({ x, z, radius, bottom, top }); }

// Sweep a cross-section of [right, up] points along precomputed track frames, with hard edges.
function sweep(frames, profile, tile, material, offset = 0) {
  const vertices = [];
  const uvs = [];
  const indices = [];
  for (let edge = 0; edge < profile.length - 1; edge += 1) {
    const [from, to] = [profile[edge], profile[edge + 1]];
    const girth = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const base = vertices.length / 3;
    frames.forEach((frame, index) => {
      [from, to].forEach(([x, y], end) => {
        const { position, right, up } = frame;
        vertices.push(position.x + right.x * (x + offset) + up.x * y, position.y + right.y * (x + offset) + up.y * y, position.z + right.z * (x + offset) + up.z * y);
        uvs.push(frame.distance / tile, (end * girth) / tile);
      });
      if (index < frames.length - 1) { const a = base + index * 2; indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    });
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.castShadow = qualityProfiles[state.quality].shadows;
  return mesh;
}

const KERB_PROFILE = [[3.35, -0.34], [3.35, -0.12], [3.95, -0.12], [3.95, -1.05], [2.6, -1.95], [-2.6, -1.95], [-3.95, -1.05], [-3.95, -0.12], [-3.35, -0.12], [-3.35, -0.34]];
const BALLAST_PROFILE = [[-3.35, -0.36], [-2.2, -0.24], [2.2, -0.24], [3.35, -0.36]];
const RAIL_PROFILE = [[0.14, 0.23], [0.14, 0.08], [0.05, 0.02], [0.05, -0.14], [0.24, -0.2], [-0.24, -0.2], [-0.05, -0.14], [-0.05, 0.02], [-0.14, 0.08], [-0.14, 0.23]];

// Flat-bottomed rail section swept along a curve.
function createRail(curve, segments) {
  const profile = RAIL_PROFILE;
  const vertices = [];
  const indices = [];
  const up = new THREE.Vector3(0, 1, 0);
  for (let index = 0; index <= segments; index += 1) {
    const point = curve.getPoint(index / segments);
    const right = new THREE.Vector3().crossVectors(up, curve.getTangent(index / segments)).normalize();
    profile.forEach(([x, y]) => vertices.push(point.x + right.x * x, point.y + y, point.z + right.z * x));
    if (index === segments) continue;
    for (let edge = 0; edge < profile.length; edge += 1) {
      const next = (edge + 1) % profile.length;
      const a = index * profile.length;
      const b = a + profile.length;
      indices.push(a + edge, a + next, b + edge, a + next, b + next, b + edge);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const rail = new THREE.Mesh(geometry, materials.railTop);
  rail.receiveShadow = true;
  rail.castShadow = qualityProfiles[state.quality].shadows;
  return rail;
}

const SLEEPER_GAP = 2.4;
const TRACK_CHUNK = 420;
function createTrackNetwork() {
  const { trackStep, shadows } = qualityProfiles[state.quality];
  const sleeperGeometry = boxGeometry(5.9, 0.34, 0.78, 3);
  const dummy = new THREE.Object3D();
  const railLoop = [...RAIL_PROFILE, RAIL_PROFILE[0]].reverse();
  routes.forEach((route) => {
    const chunks = Math.ceil(route.length / TRACK_CHUNK);
    for (let chunk = 0; chunk < chunks; chunk += 1) {
      const from = (chunk / chunks) * route.length;
      const to = ((chunk + 1) / chunks) * route.length;
      const steps = Math.ceil((to - from) / trackStep);
      const frames = Array.from({ length: steps + 1 }, (_, index) => {
        const distance = lerp(from, to, index / steps);
        return { ...trackFrameAt(route.index, distance / route.length), distance };
      });
      worldGroups.tracks.add(sweep(frames, KERB_PROFILE, 5, materials.stone), sweep(frames, BALLAST_PROFILE, 4, materials.ballast));
      const rails = [-2.05, 2.05].map((offset) => sweep(frames, railLoop, 4, materials.railTop, offset));
      const count = Math.round((to - from) / SLEEPER_GAP);
      const sleepers = new THREE.InstancedMesh(sleeperGeometry, materials.sleeper, count);
      sleepers.receiveShadow = shadows;
      const centre = frames[steps >> 1].position;
      for (let index = 0; index < count; index += 1) {
        const frame = trackFrameAt(route.index, (from + (index + 0.5) * ((to - from) / count)) / route.length);
        dummy.position.copy(frame.position).addScaledVector(frame.up, -0.3).sub(centre);
        dummy.quaternion.copy(trackQuaternion(frame));
        dummy.updateMatrix();
        sleepers.setMatrixAt(index, dummy.matrix);
      }
      const lod = new THREE.LOD();
      lod.position.copy(centre);
      rails.forEach((rail) => rail.position.sub(centre));
      const detail = new THREE.Group();
      detail.add(sleepers, ...rails);
      lod.addLevel(detail, 0);
      lod.addLevel(new THREE.Group(), TRACK_CHUNK / 2 + 620);
      worldGroups.tracks.add(lod);
    }
  });
  routes.forEach(createBridges);
  buildTunnels(routes, trackFrameAt, worldGroups.tracks, state.quality);
  createJunctionDetails();
  createSignals();
}

// Carry the line on Blender-modelled bays wherever it has no ground beneath it. Bays shear to follow
// the grade so piers stay plumb.
function createBridges(route) {
  const inRange = (ranges, distance) => ranges.some((range) => range.routeIndex === route.index && distance >= range.from && distance <= range.to);
  const support = (distance) => {
    const point = route.curve.getPointAt(clamp(distance / route.length, 0, 1));
    if (Math.hypot(point.x, point.z) < 325) return null;
    if (islandDefinitions.some(([other, u, radius]) => point.distanceTo(routes[other].curve.getPointAt(u)) < radius * 1.08 + 38)) return null;
    const land = lands.find((candidate) => Math.abs(point.x - candidate.x) < candidate.radius * 1.18 && Math.abs(point.z - candidate.z) < candidate.radius * 1.18);
    if (land && terrainHeight(point.x, point.z) !== -Infinity) return inRange(land.spanRanges, distance) ? (land.biome === 'desert' ? 'steel_bay' : 'viaduct_bay') : null;
    return ['viaduct_bay', 'steel_bay', 'suspension_bay'][route.index];
  };
  const at = (distance) => route.curve.getPointAt(clamp(distance / route.length, 0, 1));
  // How far the curving track strays from a straight bay; headroom is tighter than width, so height counts double.
  const stray = (from, bay) => {
    const start = at(from);
    const end = at(from + bay);
    const length = Math.hypot(end.x - start.x, end.z - start.z);
    let most = 0;
    for (let step = 1; step < 12; step += 1) { const point = at(from + (bay * step) / 12); most = Math.max(most, Math.abs((point.x - start.x) * (end.z - start.z) - (point.z - start.z) * (end.x - start.x)) / length, 2 * (point.y - lerp(start.y, end.y, step / 12))); }
    return most;
  };
  // Is another line underneath, where a pier would stand on it?
  const crosses = (distance) => { const point = at(distance); return horizontalTrackDistance(point.x, point.y - 47, point.z, 40, 40) < 20; };
  let run = new THREE.Group();
  let count = 0;
  for (let distance = 0; distance < route.length - 42;) {
    let asset = support(distance + 21);
    let bay = 42;
    if (asset === 'suspension_bay') {
      if (support(distance + 63) === asset && support(distance + 105) === asset && stray(distance, 126) < 1.2 && !crosses(distance + 63)) bay = 126; else asset = 'steel_bay';
    }
    if (asset && bay === 42 && crosses(distance + 21)) asset = 'steel_span';
    if (asset) {
      if (count % 12 === 0) { run = new THREE.Group(); worldGroups.details.add(run); }
      count += 1;
      const start = route.curve.getPointAt(distance / route.length);
      const end = route.curve.getPointAt(Math.min(1, (distance + bay) / route.length));
      const middle = start.clone().add(end).multiplyScalar(0.5);
      const along = end.clone().sub(start).divideScalar(bay);
      const flat = new THREE.Vector3(along.x, 0, along.z).normalize();
      const matrix = new THREE.Matrix4().makeBasis(new THREE.Vector3(flat.z, 0, -flat.x), new THREE.Vector3(0, 1, 0), along).setPosition(middle.x, middle.y - 1.9, middle.z);
      batch.add(run, asset, matrix, { ironwork: asset === 'suspension_bay' ? '9c5a3c' : route.index === 2 ? '8a4a34' : '3f6f6c' });
    }
    distance += bay;
  }
}

function createJunctionDetails() {
  for (let routeIndex = 0; routeIndex < routes.length; routeIndex += 1) {
    const { position, side } = poseOnRoute(routeIndex, 122 / routes[routeIndex].length, 0, 0);
    const leverBase = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.8, 3.2), materials.signalDark);
    leverBase.position.copy(position).addScaledVector(side, 5.2).add(new THREE.Vector3(0, 0.5, 0));
    const lever = new THREE.Mesh(new THREE.BoxGeometry(0.35, 3.8, 0.35), routeIndex === state.pendingRoute ? materials.brass : materials.rail);
    lever.position.copy(leverBase.position).add(new THREE.Vector3(0, 2, 0));
    lever.rotation.z = (routeIndex - 1) * 0.24;
    lever.userData.routeIndex = routeIndex;
    worldGroups.details.add(leverBase, lever);
  }
}

function createSignals() {
  routes.forEach((route) => {
    const { blocks } = route;
    for (let block = 0; block < blocks; block += 1) {
      const u = (block + 0.9) / blocks;
      const { position, tangent } = poseOnRoute(route.index, u, 6.4, 0);
      const signal = new THREE.Group();
      const lights = ['redLight', 'yellowLight', 'greenLight'].map((materialName, lightIndex) => {
        const light = new THREE.Mesh(new THREE.SphereGeometry(0.35, 10, 7), materials[materialName]);
        light.position.set(0, 7.55 - lightIndex * 0.95, -0.48);
        signal.add(light);
        return light;
      });
      signal.add(spawn('signal'));
      signal.position.copy(position);
      signal.rotation.y = Math.atan2(tangent.x, tangent.z);
      signal.userData = { routeIndex: route.index, block, lights, state: 'green' };
      signals.push(signal);
      worldGroups.details.add(signal);
    }
  });
}

function createSkyAndAtmosphere() {
  skyMaterial = createSkyMaterial();
  skyDome = new THREE.Group();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 18), skyMaterial);
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  skyDome.add(sky);
  skyDome.userData.sky = sky;
  scene.add(skyDome);

  worldGroups.clouds.add(createCloudFloor());

  const starCount = state.quality === 'low' ? 280 : 700;
  const starPositions = new Float32Array(starCount * 3);
  for (let index = 0; index < starCount; index += 1) {
    const radius = range(0.82, 0.92);
    const theta = range(0, Math.PI * 2);
    const phi = range(0.05, 1.35);
    starPositions[index * 3] = Math.cos(theta) * Math.sin(phi) * radius;
    starPositions[index * 3 + 1] = Math.cos(phi) * radius;
    starPositions[index * 3 + 2] = Math.sin(theta) * Math.sin(phi) * radius;
  }
  const starGeometry = new THREE.BufferGeometry();
  starGeometry.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
  starField = new THREE.Points(starGeometry, new THREE.PointsMaterial({ color: 0xfff1c1, size: 1.9, transparent: true, opacity: 0, depthWrite: false, sizeAttenuation: false, fog: false }));
  starField.frustumCulled = false;
  starField.renderOrder = -9;
  skyDome.add(starField);
}

function createClouds() {
  cloudField = new CloudField(qualityProfiles[state.quality].clouds, range, horizontalTrackDistance);
  if (state.quality !== 'low') { boreLight = new THREE.PointLight(0xffc98a, 0, 90, 1.6); scene.add(boreLight); }
  steam = new Steam(state.quality === 'low' ? 26 : 60);
  worldGroups.clouds.add(cloudField.mesh, steam.mesh);
}

const treePlacements = [];
function addTreePlacement(parent, position, scale, type = 'leaf') { treePlacements.push({ parent, position: position.clone(), scale, type }); }

const BIOME_TURF = { meadow: 0xffffff, garden: 0xe4ffd8, mango: 0xffe0a0, pine: 0xb8d8b0, frost: 0xf4faff, storm: 0xb4c4b8 };
const BIOME_BLADE = { meadow: '8fb84c', garden: '86bb52', mango: 'c9b04e', pine: '6f9a50', frost: 'dfe9e4', storm: '7c9268' };

// Grass tufts, flowers, shrubs and boulders, densest beside the railway where the cameras travel.
function scatterGroundCover(group, position, radius, biome, detailed) {
  const density = qualityProfiles[state.quality].grass;
  const hub = radius > 200;
  const blade = { blade: BIOME_BLADE[biome] };
  const tufts = Math.floor((detailed ? (hub ? 5200 : 1500) : 120) * density);
  for (let index = 0; index < tufts; index += 1) {
    const angle = range(0, Math.PI * 2);
    const distance = Math.sqrt(random()) * radius * 0.88;
    const x = Math.cos(angle) * distance;
    const z = Math.sin(angle) * distance;
    const track = horizontalTrackDistance(position.x + x, position.y + 4, position.z + z, 45, 70);
    if (track < 5.2 || random() > Math.exp(-(track - 5) / 26) + 0.12) continue;
    const kind = biome === 'frost' ? 0 : random() < 0.17 ? 1 : random() < 0.18 ? 2 : 0;
    const scale = range(0.8, 1.7);
    batch.add(group, `tuft_${kind}`, placement(x, TURF, z, range(0, 6.28), scale), kind === 1 ? { ...blade, flowerA: ['ee7f78', 'f2a7c3', 'f0b44c'][islandRecords.length % 3] } : blade, { range: 230, shadow: false });
  }
  const shrubs = Math.floor((detailed ? (hub ? 90 : 26) : 5) * (0.35 + density * 0.65));
  for (let index = 0; index < shrubs; index += 1) {
    const local = islandPlacement(position, radius, 0.1, 0.92, 7.5);
    if (!local) continue;
    const rocky = index % 3 === 0;
    const matrix = placement(local.x, TURF, local.z, range(0, 6.28), range(0.7, rocky ? 1.9 : 1.6));
    const leaf = biome === 'mango' ? 'c79a45' : biome === 'frost' ? 'a9c4b4' : biome === 'pine' ? '5f8c4e' : '77a845';
    batch.add(group, rocky ? `rock_${index % 2}` : `bush_${index % 2}`, matrix, rocky ? {} : { leaves: leaf, leafcore: '4c7a33' }, { range: 700 });
  }
}

function islandPlacement(position, radius, minimumRadius, maximumRadius, clearance) {
  for (let attempt = 0; attempt < 24; attempt += 1) {
    const angle = range(0, Math.PI * 2);
    const distance = range(radius * minimumRadius, radius * maximumRadius);
    const local = new THREE.Vector3(Math.cos(angle) * distance, 1, Math.sin(angle) * distance);
    if (horizontalTrackDistance(position.x + local.x, position.y + 6, position.z + local.z) > clearance) return local;
  }
  return null;
}

const islandRecords = [];

// Development guard: report any railway that cuts through an island or runs into another line at grade.
function auditRailwayClearance() {
  const problems = [];
  const samples = routes.map((route) => {
    const count = Math.ceil(route.length / 6);
    return Array.from({ length: count + 1 }, (_, index) => ({ u: index / count, point: route.curve.getPointAt(index / count) }));
  });
  samples.forEach((list, routeIndex) => list.forEach(({ u, point }) => {
    islandRecords.forEach((island) => {
      const horizontal = Math.hypot(point.x - island.x, point.z - island.z);
      if (horizontal > island.radius * 1.06) return;
      const above = point.y - island.y;
      if (above < 1.8 && above > -island.depth) problems.push(`route ${routeIndex} u=${u.toFixed(3)} is ${above.toFixed(1)} m vs island ${island.landmark || `@${Math.round(island.x)},${Math.round(island.z)}`}`);
    });
  }));
  for (let a = 0; a < routes.length; a += 1) {
    for (let b = a + 1; b < routes.length; b += 1) {
      samples[a].forEach(({ u, point }) => {
        if (point.distanceTo(new THREE.Vector3(0, HUB_TRACK_Y, 0)) < 430) return; // shared main line and throats
        samples[b].forEach(({ point: other }) => {
          if (Math.hypot(point.x - other.x, point.z - other.z) < 14 && Math.abs(point.y - other.y) < 16) problems.push(`routes ${a}/${b} meet near u=${u.toFixed(3)}`);
        });
      });
    }
  }
  // Sky whale routes must miss every island and stay well clear of the railway.
  (skyLife?.whales || []).forEach((whale, whaleIndex) => {
    whale.curve.getSpacedPoints(400).forEach((point) => {
      islandRecords.forEach((island) => {
        const horizontal = Math.hypot(point.x - island.x, point.z - island.z);
        if (horizontal < island.radius + 25 && point.y < island.y + 25 && point.y > island.y - island.depth - 25) problems.push(`whale ${whaleIndex} hits island ${island.landmark || `@${Math.round(island.x)},${Math.round(island.z)}`}`);
      });
      if (horizontalTrackDistance(point.x, point.y, point.z, 30, 60) < 40) problems.push(`whale ${whaleIndex} brushes the railway near ${Math.round(point.x)},${Math.round(point.z)}`);
    });
  });
  return problems;
}

function createFloatingIsland(options) {
  const { position, radius = 70, depth = radius * 0.9, biome = 'meadow', houses = 1, trees = 10, landmark = '' } = options;
  const group = new THREE.Group();
  group.position.copy(position);
  islandRecords.push({ x: position.x, y: position.y, z: position.z, radius, depth, landmark, biome, hub: Boolean(options.hub) });
  const ground = groundMaterial(BIOME_TURF[biome], biome === 'frost' ? 0xd8e4ee : biome === 'mango' ? 0xf6d7b4 : biome === 'storm' ? 0xb4bcc4 : 0xffffff);
  const variant = options.hub ? 'island_hub' : `island_${islandRecords.length % 3}`;
  const terrain = spawn(variant, { ground });
  terrain.scale.set(radius, depth * 0.95, radius);
  terrain.position.y = TURF;
  terrain.rotation.y = range(0, Math.PI * 2);
  group.add(terrain);
  worldGroups.islands.add(group);

  const roofs = biome === 'frost' ? ['4a6d8c', '5b6f86'] : biome === 'mango' ? ['c9703a', 'a8523a'] : ['c8603c', '3f8784', 'b5533c'];
  for (let index = 0; index < houses; index += 1) {
    const local = islandPlacement(position, radius, 0.2, 0.66, 24);
    if (!local) continue;
    const scale = (radius > 120 ? 1.1 : 0.82) * range(0.9, 1.08);
    const yaw = -Math.atan2(local.z, local.x) - Math.PI * 0.5 + range(-0.5, 0.5);
    batch.add(group, `house_${(index + islandRecords.length) % 3}`, placement(local.x, TURF - 0.1, local.z, yaw, scale), { roof: roofs[index % roofs.length], plaster: ['fff2dc', 'f7d9b0', 'f1d3c4'][index % 3] }, { range: 1900 });
    registerOccluder(position.x + local.x, position.z + local.z, (radius > 120 ? 13 : 9), position.y, position.y + 24);
  }
  for (let index = 0; index < trees; index += 1) {
    const local = islandPlacement(position, radius, 0.06, 0.86, 12);
    if (!local) continue;
    const treeType = biome === 'frost' ? 'pine' : biome === 'pine' ? (index % 2 ? 'pine' : 'maple') : biome === 'mango' ? 'gold' : biome === 'garden' ? 'blossom' : index % 3 === 0 ? 'blossom' : 'leaf';
    addTreePlacement(group, local.setY(TURF), range(0.62, 1.15) * (radius > 120 ? 1.15 : 1), treeType);
  }
  scatterGroundCover(group, position, radius, biome, Boolean(landmark || options.hub));
  return group;
}

function createLabelSprite(text, width, position) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 96;
  const context = canvas.getContext('2d');
  context.fillStyle = 'rgba(10,45,47,.84)';
  context.roundRect(5, 5, 502, 86, 18);
  context.fill();
  context.strokeStyle = 'rgba(247,230,188,.7)';
  context.lineWidth = 3;
  context.stroke();
  context.fillStyle = '#f7e9c8';
  context.font = '600 33px Georgia';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(text.toUpperCase(), 256, 50);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false }));
  sprite.position.copy(position);
  sprite.scale.set(width, width * 0.19, 1);
  sprite.renderOrder = 6;
  return sprite;
}

/** Cherry avenues over beds of yellow rapeseed, along the line on every garden and meadow island. */
function plantBlossom() {
  const keep = { low: 0.4, medium: 0.8, high: 1 }[state.quality];
  islandRecords.filter((island) => (island.hub || island.landmark) && ['meadow', 'garden'].includes(island.biome)).forEach((island) => {
    addGrove(island.x, island.z, island.radius, 'blossom');
    const group = new THREE.Group();
    group.position.set(island.x, island.y, island.z);
    worldGroups.islands.add(group);
    const station = stations.find(({ position }) => Math.hypot(position.x - island.x, position.z - island.z) < island.radius);
    routes.forEach((route) => {
      for (let distance = 0; distance < route.length; distance += 7.5) {
        const frame = trackFrameAt(route.index, distance / route.length);
        const { position } = frame;
        const inside = (x, z, share) => Math.hypot(x - island.x, z - island.z) < island.radius * share;
        if (!inside(position.x, position.z, 0.9) || Math.abs(position.y - island.y) > 12) continue;
        // Leave the platforms in the open.
        const open = !station || position.distanceTo(station.position) > (island.hub ? 128 : 66);
        [-1, 1].forEach((side) => {
          const spot = (reach) => { const x = position.x + frame.right.x * reach * side + range(-1.5, 1.5); const z = position.z + frame.right.z * reach * side + range(-1.5, 1.5); return { x, z, track: horizontalTrackDistance(x, position.y + 3, z, 40, 60) }; };
          const free = ({ x, z }, radius) => cameraOccluders.every((item) => item.top < position.y || Math.hypot(item.x - x, item.z - z) > item.radius + radius);
          for (let bed = 0; bed < 5 * keep; bed += 1) {
            const flower = spot(range(5.6, 17));
            if (flower.track > 5.2 && inside(flower.x, flower.z, 0.86) && free(flower, 1) && (open || flower.track > 12)) batch.add(group, 'tuft_1', placement(flower.x - island.x, TURF, flower.z - island.z, range(0, 6.28), range(1.1, 1.8)), { blade: '9aa83c', flowerA: 'f6c81e' }, { range: 260, shadow: false });
          }
          if (!open || random() > keep) return;
          const tree = spot(range(10.5, 24));
          const scale = range(0.72, 1.12);
          const kind = `tree_${random() > 0.5 ? 1 : 0}`;
          if (tree.track < assetReach(kind) * scale + 4.4 || !inside(tree.x, tree.z, 0.86) || !free(tree, 6)) return;
          batch.add(group, kind, placement(tree.x - island.x, TURF, tree.z - island.z, range(0, 6.28), scale), BLOSSOM_TINTS[Math.floor(random() * BLOSSOM_TINTS.length)], { far: 'tree_far', range: { low: 60, medium: 150, high: 300 }[state.quality] });
        });
      }
    });
  });
}

function createVegetationInstances() {
  const palettes = {
    leaf: [{ leaves: '86b548', leafcore: '456f2e' }, { leaves: '9fbf4e', leafcore: '557a30' }, { leaves: '6fa34c', leafcore: '3f6b34' }],
    gold: [{ leaves: 'e8a33e', leafcore: '96602a' }, { leaves: 'dd7f3b', leafcore: '8a4a28' }],
    blossom: BLOSSOM_TINTS,
    maple: MAPLE_TINTS,
    pine: [{ needles: '5d9672', leafcore: '2f5a44' }, { needles: '6d9f6a', leafcore: '365f3c' }],
  };
  treePlacements.slice(0, qualityProfiles[state.quality].treeLimit).forEach(({ parent, position, scale, type }, index) => {
    const options = palettes[type];
    const pine = type === 'pine';
    batch.add(parent, pine ? 'pine_0' : `tree_${index % 2}`, placement(position.x, position.y, position.z, range(0, 6.28), scale, scale * range(0.88, 1.16), scale), options[index % options.length], { far: pine ? 'pine_far' : 'tree_far', range: state.quality === 'high' ? 260 : state.quality === 'medium' ? 150 : 40 });
  });
}

function makeWaterfall(pose, radius) {
  const outward = pose.side.clone().setY(0).normalize();
  const lip = pose.position.clone().addScaledVector(outward, radius * 0.93);
  if (horizontalTrackDistance(lip.x, pose.position.y + 3, lip.z, 60, 80) < 22) outward.negate();
  const waterfall = createWaterfall(radius * 0.42, radius * 1.7, radius * 0.1);
  waterfall.position.copy(pose.position).addScaledVector(outward, radius * 0.99);
  waterfall.rotation.y = Math.atan2(-outward.z, outward.x);
  worldGroups.details.add(waterfall);
}

function createLandTrackBeds(definitions) {
  const patches = [];
  definitions.forEach(([routeIndex, u, , size]) => {
    const route = routes[routeIndex];
    const halfLength = size === 'grand' ? 118 : 58;
    const segments = Math.ceil((halfLength * 2) / 5.5);
    for (let index = 0; index <= segments; index += 1) {
      const distance = lerp(-halfLength, halfLength, index / segments);
      const patchU = clamp(u + distance / route.length, 0.002, 0.998);
      patches.push(trackFrameAt(routeIndex, patchU));
    }
  });
  const bed = new THREE.InstancedMesh(boxGeometry(8.6, 1.5, 5.9, 4), materials.ballast, patches.length);
  const dummy = new THREE.Object3D();
  patches.forEach((frame, index) => {
    dummy.position.copy(frame.position).addScaledVector(frame.up, -1.14);
    dummy.quaternion.copy(trackQuaternion(frame));
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    bed.setMatrixAt(index, dummy.matrix);
  });
  bed.instanceMatrix.needsUpdate = true;
  bed.receiveShadow = true;
  worldGroups.tracks.add(bed);
}

function createStation(routeIndex, u, name, size = 'small', biome = 'meadow') {
  const { position, tangent, side } = poseOnRoute(routeIndex, u, 0, 0);
  const trackFrame = trackFrameAt(routeIndex, u);
  const station = new THREE.Group();
  const platformLength = size === 'grand' ? 150 : 52;
  const platformWidth = size === 'grand' ? 30 : 14;
  const platform = spawn(size === 'grand' ? 'platform_grand' : 'platform_small');
  // On a curve the straight platform backs off until its ends clear the track.
  let bow = 0;
  if (size !== 'grand') for (let along = -platformLength / 2 - 4; along <= platformLength / 2 + 4; along += 2) bow = Math.max(bow, -poseOnRoute(routeIndex, u + along / routes[routeIndex].length).position.sub(trackFrame.position).dot(trackFrame.right));
  const platformOffset = size === 'grand' ? -18.4 : -10.55 - bow;
  platform.position.copy(trackFrame.position).addScaledVector(trackFrame.right, platformOffset).addScaledVector(trackFrame.up, 0.62);
  platform.quaternion.copy(trackQuaternion(trackFrame));
  const plinth = new THREE.Mesh(boxGeometry(platformWidth - 0.3, 2.4, platformLength - 0.3, 5), materials.stone);
  plinth.position.y = -2.3;
  platform.add(plinth);
  worldGroups.buildings.add(platform);
  platform.updateMatrixWorld(true);
  const furnish = (name, x, z, yaw = 0, scale = 1, tints = {}) => batch.add(worldGroups.buildings, name, platform.matrixWorld.clone().multiply(placement(x, 0, z, yaw, scale)), tints);
  const back = -platformWidth * 0.38;
  for (let index = 0; index < (size === 'grand' ? 8 : 3); index += 1) {
    const z = ((index + 0.5) / (size === 'grand' ? 8 : 3) - 0.5) * platformLength * 0.86;
    furnish('bench', back + 0.4, z + 3.2, Math.PI / 2, 1.05);
    furnish('planter', back, z - 1.6, Math.PI / 2, 0.95);
    if (index % 2 === 0) furnish(index % 4 ? 'crates' : 'luggage', back + (size === 'grand' ? 6 : 1.6), z - 5.4, range(-0.5, 0.5) + (index % 4 ? 0 : 1.2), 0.9);
  }
  platformRecords.push({
    center: platform.position.clone(), tangent: trackFrame.tangent.clone().setY(0).normalize(), toward: trackFrame.right.clone().setY(0).normalize(),
    length: platformLength, width: platformWidth, top: platform.position.y, grand: size === 'grand',
  });
  // Station local +X points away from the platform towards the track; buildings sit on the far (negative) side.
  const buildingX = size === 'grand' ? -29 : -14.6;
  const roof = { frost: 'eef4fb', mango: 'c9703a', storm: '5d6f7c', pine: '3f7a5c', beach: '3f9fb5', desert: 'b8583a' }[biome] || '3f8784';
  const building = spawn('station_house', { roof, ironwork: '3f6f6c' });
  building.scale.setScalar(size === 'grand' ? 1.45 : 1);
  building.position.set(buildingX, 0, size === 'grand' ? 22 : 0);
  building.rotation.y = Math.PI / 2;
  station.add(building);
  if (size === 'grand') {
    // Iron-and-glass train shed spanning both platforms and both platform tracks.
    const shed = spawn('train_shed', { roof: '3f8784' });
    shed.position.x = 14;
    const tower = spawn('clock_tower', { roof: 'c8603c' });
    tower.position.set(-40, 0, -34);
    station.add(shed, tower);
  }
  station.add(createLabelSprite(name, size === 'grand' ? 42 : 24, new THREE.Vector3(size === 'grand' ? 14 : -6, size === 'grand' ? 42 : 21, size === 'grand' ? -52 : 0)));
  station.position.copy(position).addScaledVector(side, platformOffset).add(new THREE.Vector3(0, -1.5, 0));
  station.rotation.y = Math.atan2(tangent.x, tangent.z);
  worldGroups.buildings.add(station);
  station.updateMatrixWorld(true);
  const buildingWorld = station.localToWorld(new THREE.Vector3(buildingX, 0, building.position.z));
  registerOccluder(buildingWorld.x, buildingWorld.z, size === 'grand' ? 20 : 11, buildingWorld.y, buildingWorld.y + (size === 'grand' ? 34 : 20));
  if (size === 'grand') {
    const towerWorld = station.localToWorld(new THREE.Vector3(-40, 0, -34));
    registerOccluder(towerWorld.x, towerWorld.z, 11, towerWorld.y, towerWorld.y + 76);
  }
  // Keep houses and trees off the platforms, forecourt and (for the hub) the second platform road.
  const keepOutColumns = size === 'grand' ? [-34, -18, 0, 18, 30, 40] : [-17, -8, 0];
  const keepOut = [];
  keepOutColumns.forEach((x) => {
    for (let z = -platformLength * 0.6; z <= platformLength * 0.6; z += 12) keepOut.push(station.localToWorld(new THREE.Vector3(x, 1.15, z)));
  });
  addTrackIndexPoints(keepOut);
  if (size === 'grand') createHubPlatformRoad();
  const record = { routeIndex, u, name, position: position.clone(), tangent: tangent.clone().setY(0).normalize(), side: side.clone(), biome };
  stations.push(record);
  return record;
}

// Second platform road at Grand Cloud Junction: a loop that leaves the main line through a
// turnout at each throat, runs beside an island platform, and holds a parked train.
function createHubPlatformRoad() {
  const y = HUB_TRACK_Y;
  const lateral = -11;
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-215, y, 0), new THREE.Vector3(-170, y, -1.6), new THREE.Vector3(-125, y, lateral + 1.2), new THREE.Vector3(-95, y, lateral),
    new THREE.Vector3(95, y, lateral), new THREE.Vector3(125, y, lateral + 1.2), new THREE.Vector3(170, y, -1.6), new THREE.Vector3(215, y, 0),
  ], false, 'centripetal');
  const length = curve.getLength();
  const up = new THREE.Vector3(0, 1, 0);
  const segments = 120;
  [-2.05, 2.05].forEach((offset) => {
    const points = curve.getSpacedPoints(segments).map((point, index) => {
      const tangent = curve.getTangentAt(index / segments);
      return point.clone().addScaledVector(new THREE.Vector3().crossVectors(up, tangent).normalize(), offset);
    });
    worldGroups.tracks.add(createRail(new THREE.CatmullRomCurve3(points), segments));
  });
  const sleeperCount = Math.ceil(length / SLEEPER_GAP);
  const sleepers = new THREE.InstancedMesh(boxGeometry(5.9, 0.34, 0.78, 3), materials.sleeper, sleeperCount);
  const ballast = new THREE.InstancedMesh(boxGeometry(7.6, 1.6, 2.6, 4), materials.ballast, sleeperCount);
  const dummy = new THREE.Object3D();
  for (let index = 0; index < sleeperCount; index += 1) {
    const t = index / (sleeperCount - 1);
    const point = curve.getPointAt(t);
    const tangent = curve.getTangentAt(t);
    dummy.position.copy(point).add(new THREE.Vector3(0, -0.3, 0));
    dummy.rotation.set(0, Math.atan2(tangent.x, tangent.z), 0);
    dummy.updateMatrix();
    sleepers.setMatrixAt(index, dummy.matrix);
    dummy.position.y = point.y - 1.18;
    dummy.updateMatrix();
    ballast.setMatrixAt(index, dummy.matrix);
  }
  sleepers.receiveShadow = true;
  ballast.receiveShadow = true;
  worldGroups.tracks.add(sleepers, ballast);
  addTrackIndexPoints(curve.getSpacedPoints(60));

  const islandPlatform = spawn('platform_island');
  islandPlatform.position.set(0, y + 0.62, lateral - 8.3);
  islandPlatform.rotation.y = Math.PI / 2;
  const plinth = new THREE.Mesh(boxGeometry(8.7, 2.4, 149.7, 5), materials.stone);
  plinth.position.y = -2.3;
  islandPlatform.add(plinth);
  worldGroups.buildings.add(islandPlatform);
  platformRecords.push({ center: islandPlatform.position.clone(), tangent: new THREE.Vector3(1, 0, 0), toward: new THREE.Vector3(0, 0, 1), length: 150, width: 9, top: islandPlatform.position.y, grand: true });
  [-60, -36, -12, 12, 36, 60].forEach((x, index) => batch.add(worldGroups.buildings, index % 3 === 1 ? 'planter' : 'bench', placement(x, y + 0.62, lateral - 10.6)));

  const parkedConfig = { type: 'streamline', livery: { paint: '2f8583', band: 'f3e6c4', roofpaint: '23595c', trim: 'd8a24a' }, cars: 2 };
  const parked = [createLocomotive(parkedConfig), createPassengerCar(parkedConfig, 0), createPassengerCar(parkedConfig, 1)];
  parked.forEach((part, index) => {
    part.position.set(42 - (index === 0 ? 0 : 16.2 + (index - 1) * 14.8), y + 0.26, lateral);
    part.rotation.y = -Math.PI / 2;
    worldGroups.world.add(part);
  });
}

function createWorldRegions() {
  const stationDefinitions = world.stations.map((station) => [station.route, station.u, station.name, station.size || 'small', station.biome]);
  // Ballast across the hub: the shared main line plus each route's throat out to the island edge.
  const junctionBeds = routes.flatMap((route) => [[route.index, 150 / route.length, '', 'grand'], [route.index, 1 - 150 / route.length, '', 'grand']]);
  createLandTrackBeds([...stationDefinitions, ...junctionBeds]);
  stationDefinitions.forEach((definition) => createStation(...definition));

  islandDefinitions.forEach(([routeIndex, u, radius, biome, houses, trees, landmark, lateral]) => {
    const pose = poseOnRoute(routeIndex, u, lateral, ISLAND_DROP);
    createFloatingIsland({ position: pose.position, radius, depth: radius * range(0.75, 1.25), biome, houses, trees, landmark });
    if (biome === 'garden' || biome === 'meadow') makeWaterfall(pose, radius);
  });

  lands.forEach((land) => {
    const group = new THREE.Group();
    group.name = land.id;
    worldGroups.islands.add(group);
    land.build(group, state.quality);
    land.waters.forEach(({ mesh, x, z, radius, level, reach }) => waterMirror.add(mesh, x, z, radius, level, reach));
    furnishLand(land, { batch, group, range, random, quality: state.quality, trackDistance: horizontalTrackDistance, registerOccluder, stations, boats, gondolas, arches: [], getMaterial });
  });

  const farCount = qualityProfiles[state.quality].farIslands;
  for (let index = 0; index < farCount; index += 1) {
    const radius = range(26, 78);
    const depth = radius * range(0.75, 1.4);
    let position = null;
    for (let attempt = 0; attempt < 30 && !position; attempt += 1) {
      const angle = range(0, Math.PI * 2);
      const distance = range(620, 4300);
      const candidate = new THREE.Vector3(Math.cos(angle) * distance, range(180, 670), Math.sin(angle) * distance);
      const clear = !landAt(candidate.x, candidate.z, 1.35) && horizontalTrackDistance(candidate.x, candidate.y - depth * 0.4, candidate.z, depth * 0.6 + 70, radius + 90) > radius + 60;
      if (clear && !isNearWhaleRoute(candidate, radius + depth + 80)) position = candidate;
    }
    if (!position) continue;
    const biomeOptions = ['meadow', 'garden', 'mango', 'pine'];
    createFloatingIsland({
      position, radius,
      depth, biome: biomeOptions[index % biomeOptions.length], houses: random() > 0.55 ? 1 : 0,
      trees: Math.floor(range(2, 10)),
    });
  }
  createFloatingIsland({ hub: true, position: new THREE.Vector3(0, HUB_GROUND_Y - 0.2, 0), radius: 265, depth: 205, biome: 'meadow', houses: 26, trees: 90 });
  createGrandSkyCity();
  plantBlossom();
  createVegetationInstances();
  createWindmillsAndObservatories();
  batch.flush();
}

function createCityTower(x, z, height, width, roofTint, tier = 0) {
  const matrix = placement(x, HUB_GROUND_Y - 0.4, z, tier * 1.7, width / 16, height / 100, width / 16);
  batch.add(worldGroups.buildings, `tower_${tier % 5}`, matrix, { roof: roofTint, plaster: ['fff2dc', 'f8dcb4', 'f4d8c8', 'fdf3e2'][tier % 4] });
}

// Arched footbridges strung between neighbouring towers at gallery height.
function createSkyBridges(spots) {
  const links = [];
  spots.forEach((a, index) => {
    const nearest = spots.map((b, other) => ({ b, other, gap: Math.hypot(a.x - b.x, a.z - b.z) })).filter(({ other, gap }) => other !== index && gap < 150).sort((m, n) => m.gap - n.gap);
    nearest.slice(0, 2).forEach(({ b, other }) => {
      const key = [index, other].sort().join('-');
      if (links.includes(key)) return;
      const heading = new THREE.Vector3(b.x - a.x, 0, b.z - a.z).normalize();
      const from = new THREE.Vector3(a.x, HUB_GROUND_Y + a.height * 0.565, a.z).addScaledVector(heading, a.width * 0.8);
      const to = new THREE.Vector3(b.x, HUB_GROUND_Y + b.height * 0.565, b.z).addScaledVector(heading, -b.width * 0.8);
      const middleY = (from.y + to.y) / 2;
      const crossesTower = cameraOccluders.some((occluder) => {
        if (occluder.top < middleY - 4 || Math.hypot(occluder.x - a.x, occluder.z - a.z) < 1 || Math.hypot(occluder.x - b.x, occluder.z - b.z) < 1) return false;
        const t = clamp(((occluder.x - from.x) * heading.x + (occluder.z - from.z) * heading.z) / from.distanceTo(to), 0, 1);
        const point = from.clone().lerp(to, t);
        return Math.hypot(point.x - occluder.x, point.z - occluder.z) < occluder.radius + 4;
      });
      if (crossesTower || Math.min(from.y, to.y) < HUB_TRACK_Y + 38 || Math.abs(from.y - to.y) > from.distanceTo(to) * 0.3) return;
      links.push(key);
      const spans = Math.max(1, Math.round(from.distanceTo(to) / 24));
      const along = to.clone().sub(from).divideScalar(spans * 24);
      for (let span = 0; span < spans; span += 1) {
        const centre = from.clone().lerp(to, (span + 0.5) / spans);
        batch.add(worldGroups.details, 'sky_bridge', new THREE.Matrix4().makeBasis(new THREE.Vector3(heading.z, 0, -heading.x), new THREE.Vector3(0, 1, 0), along).setPosition(centre));
      }
    });
  });
}

function createSuspendedSkyTransit() {
  const transitPoints = [
    new THREE.Vector3(-205, 397, -128), new THREE.Vector3(-106, 425, 34),
    new THREE.Vector3(24, 418, 148), new THREE.Vector3(166, 390, 76),
  ];
  const transitCurve = new THREE.CatmullRomCurve3(transitPoints, false, 'catmullrom', 0.45);
  const rail = new THREE.Mesh(new THREE.TubeGeometry(transitCurve, state.quality === 'low' ? 40 : 72, 0.34, 7, false), materials.brass);
  rail.castShadow = state.quality !== 'low';
  worldGroups.details.add(rail);
  [0, 1].forEach((end) => {
    const anchor = transitPoints[end ? transitPoints.length - 1 : 0];
    batch.add(worldGroups.details, 'cable_pylon', placement(anchor.x, anchor.y, anchor.z, 0.4));
  });
  [0.12, 0.34, 0.56, 0.8].forEach((u, index) => {
    const point = transitCurve.getPointAt(u);
    const tangent = transitCurve.getTangentAt(u);
    const cabin = spawn('gondola_cabin', { paint: index % 2 ? 'd9682c' : '2f8583', roofpaint: index % 2 ? '8c3f2c' : '23595c' });
    cabin.position.copy(point);
    cabin.rotation.y = Math.atan2(tangent.x, tangent.z);
    worldGroups.details.add(cabin);
  });
}

function createReferenceAirship(position, scale, livery) {
  const airship = spawn('airship', { paint: livery });
  airship.scale.setScalar(scale * 1.25);
  airship.position.copy(position);
  airship.rotation.y = range(-0.8, 0.8);
  airship.userData = { isAirship: true, base: position.clone(), phase: range(0, 6) };
  airships.push(airship);
  worldGroups.details.add(airship);
}
const airships = [];

// Slide a planned city tower around the hub until it clears every railway line and existing building.
function findClearCitySpot(x, z, width) {
  const baseAngle = Math.atan2(z, x);
  const baseRadius = Math.hypot(x, z);
  for (let step = 0; step < 40; step += 1) {
    const angle = baseAngle + (step % 2 ? 1 : -1) * Math.ceil(step / 2) * 0.09;
    const radius = Math.min(232, baseRadius + Math.floor(step / 8) * 18);
    const candidateX = Math.cos(angle) * radius;
    const candidateZ = Math.sin(angle) * radius;
    const trackClear = horizontalTrackDistance(candidateX, HUB_TRACK_Y, candidateZ, 70, 120) > width + 34;
    const buildingClear = cameraOccluders.every((occluder) => Math.hypot(occluder.x - candidateX, occluder.z - candidateZ) > occluder.radius + width + 4);
    if (trackClear && buildingClear) return { x: candidateX, z: candidateZ };
  }
  return null;
}

function createGrandSkyCity() {
  const towerLayout = [
    [-150, -90, 78, 16], [-112, 86, 105, 18], [-52, -146, 92, 15], [-8, 92, 132, 22],
    [58, -122, 112, 18], [106, 34, 86, 15], [158, -54, 122, 19], [156, 126, 74, 14],
    [-182, 36, 67, 13], [42, 166, 71, 14], [198, 54, 64, 12], [-80, 154, 79, 14],
  ];
  const count = state.quality === 'low' ? 8 : towerLayout.length;
  const spots = [];
  towerLayout.slice(0, count).forEach(([x, z, height, width], index) => {
    const spot = findClearCitySpot(x, z, width);
    if (!spot) return;
    createCityTower(spot.x, spot.z, height, width, ['c8603c', '3f8784', 'a9573a'][index % 3], index);
    spots.push({ ...spot, height, width });
    registerOccluder(spot.x, spot.z, width + 3, HUB_GROUND_Y, HUB_GROUND_Y + height * 1.12);
  });

  createSkyBridges(spots);
  createSuspendedSkyTransit();
  createReferenceAirship(new THREE.Vector3(-340, 520, -250), 1.1, 'd9682c');
  createReferenceAirship(new THREE.Vector3(410, 585, 120), 0.72, '2f8583');
  createReferenceAirship(new THREE.Vector3(330, 395, 2420), 0.8, 'e8a13c');
  if (state.quality !== 'low') createReferenceAirship(new THREE.Vector3(90, 690, -460), 0.48, 'a83c34');
}

function stationPose(name, lateral) {
  const station = world.stations.find((candidate) => candidate.name === name);
  return poseOnRoute(station.route, station.u, lateral, ISLAND_DROP);
}

function createWindmillsAndObservatories() {
  [stationPose('Sunset Orchard', 62), stationPose('Mango Tide', -58)].forEach(({ position }, index) => {
    const windmill = spawn('windmill', { roof: index ? 'c9703a' : 'c8603c' });
    const blades = spawn('windmill_blades');
    blades.position.set(0, 24, 6.6);
    windmill.add(blades);
    windmillBlades.push(blades);
    windmill.position.copy(position).setY(position.y + TURF);
    windmill.rotation.y = index ? 0.7 : -0.5;
    worldGroups.details.add(windmill);
    registerOccluder(position.x, position.z, 10, position.y, position.y + 36);
  });
  const { position } = stationPose('Celestial Gate', -62);
  const observatory = spawn('observatory', { roof: '3f8784' });
  observatory.position.copy(position).setY(position.y + TURF);
  worldGroups.details.add(observatory);
  registerOccluder(position.x, position.z, 18, position.y, position.y + 40);
}
const windmillBlades = [];
const boats = [];
const gondolas = [];

function createAurelion() {
  const creature = new THREE.Group();
  creature.add(spawn('aurelion_body'));
  const wings = [];
  [['aurelion_wing0', -16, 9], ['aurelion_wing1', 18, 7]].forEach(([name, x, z], pair) => {
    [1, -1].forEach((side) => {
      const wing = spawn(name);
      wing.position.set(x, -2, z * side);
      wing.scale.z = side;
      creature.add(wing);
      wings.push({ wing, side, pair });
    });
  });
  const fluke = spawn('aurelion_fluke');
  fluke.position.set(58, 1, 0);
  creature.add(fluke);
  creature.position.set(900, 470, -1250);
  creature.userData = { wings, fluke, eventStrength: 0 };
  worldGroups.creatures.add(creature);
  aurelion = creature;
}

const trainConfigs = [
  { name: 'Celestial Express', routeIndex: 0, u: 0.962, maxSpeed: 32, livery: { paint: 'd9642a', band: 'fbd48a', roofpaint: '8c3f2c', trim: '8c3f2c' }, cars: 4, type: 'steam', horn: { family: 'air', frequencies: [110, 138.6], attack: 0.1, release: 0.5, brightness: 920, breath: 0.22, vibrato: 1.2, gain: 0.34 }, passengers: 184 },
  { name: 'Azure Limited', routeIndex: 1, u: 0.3, maxSpeed: 39, livery: { paint: '1f5480', band: 'eee3c6', roofpaint: '1b3a55', trim: 'd8a24a' }, cars: 3, type: 'streamline', horn: { family: 'air', frequencies: [164.8, 207.7, 261.6], attack: 0.065, release: 0.34, brightness: 1450, breath: 0.12, vibrato: 0.7, gain: 0.28 }, passengers: 126 },
  { name: 'Forest Local', routeIndex: 0, u: 0.47, maxSpeed: 24, livery: { paint: '3f7a4c', band: 'f2e0b0', roofpaint: '2f4f38', trim: '7c4a30' }, cars: 2, type: 'steam', horn: { family: 'whistle', frequencies: [392, 493.9], attack: 0.16, release: 0.72, brightness: 1900, breath: 0.38, vibrato: 5.2, gain: 0.24 }, passengers: 58 },
  { name: 'Moonlight Mail', routeIndex: 2, u: 0.56, maxSpeed: 30, livery: { paint: '5d4386', band: 'e9dcc4', roofpaint: '3a2c55', trim: 'c79a4c' }, cars: 3, type: 'mail', horn: { family: 'whistle', frequencies: [92.5, 123.5, 146.8], attack: 0.22, release: 0.95, brightness: 720, breath: 0.3, vibrato: 2.4, gain: 0.31 }, passengers: 34 },
  { name: 'Cloud Freight', routeIndex: 2, u: 0.2, maxSpeed: 22, livery: { paint: 'a8552f', band: 'e8cfa0', roofpaint: '5c3a2c', trim: '5c3a2c' }, cars: 5, type: 'freight', horn: { family: 'air', frequencies: [73.4, 92.5, 110, 138.6], attack: 0.075, release: 0.62, brightness: 650, breath: 0.2, vibrato: 0.45, gain: 0.4 }, passengers: 2 },
  { name: 'Sky Tram', routeIndex: 1, u: 0.62, maxSpeed: 27, livery: { paint: 'cf3f33', band: 'fbecc8', roofpaint: 'a8584a', trim: '7c2b22' }, cars: 1, type: 'tram', horn: { family: 'air', frequencies: [329.6, 415.3], attack: 0.035, release: 0.22, brightness: 2300, breath: 0.08, vibrato: 0.35, gain: 0.2 }, passengers: 42 },
];

// [asset, axle z, scale]; driver tyres are 1.5 m and bogie tyres 1.12 m in radius.
const STEAM_AXLES = [['wheel_driver', -1.75, 1], ['wheel_driver', 1.15, 1], ['wheel_driver', 4.05, 1], ['wheel_bogie', -5.2, 0.8], ['wheel_bogie', 6.6, 0.8]];
const bogieAxles = (centre) => [-centre - 1.25, -centre + 1.25, centre - 1.25, centre + 1.25].map((z) => ['wheel_bogie', z, 1]);

function mountWheels(root, axles) {
  root.userData.wheels = axles.map(([asset, z, scale]) => {
    const wheel = spawn(asset);
    const radius = (asset === 'wheel_driver' ? 1.5 : 1.12) * scale;
    wheel.scale.setScalar(scale);
    wheel.scale.x = 1;
    wheel.position.set(0, radius, z);
    root.add(wheel);
    return { wheel, radius };
  });
}

function createLocomotive(config) {
  const root = spawn(`loco_${config.type}`, config.livery);
  const steamPowered = config.type === 'steam' || config.type === 'freight';
  mountWheels(root, steamPowered ? STEAM_AXLES : bogieAxles(5));
  if (steamPowered) {
    root.userData.rods = spawn('rods');
    root.userData.rods.position.set(0, 1.5, 1.15);
    root.add(root.userData.rods);
    root.userData.chimney = new THREE.Vector3(0, 9.6, -5.4);
  }
  return root;
}

function createPassengerCar(config, carIndex) {
  const freight = config.type === 'freight';
  const asset = freight ? (carIndex % 2 ? 'car_tank' : 'car_box') : config.type === 'mail' ? 'car_mail' : 'car_passenger';
  const livery = freight ? { ...config.livery, paint: ['a8552f', '3f7a78', 'a8552f', 'c08a3a', 'a8552f'][carIndex % 5], wood_red: carIndex % 4 ? '8d7a5c' : 'c56a4c' } : config.livery;
  const root = spawn(asset, livery);
  mountWheels(root, bogieAxles(4.2));
  return root;
}

function createTrain(config, index) {
  const parts = [];
  const locomotive = createLocomotive(config);
  worldGroups.world.add(locomotive);
  parts.push({ root: locomotive, offset: 0 });
  for (let carIndex = 0; carIndex < config.cars; carIndex += 1) {
    const car = createPassengerCar(config, carIndex);
    worldGroups.world.add(car);
    parts.push({ root: car, offset: 16.2 + carIndex * 14.8 });
  }
  const train = {
    ...config, index, parts, previousRouteIndex: config.routeIndex, pendingRouteIndex: config.routeIndex, speed: config.maxSpeed * (0.43 + index * 0.055),
    throttle: 0.64, brake: 0, direction: 1, auto: true, dwell: 0, atStation: false, distanceTravelled: 0,
  };
  trains.push(train);
  updateTrainVisual(train, 0);
  return train;
}

function getPartPose(train, offset) {
  const currentRoute = routes[train.routeIndex];
  let distance = train.u * currentRoute.length - offset * train.direction;
  let routeIndex = train.routeIndex;
  if (distance < 0) {
    routeIndex = train.previousRouteIndex;
    distance = routes[routeIndex].length + distance;
  } else if (distance > currentRoute.length) {
    distance -= currentRoute.length;
  }
  const u = clamp(distance / routes[routeIndex].length, 0, 1);
  const frame = trackFrameAt(routeIndex, u);
  return { ...frame, routeIndex, u, position: frame.position.clone().addScaledVector(frame.up, 0.26) };
}

function updateTrainVisual(train, delta) {
  train.parts.forEach((part) => {
    const pose = getPartPose(train, part.offset);
    part.root.position.copy(pose.position);
    part.root.quaternion.copy(vehicleQuaternion(pose, train.direction));
    const nearby = part.root.position.distanceToSquared(camera.position) < 420 * 420;
    // Vehicles always face their direction of travel, so wheels only ever roll forwards.
    part.root.userData.wheels.forEach(({ wheel, radius }) => { wheel.rotation.x -= (train.speed * delta) / radius; wheel.visible = nearby; });
    const { rods, wheels, chimney } = part.root.userData;
    if (!rods) return;
    const angle = wheels[0].wheel.rotation.x;
    rods.position.set(0, 1.5 + Math.cos(angle) * 0.75, 1.15 + Math.sin(angle) * 0.75);
    if (delta <= 0 || !steam || part.root.position.distanceToSquared(camera.position) > 700 * 700) return;
    // One exhaust beat per quarter turn when working hard, a lazy drift when coasting.
    train.steamTimer = (train.steamTimer ?? 0) - delta * (0.6 + train.throttle * 1.4 + train.speed * 0.05);
    if (train.steamTimer > 0) return;
    train.steamTimer = state.quality === 'low' ? 0.42 : 0.2;
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(part.root.quaternion);
    steam.emit(chimney.clone().applyMatrix4(part.root.matrixWorld), forward.multiplyScalar(train.speed * 0.45).setY(6 + train.throttle * 5), 0.85 + train.throttle * 0.45);
  });
}

// Train protection. Every line shares the main through the hub, so near it trains are compared by their
// distance past the hub (negative on approach); elsewhere by their distance along the line.
const SHARED_MAIN = 450;
const NOSE = 8.8; // engine centre to front buffers
const TAIL = 7.5; // last carriage centre to rear buffers
const STANDOFF = 12; // buffers to buffers when queueing
const MERGE_APPROACH = 560; // where a train starts asking for its turn onto the shared main
const SAFE_BRAKING = 2.4; // m/s2 that every train can count on, even downhill
const mergeHolders = new Map(); // direction of travel -> the train whose turn it is

function hubOffset(train) {
  const { length } = routes[train.routeIndex];
  return train.u > 0.5 ? (train.u - 1) * length : train.u * length;
}
const trainTail = (train) => train.parts[train.parts.length - 1].offset;

/** Metres to the shared main if this train has yet to reach it, else a negative number. */
const distanceToMerge = (train) => -SHARED_MAIN - hubOffset(train) * train.direction - NOSE;

/** Trains on different lines take turns to join the shared main: one approaches while the others hold clear. */
function holdsMerge(train) {
  const holder = mergeHolders.get(train.direction);
  if (holder === train) return true;
  const waiting = holder && holder.direction === train.direction && distanceToMerge(holder) > 0 && distanceToMerge(holder) < MERGE_APPROACH && (holder.speed > 0.3 || holder.standing < 3);
  if (waiting) return false;
  mergeHolders.set(train.direction, train);
  return true;
}

/** Clear metres in front of this train's buffers before anything it must not touch. */
function clearAhead(train) {
  const { length } = routes[train.routeIndex];
  const way = train.direction;
  const merge = distanceToMerge(train);
  let clear = merge > 0 && merge < MERGE_APPROACH && !holdsMerge(train) ? merge + STANDOFF : Infinity;
  trains.forEach((other) => {
    if (other === train) return;
    const opposing = other.direction !== way;
    // The other train's near and far ends, looking along our direction of travel.
    const [behind, front] = opposing ? [NOSE, trainTail(other) + TAIL] : [trainTail(other) + TAIL, NOSE];
    let gap = Infinity;
    if (other.routeIndex === train.routeIndex) {
      gap = ((other.u - train.u) * way * length) % length;
      if (gap < -length / 2) gap += length;
      // Already past us, unless the ends still overlap.
      if (gap < 0) gap += length;
      gap -= behind + NOSE;
      if (gap > length - behind - front - trainTail(train) - TAIL - NOSE) gap = 0;
    } else {
      const at = hubOffset(other) * way;
      const [near, far] = [Math.max(at - behind, -SHARED_MAIN), at + front];
      const nose = hubOffset(train) * way + NOSE;
      if (near < SHARED_MAIN && far > -SHARED_MAIN && nose < SHARED_MAIN && nose > -SHARED_MAIN - 1200 && at >= nose - NOSE) gap = near - nose;
    }
    // Two trains meeting head on must each be able to stop in half the distance.
    clear = Math.min(clear, opposing ? gap / 2 : gap);
  });
  return clear;
}

/** Fastest speed from which the train can stop in the given distance at the given rate. */
const stoppingSpeed = (distance, rate) => Math.sqrt(2 * rate * Math.max(0, distance));

/**
 * Autopilot: work out the force that reaches the target speed on this grade, then move one control
 * towards it at a driver's pace. The other is always released first, so the two never fight.
 */
function drive(train, targetSpeed, resistance, delta) {
  const wanted = targetSpeed <= 0.05 ? -1.2 : clamp((targetSpeed - train.speed) * 0.7, -2.2, 1);
  const effort = wanted + resistance;
  const throttle = targetSpeed <= 0.05 ? 0 : clamp(effort / 1.65, 0, 1);
  const brake = clamp(-effort / 3.7 - 0.02, 0, 1);
  const ease = (value, goal, rate) => value + clamp(goal - value, -rate * delta, rate * delta);
  train.throttle = ease(train.throttle, train.brake > 0.01 ? 0 : throttle, throttle < train.throttle ? 0.9 : 0.35);
  train.brake = ease(train.brake, train.throttle > 0.01 ? 0 : brake, 0.9);
}

/** Change ends: the engine runs round to the other end while the carriages stay where they stand. */
function turnTrain(train) {
  const { length } = routes[train.routeIndex];
  const distance = train.u * length - trainTail(train) * train.direction;
  if (distance < 0) {
    train.routeIndex = train.previousRouteIndex;
    train.u = 1 + distance / routes[train.routeIndex].length;
  } else if (distance > length) {
    train.previousRouteIndex = train.routeIndex;
    train.routeIndex = nextRoute(train);
    train.u = (distance - length) / routes[train.routeIndex].length;
  } else train.u = distance / length;
  train.direction *= -1;
  train.speed = 0;
  train.atStation = false;
}

const nextRoute = (train) => (train.index === state.selectedTrain ? state.pendingRoute : train.pendingRouteIndex);

function curveSpeedFactor(train) {
  const route = routes[train.routeIndex];
  const tangentNow = route.curve.getTangentAt(clamp(train.u, 0, 1)).normalize();
  const lookU = clamp(train.u + (66 / route.length) * train.direction, 0, 1);
  const tangentAhead = route.curve.getTangentAt(lookU).normalize();
  const curvature = 1 - tangentNow.dot(tangentAhead);
  const curveFactor = clamp(1 - curvature * 12, 0.48, 1);
  const gradeFactor = clamp(1 - Math.max(0, tangentNow.y * train.direction) * 1.8, 0.62, 1);
  return curveFactor * gradeFactor;
}

function arriveAtJunction(train) {
  train.atStation = true;
  train.dwell = train.index === state.selectedTrain ? 3.2 : 2 + random() * 2;
  train.speed = 0;
  train.u = 1;
  if (train.index !== state.selectedTrain) train.pendingRouteIndex = (train.routeIndex + 1 + (random() > 0.55 ? 1 : 0)) % routes.length;
}

function departJunction(train) {
  train.previousRouteIndex = train.routeIndex;
  train.routeIndex = nextRoute(train);
  train.u = 0;
  train.speed = 0.5;
  train.atStation = false;
  train.dwell = 0;
}

function updateTrainPhysics(train, delta) {
  const driven = train.index === state.selectedTrain;
  // A train nobody is driving goes back to working its timetable, forwards.
  if (!driven) {
    train.auto = true;
    if (train.direction < 0 && train.speed === 0) turnTrain(train);
  }
  train.standing = train.speed < 0.05 ? (train.standing || 0) + delta : 0;
  if (train.atStation) {
    train.dwell -= delta;
    train.speed = 0;
    if (train.dwell <= 0 && clearAhead(train) > 40) departJunction(train);
    updateTrainVisual(train, delta);
    return;
  }
  const route = routes[train.routeIndex];
  const clear = clearAhead(train);
  const limit = stoppingSpeed(clear - STANDOFF, SAFE_BRAKING);
  const rollingResistance = 0.16 + train.speed * 0.007;
  const grade = route.curve.getTangentAt(clamp(train.u, 0, 1)).y * train.direction;
  if (train.auto) {
    let targetSpeed = Math.min(train.maxSpeed * curveSpeedFactor(train), stoppingSpeed(clear - STANDOFF - 5, 1.3));
    if (!driven && train.direction < 0) targetSpeed = 0;
    if (train.direction > 0) targetSpeed = Math.min(targetSpeed, Math.max(0.9, stoppingSpeed((1 - train.u) * route.length - 3, 0.8)));
    drive(train, targetSpeed, rollingResistance + grade * 2.6, delta);
  }
  // Protection overrules whoever is driving.
  const tripped = train.speed > limit || limit < 0.5;
  if (driven && !train.auto && tripped && !train.tripped && train.throttle > 0) showNotice('Line occupied ahead — train protection is braking');
  train.tripped = tripped;
  const throttle = tripped ? 0 : train.throttle;
  const brake = tripped ? 1 : train.brake;
  const acceleration = throttle * 1.65 - brake * 3.7 - rollingResistance - grade * 2.6;
  train.speed = clamp(train.speed + acceleration * delta, 0, train.maxSpeed * 1.06);
  const distanceDelta = train.speed * delta * train.direction;
  train.distanceTravelled += Math.abs(distanceDelta);
  train.u += distanceDelta / route.length;
  // Too fast to stop, as when the autopilot takes over at the last moment: run through instead.
  if (train.direction > 0 && train.auto && train.speed < 2 && train.u >= 1 - 0.1 / route.length && train.u <= 1 + 0.1 / route.length) arriveAtJunction(train);
  else if (train.u > 1) {
    const past = (train.u - 1) * route.length;
    train.previousRouteIndex = train.routeIndex;
    train.routeIndex = nextRoute(train);
    train.u = past / routes[train.routeIndex].length;
  } else if (train.u < 0) {
    const past = -train.u * route.length;
    const arrivedFrom = train.previousRouteIndex;
    train.previousRouteIndex = train.routeIndex;
    train.routeIndex = arrivedFrom;
    train.u = 1 - past / routes[train.routeIndex].length;
  }
  updateTrainVisual(train, delta);
}

function createTrains() { trainConfigs.forEach((config, index) => createTrain(config, index)); }

function updateSignals() {
  const occupied = routes.map((route) => Array(route.blocks).fill(false));
  trains.forEach((train) => { const { blocks } = routes[train.routeIndex]; occupied[train.routeIndex][Math.min(blocks - 1, Math.floor(train.u * blocks))] = true; });
  signals.forEach((signal) => {
    const { routeIndex, block, lights } = signal.userData;
    const blockCount = routes[routeIndex].blocks;
    const nextOccupied = occupied[routeIndex][(block + 1) % blockCount];
    const followingOccupied = occupied[routeIndex][(block + 2) % blockCount];
    const signalState = nextOccupied ? 'red' : followingOccupied ? 'yellow' : 'green';
    signal.userData.state = signalState;
    lights[0].visible = signalState === 'red';
    lights[1].visible = signalState === 'yellow';
    lights[2].visible = signalState === 'green';
  });
}

function selectedTrain() { return trains[state.selectedTrain]; }

function getNextStation(train) {
  const candidates = stations.filter((station) => station.routeIndex === train.routeIndex && station.u > train.u + 30 / routes[train.routeIndex].length).sort((a, b) => a.u - b.u);
  if (candidates.length) return candidates[0];
  return stations[0];
}

function getRegion(train) {
  const { position } = train.parts[0].root;
  if (tunnelDepth(train.routeIndex, train.u * routes[train.routeIndex].length) > 0) return `${landAt(position.x, position.z, 1.2)?.name || 'Mountain'} Tunnel`;
  const land = landAt(position.x, position.z, 1.02);
  if (land) return land.name;
  const near = stations.find((station) => station.position.distanceTo(position) < 520);
  if (near) return near.name;
  return ['Meadow Isles', 'Crown Heights', 'Tempest Sky Bridge'][train.routeIndex];
}

function applyWeather(weather) {
  state.weather = weather;
  climate.mode = weather;
  dom.weather.value = weather;
  updateClimate(camera.position, 0, true);
}

// How far the viewer is inside a tunnel: 0 in daylight, 1 deep in the bore.
let shelter = 0;
let boreLight;
function updateWeather(delta) {
  updateClimate(camera.position, delta);
  const high = Math.max(0, camera.position.y - 1100) / 700;
  scene.fog.density = Math.max(climate.density, 0.9 / camera.far) / (1 + high * 1.6);
  precipitation.update(state.elapsed, hemisphere.color.clone().multiplyScalar(0.75).addScalar(0.25), shelter > 0.15, renderer.domElement.height, camera.fov, shownCab ? 4.5 : 0);
  if (random() < delta * 0.07 * climate.storm) {
    state.lightning = 1;
    state.cameraShake = 0.5 * (1 - shelter);
  }
}

function timePalette(time) {
  const anchors = [
    { t: 0, top: 0x0b1638, horizon: 0x2f3f72, bottom: 0x232d55, sun: 0x9fc0ff, light: 0x8fb0f0, intensity: 0.5 },
    { t: 0.16, top: 0x24407c, horizon: 0xb77a8c, bottom: 0x7b6488, sun: 0xffa070, light: 0xffa070, intensity: 0.5 },
    { t: 0.21, top: 0x4f86c4, horizon: 0xffc9a0, bottom: 0xe0a898, sun: 0xffc27a, light: 0xffba7c, intensity: 2.3 },
    { t: 0.31, top: 0x2f86d0, horizon: 0xbfe3ee, bottom: 0xcfdde0, sun: 0xfff0cc, light: 0xffe6bd, intensity: 3.5 },
    { t: 0.56, top: 0x2b80cc, horizon: 0xb9dfee, bottom: 0xd3dde0, sun: 0xffeec4, light: 0xffe4b8, intensity: 3.6 },
    { t: 0.67, top: 0x3a74b8, horizon: 0xffd2a0, bottom: 0xe8b89c, sun: 0xffc87a, light: 0xffc080, intensity: 3.3 },
    { t: 0.735, top: 0x46589c, horizon: 0xff9a5e, bottom: 0xc27a78, sun: 0xff8e42, light: 0xff9148, intensity: 2.9 },
    { t: 0.79, top: 0x2a3474, horizon: 0xd56a62, bottom: 0x7d5478, sun: 0xff6a3c, light: 0xff7a50, intensity: 0.55 },
    { t: 0.86, top: 0x101c48, horizon: 0x4a4c84, bottom: 0x353a66, sun: 0xb0b8ff, light: 0x8fa8ea, intensity: 0.42 },
    { t: 1, top: 0x0b1638, horizon: 0x2f3f72, bottom: 0x232d55, sun: 0x9fc0ff, light: 0x8fb0f0, intensity: 0.5 },
  ];
  let left = anchors[0];
  let right = anchors[anchors.length - 1];
  for (let index = 0; index < anchors.length - 1; index += 1) {
    if (time >= anchors[index].t && time <= anchors[index + 1].t) { left = anchors[index]; right = anchors[index + 1]; break; }
  }
  const mix = (time - left.t) / Math.max(0.001, right.t - left.t);
  return {
    top: new THREE.Color(left.top).lerp(new THREE.Color(right.top), mix),
    horizon: new THREE.Color(left.horizon).lerp(new THREE.Color(right.horizon), mix),
    bottom: new THREE.Color(left.bottom).lerp(new THREE.Color(right.bottom), mix),
    sun: new THREE.Color(left.sun).lerp(new THREE.Color(right.sun), mix),
    light: new THREE.Color(left.light).lerp(new THREE.Color(right.light), mix),
    intensity: lerp(left.intensity, right.intensity, mix),
  };
}

const lightDirection = new THREE.Vector3();
const sunShine = new THREE.Color();
let mistFloor = null;
const shadowRight = new THREE.Vector3();
const shadowUp = new THREE.Vector3();
const SHADOW_REACH = 210;
function updateTimeOfDay(delta) {
  if (state.timeMode === 'cycle') state.timeOfDay = wrap01(state.timeOfDay + delta * 0.0012);
  const palette = timePalette(state.timeOfDay);
  const { uniforms } = skyMaterial;
  uniforms.topColor.value.copy(palette.top);
  uniforms.horizonColor.value.copy(palette.horizon);
  uniforms.bottomColor.value.copy(palette.bottom);
  uniforms.sunColor.value.copy(palette.sun);
  uniforms.time.value = state.elapsed;
  const { overcast } = climate;
  uniforms.overcast.value = overcast;
  const angle = state.timeOfDay * Math.PI * 2 - Math.PI * 0.5;
  const sunDirection = new THREE.Vector3(Math.cos(angle), Math.sin(angle) * 0.66, -0.42).normalize(); // a low arc keeps the light raking and the shadows long
  const moonDirection = new THREE.Vector3(-Math.cos(angle) * 0.8, Math.max(0.35, -Math.sin(angle)), 0.5).normalize();
  uniforms.sunDirection.value.copy(sunDirection);
  uniforms.moonDirection.value.copy(moonDirection);
  // One directional light plays sun by day and moon by night, dimming through the hand-over.
  const daylight = sunDirection.y > -0.06;
  lightDirection.copy(daylight ? sunDirection : moonDirection);
  if (daylight) lightDirection.setY(Math.max(0.07, lightDirection.y)).normalize();
  const handover = daylight ? smoothstep(-0.06, 0.05, sunDirection.y) : smoothstep(-0.06, -0.2, sunDirection.y);
  sun.color.copy(palette.light);
  sun.color.r *= 1 + climate.warmth * 0.05;
  sun.color.b *= 1 - climate.warmth * 0.1;
  sun.intensity = palette.intensity * handover * (1 - overcast * 0.72) * (1 - shelter * 0.9);
  state.lightning = Math.max(0, state.lightning - delta * 6);
  const night = smoothstep(0.76, 0.87, state.timeOfDay) + (1 - smoothstep(0.1, 0.2, state.timeOfDay));
  uniforms.night.value = night;
  hemisphere.color.copy(palette.top).lerp(palette.horizon, 0.45);
  hemisphere.groundColor.copy(palette.bottom);
  hemisphere.intensity = (0.36 + night * (0.8 + overcast * 0.9) + overcast * 0.12 + state.lightning * 3.2) * (1 - shelter * 0.86);
  scene.environmentIntensity = (0.52 + night * (0.5 + overcast * 0.6) + overcast * 0.12) * (1 - shelter * 0.86);
  starField.material.opacity = night * (1 - overcast);
  updateGlow(clamp(night + overcast * 0.35, 0, 1));
  const haze = palette.horizon.clone().lerp(palette.bottom, 0.25);
  if (overcast) haze.lerp(new THREE.Color().setScalar((haze.r + haze.g + haze.b) / 3 * 0.8), overcast * 0.8);
  if (climate.tintAmount > 0.01) {
    const glow = Math.max(haze.r, haze.g, haze.b);
    const local = climate.tint.clone().multiplyScalar(glow);
    haze.lerp(local, climate.tintAmount);
    uniforms.horizonColor.value.lerp(local, climate.tintAmount * 0.7);
  }
  scene.fog.color.copy(haze);
  const beside = selectedTrain().parts[0].root.position;
  const early = Math.exp(-(((state.timeOfDay - 0.24) / 0.07) ** 2));
  const late = Math.exp(-(((state.timeOfDay - 0.74) / 0.07) ** 2));
  sunShine.copy(palette.light).multiplyScalar(palette.intensity * handover * (1 - overcast * 0.85) * (1 - shelter));
  const thick = state.cameraMode === 6 ? 0 : clamp(climate.mist * (0.72 + early * 0.55 - late * 0.1 + night * 0.12), 0, 1.15) * (1 - shelter);
  mistFloor = mistFloor === null ? beside.y : lerp(mistFloor, beside.y, 1 - Math.exp(-delta * 0.8));
  updateMist(mistFloor - 7, thick, 15 + climate.mist * 12, daylight ? sunDirection : moonDirection, sunShine.clone().multiplyScalar(0.3), haze, state.elapsed);
  updateCloudLight({ direction: daylight ? sunDirection : moonDirection, light: palette.light.clone().multiplyScalar(palette.intensity * handover * (1 - overcast * 0.72) * 0.42), sky: palette.top.clone().lerp(palette.horizon, 0.5).multiplyScalar(0.95 - overcast * 0.35), ground: palette.bottom.clone().multiplyScalar(0.6), haze, hazeDensity: scene.fog.density * 0.9, flash: state.lightning });
  environment.update(scene, state.timeOfDay + Math.round(overcast * 6) * 0.5, state.quality === 'low' ? 0.02 : 0.008);
  shared.time.value = state.elapsed;
  shared.sunTint.value.copy(sun.color).multiplyScalar(sun.intensity / Math.PI);
}

// Keep the whole shadow map around whatever the camera is looking at, snapped to whole texels.
function updateShadowFrame() {
  shared.sunView.value.copy(lightDirection).transformDirection(camera.matrixWorldInverse);
  const focus = currentCameraLookAt.clone();
  const texel = (SHADOW_REACH * 2) / qualityProfiles[state.quality].shadowSize;
  shadowRight.crossVectors(new THREE.Vector3(0, 1, 0), lightDirection).normalize();
  shadowUp.crossVectors(lightDirection, shadowRight);
  const x = focus.dot(shadowRight);
  const y = focus.dot(shadowUp);
  focus.addScaledVector(shadowRight, Math.round(x / texel) * texel - x).addScaledVector(shadowUp, Math.round(y / texel) * texel - y);
  sun.target.position.copy(focus);
  sun.position.copy(focus).addScaledVector(lightDirection, 700);
}

function setTimeMode(mode) {
  state.timeMode = mode;
  const values = { dawn: 0.19, day: 0.42, sunset: 0.73, night: 0.91 };
  if (values[mode] !== undefined) state.timeOfDay = values[mode];
}

function createAudioSystem() {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return null;
  const context = new AudioContextClass();
  const master = context.createGain();
  master.gain.value = 0.23;
  master.connect(context.destination);

  const engineOscillator = context.createOscillator();
  const engineGain = context.createGain();
  const engineFilter = context.createBiquadFilter();
  engineOscillator.type = 'sawtooth';
  engineOscillator.frequency.value = 32;
  engineGain.gain.value = 0.025;
  engineFilter.type = 'lowpass';
  engineFilter.frequency.value = 145;
  engineOscillator.connect(engineFilter).connect(engineGain).connect(master);
  engineOscillator.start();

  const noiseBuffer = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
  const noiseData = noiseBuffer.getChannelData(0);
  for (let index = 0; index < noiseData.length; index += 1) noiseData[index] = Math.random() * 2 - 1;
  const windSource = context.createBufferSource();
  const windFilter = context.createBiquadFilter();
  const windGain = context.createGain();
  windSource.buffer = noiseBuffer;
  windSource.loop = true;
  windFilter.type = 'bandpass';
  windFilter.frequency.value = 580;
  windFilter.Q.value = 0.45;
  windGain.gain.value = 0.008;
  windSource.connect(windFilter).connect(windGain).connect(master);
  windSource.start();

  const hornBus = context.createGain();
  const hornCompressor = context.createDynamicsCompressor();
  hornCompressor.threshold.value = -16;
  hornCompressor.knee.value = 12;
  hornCompressor.ratio.value = 5;
  hornCompressor.attack.value = 0.008;
  hornCompressor.release.value = 0.24;
  hornBus.connect(hornCompressor).connect(master);

  const hornReverb = context.createConvolver();
  const impulseLength = Math.floor(context.sampleRate * 1.15);
  const impulse = context.createBuffer(2, impulseLength, context.sampleRate);
  for (let channel = 0; channel < impulse.numberOfChannels; channel += 1) {
    const data = impulse.getChannelData(channel);
    for (let index = 0; index < impulseLength; index += 1) {
      data[index] = (Math.random() * 2 - 1) * Math.pow(1 - index / impulseLength, 2.7);
    }
  }
  hornReverb.buffer = impulse;
  const hornReverbGain = context.createGain();
  hornReverbGain.gain.value = 0.16;
  hornBus.connect(hornReverb).connect(hornReverbGain).connect(master);

  const real = new Float32Array(8);
  const imaginary = new Float32Array([0, 1, 0.52, 0.3, 0.18, 0.11, 0.07, 0.04]);
  const hornWave = context.createPeriodicWave(real, imaginary, { disableNormalization: false });
  return { context, master, engineOscillator, engineGain, engineFilter, windGain, noiseBuffer, hornBus, hornWave };
}

function updateAudio() {
  if (!audioSystem) return;
  const train = selectedTrain();
  const now = audioSystem.context.currentTime;
  const enabled = state.audioEnabled ? 1 : 0;
  audioSystem.master.gain.setTargetAtTime(enabled * 0.23, now, 0.08);
  audioSystem.engineOscillator.frequency.setTargetAtTime(29 + train.speed * 1.15, now, 0.08);
  audioSystem.engineFilter.frequency.setTargetAtTime(110 + train.speed * 8, now, 0.12);
  audioSystem.engineGain.gain.setTargetAtTime(enabled * (0.012 + train.speed * 0.0012), now, 0.1);
  audioSystem.windGain.gain.setTargetAtTime(enabled * (0.004 + train.speed * 0.0005), now, 0.2);
}

function startHorn() {
  if (!state.audioEnabled) return;
  if (!audioSystem) audioSystem = createAudioSystem();
  if (!audioSystem) return;
  if (activeHorn) return;
  if (audioSystem.context.state === 'suspended') audioSystem.context.resume();
  const train = selectedTrain();
  const profile = train.horn;
  const now = audioSystem.context.currentTime;
  const envelope = audioSystem.context.createGain();
  const formant = audioSystem.context.createBiquadFilter();
  const presence = audioSystem.context.createBiquadFilter();
  formant.type = 'lowpass';
  formant.frequency.value = profile.brightness;
  formant.Q.value = profile.family === 'whistle' ? 1.8 : 0.72;
  presence.type = 'peaking';
  presence.frequency.value = profile.family === 'whistle' ? 1300 : 420;
  presence.Q.value = 0.8;
  presence.gain.value = profile.family === 'whistle' ? 4 : 2.5;
  envelope.gain.setValueAtTime(0.0001, now);
  envelope.gain.exponentialRampToValueAtTime(profile.gain, now + profile.attack);
  envelope.connect(formant).connect(presence).connect(audioSystem.hornBus);

  const sources = [];
  profile.frequencies.forEach((frequency, index) => {
    [-1, 1].forEach((detuneDirection, voiceIndex) => {
      const oscillator = audioSystem.context.createOscillator();
      const voiceGain = audioSystem.context.createGain();
      const start = now + index * 0.012 + voiceIndex * 0.004;
      if (profile.family === 'whistle') oscillator.type = voiceIndex ? 'sine' : 'triangle';
      else oscillator.setPeriodicWave(audioSystem.hornWave);
      oscillator.detune.value = detuneDirection * (profile.family === 'whistle' ? 3.5 : 5.5);
      oscillator.frequency.setValueAtTime(frequency * 0.982, start);
      oscillator.frequency.exponentialRampToValueAtTime(frequency, start + profile.attack * 1.4);
      voiceGain.gain.value = (voiceIndex ? 0.34 : 0.66) / Math.sqrt(profile.frequencies.length);
      oscillator.connect(voiceGain).connect(envelope);

      const vibrato = audioSystem.context.createOscillator();
      const vibratoDepth = audioSystem.context.createGain();
      vibrato.frequency.value = profile.vibrato;
      vibratoDepth.gain.value = profile.family === 'whistle' ? 5.5 : 1.4;
      vibrato.connect(vibratoDepth).connect(oscillator.detune);
      oscillator.start(start);
      vibrato.start(start);
      sources.push(oscillator, vibrato);
    });
  });

  const breath = audioSystem.context.createBufferSource();
  const breathFilter = audioSystem.context.createBiquadFilter();
  const breathGain = audioSystem.context.createGain();
  breath.buffer = audioSystem.noiseBuffer;
  breath.loop = true;
  breathFilter.type = 'bandpass';
  breathFilter.frequency.value = profile.family === 'whistle' ? 1700 : 520;
  breathFilter.Q.value = profile.family === 'whistle' ? 0.55 : 0.85;
  breathGain.gain.value = profile.breath;
  breath.connect(breathFilter).connect(breathGain).connect(envelope);
  breath.start(now);
  sources.push(breath);
  activeHorn = { envelope, sources, release: profile.release };
}

function stopHorn() {
  if (!activeHorn || !audioSystem) return;
  const horn = activeHorn;
  activeHorn = null;
  const now = audioSystem.context.currentTime;
  if (typeof horn.envelope.gain.cancelAndHoldAtTime === 'function') horn.envelope.gain.cancelAndHoldAtTime(now);
  else {
    horn.envelope.gain.cancelScheduledValues(now);
    horn.envelope.gain.setValueAtTime(Math.max(0.0001, horn.envelope.gain.value), now);
  }
  horn.envelope.gain.exponentialRampToValueAtTime(0.0001, now + horn.release);
  horn.sources.forEach((source) => {
    try { source.stop(now + horn.release + 0.06); } catch { /* source already stopped */ }
  });
}

const desiredCameraPosition = new THREE.Vector3();
const desiredCameraLookAt = new THREE.Vector3();
const currentCameraLookAt = new THREE.Vector3();

function localPointToWorld(object, x, y, z) { return object.localToWorld(new THREE.Vector3(x, y, z)); }

const CAB_MODE = 1;
const VIEW_FOV = 60;
const stillness = window.matchMedia('(prefers-reduced-motion: reduce)');
let shownCab = null;

/** Fetch the selected engine's interior ahead of time; the outside view stands in until it arrives. */
async function prepareCab(train) {
  if (train.cab || train.cabPending) return;
  train.cabPending = true;
  try { train.cab = new Cab(train, await loadCab(train.type)); } catch (error) {
    console.warn('Cab interior unavailable:', error);
    train.cabRetry = state.elapsed + 10;
  }
  train.cabPending = false;
}

function cabView(train) {
  const wanted = state.cameraMode === CAB_MODE && !state.debugCamera;
  if (wanted && !train.cab && state.elapsed >= (train.cabRetry || 0)) prepareCab(train);
  const cab = wanted ? train.cab || null : null;
  if (shownCab !== cab) {
    shownCab?.show(false);
    if (state.leaning) toggleLean();
    cab?.lookAhead(pose(cab));
    document.body.classList.toggle('can-lean', Boolean(cab?.info.lean));
    if (cab && !state.cabHinted) { state.cabHinted = true; showNotice('Drag to look around · drag the levers to drive', 'IN THE CAB'); }
    if (state.grip) releaseGrip();
    shownCab = cab;
  }
  if (state.cameraMode === FILM_MODE) return null;
  const fov = cab ? state.cabZoom * (camera.aspect < 0.8 ? 1.27 : 1) : VIEW_FOV;
  if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
  if (!cab) return null;
  // From outside, the engine's own bodywork is the thing to see.
  cab.show(!(state.leaning && cab.info.lean), renderer.shadowMap.enabled && sun.castShadow);
  return cab;
}

/** Steam crews see little past the boiler from inside, so let the driver put their head out of the side window. */
function toggleLean() {
  state.leaning = !state.leaning;
  shownCab?.lookAhead(pose(shownCab));
  dom.leanButton.textContent = state.leaning ? 'BACK INSIDE' : 'LEAN OUT';
  dom.leanButton.setAttribute('aria-pressed', state.leaning);
}

const pose = (cab) => (state.leaning && cab.info.lean) || (camera.aspect < 0.8 && cab.info.tall) || cab.info;

function updateCab(train, cab, delta) {
  const next = getNextStation(train);
  const ahead = trackFrameAt(train.routeIndex, train.u).tangent;
  const { length } = routes[train.routeIndex];
  const distance = next.routeIndex === train.routeIndex && next.u > train.u ? (next.u - train.u) * length : (1 - train.u) * length;
  const slope = Math.round((ahead.y / Math.max(0.01, Math.hypot(ahead.x, ahead.z))) * 1000 * train.direction);
  cab.update(delta, {
    elapsed: state.elapsed, hour: state.timeOfDay * 24, night: cabNight(), shelter, altitude: train.parts[0].root.position.y,
    wet: Math.max(climate.rain, climate.snow) > 0.1 && shelter < 0.5, horn: Boolean(activeHorn) || state.grip?.control === 'horn', still: stillness.matches,
    board: [train.destinationOverride || next.name, `${(distance / 1000).toFixed(distance < 1000 ? 2 : 1)} km`, train.speed > 0.5 ? `${Math.max(1, Math.ceil(distance / train.speed / 60))} min` : 'waiting', slope ? `${slope > 0 ? '+' : '−'}${Math.abs(slope)} ‰` : 'level'],
  });
}

function pickControl(event) {
  if (state.leaning) return null;
  const rect = renderer.domElement.getBoundingClientRect();
  const ray = new THREE.Raycaster();
  ray.setFromCamera(new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, 1 - ((event.clientY - rect.top) / rect.height) * 2), camera);
  return shownCab.pick(ray);
}

function takeGrip(event) {
  const control = pickControl(event);
  if (!control) return;
  state.grip = { control };
  if (control === 'horn') startHorn();
  if (control === 'reverser') dom.reverseButton.click();
}

function moveGrip(dy) {
  const train = selectedTrain();
  const { control } = state.grip;
  if (control !== 'throttle' && control !== 'brake') return;
  train.auto = false;
  train[control] = clamp(train[control] - dy / 200, 0, 1);
}

function releaseGrip() {
  if (state.grip?.control === 'horn') stopHorn();
  state.grip = null;
}

function frameAhead(train, metres) {
  const { length } = routes[train.routeIndex];
  return trackFrameAt(train.routeIndex, clamp(train.u + (metres * train.direction) / length, 0, 1));
}

/** Can a camera at `eye` see `look`, standing clear of the ground, the buildings and the railway? */
function filmClear(look, eye) {
  if (terrainHeight(eye.x, eye.z) > eye.y - 0.9) return false;
  if (horizontalTrackDistance(eye.x, eye.y, eye.z, 14, 20) < 4.4) return false;
  if (cameraOccluders.some((item) => eye.y > item.bottom && eye.y < item.top && Math.hypot(eye.x - item.x, eye.z - item.z) < item.radius + 1.5)) return false;
  for (let step = 1; step < 8; step += 1) {
    const point = eye.clone().lerp(look, step / 8);
    if (terrainHeight(point.x, point.z) > point.y - 0.3) return false;
  }
  return occlusionFraction(look, eye) >= 1;
}

/** The lake this train is about to pass, if it is close. */
function lakeNear(train) {
  const { position } = train.parts[0].root;
  const lake = landAt(position.x, position.z)?.lake;
  if (!lake) return null;
  const along = new THREE.Vector3(0, 0, -1).applyQuaternion(train.parts[0].root.quaternion);
  const gap = (lake.x - position.x) * along.x + (lake.z - position.z) * along.z;
  return gap > -40 && gap < 210 && Math.hypot(lake.x - position.x, lake.z - position.z) < 230 ? lake : null;
}

const FILM_MODE = 8;
function filmFrame(train, delta) {
  framing = film.update(train, delta);
  camera.position.copy(framing.eye);
  if (framing.fresh) { currentCameraLookAt.copy(framing.look); camera.up.set(0, 1, 0); } else currentCameraLookAt.lerp(framing.look, 1 - Math.exp(-delta * 9));
  followThroughTunnel(train);
  camera.lookAt(currentCameraLookAt);
  const fov = framing.fov * (camera.aspect < 0.8 ? 1.22 : 1);
  if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
}

function cameraCompositionForMode(train) {
  const locomotive = train.parts[0].root;
  const routePose = getPartPose(train, 0);
  const position = routePose.position;
  const forward = routePose.tangent.clone().multiplyScalar(train.direction).normalize();
  const side = routePose.right.clone().multiplyScalar(train.direction).normalize();
  const speedFactor = train.speed / train.maxSpeed;
  const mode = state.cameraMode;
  const tall = smoothstep(1, 0.6, camera.aspect); // 1 on an upright phone

  if (mode === 0) {
    const rearPart = train.parts[train.parts.length - 1];
    const rearPose = getPartPose(train, rearPart.offset + 7);
    const distance = 32 + speedFactor * 11;
    desiredCameraPosition.copy(rearPose.position).addScaledVector(forward, -distance).addScaledVector(side, 39).add(new THREE.Vector3(0, 22 + speedFactor * 6, 0));
    desiredCameraLookAt.copy(position).addScaledVector(forward, 18).add(new THREE.Vector3(0, 4.5, 0));
  } else if (mode === 1) {
    // Driver's eye just above and ahead of the cab roofline so the boiler/nose frames the bottom of the view.
    const cabZ = train.type === 'steam' || train.type === 'freight' ? 3.6 : -5.2;
    desiredCameraPosition.copy(localPointToWorld(locomotive, -2.3, 7.9, cabZ));
    desiredCameraLookAt.copy(desiredCameraPosition).addScaledVector(forward, 90).addScaledVector(side, 2.3).add(new THREE.Vector3(0, -5, 0));
  } else if (mode === 2) {
    // Passenger leaning out of a window: outside the car body, looking forward along the train and out over the clouds.
    const passengerCar = train.parts[Math.min(1, train.parts.length - 1)].root;
    desiredCameraPosition.copy(localPointToWorld(passengerCar, -3.9, 5.6, 2.5));
    desiredCameraLookAt.copy(desiredCameraPosition).addScaledVector(forward, 60).addScaledVector(side, lerp(20, -5, tall)).add(new THREE.Vector3(0, -5, 0));
  } else if (mode === 3) {
    const wave = Math.sin(state.elapsed * 0.16);
    desiredCameraPosition.copy(position).addScaledVector(side, (42 + wave * 16) * lerp(1, 1.5, tall)).addScaledVector(forward, wave * 22).add(new THREE.Vector3(0, 13, 0));
    desiredCameraLookAt.copy(position).addScaledVector(forward, 4).add(new THREE.Vector3(0, 4, 0));
  } else if (mode === 4) {
    const horizontal = Math.cos(state.orbitPitch) * state.orbitDistance;
    desiredCameraPosition.set(position.x + Math.sin(state.orbitYaw) * horizontal, position.y + 10 + Math.sin(state.orbitPitch) * state.orbitDistance, position.z + Math.cos(state.orbitYaw) * horizontal);
    desiredCameraLookAt.copy(position).add(new THREE.Vector3(0, 4, 0));
  } else if (mode === 5) {
    // Low enough to stay under the cloud deck, looking ahead along the line.
    desiredCameraPosition.copy(position).addScaledVector(forward, -88).addScaledVector(side, 30).add(new THREE.Vector3(0, 118, 0));
    desiredCameraLookAt.copy(position).addScaledVector(forward, 14);
  } else if (mode === 6) {
    const tangent = Math.tan((camera.fov * Math.PI) / 360);
    const height = Math.max(6000 / tangent, 4100 / (tangent * camera.aspect));
    desiredCameraPosition.set(150, height, 640);
    desiredCameraLookAt.set(150, 300, 620);
  } else {
    desiredCameraPosition.copy(aurelion.position).add(new THREE.Vector3(100, 52, 115));
    desiredCameraLookAt.copy(aurelion.position);
  }
  if (state.eventTimer > 0 && state.cinematics && mode === 0) {
    desiredCameraPosition.copy(position).addScaledVector(side, 68).addScaledVector(forward, -18).add(new THREE.Vector3(0, 31, 0));
    desiredCameraLookAt.copy(position).addScaledVector(forward, 20);
  }
}

// For framed shots, prefer flipping to the other side of the track or rising over a building to cutting in close.
const cameraVariant = { index: 0, hold: 0 };
function variantPosition(train, index, out) {
  out.copy(desiredCameraPosition);
  if (index === 0) return out;
  const pose = getPartPose(train, 0);
  const side = pose.right.clone().setY(0).normalize();
  const offset = out.clone().sub(desiredCameraLookAt);
  if (index === 1 || index === 3) offset.addScaledVector(side, -2 * offset.dot(side));
  if (index >= 2) offset.y += 34;
  return out.copy(desiredCameraLookAt).add(offset);
}

function chooseUnblockedVariant(train, delta) {
  cameraVariant.hold = Math.max(0, cameraVariant.hold - delta);
  const candidate = new THREE.Vector3();
  const currentClear = occlusionFraction(desiredCameraLookAt, variantPosition(train, cameraVariant.index, candidate)) >= 1;
  if (!currentClear || (cameraVariant.index !== 0 && cameraVariant.hold === 0)) {
    for (let index = 0; index < 4; index += 1) {
      if (occlusionFraction(desiredCameraLookAt, variantPosition(train, index, candidate)) >= 1) {
        if (index !== cameraVariant.index) { cameraVariant.index = index; cameraVariant.hold = 4; }
        break;
      }
    }
  }
  variantPosition(train, cameraVariant.index, desiredCameraPosition);
}

/** Does a tree or boulder stand between the subject and the lens? */
function treesBetween(target, eye) {
  const land = landAt(eye.x, eye.z, 1.1);
  if (!land) return false;
  const length = eye.distanceTo(target);
  for (let away = 2; away < length - 9; away += 5) {
    const x = eye.x + ((target.x - eye.x) * away) / length;
    const y = eye.y + ((target.y - eye.y) * away) / length;
    const z = eye.z + ((target.z - eye.z) * away) / length;
    if (land.crownAt(x, z) && y < land.heightAt(x, z) + 13) return true;
  }
  return false;
}

function occlusionFraction(target, cameraPosition) {
  if (treesBetween(target, cameraPosition)) return 0;
  const probe = cameraPosition.clone();
  resolveCameraOcclusion(target, probe);
  return probe.distanceToSquared(cameraPosition) < 0.01 ? 1 : 0;
}

// Pull the camera towards its subject when a tower, house or station would sit between them.
function resolveCameraOcclusion(target, cameraPosition) {
  const dx = cameraPosition.x - target.x;
  const dz = cameraPosition.z - target.z;
  const dy = cameraPosition.y - target.y;
  const length = Math.hypot(dx, dy, dz);
  if (length < 1) return;
  let nearest = 1;
  for (const occluder of cameraOccluders) {
    const ox = target.x - occluder.x;
    const oz = target.z - occluder.z;
    const a = dx * dx + dz * dz;
    const b = 2 * (ox * dx + oz * dz);
    const c = ox * ox + oz * oz - occluder.radius * occluder.radius;
    if (a < 1e-6) continue;
    const discriminant = b * b - 4 * a * c;
    if (discriminant < 0) continue;
    const root = Math.sqrt(discriminant);
    const entry = (-b - root) / (2 * a);
    const exit = (-b + root) / (2 * a);
    if (exit < 0 || entry > nearest) continue;
    const t = Math.max(0, entry);
    const y = target.y + dy * t;
    if (y < occluder.bottom || y > occluder.top) continue;
    if (c < 0) continue; // subject itself is inside this footprint (e.g. station shed); ignore
    nearest = Math.min(nearest, t);
  }
  if (nearest < 1) {
    const safe = Math.max(0.12, nearest - 3 / length);
    cameraPosition.set(target.x + dx * safe, target.y + dy * safe + (1 - safe) * 10, target.z + dz * safe);
  }
}

// Outside views tuck in beside the train and ride through the bore with it.
function followThroughTunnel(train) {
  const { cameraMode } = state;
  const route = routes[train.routeIndex];
  const offset = cameraMode === 0 ? train.parts[train.parts.length - 1].offset + 24 : cameraMode === 1 ? 0 : 20;
  const distance = train.u * route.length - offset * train.direction;
  const depth = tunnelDepth(train.routeIndex, distance);
  shelter = cameraMode <= 4 || cameraMode === FILM_MODE ? smoothstep(2, 46, depth) : 0;
  if (cameraMode === 1 || cameraMode === 2 || (cameraMode > 4 && cameraMode !== FILM_MODE)) return;
  const weight = smoothstep(-110, -14, depth);
  if (weight <= 0) return;
  const here = trackFrameAt(train.routeIndex, distance / route.length);
  const ahead = trackFrameAt(train.routeIndex, (distance + 62 * train.direction) / route.length);
  camera.position.lerp(here.position.addScaledVector(here.right, 4.7 * train.direction).addScaledVector(here.up, 8.6), weight);
  currentCameraLookAt.lerp(ahead.position.addScaledVector(ahead.up, 4.5), weight);
}

function updateCamera(delta) {
  if (state.debugCamera) {
    cabView(selectedTrain());
    const { position, target } = typeof state.debugCamera === 'function' ? state.debugCamera() : state.debugCamera;
    camera.position.copy(position);
    camera.lookAt(target);
    return;
  }
  const train = selectedTrain();
  const cab = cabView(train);
  framing = null;
  if (state.cameraMode === FILM_MODE) { filmFrame(train, state.paused ? 0 : delta); return; }
  cameraCompositionForMode(train);
  if (cab) {
    followThroughTunnel(train);
    updateCab(train, cab, delta);
    cab.aim(camera, delta, state.elapsed, stillness.matches, pose(cab));
    currentCameraLookAt.set(0, 0, -60).applyQuaternion(camera.quaternion).add(camera.position);
    // Tunnel lamps shine on the lining ahead, not into the cab.
    if (boreLight) { boreLight.intensity = shelter * 150; boreLight.position.copy(localPointToWorld(train.parts[0].root, 0, 8, -24)); }
    state.cameraShake = 0;
    return;
  }
  const attached = state.cameraMode === 1 || state.cameraMode === 2;
  if (state.cameraMode === 0 || state.cameraMode === 3) chooseUnblockedVariant(train, delta);
  if (!attached) { resolveCameraOcclusion(desiredCameraLookAt, desiredCameraPosition); clearTerrain(desiredCameraLookAt, desiredCameraPosition); }
  const damping = attached ? 1 : 1 - Math.exp(-delta * 3.8);
  // Cut rather than fly when the next view is across the map.
  if (state.cameraMode !== 6 && camera.position.distanceToSquared(desiredCameraPosition) > 700 * 700) { camera.position.copy(desiredCameraPosition); currentCameraLookAt.copy(desiredCameraLookAt); }
  camera.position.lerp(desiredCameraPosition, damping);
  if (!attached) {
    resolveCameraOcclusion(desiredCameraLookAt, camera.position);
    camera.position.y = Math.max(camera.position.y, terrainHeight(camera.position.x, camera.position.z) + 3.5);
  }
  currentCameraLookAt.lerp(desiredCameraLookAt, damping);
  followThroughTunnel(train);
  if (state.cameraShake > 0) {
    camera.position.x += (random() - 0.5) * state.cameraShake;
    camera.position.y += (random() - 0.5) * state.cameraShake;
    state.cameraShake = Math.max(0, state.cameraShake - delta * 1.4);
  }
  if (state.cameraMode === 6) currentCameraLookAt.set(camera.position.x, 300, camera.position.z - 20);
  camera.lookAt(currentCameraLookAt);
  const reach = Math.max(qualityProfiles[state.quality].drawDistance, camera.position.y * 1.5);
  if (Math.abs(camera.far - reach) > 50) { camera.far = reach; camera.updateProjectionMatrix(); }
  if (boreLight) {
    boreLight.intensity = shelter * 150;
    boreLight.position.copy(camera.position).lerp(currentCameraLookAt, 0.22);
    boreLight.position.y += 1.6;
  }
}

const ORBIT_HINT = document.querySelector('.desktop-hint').textContent;
function setCameraMode(mode) {
  cameraVariant.index = 0;
  state.cameraMode = mode;
  document.body.classList.toggle('cab-view', mode === CAB_MODE);
  document.body.classList.toggle('film-view', mode === FILM_MODE);
  film?.reset();
  wakeControls();
  dom.hint.textContent = mode === CAB_MODE ? 'Drag to look around · drag the levers to drive · wheel to zoom · double-click to face forward · C camera · H horn' : ORBIT_HINT;
  dom.cameraLabel.textContent = cameraShortLabels[mode];
  dom.cameraButton.setAttribute('aria-label', `Change camera (current: ${cameraModes[mode].toLowerCase()})`);
  dom.cameraButton.title = cameraModes[mode];
}

// While filming, the controls step aside until the screen is touched.
let quietTimer;
function wakeControls() {
  document.body.classList.remove('quiet');
  clearTimeout(quietTimer);
  if (state.cameraMode === FILM_MODE) quietTimer = setTimeout(() => { if (!state.mapOpen && !state.settingsOpen) document.body.classList.add('quiet'); }, 3500);
}

function cycleCamera() {
  setCameraMode((state.cameraMode + 1) % cameraModes.length);
  if (state.cameraMode === 6) openPanel(dom.mapPanel);
}

function showNotice(title, label = 'NOTICE') {
  dom.eventLabel.textContent = label;
  dom.eventTitle.textContent = title;
  dom.eventBanner.classList.remove('hidden');
  clearTimeout(state.bannerTimeout);
  state.bannerTimeout = setTimeout(() => dom.eventBanner.classList.add('hidden'), 3200);
}

function showScenicEvent(title, key) {
  if (state.lastScenicKey === key || !state.cinematics) return;
  state.lastScenicKey = key;
  dom.eventLabel.textContent = 'SCENIC MOMENT';
  state.eventTimer = 6;
  dom.eventTitle.textContent = title;
  dom.eventBanner.classList.remove('hidden');
  clearTimeout(state.bannerTimeout);
  state.bannerTimeout = setTimeout(() => dom.eventBanner.classList.add('hidden'), 4300);
}

const visited = new Set();
function updateScenicEvents(delta) {
  const train = selectedTrain();
  const lap = Math.floor(train.distanceTravelled / routes[train.routeIndex].length);
  const { position } = train.parts[0].root;
  const distance = train.u * routes[train.routeIndex].length;
  const tunnel = tunnels.find((candidate) => candidate.routeIndex === train.routeIndex && (train.direction > 0 ? candidate.from - distance : distance - candidate.to) > 0 && (train.direction > 0 ? candidate.from - distance : distance - candidate.to) < 60);
  const land = landAt(position.x, position.z, 0.92);
  if (tunnel) showScenicEvent(`${tunnel.land.name} Tunnel`, `tunnel-${tunnel.from}-${lap}`);
  else if (land && !visited.has(`${land.id}-${lap}`)) { visited.add(`${land.id}-${lap}`); showScenicEvent({ beach: 'Down to the Sea · Coral Coast', frost: 'Into the Snow · Frostpeak Range', pine: 'Among the Pines · Pinewood Highlands', desert: 'Red Rock Country · Amber Canyon', storm: 'Storm Country · Thunder Highlands' }[land.biome], `${land.id}-${lap}`); }
  else if (train.routeIndex === 2 && !land && train.u > 0.42 && train.u < 0.5) showScenicEvent('The Great Sky Bridge', `bridge-${lap}`);
  state.eventTimer = Math.max(0, state.eventTimer - delta);
}

function updateCreatures(delta) {
  const train = selectedTrain();
  const { position: at } = train.parts[0].root;
  const trigger = train.routeIndex === 2 && train.u > 0.2 && train.u < 0.9 && !landAt(at.x, at.z, 1.22) ? 1 : 0;
  aurelion.userData.eventStrength = THREE.MathUtils.damp(aurelion.userData.eventStrength, trigger, 1.4, delta);
  if (aurelion.userData.eventStrength > 0.04) {
    const pose = poseOnRoute(train.routeIndex, train.u, 0, 0);
    const forward = pose.tangent.clone().multiplyScalar(train.direction);
    const side = new THREE.Vector3(forward.z, 0, -forward.x).normalize();
    const target = pose.position.clone().addScaledVector(side, 115).addScaledVector(forward, 18).add(new THREE.Vector3(0, -10 + Math.sin(state.elapsed * 0.35) * 16, 0));
    aurelion.position.lerp(target, 1 - Math.exp(-delta * 0.8));
    aurelion.rotation.y = Math.atan2(forward.x, forward.z) - Math.PI / 2;
  } else {
    const angle = state.elapsed * 0.018;
    const target = new THREE.Vector3(Math.cos(angle) * 1150, 570 + Math.sin(angle * 3) * 35, Math.sin(angle) * 1150);
    aurelion.position.lerp(target, 1 - Math.exp(-delta * 0.12));
    aurelion.rotation.y = -angle;
  }
  aurelion.userData.wings.forEach(({ wing, side, pair }) => {
    const beat = state.elapsed * 0.75 - pair * 0.9;
    wing.rotation.x = -side * (0.12 + Math.sin(beat) * 0.3);
    wing.rotation.z = Math.cos(beat) * 0.09;
  });
  aurelion.userData.fluke.rotation.z = Math.sin(state.elapsed * 0.75 - 2.2) * 0.32;
  boats.forEach((boat) => {
    const { phase, sea, x, z } = boat.userData;
    const swell = state.elapsed * 0.7 + phase;
    boat.position.set(x + Math.sin(state.elapsed * 0.03 + phase) * 26, sea + 0.15 + Math.sin(swell) * 0.22, z + Math.cos(state.elapsed * 0.03 + phase) * 26);
    boat.rotation.set(Math.sin(swell * 0.8) * 0.03, -(state.elapsed * 0.03 + phase), Math.sin(swell * 1.1) * 0.05 + 0.08);
  });
  gondolas.forEach(({ cabin, curve, offset }) => {
    const t = Math.abs((((state.elapsed * 0.006 + offset) % 1) * 2) - 1);
    curve.getPointAt(t, cabin.position);
    const heading = curve.getTangentAt(t);
    cabin.rotation.y = Math.atan2(heading.x, heading.z);
  });
  windmillBlades.forEach((blades) => { blades.rotation.z -= delta * 0.5; });
  airships.forEach((airship) => {
    const { base, phase } = airship.userData;
    airship.position.set(base.x + Math.sin(state.elapsed * 0.02 + phase) * 60, base.y + Math.sin(state.elapsed * 0.21 + phase) * 6, base.z + Math.cos(state.elapsed * 0.017 + phase) * 60);
  });
}

const mapView = { width: 900, height: 560 };

function mapCoordinates(vector) {
  if (!mapView.bounds) {
    const box = new THREE.Box3();
    routes.forEach((route) => route.curve.getSpacedPoints(200).forEach((point) => box.expandByPoint(point)));
    lands.forEach((land) => { box.expandByPoint(new THREE.Vector3(land.x - land.radius, 0, land.z - land.radius)); box.expandByPoint(new THREE.Vector3(land.x + land.radius, 0, land.z + land.radius)); });
    mapView.bounds = box;
  }
  const { min, max } = mapView.bounds;
  const scale = Math.min((mapView.width * 0.86) / (max.x - min.x), (mapView.height * 0.84) / (max.z - min.z));
  return { x: mapView.width * 0.5 + (vector.x - (min.x + max.x) / 2) * scale, y: mapView.height * 0.5 + (vector.z - (min.z + max.z) / 2) * scale };
}

function sizeRouteMap() {
  const canvas = dom.routeMap;
  const rect = canvas.getBoundingClientRect();
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  const width = Math.max(300, Math.round(rect.width || 900));
  const height = Math.round(width * 0.6);
  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
  }
  mapView.width = width;
  mapView.height = height;
  mapView.ratio = ratio;
}

function drawRouteMap() {
  const canvas = dom.routeMap;
  const context = canvas.getContext('2d');
  const { width, height } = mapView;
  const textScale = clamp(width / 760, 0.92, 1.25);
  context.setTransform(mapView.ratio || 1, 0, 0, mapView.ratio || 1, 0, 0);
  const gradient = context.createRadialGradient(width * 0.5, height * 0.5, 10, width * 0.5, height * 0.5, width * 0.62);
  gradient.addColorStop(0, '#315f60');
  gradient.addColorStop(1, '#0c3035');
  context.fillStyle = gradient;
  context.fillRect(0, 0, width, height);

  context.globalAlpha = 0.14;
  context.fillStyle = '#e9f5ed';
  for (let index = 0; index < 22; index += 1) {
    const x = ((index * 173) % 900) / 900 * width;
    const y = ((index * 97) % 560) / 560 * height;
    context.beginPath();
    context.ellipse(x, y, (80 + (index % 4) * 30) * width / 900, (18 + (index % 3) * 6) * width / 900, 0, 0, Math.PI * 2);
    context.fill();
  }
  context.globalAlpha = 1;
  context.lineJoin = 'round';
  lands.forEach((land) => {
    const centre = mapCoordinates(land);
    const edge = mapCoordinates({ x: land.x + land.radius, z: land.z });
    const size = edge.x - centre.x;
    const [outer, inner] = { beach: ['#3fb4bd', '#f0dba6'], frost: ['#a9c4d8', '#f4f8fd'], pine: ['#2f6b4f', '#5d9468'], desert: ['#b5653c', '#eaa268'], storm: ['#4a5a66', '#7d8c94'] }[land.biome];
    const fill = context.createRadialGradient(centre.x, centre.y - (land.sea ? size * 0.25 : 0), size * 0.15, centre.x, centre.y, size);
    fill.addColorStop(0, inner);
    fill.addColorStop(land.sea ? 0.45 : 0.7, land.sea ? inner : outer);
    fill.addColorStop(land.sea ? 0.55 : 1, outer);
    fill.addColorStop(1, outer);
    context.beginPath();
    for (let step = 0; step <= 40; step += 1) {
      const angle = (step / 40) * Math.PI * 2;
      const wobble = size * (0.96 + 0.06 * Math.sin(angle * 3 + land.x) + 0.035 * Math.sin(angle * 7 + land.z));
      const [x, y] = [centre.x + Math.cos(angle) * wobble, centre.y + Math.sin(angle) * wobble];
      if (step) context.lineTo(x, y); else context.moveTo(x, y);
    }
    context.fillStyle = fill;
    context.globalAlpha = 0.72;
    context.fill();
    context.globalAlpha = 1;
  });

  routes.forEach((route) => {
    const selected = route.index === selectedTrain().routeIndex;
    context.beginPath();
    for (let index = 0; index <= 240; index += 1) {
      const mapPoint = mapCoordinates(route.curve.getPointAt(index / 240));
      if (index === 0) context.moveTo(mapPoint.x, mapPoint.y); else context.lineTo(mapPoint.x, mapPoint.y);
    }
    context.lineWidth = selected ? 9 : 7;
    context.strokeStyle = 'rgba(6,28,31,.64)';
    context.stroke();
    context.lineWidth = selected ? 3.6 : 2.2;
    context.strokeStyle = route.color;
    context.globalAlpha = selected || route.index === state.pendingRoute ? 1 : 0.62;
    context.stroke();
    context.globalAlpha = 1;
  });

  const placed = [];
  const overlaps = (box) => placed.some((other) => box.x < other.x + other.w && box.x + box.w > other.x && box.y < other.y + other.h && box.y + box.h > other.y);
  trains.forEach((train) => {
    const point = mapCoordinates(poseOnRoute(train.routeIndex, train.u).position);
    placed.push({ x: point.x - 8, y: point.y - 8, w: 16, h: 16 });
  });
  const ordered = [...stations].sort((a, b) => (b.name === 'Grand Cloud Junction') - (a.name === 'Grand Cloud Junction'));
  ordered.forEach((station) => {
    const point = mapCoordinates(station.position);
    const grand = station.name === 'Grand Cloud Junction';
    context.fillStyle = '#e8755f';
    context.strokeStyle = '#0c3035';
    context.lineWidth = 2;
    context.beginPath();
    context.arc(point.x, point.y, grand ? 7 : 4.5, 0, Math.PI * 2);
    context.fill();
    context.stroke();
    placed.push({ x: point.x - 6, y: point.y - 6, w: 12, h: 12 });
  });
  ordered.forEach((station) => {
    const point = mapCoordinates(station.position);
    const grand = station.name === 'Grand Cloud Junction';
    const fontSize = Math.round((grand ? 13 : 11) * textScale);
    context.font = `${grand ? 700 : 600} ${fontSize}px Inter, Arial, sans-serif`;
    const textWidth = context.measureText(station.name).width;
    const gap = grand ? 12 : 9;
    const candidates = [
      [point.x - textWidth / 2, point.y - gap - fontSize], [point.x - textWidth / 2, point.y + gap],
      [point.x + gap, point.y - fontSize / 2], [point.x - gap - textWidth, point.y - fontSize / 2],
      [point.x + gap, point.y - gap - fontSize], [point.x - gap - textWidth, point.y + gap],
    ];
    let box = null;
    for (const [x, y] of candidates) {
      const candidate = { x: x - 3, y: y - 2, w: textWidth + 6, h: fontSize + 4 };
      if (!overlaps(candidate)) { box = candidate; break; }
    }
    box ||= { x: candidates[0][0] - 3, y: candidates[0][1] - 2, w: textWidth + 6, h: fontSize + 4 };
    placed.push(box);
    context.fillStyle = 'rgba(6,28,31,.62)';
    context.beginPath();
    context.roundRect(box.x, box.y, box.w, box.h, 4);
    context.fill();
    context.fillStyle = 'rgba(245,237,210,.94)';
    context.textAlign = 'left';
    context.textBaseline = 'top';
    context.fillText(station.name, box.x + 3, box.y + 2.5);
  });

  trains.forEach((train) => {
    const point = mapCoordinates(poseOnRoute(train.routeIndex, train.u).position);
    const selected = train.index === state.selectedTrain;
    context.fillStyle = selected ? '#ffda75' : '#d9ece9';
    context.shadowColor = context.fillStyle;
    context.shadowBlur = selected ? 12 : 4;
    context.beginPath();
    context.arc(point.x, point.y, selected ? 7 : 4.5, 0, Math.PI * 2);
    context.fill();
    context.shadowBlur = 0;
    if (selected) {
      context.strokeStyle = '#0c3035';
      context.lineWidth = 2;
      context.stroke();
    }
  });
}

function createDestinationButtons() {
  dom.destinationList.replaceChildren();
  stations.filter((station) => station.name !== 'Grand Cloud Junction').forEach((station) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = `${station.name} · ${routeNames[station.routeIndex]}`;
    button.addEventListener('click', () => {
      state.pendingRoute = station.routeIndex;
      selectedTrain().pendingRouteIndex = station.routeIndex;
      selectedTrain().destinationOverride = station.name;
      updateSwitchDisplay();
      closePanel(dom.mapPanel);
      showNotice(station.name, 'ROUTE SET');
    });
    dom.destinationList.appendChild(button);
  });
}

function openPanel(panel) {
  panel.classList.remove('hidden');
  if (panel === dom.mapPanel) { state.mapOpen = true; sizeRouteMap(); drawRouteMap(); }
  panel.querySelector('.close-button')?.focus({ preventScroll: true });
  if (panel === dom.settingsPanel) state.settingsOpen = true;
}

function closePanel(panel) {
  panel.classList.add('hidden');
  if (panel === dom.mapPanel) state.mapOpen = false;
  if (panel === dom.settingsPanel) state.settingsOpen = false;
}

function updateSwitchDisplay() {
  dom.switchLabel.textContent = routeNames[state.pendingRoute].replace(' LINE', '');
  dom.switchButton.title = `Next route at junction: ${routeNames[state.pendingRoute]}`;
  worldGroups.details.traverse((object) => {
    if (object.userData.routeIndex !== undefined && object.geometry?.type === 'BoxGeometry' && object.scale.y > 0) {
      object.material = object.userData.routeIndex === state.pendingRoute ? materials.brass : materials.rail;
    }
  });
}

function selectTrainByIndex(index) {
  stopHorn();
  state.selectedTrain = (index + trains.length) % trains.length;
  const train = selectedTrain();
  state.pendingRoute = train.pendingRouteIndex ?? train.routeIndex;
  dom.trainName.textContent = train.name;
  dom.trainCounter.textContent = `${state.selectedTrain + 1} / ${trains.length}`;
  dom.power.value = Math.round(train.throttle * 100);
  dom.brake.value = Math.round(train.brake * 100);
  dom.autoButton.classList.toggle('active', train.auto);
  dom.reverseButton.querySelector('small').textContent = train.direction > 0 ? 'FORWARD' : 'REVERSE';
  updateSwitchDisplay();
  currentCameraLookAt.copy(train.parts[0].root.position);
}

function updateHUD() {
  const train = selectedTrain();
  const next = getNextStation(train);
  const route = routes[train.routeIndex];
  const sameRouteAhead = next.routeIndex === train.routeIndex && next.u > train.u;
  const distance = sameRouteAhead ? (next.u - train.u) * route.length : (1 - train.u) * route.length;
  const kmh = train.speed * 3.6;
  const altitude = train.parts[0].root.position.y;
  dom.trainName.textContent = train.name;
  dom.speed.textContent = Math.round(kmh);
  dom.altitude.textContent = `${Math.round(altitude)} m`;
  dom.region.textContent = getRegion(train);
  dom.operationMode.textContent = train.auto ? 'AUTO DRIVE' : train.atStation ? 'STATION STOP' : 'MANUAL DRIVE';
  dom.operationMode.style.color = train.auto ? '#b9f0cf' : '#f0d69a';
  dom.nextStation.textContent = train.destinationOverride || next.name;
  dom.stationDistance.textContent = `${(distance / 1000).toFixed(distance < 1000 ? 2 : 1)} km`;
  dom.stationEta.textContent = train.speed > 0.5 ? `${Math.max(1, Math.ceil(distance / train.speed / 60))} min` : 'WAIT';
  dom.routeProgress.style.width = `${clamp(train.u * 100, 0, 100)}%`;
  dom.powerValue.textContent = `${Math.round(train.throttle * 100)}%`;
  dom.brakeValue.textContent = `${Math.round(train.brake * 100)}%`;
  // Follow the train, but never pull a slider out from under a finger.
  [[dom.power, train.throttle], [dom.brake, train.brake]].forEach(([slider, value]) => {
    if (state.sliding !== slider) slider.value = value * 100;
    slider.style.setProperty('--level', `${slider.value}%`);
  });
  dom.autoButton.classList.toggle('active', train.auto);
}

function applyQuality(quality) {
  state.quality = quality;
  const profile = qualityProfiles[quality];
  pipeline.configure(quality, Math.min(window.devicePixelRatio || 1, profile.pixelRatio));
  renderer.shadowMap.enabled = profile.shadows;
  sun.castShadow = profile.shadows;
  camera.far = profile.drawDistance;
  camera.updateProjectionMatrix();
  applyWeather(state.weather);
}

function bindInterface() {
  dom.start.addEventListener('click', async () => {
    if (state.started) return;
    state.started = true;
    try {
      if (state.audioEnabled) {
        audioSystem = createAudioSystem();
        if (audioSystem?.context.state === 'suspended') await audioSystem.context.resume();
      }
    } catch (error) { console.warn('Audio initialization skipped:', error); }
    prepareCab(selectedTrain());
    dom.loading.classList.add('is-leaving');
    dom.hud.classList.remove('hidden');
    setTimeout(() => dom.loading.classList.add('hidden'), 900);
    clock.getDelta();
  }, { once: true });

  dom.previousTrain.addEventListener('click', () => selectTrainByIndex(state.selectedTrain - 1));
  dom.nextTrain.addEventListener('click', () => selectTrainByIndex(state.selectedTrain + 1));
  dom.cameraButton.addEventListener('click', cycleCamera);
  dom.mapButton.addEventListener('click', () => openPanel(dom.mapPanel));
  dom.settingsButton.addEventListener('click', () => openPanel(dom.settingsPanel));
  document.querySelectorAll('[data-close]').forEach((button) => button.addEventListener('click', () => closePanel($(button.dataset.close))));
  [dom.mapPanel, dom.settingsPanel].forEach((panel) => panel.addEventListener('pointerdown', (event) => { if (event.target === panel) closePanel(panel); }));

  const setManual = () => {
    const train = selectedTrain();
    train.auto = false;
    train.throttle = Number(dom.power.value) / 100;
    train.brake = Number(dom.brake.value) / 100;
  };
  dom.power.addEventListener('input', setManual);
  dom.brake.addEventListener('input', setManual);
  [dom.power, dom.brake].forEach((slider) => {
    slider.addEventListener('pointerdown', () => { state.sliding = slider; });
    ['pointerup', 'pointercancel', 'lostpointercapture', 'blur'].forEach((name) => slider.addEventListener(name, () => { if (state.sliding === slider) state.sliding = null; }));
  });
  dom.leanButton.addEventListener('click', toggleLean);
  dom.autoButton.addEventListener('click', () => { const train = selectedTrain(); train.auto = !train.auto; dom.autoButton.classList.toggle('active', train.auto); });
  dom.reverseButton.addEventListener('click', () => {
    const train = selectedTrain();
    if (train.speed > 1.2) { showNotice('Stop the train before reversing'); return; }
    turnTrain(train);
    dom.reverseButton.querySelector('small').textContent = train.direction > 0 ? 'FORWARD' : 'REVERSE';
  });
  dom.switchButton.addEventListener('click', () => {
    state.pendingRoute = (state.pendingRoute + 1) % routes.length;
    selectedTrain().pendingRouteIndex = state.pendingRoute;
    selectedTrain().destinationOverride = '';
    updateSwitchDisplay();
  });
  dom.hornButton.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    try { dom.hornButton.setPointerCapture(event.pointerId); } catch { /* synthetic pointer events have no active capture */ }
    startHorn();
  });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((eventName) => dom.hornButton.addEventListener(eventName, stopHorn));
  window.addEventListener('pointerup', stopHorn);

  dom.quality.value = state.quality;
  dom.quality.addEventListener('change', () => { state.qualityChosen = true; applyQuality(dom.quality.value); });
  dom.weather.addEventListener('change', () => applyWeather(dom.weather.value));
  dom.time.addEventListener('change', () => setTimeMode(dom.time.value));
  dom.cinematic.addEventListener('change', () => { state.cinematics = dom.cinematic.checked; });
  dom.audio.addEventListener('change', () => { state.audioEnabled = dom.audio.checked; if (!state.audioEnabled) stopHorn(); });

  window.addEventListener('pointerdown', wakeControls, true);
  window.addEventListener('keydown', wakeControls, true);
  renderer.domElement.addEventListener('pointerdown', (event) => {
    if (state.cameraMode === FILM_MODE) return;
    state.dragging = true;
    state.pointerX = event.clientX;
    state.pointerY = event.clientY;
    if (shownCab) takeGrip(event);
    else if (state.cameraMode !== 4) {
      // Start orbiting from wherever the camera currently is, so grabbing the view never jumps.
      const offset = camera.position.clone().sub(getPartPose(selectedTrain(), 0).position);
      state.orbitYaw = Math.atan2(offset.x, offset.z);
      state.orbitDistance = clamp(Math.hypot(offset.x, offset.z) / Math.max(0.3, Math.cos(state.orbitPitch)), 20, 160);
      setCameraMode(4);
    }
    renderer.domElement.setPointerCapture(event.pointerId);
  });
  renderer.domElement.addEventListener('pointermove', (event) => {
    if (shownCab) {
      if (!state.dragging) { renderer.domElement.style.cursor = pickControl(event) ? 'pointer' : 'grab'; return; }
      const [dx, dy] = [event.clientX - state.pointerX, event.clientY - state.pointerY];
      const scale = (camera.fov * Math.PI) / 180 / window.innerHeight * 1.25;
      if (state.grip) moveGrip(dy); else shownCab.turn(dx * scale, dy * scale);
      state.pointerX = event.clientX;
      state.pointerY = event.clientY;
      return;
    }
    renderer.domElement.style.cursor = '';
    if (!state.dragging) return;
    state.orbitYaw -= (event.clientX - state.pointerX) * 0.006;
    state.orbitPitch = clamp(state.orbitPitch + (event.clientY - state.pointerY) * 0.004, -0.2, 1.18);
    state.pointerX = event.clientX;
    state.pointerY = event.clientY;
  });
  const releasePointer = () => { state.dragging = false; releaseGrip(); };
  renderer.domElement.addEventListener('pointerup', releasePointer);
  renderer.domElement.addEventListener('pointercancel', releasePointer);
  renderer.domElement.addEventListener('wheel', (event) => {
    if (shownCab) state.cabZoom = clamp(state.cabZoom + event.deltaY * 0.03, 24, 82);
    else state.orbitDistance = clamp(state.orbitDistance + event.deltaY * 0.035, 20, 160);
  }, { passive: true });
  renderer.domElement.addEventListener('dblclick', () => { if (shownCab) shownCab.lookAhead(pose(shownCab)); state.cabZoom = CAB_FOV; });

  window.addEventListener('keydown', (event) => {
    const train = selectedTrain();
    if (event.code === 'Escape') { closePanel(dom.mapPanel); closePanel(dom.settingsPanel); return; }
    if (event.target instanceof HTMLSelectElement || state.mapOpen || state.settingsOpen) return;
    if (event.code === 'KeyC') cycleCamera();
    else if (event.code === 'KeyL' && shownCab?.info.lean) toggleLean();
    else if (event.code === 'KeyH' && !event.repeat) startHorn();
    else if (event.code === 'KeyW' || event.code === 'ArrowUp') { train.auto = false; train.throttle = clamp(train.throttle + 0.08, 0, 1); }
    else if (event.code === 'KeyS' || event.code === 'ArrowDown') { train.auto = false; train.throttle = clamp(train.throttle - 0.08, 0, 1); }
    else if (event.code === 'Space') { event.preventDefault(); train.auto = false; train.brake = 1; }
    else if (shownCab && (event.code === 'ArrowLeft' || event.code === 'ArrowRight')) shownCab.turn(event.code === 'ArrowLeft' ? 0.16 : -0.16, 0);
    else if (event.code === 'KeyM') openPanel(dom.mapPanel);
  });
  window.addEventListener('keyup', (event) => {
    if (event.code === 'Space') selectedTrain().brake = 0;
    if (event.code === 'KeyH') stopHorn();
  });
  window.addEventListener('blur', stopHorn);
  window.addEventListener('resize', resizeRenderer);
  document.addEventListener('visibilitychange', () => { state.paused = document.hidden; if (document.hidden) stopHorn(); clock.getDelta(); });
  renderer.domElement.addEventListener('webglcontextlost', (event) => { event.preventDefault(); showFatal(new Error('The graphics context was lost. Reload the application to continue.')); });
}

function resizeRenderer() {
  if (!renderer || !camera) return;
  if (state.mapOpen) { sizeRouteMap(); drawRouteMap(); }
  camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
  camera.updateProjectionMatrix();
  pipeline.resize();
}

function initializeRenderer() {
  scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0xcbe4e1, 0.00014);
  camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.2, qualityProfiles[state.quality].drawDistance);
  renderer = new THREE.WebGLRenderer({ antialias: state.quality === 'low', powerPreference: 'high-performance', alpha: false, stencil: false });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = qualityProfiles[state.quality].shadows;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  dom.world.appendChild(renderer.domElement);
  pipeline = new RenderPipeline(renderer, scene, camera);
  pipeline.configure(state.quality, Math.min(window.devicePixelRatio || 1, qualityProfiles[state.quality].pixelRatio));
  waterMirror = new WaterMirror(renderer, scene);
  waterMirror.configure(state.quality);

  hemisphere = new THREE.HemisphereLight(0xfff4d1, 0x8a7a6c, 1.12);
  sun = new THREE.DirectionalLight(0xffe0aa, 1.45);
  sun.position.set(-900, 1200, -500);
  sun.castShadow = qualityProfiles[state.quality].shadows;
  sun.shadow.mapSize.setScalar(qualityProfiles[state.quality].shadowSize);
  sun.shadow.camera.left = -SHADOW_REACH;
  sun.shadow.camera.right = SHADOW_REACH;
  sun.shadow.camera.top = SHADOW_REACH;
  sun.shadow.camera.bottom = -SHADOW_REACH;
  sun.shadow.camera.near = 20;
  sun.shadow.camera.far = 1500;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.12;
  scene.add(hemisphere, sun, sun.target);
  Object.values(worldGroups).forEach((group) => scene.add(group));
  clock = new THREE.Clock();
}

async function yieldFrame() { await new Promise((resolve) => requestAnimationFrame(resolve)); }

async function initialize() {
  if (!canUseWebGL()) throw new Error('WebGL is unavailable. Enable hardware acceleration or use a modern Chrome/Edge browser.');
  setProgress(7, 'Starting the celestial railway engine…');
  initializeRenderer();
  await Promise.all([loadAssets(renderer, state.quality, (fraction) => setProgress(7 + fraction * 10, 'Unpacking the workshop models…')), loadLands()]);
  createMaterials();
  routes = createRouteDefinitions();
  buildTrackIndex();
  lands.forEach((land) => land.conform(routes[land.route], world.stations.filter((station) => !station.island && station.size !== 'grand')));
  await yieldFrame();
  setProgress(22, 'Laying three mountain railway lines…');
  createTrackNetwork();
  await yieldFrame();
  setProgress(40, 'Forming the cloud ocean and distant skies…');
  createSkyAndAtmosphere();
  createClouds();
  environment = new SkyEnvironment(renderer, skyMaterial);
  await yieldFrame();
  setProgress(57, 'Raising islands, villages and stations…');
  createWorldRegions();
  await yieldFrame();
  setProgress(73, 'Assembling six celestial trains…');
  createTrains();
  await yieldFrame();
  setProgress(85, 'Awakening the Aurelion…');
  createAurelion();
  skyLife = createSkyLife({
    scene, quality: state.quality, lands, stations, islands: islandRecords, platforms: platformRecords, occluders: cameraOccluders,
    trackDistance: horizontalTrackDistance, getNight: () => starField.material.opacity,
  });
  wake = new Wake(state.quality, scene, trains);
  film = new FilmCamera({
    covered: (train) => tunnelDepth(train.routeIndex, train.u * routes[train.routeIndex].length - 20 * train.direction) > -34,
    buried: (eye) => terrainHeight(eye.x, eye.z) > eye.y - 0.4, lakeNear, frameAhead, terrainHeight, clear: filmClear });
  precipitation = new Precipitation({ low: 700, medium: 1800, high: 4200 }[state.quality], scene);
  applyWeather('auto');
  await yieldFrame();
  setProgress(94, 'Connecting controls, signals and route map…');
  createDestinationButtons();
  bindInterface();
  selectTrainByIndex(0);
  updateSignals();
  updateTimeOfDay(0);
  updateCamera(1);
  skyDome.position.copy(camera.position);
  skyDome.scale.setScalar(camera.far * 0.9);
  camera.updateMatrixWorld();
  updateShadowFrame();
  cloudField.update(1, 0, camera);
  pipeline.render();
  setProgress(100, 'Your train is ready at Grand Cloud Junction.');
  dom.start.disabled = false;
  renderer.setAnimationLoop(animate);
  if (import.meta.env.DEV) {
    const problems = auditRailwayClearance();
    window.__CJ_RAIL_AUDIT__ = problems;
    window.__CJ_DEBUG__ = { film, waterMirror, wake, updateTrainPhysics, turnTrain, animate, scene, camera, renderer, pipeline, routes, batch, lands, tunnels, terrainHeight, climate, trains, stations, state, skyLife, setCameraMode, getCab: () => shownCab, THREE, platforms: platformRecords };
    window.__CJ_LIFE__ = skyLife.counts;
    if (problems.length) console.warn(`Railway clearance: ${problems.length} problems`, problems.slice(0, 20));
  }
}

function trainNearPoint(point, radius) {
  return trains.some((train) => train.speed > 2 && train.parts[0].root.position.distanceToSquared(point) < radius * radius);
}

// Aperture, shutter and sun shafts for this frame.
const lastEngine = new THREE.Vector3();
function frameLens(delta) {
  const train = selectedTrain();
  const { parts } = train;
  const travel = parts[0].root.position.clone().sub(lastEngine);
  lastEngine.copy(parts[0].root.position);
  const outside = !shownCab && state.cameraMode < 6;
  const focus = framing ? framing.look : parts[0].root.position;
  pipeline.frame(
    { direction: lightDirection, light: sunShine, strength: 0.11 * (0.5 + climate.mist) * (1 - climate.overcast * 0.8) },
    { focus: outside || framing ? clamp(camera.position.distanceTo(focus) - 5, 5, 160) : 400, aperture: framing ? 0.12 : outside ? 0.05 : 0.006, shutter: delta > 0 && travel.length() < 8 ? 0.5 : 0, parts, travel },
  );
}

function animate() {
  const frameDelta = clock.getDelta();
  const rawDelta = Math.min(0.05, frameDelta);
  const delta = state.paused ? 0 : rawDelta;
  state.elapsed += delta;
  if (state.started && delta > 0) {
    trains.forEach((train) => updateTrainPhysics(train, delta));
    if (Math.floor(state.elapsed * 4) !== Math.floor((state.elapsed - delta) * 4)) updateSignals();
    updateScenicEvents(delta);
  }
  if (aurelion) updateCreatures(delta);
  if (skyLife) skyLife.update(delta, state.elapsed, camera.position, trainNearPoint);
  updateTimeOfDay(delta);
  updateWeather(delta);
  updateCamera(delta || 0.016);
  skyDome.position.copy(camera.position);
  skyDome.scale.setScalar(camera.far * 0.9);
  camera.updateMatrixWorld();
  updateShadowFrame();
  cloudField.update(delta, state.elapsed, camera);
  steam.update(delta, camera, shownCab ? 9 : 0);
  wake.update(delta, {
    trains, elapsed: state.elapsed, camera, light: precipitation.uniforms.uColor.value, pixelHeight: renderer.domElement.height, night: Math.min(1, starField.material.opacity + climate.overcast * 0.4),
    sheltered: shelter > 0.3, indoors: Boolean(shownCab), snowAt: (point) => landAt(point.x, point.z)?.biome === 'frost' && terrainHeight(point.x, point.z) > point.y - 6,
  });
  updateAudio();
  updateHUD();
  if (state.mapOpen && state.frames % 8 === 0) drawRouteMap();
  waterMirror.update(camera, skyDome, [cloudField.mesh, precipitation.rain, precipitation.snow, precipitation.leaves, wake.points]);
  frameLens(delta);
  pipeline.render();
  state.frames += 1;
  state.fpsFrames += 1;
  state.fpsTime += frameDelta;
  if (state.fpsTime >= 0.75) {
    const fps = state.fpsFrames / state.fpsTime;
    dom.fps.textContent = Math.max(1, Math.round(fps));
    if (state.started && pipeline.adapt(fps) && !state.qualityChosen && state.quality !== 'low') {
      applyQuality(state.quality === 'high' && fps >= 10 ? 'medium' : 'low');
      dom.quality.value = state.quality;
      pipeline.slow = 0;
    }
    state.fpsFrames = 0;
    state.fpsTime = 0;
  }
}

window.addEventListener('error', (event) => {
  if (!state.started && event.error) showFatal(event.error);
});
window.addEventListener('unhandledrejection', (event) => showFatal(event.reason));

initialize().catch(showFatal);
