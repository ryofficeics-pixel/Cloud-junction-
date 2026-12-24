# Asset tools

Rebuild everything in `public/assets`. The game itself needs none of this at run time.

```bash
python3.13 -m venv .venv && .venv/bin/pip install bpy numpy pillow opencv-python-headless
WORK=$(mktemp -d)

# Terrain: noise plus droplet erosion for each land in src/world.json (ids optional)
.venv/bin/python tools/terrain/erode.py public/assets/terrain [ids]

# Tiling textures and cloud sprites
.venv/bin/python tools/blender/textures.py public/assets/tex
.venv/bin/python tools/blender/sprites.py "$WORK" leaves
.venv/bin/python tools/blender/sprites.py "$WORK" cloud 0 1 2 3 4 5 6 7
.venv/bin/python tools/blender/sprites.py "$WORK" pack

# Models and Cycles bakes: groups are trains city station bridges sky props nature biomes, or all;
# add names to limit, "preview" to render
.venv/bin/python tools/blender/build.py "$WORK" all [names] [preview]

# Pack models into world.glb, bakes into the shared atlas
(cd tools/pack && npm install && node pack.mjs "$WORK" ../../public/assets)
.venv/bin/python tools/pack/atlas.py "$WORK" public/assets/tex
```

## Cab interiors

Separate from the world pack and fetched by the game on demand. Kinds: steam freight streamline mail tram.

```bash
.venv/bin/python tools/blender/dials.py public/assets/cab
.venv/bin/python tools/blender/build_cabs.py "$WORK/cab" public/assets/cab <kind> [bake size] [samples]
(cd tools/pack && node cab.mjs "$WORK/cab" ../../public/assets/cab <kinds>)
```

- Moving parts are modelled about their pivots; `<kind>.json` places them and names what drives each one.
- Units are metres, y up, vehicles face -z, rail top at y = 0.
- `src/materials.json` defines every material for both Cycles and the game.
- `WORK` must hold all groups before packing; the pack replaces the whole library.
