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

The game opens on a 3D view of the 7 × 5 board. Each team has three level-1 pawns and one starting crystal, and there are two neutral energy crystals.

- **3D geometry with model-view transformations:** each tile, pawn and crystal mesh is built once in its own local coordinates. Every object is then drawn with its own model matrix (`translate`, `rotateY`, `scale`) multiplied by the camera's view matrix.
- **Camera:** `lookAt` builds the view matrix and `perspective` builds the projection matrix (see `matrix.js`). The camera orbits the board in spherical coordinates (azimuth, elevation, radius); the eye position is recomputed every frame in `renderer.js`. **Top view** (button or **O**) switches to a top-down `ortho` projection sized to fit the board at any aspect ratio; scrolling still zooms, and dragging or the arrow keys return to the orbit camera.
- **Camera controls:** **drag** on the board to orbit (elevation is kept between 15° and 85°) and **scroll** to zoom. Touch drag works too. A drag does not count as a click, so orbiting never selects or moves a pawn.
- **Pawn selection and picking:** click one of your pawns to select it. The selected pawn is tinted brighter. Clicking another friendly pawn changes the selection; clicking outside the board clears it. Selection uses a separate color-ID render pass with depth testing (lighting is skipped in that pass so the IDs stay exact).
- **Movement:** click an empty tile next to the selected pawn to move one tile horizontally, vertically or diagonally. A successful move clears selection and passes the turn. Occupied, distant and off-board tiles are blocked. Invalid moves do not use a turn. This checkpoint allows level-1 pawns to move so selection and movement can be demonstrated; final level-5 movement restrictions will be integrated with upgrades later.
- **Turn controls:** **Pass turn** alternates between Red and Blue and clears selection. **Reset** restores Red's first turn and the starting layout.
- **Lighting and shading:** fragment-level Phong shading (Blinn half-vector) in `renderer.js`. Every mesh stores a face normal per vertex; the vertex shader moves position and normal to eye space (the normal with the normal matrix, the inverse transpose of the model-view, needed because pawn layers are scaled unevenly) and the fragment shader lights each pixel. There are three lights: a white directional key light, and a red and a blue point light inside the two Starting Crystals with `1 / (1 + k·d²)` distance falloff. All lights are fixed in the world, so shading stays put while the camera orbits. Tiles, pawns and crystals have different shininess, and crystals glow slightly. A Starting Crystal's light goes out if the crystal is removed.
- **Hierarchical modeling:** Board → Tile → Pawn → Level layers. Crystals are also children of tiles. Each layer is a frustum mesh, and all layers inherit the pawn's position and animation. The visible and picking passes traverse the same scene.
- **Animation:** a `requestAnimationFrame` loop drives crystal spin, hover and movement hops. Spawn growth, level-up pop and attack shake are ready for the final command rules.
- **Command controls:** select a pawn, then use the action menu or keys **1–5**. Green tiles show legal targets. **Space** passes, **Esc** cancels selection, **R** resets, **O** toggles the top view, and the **arrow keys** orbit.

## Files

- `matrix.js`: 4 × 4 matrix utilities (`mult`, `translate`, `scale`, `rotateY`, `lookAt`, `perspective`, `ortho`), plus `normalMatrix` and `transformDirection` for lighting.
- `game.js`: starting layout, selection state, movement validation and turn changes.
- `renderer.js`: builds the tile, frustum and crystal meshes (positions and normals), traverses the scene with the Phong shader, and runs the offscreen color-ID picking pass with the same camera, hierarchy and geometry. Holds the orbit / top-view `CAMERA`, the `LIGHT` setup and per-mesh `MATERIALS`.
- `main.js`: connects controls, the HUD, command feedback and the animation loop.
- `scene.js`: builds the board hierarchy and computes animated local transforms.

## Final rules integration

Load a `finalRules` object before `main.js` to enable the energy and income HUD, live prices, and all five commands. The current checkpoint continues to support direct selection and movement.

- `legalTargets(game, command)` returns affordable legal cells as an array of `{ x, z }`. For Level Up, return the selected pawn's own cell.
- `applyCommand(game, command, x, z)` applies a command and returns a boolean. Use the command keys `upgrade`, `spawn`, `attack`, `disable`, and `move`. Preserve the object identity of surviving pieces so the UI can animate changes to them.
- `income(game, team)` returns projected income for the HUD. `game.energy` maps team names to balances, `game.prices` maps command keys to shared prices, and `game.winner` holds a team name after victory.
- Keep the existing `createGame`, `selectPawn`, `pieceAt` and `passTurn` entry points. The game rules own turn changes and selection validity after each command.

## What still needs to be done

- Add the gameplay rules for spawn, upgrade, attack and disable, then connect their legal targets to the command menu.
- Add energy collection, shared command prices and the final pawn action rules. When upgrades work, connect movement to the agreed level requirement.
- Add victory detection when an enemy starting crystal is attacked, plus a winner message and restart flow.
- Check the assignment materials for whether the course's own MV.js and initShaders.js are required. `report/mvjs-initshaders-check.md` lists what our code does today, what would break if the course files were loaded, and the migration steps.
- Test full matches, picking after resize and on different screens, then finish the final demo and AI Use Log.

Extra maps, sound and particles can wait until the required features work reliably.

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
