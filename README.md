# Tactical Mind 3D

CMPSC 457 · Bakar Demba, Hamza Habbati, Asif Masri

## How to run

Open `index.html` in a WebGL-enabled browser (Chrome, Firefox, Edge or Safari). The project has no dependencies or build step.

If your browser blocks local files, run a small local server from the project folder and open the address it prints:

```bash
python3 -m http.server 8000
# then visit http://localhost:8000
```

## What works now

The game opens on a **map select screen** (styled after the original game's level select). Pick a card to start; **Maps** or **L** reopens it and **Esc** goes back to the match. Every map gives each team three level-1 pawns next to its Starting Crystal, plus neutral Energy Crystals:

| Map | Board | Neutral crystals | You play vs computer |
| --- | --- | --- | --- |
| Classic | 7 × 5 squares (the README demo match) | 2 | Red |
| LVL 1 | 7 × 5 squares, corners cut | 3 | Red |
| LVL 2 | 5-row hexagons | 2 | Red |
| LVL 3 | 7 × 5 squares | 4 | Red |
| LVL 4 | 7-row hexagons | 3 | Red |
| LVL 5 | Same board as LVL 3 | 4 | Blue |
| LVL 6 | Same board as LVL 4 | 3 | Blue |

Maps are written as text in `MAPS` in `game.js` (one string per row), so a new map is a few lines. Square maps count all 8 surrounding tiles as neighbors; hex maps use pointy-top hexagons in offset rows, with 6 neighbors each, for every command, income and the computer. When you play Blue against the computer, it opens as Red. Bigger boards start with the camera zoomed out to fit.

- **3D geometry with model-view transformations:** each tile (square or hexagonal prism), pawn and crystal mesh is built once in its own local coordinates. Every object is then drawn with its own model matrix (`translate`, `rotateY`, `scale`) multiplied by the camera's view matrix.
- **Camera:** `lookAt` builds the view matrix and `perspective` builds the projection matrix (see `matrix.js`). The camera orbits the board in spherical coordinates (azimuth, elevation, radius); the eye position is recomputed every frame in `renderer.js`. **Top view** (button or **O**) switches to a top-down `ortho` projection sized to fit the board at any aspect ratio; scrolling still zooms, and dragging or the arrow keys return to the orbit camera.
- **Camera controls:** **drag** on the board to orbit (elevation is kept between 15° and 85°) and **scroll** to zoom. Touch drag works too. A drag does not count as a click, so orbiting never selects or moves a pawn.
- **Pawn selection and picking:** click one of your pawns to select it. The selected pawn is tinted brighter. Clicking another friendly pawn changes the selection; clicking outside the board clears it. Selection uses a separate color-ID render pass with depth testing (lighting is skipped in that pass so the IDs stay exact).
- **Turn controls:** select a pawn, choose a command, then click a green target. **Pass turn** collects energy and hands control to the other side. **Reset** starts a new match. The mode selector switches between local two-player and Red versus the Blue computer and starts a fresh match.
- **Lighting and shading:** fragment-level Phong shading (Blinn half-vector) in `renderer.js`. Every mesh stores a face normal per vertex; the vertex shader moves position and normal to eye space (the normal with the normal matrix, the inverse transpose of the model-view, needed because pawn layers are scaled unevenly) and the fragment shader lights each pixel. There are three lights: a white directional key light, and a red and a blue point light inside the two Starting Crystals with `1 / (1 + k·d²)` distance falloff. All lights are fixed in the world, so shading stays put while the camera orbits. Tiles, pawns and crystals have different shininess, and crystals glow slightly. A Starting Crystal's light goes out if the crystal is removed.
- **Neon look and bloom:** the board is drawn in a dark, Tron-like neon style like the original Tactical Mind. The fragment shader finds the edges of every tile (square or hexagon) and pawn layer from the vertex's local (model-space) position and makes them glow: cyan for tiles, the team color for pawns, pulsing green for legal targets and pulsing white for the selected pawn. Faces seen edge-on get a rim light in the same color. A glowing grid floor lies under the board and fades with distance. For the bloom, a third render pass draws only the glowing parts into a half-size offscreen texture (with depth testing, so nearer pieces hide the glow behind them), blurs it with a separable 9-tap Gaussian in two widening passes, and adds it on top of the normal image with additive blending. The normal image still goes straight to the canvas, so it keeps antialiasing. The glow colors and strength are set in `TILE_GLOW`, `TARGET_GLOW`, `FLOOR_GLOW` and `GLOW` in `renderer.js`.
- **Victory sequence:** when a Starting Crystal is destroyed, it shatters into tumbling crystal shards that fly out and fall under gravity (each shard is a small copy of the crystal mesh with its own translate · rotateY · rotateX · scale). A shockwave in the winner's color rolls out across the tiles from the crystal, the winner's pawns bounce, the loser's go dark, and the camera slowly circles the board until you drag. A neon **RED WINS!** or **BLUE WINS!** banner (HTML and CSS animation) slams in over the board. **Reset** or **R** clears it.
- **Hierarchical modeling:** Board → Tile → Pawn → Level layers. Crystals are also children of tiles. Each layer is a frustum mesh, and all layers inherit the pawn's position and animation. The visible and picking passes traverse the same scene.
- **Animation:** a `requestAnimationFrame` loop drives crystal spin, hover, movement hops, spawn growth, level-up pop, attack shake and the pulsing glow on legal targets and the selected pawn.
- **Sound effects:** every action has a sound, made in code with the Web Audio API in `sound.js` (no audio files): a blip for selecting, a rising sweep for Spawn, an arpeggio for Level Up, a hit for Attack, a falling zap for Disable, a whoosh for Move, a chime for passing, and a shatter plus a short fanfare for a win. **Sound on/off** (or **M**) mutes it, and the choice is remembered in the browser. Browsers start audio only after the first click or key press.
- **Game screen layout:** a full-screen HUD modeled on the original Tactical Mind. The board canvas fills the whole window and the HUD floats over it; empty space around the panels can still be dragged to orbit. The left column has an energy panel for each side (energy and income per turn, with the side to play outlined), a large turn banner in that side's color, and a radial command wheel: Level Up on top, Attack on the left, Disable on the right, Move at the bottom and Spawn in the centre, each showing its current price. The board fills the middle with the status hint below it. The right column has a rules panel that explains the command you point at or have chosen, an icon legend, and the mode, top view, sound, reset and **Pass turn** controls. The wheel, banner and Pass button take the current side's color. On screens narrower than 1000 px the board goes on top and the panels stack below. When the board area is narrower than 3:2, `cameraProjection` widens the vertical field of view so the whole board still fits.
- **Command controls:** select a pawn, then use the command wheel or keys **1–5**. Green tiles show legal targets. **Space** passes, **Esc** cancels selection, **R** resets, **O** toggles the top view, **M** turns sound on or off, and the **arrow keys** orbit.

## Files

- `matrix.js`: 4 × 4 matrix utilities (`mult`, `translate`, `scale`, `rotateX`, `rotateY`, `lookAt`, `perspective`, `ortho`), plus `normalMatrix` and `transformDirection` for lighting.
- `game.js`: the maps (`MAPS`, `parseMap`, `cellCenter`), square and hex neighbors, legal targets, command effects, energy, prices and turn changes.
- `ai.js`: greedy Blue opponent that uses the same legal commands as a human player.
- `renderer.js`: builds the tile, frustum and crystal meshes (positions and normals), traverses the scene with the Phong shader, runs the offscreen color-ID picking pass with the same camera, hierarchy and geometry, and runs the glow pass, blur and composite for the bloom. Holds the orbit / top-view `CAMERA`, the `LIGHT` setup and per-mesh `MATERIALS`.
- `main.js`: connects controls, builds the command wheel, updates the HUD and rules panel, and runs the animation loop.
- `index.html` / `style.css`: page layout, the shared SVG icons and the neon HUD style. The Comfortaa font loads from Google Fonts when online; offline the page uses the system font.
- `scene.js`: builds the board hierarchy and computes animated local transforms.

## Match rules

| Key | Command | Target and effect |
| --- | --- | --- |
| 1 | Level Up | Raise the selected pawn or an adjacent friendly pawn by one level, up to level 5. |
| 2 | Spawn | Place a level-1 pawn on an adjacent empty tile. It can act immediately. |
| 3 | Attack | An adjacent pawn loses levels equal to the attacker's level and is removed below level 1. Friendly pawns can also be attacked. An attack on the adjacent enemy Starting Crystal ends the match. |
| 4 | Disable | An adjacent enemy pawn misses its next turn and earns no energy on that turn. |
| 5 | Move | Move a level-5 pawn to an adjacent empty tile once per turn. |

Neighbors include diagonals. Red starts with 3 energy and Blue with 6. An action costs the displayed shared price and raises it by 1 for both players. At each pass, every command unused that turn gets 1 cheaper, down to 1 energy.

Each pawn earns its level in energy per adjacent friendly Starting Crystal or neutral Energy Crystal when its side passes. A pawn below level 5 can act once per turn and gives up its income when it acts. Level-5 pawns can keep acting while they can afford commands, subject to the movement limit. A pawn that levels itself from 4 to 5 can act again that turn, but gives up that turn's income for the upgrade.

The greedy computer evaluates affordable legal actions after each play. It prioritizes a winning attack, defense and income, then passes when no action scores high enough.

## Demo a complete local match

Choose the **Classic** map, **Two players** and **Top view**. Coordinates below are zero-based board columns and rows from the upper left. Run `node --test` to replay the same match through the rules engine.

| Turn | Side | Action |
| --- | --- | --- |
| 1 | Red | Spawn from (1, 2) to (2, 2) for 1 energy. Point out that Spawn now costs 2 for both sides. Pass. |
| 2 | Blue | Spawn from (5, 1) to (4, 0) for 2 energy. Pass. |
| 3 | Red | Spawn from (2, 2) to (3, 2). Pass. |
| 4 | Blue | Pass. |
| 5 | Red | Spawn from (3, 2) to (4, 2). Pass. |
| 6 | Blue | Pass. |
| 7 | Red | Attack from (4, 2) to clear the Blue pawn at (5, 2). Pass. |
| 8 | Blue | Pass. |
| 9 | Red | Spawn from (4, 2) to (5, 2), then use the new pawn to attack the Blue Starting Crystal at (6, 2). The HUD shows **Red wins!**. |

## Updated timeline through 12/10

These are planned tasks. Owners are proposed for the team to confirm.

| Dates | Goal | Main responsibility |
| --- | --- | --- |
| 11/19-11/22 | Integrate and review selection, picking and movement. Test invalid targets, turn switching and reset. | Hamza; Asif helps with integration |
| 11/23-11/25 | Add command handling and energy rules. Work on camera controls and hierarchical pawn parts. | Hamza: rules; Asif: controls; Bakar: models |
| 11/26-12/02 | Complete lighting, victory detection and command integration. Check all six requirements and both advanced features. | All members; Bakar leads lighting |
| 12/03-12/06 | Freeze features, fix bugs, test lab hardware, confirm MV.js compatibility and update documentation. | All members |
| 12/07-12/09 | Rehearse the demo, divide speaking parts and prepare a backup local copy. | All members |
| 12/10 | Final presentation and submission. | All members |
