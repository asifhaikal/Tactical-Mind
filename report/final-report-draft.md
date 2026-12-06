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

Before submission, add the final rules and lighting implementation, record the integrated test results, and update the demo steps to match the build.
