# Cloud Junction — The Celestial Railway

Visual development follows the project’s committed reference images and the shape-language rules in [ART_DIRECTION.md](./ART_DIRECTION.md). New world or rolling-stock work should preserve that contract.

An original, playable 3D fantasy railway journey built with Three.js and Vite. Trains, buildings, plants and landmarks are modelled in Blender by script, with ambient occlusion and lamplight baked in Cycles; clouds are Cycles volumes lit from six directions. Terrain is eroded offline, and track, weather, audio, map and creatures are generated in code. Everything is served from `public/assets` (no CDN).

## Run locally

```bash
npm install
npm run dev
```

## Production validation

```bash
npm run check
npm run build
npm run test:e2e
```

If Playwright's bundled browser is unavailable (e.g. sandboxed CI with a preinstalled Chromium), point the tests at it:

```bash
PW_CHROMIUM_PATH=/path/to/chromium npm run test:e2e
```

## Controls

- `W` / `S`: adjust power
- `Space`: brake
- `C`: change camera
- `H`: horn
- `M`: route map
- `Esc`: close map / settings
- Drag: orbit camera; in the cab, look around in any direction
- In the cab: drag the regulator/power and brake levers, press the whistle cord, horn or reverser; wheel zooms, double-click faces forward, left/right arrows turn your head
- Mouse wheel: orbit zoom

Touch controls expose the same functions on mobile. Graphics automatically default to Low or Medium on Android-class devices and can be changed in Settings.

## World and assets

- `src/world.json`: routes, stations and landmasses, shared by the game and the tools. Move a line here and its cuttings, tunnels and viaducts follow
- `src/terrain.js`, `src/biomes.js`, `src/climate.js`: landmasses, their scenery and their weather
- `src/assets.js`, `src/sky.js`, `src/render.js`: materials and instancing, sky and clouds, HDR post-processing
- `tools/`: scripts that rebuild `public/assets`; see [tools/README.md](./tools/README.md)

## Railway systems

- Six active multi-car trains with separate locomotive and carriage placement
- Grand Cloud Junction is a through station: one straight main line under the train shed, a second platform road with a parked train, and turnouts in each throat where the three routes diverge and rejoin
- Three long routes whose loops nest in plan, so no two lines cross at grade; track is level across the hub and every station island
- In development (`npm run dev`) a railway clearance audit warns in the console if any line cuts through an island or meets another line; `tests/clearance.js` checks every piece of scenery against the train envelope and every tunnel mouth for holes
- Simplified block occupancy, signal aspects, train protection that brakes any train, manual ones included, before it can touch another, station stops, acceleration, braking, grades, and curve speed limits
- Walk-in detail cabs for all five engine types: working gauges, levers, wipers, firebox and a live route board, with light baked in Cycles
- Eight camera modes, live network map, destination selection, day/night cycle, local climates plus five fixed weather modes, and procedural Web Audio
- Five landmasses with their own terrain, plants, buildings and climate: Coral Coast (beach and sea), Frostpeak Range (snow), Pinewood Highlands (mountain forest), Amber Canyon (desert) and Thunder Highlands (storm)
- Cuttings, viaducts and lamp-lit tunnels are derived from where each line meets the terrain; the cameras follow the train through the bore
- Living world (`src/life.js`): villagers wandering the islands, passengers waiting on platforms who wave at passing trains, grazing sheep, wildlife on each landmass (reindeer, deer, camels, highland cattle, goats, and dolphins leaping in Coral Bay), bird flocks, hang-glider pilots riding thermals, winged sky folk, manta rays, and sky whales (a migrating giant, a mother and calf swimming through the cloud sea, and a pod circling the junction)
- Procedural floating islands, settlements, region stations, layered cloud ocean, instanced vegetation, bridges, waterfalls, and original sky creatures

Vercel configuration is included. Deploying the repository builds `dist/` with `npm run build`.
