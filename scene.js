"use strict";

// Scene graph, rebuilt every frame:
//   Board -> Tile -> Crystal
//                 -> Pawn -> Layers (one per level)
// Each node's transform is relative to its parent.

// Victory animation settings.
const VICTORY = { waveSpeed: 5, shardLife: 1.8, shards: 12 };

function buildBoardScene(game, time, presentation) {
  const victory = presentation?.victory;
  const sinceWin = victory ? time - victory.start : 0;
  const winColor = victory ? TEAM_COLORS[victory.team] : null;
  const board = game.board;
  const victoryCenter = victory ? cellCenter(board, victory.x, victory.z) : null;
  const root = { transform: translate(0, 0, 0), children: [] };
  const tiles = new Map(); // "x,z" -> tile node
  const tileMesh = board.shape === "hex" ? "hexTile" : "tile";
  for (let z = 0; z < board.depth; z += 1) {
    for (let x = 0; x < board.width; x += 1) {
      if (!hasCell(board, x, z)) continue; // hole
      const [cx, cz] = cellCenter(board, x, z);
      const highlighted = presentation?.targets.some(cell => cell.x === x && cell.z === z);
      const pulse = .75 + .25 * Math.sin(time * 5);
      const tile = {
        cell: { x, z }, // for picking
        transform: translate(cx, 0, cz),
        mesh: tileMesh,
        color: highlighted ? TARGET_TILE_COLOR : TILE_COLORS[(x + z) % 2],
        glow: highlighted ? TARGET_GLOW.map(channel => channel * pulse) : TILE_GLOW,
        children: [],
      };
      if (victory) {
        // shockwave from the destroyed crystal
        const d = Math.hypot(cx - victoryCenter[0], cz - victoryCenter[1]);
        const front = sinceWin * VICTORY.waveSpeed;
        const wave = Math.exp(-1.5 * (d - front) ** 2);
        const settled = d < front ? .45 + .2 * Math.sin(time * 3 - d * 1.2) : 0;
        tile.glow = tile.glow.map((channel, i) =>
          channel * (d < front ? .2 : 1) + winColor[i] * (settled + 1.6 * wave));
        tile.color = tile.color.map((channel, i) => channel + winColor[i] * .12 * (d < front ? 1 : wave));
      }
      tiles.set(`${x},${z}`, tile);
      root.children.push(tile);
    }
  }

  // Pieces.
  for (const piece of game.pieces) {
    const tile = tiles.get(`${piece.x},${piece.z}`);
    const base = TEAM_COLORS[piece.team];
    const selected = piece === game.selectedPawn;
    const lost = victory && piece.kind === "pawn" && piece.team !== victory.team;
    // resting = spent, disabled, or lost
    const resting = victory ? lost : piece.disabled || (piece.spent && piece.level < 5);
    const color = selected
      ? base.map(channel => channel + (1 - channel) * .55)
      : resting
        ? base.map(channel => channel * .55)
        : base;
    const glow = selected
      ? base.map(channel => (channel + (1 - channel) * .5) * (1.1 + .3 * Math.sin(time * 6)))
      : resting ? base.map(channel => channel * .3) : base;
    if (piece.kind === "crystal") {
      // bob and spin
      const bob = .08 + .06 * Math.sin(time * 2 + piece.x + piece.z);
      tile.children.push({
        transform: mult(translate(0, bob, 0), rotateY(time * 45)),
        mesh: "crystal",
        color,
        glow: color,
        children: [],
      });
      continue;
    }

    // command animation (0.3 s)
    const effect = presentation?.effects.get(piece);
    const progress = effect ? Math.max(0, Math.min(1, (time - effect.start) / .3)) : 1;
    const remaining = 1 - progress;
    // current player hovers; after a win, the winner bounces
    const hover = victory
      ? (piece.team === victory.team ? .05 + .3 * Math.abs(Math.sin(time * 4 + piece.x * .8 + piece.z * 1.3)) : 0)
      : piece.team === game.player ? .06 + .06 * Math.sin(time * 4 + piece.z) : 0;
    const hop = effect?.kind === "move" ? Math.sin(Math.PI * progress) * .38 : 0;                          // move
    const shake = effect?.kind === "attack" ? Math.sin(progress * 6 * Math.PI) * remaining * .14 : 0;      // attack
    const growth = effect?.kind === "spawn" ? .05 + .95 * progress : 1;                                     // spawn
    // slide from the old tile on move
    let offsetX = 0, offsetZ = 0;
    if (effect?.kind === "move") {
      const [fromX, fromZ] = cellCenter(board, effect.x, effect.z);
      const [toX, toZ] = cellCenter(board, piece.x, piece.z);
      offsetX = (fromX - toX) * remaining;
      offsetZ = (fromZ - toZ) * remaining;
    }
    // pawn node (no mesh, groups the layers)
    const pawn = {
      transform: mult(translate(offsetX + shake, hover + hop, offsetZ), scale(growth, growth, growth)),
      children: [],
    };
    tile.children.push(pawn);

    // one layer per level
    const level = piece.level || 1;
    for (let layer = 0; layer < level; layer += 1) {
      const width = 1 - layer * .075;
      // top layer pops on upgrade
      const pop = effect?.kind === "upgrade" && layer === level - 1
        ? 1 + .22 * Math.sin(Math.PI * progress) : 1;
      pawn.children.push({
        transform: mult(translate(0, layer * .23, 0), scale(width * pop, pop, width * pop)),
        mesh: "layer",
        color: color.map(channel => channel * (layer % 2 ? .4 : .52)),
        glow,
        children: [],
      });
    }
  }
  // Crystal shards after a win.
  if (victory && sinceWin < VICTORY.shardLife) {
    const tile = tiles.get(`${victory.x},${victory.z}`);
    const loserColor = TEAM_COLORS[victory.loser];
    const fade = 1 - sinceWin / VICTORY.shardLife;
    for (let i = 0; i < VICTORY.shards; i += 1) {
      const angle = i * 2 * Math.PI / VICTORY.shards + .4;
      const speed = 1.4 + (i % 3) * .45;
      const rise = 2.4 + (i % 2) * .9;
      const t = sinceWin;
      const y = .4 + rise * t - 4.5 * t * t;
      if (y < -.5) continue;
      tile.children.push({
        transform: mult(translate(Math.cos(angle) * speed * t, y, Math.sin(angle) * speed * t),
          mult(rotateY(i * 47 + t * 420), mult(rotateX(t * 360 * (i % 2 ? 1 : -1)),
            scale(.38 * (.5 + .5 * fade), .38 * (.5 + .5 * fade), .38 * (.5 + .5 * fade))))),
        mesh: "crystal",
        color: loserColor,
        glow: loserColor.map(channel => channel * 1.6 * fade),
        children: [],
      });
    }
  }
  return root;
}
