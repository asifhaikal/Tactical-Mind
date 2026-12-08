# Tactical Mind 3D final report draft

CMPSC 457 · Bakar Demba, Hamza Habbati, Asif Masri

## Scene hierarchy and controls

The board is a hierarchy of local transforms. Each tile is a child of the board, a tile holds its pawn or crystal, and each pawn holds one square frustum per level. The renderer composes each child transform with its parent's model-view matrix. Translating a pawn during a hop carries the entire stack, while a level-up animation can scale the newest layer independently.

The visible and offscreen picking passes traverse the same hierarchy. Tiles assign a color ID that their children inherit. A click on any layer of a pawn therefore resolves to its tile. The command menu uses the game engine's legal targets to decide which tiles to highlight, and the player's energy, projected income and shared prices come from the game engine. A single animation loop drives the crystal spin, pawn hover, and action animations.

## Demo for this section

1. Select a friendly pawn and show its legal targets.
2. After the final rules are integrated, upgrade the pawn and show the new layer scaling into place.
3. Orbit the board and click an upper layer to demonstrate picking.
4. Move an eligible pawn and show its whole stack following the hop.

## Lighting, camera and picking accuracy

**Phong shading.** Lighting is computed per fragment, not per vertex. The vertex shader moves each position into eye space, and moves each normal there with the normal matrix (the inverse transpose of the model-view). The inverse transpose matters because pawn layers are scaled unevenly to make the stack narrow toward the top, and an uneven scale would bend the normals. The fragment shader adds ambient, Lambert diffuse and a Blinn-Phong specular term (half-vector between the light and view directions) for three lights:

- a white directional key light;
- a red point light inside the Red Starting Crystal;
- a blue point light inside the Blue Starting Crystal.

The point lights fade with `1 / (1 + k·d²)`, so each team's crystal tints its own side of the board. All lights are defined in world space and moved into eye space with the view matrix every frame, so the lighting stays fixed to the board while the camera moves. Materials differ by mesh: tiles are matte, pawn layers satin, and crystals glassy with a small emissive glow. Per-fragment lighting is what makes the point lights work. A tile is one flat quad, and per-vertex lighting would interpolate a point light's falloff across it, losing the round pool of light around each crystal.

**Camera.** The orbit camera uses spherical coordinates (azimuth, elevation clamped to 15–85°, radius) fed to `lookAt`, with a `perspective` projection. The **Top view** button or the O key switches to `ortho` looking straight down. Its box is sized to fit the 7 × 5 board at any aspect ratio, and scrolling still zooms it. With an orthographic camera all view rays are parallel, so the shader then uses a constant view direction for the specular term instead of the direction to the eye.

**Picking through the hierarchy.** The visible pass and the colour-ID picking pass call the same `render` function with the same camera, projection and scene hierarchy. Only the shader output changes: the picking pass writes the tile's ID colour without lighting, with dithering and blending off. Picking therefore matches the screen from any camera angle and in the top view. We checked this with a test page that projects the centre of each tile, pawn and crystal to the screen and picks it. We ran it at eight views (default, low side angle, from behind, steep, zoomed in, zoomed out, top view and zoomed top view) and at 1× and 2× pixel ratio:

- every pawn and crystal was picked correctly in every view;
- the only misses were empty tiles hidden behind a nearer crystal or pawn, or pushed off-screen by the zoom. In both cases the picked object was the one actually under the cursor, so these are correct results;
- a real click through `main.js` after orbiting to azimuth 140°, elevation 25° selected the intended pawn.

### Demo for this section

1. Orbit slowly around the board. Point out that the lighting stays fixed to the board, and that the red and blue glow comes from the two Starting Crystals.
2. Zoom in on a pawn stack to show the specular highlights on its layers.
3. From a low, unusual angle, click a friendly pawn. It is selected and its legal tiles turn green.
4. Press O for the top view, click another pawn to show that picking still works, then drag to return to the orbit camera.

Before submission, add the final rules, record the integrated test results, and update the demo steps to match the build.
