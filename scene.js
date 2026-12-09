"use strict";

// Victory sequence timing, in seconds after the winning attack.
const VICTORY = { waveSpeed: 5, shardLife: 1.8, shards: 12 };

function buildBoardScene(game, time, presentation) {
  // After a win: how long ago it happened, and where the enemy crystal stood.
  const victory = presentation?.victory;
  const sinceWin = victory ? time - victory.start : 0;
  const winColor = victory ? TEAM_COLORS[victory.team] : null;
  const root = {
    transform: translate(-(BOARD_WIDTH - 1) / 2, 0, -(BOARD_DEPTH - 1) / 2),
    children: [],
  };
  const tiles = [];
  for (let z = 0; z < BOARD_DEPTH; z += 1) {
    for (let x = 0; x < BOARD_WIDTH; x += 1) {
      const highlighted = presentation?.targets.some(cell => cell.x === x && cell.z === z);
      // Neon look: dark glassy tiles with glowing edges. Legal targets pulse green.
      const pulse = .75 + .25 * Math.sin(time * 5);
      const tile = {
        cell: { x, z },
        transform: translate(x, 0, z),
        mesh: "tile",
        color: highlighted ? TARGET_TILE_COLOR : TILE_COLORS[(x + z) % 2],
        glow: highlighted ? TARGET_GLOW.map(channel => channel * pulse) : TILE_GLOW,
        children: [],
      };
      if (victory) {
        // A shockwave in the winner's color rolls out from the destroyed
        // crystal. Tiles it has passed keep glowing in that color, rippling.
        const d = Math.hypot(x - victory.x, z - victory.z);
        const front = sinceWin * VICTORY.waveSpeed;
        const wave = Math.exp(-1.5 * (d - front) ** 2);
        const settled = d < front ? .45 + .2 * Math.sin(time * 3 - d * 1.2) : 0;
        tile.glow = tile.glow.map((channel, i) =>
          channel * (d < front ? .2 : 1) + winColor[i] * (settled + 1.6 * wave));
        tile.color = tile.color.map((channel, i) => channel + winColor[i] * .12 * (d < front ? 1 : wave));
      }
      tiles.push(tile);
      root.children.push(tile);
    }
  }

  for (const piece of game.pieces) {
    const tile = tiles[piece.z * BOARD_WIDTH + piece.x];
    const base = TEAM_COLORS[piece.team];
    const selected = piece === game.selectedPawn;
    const lost = victory && piece.kind === "pawn" && piece.team !== victory.team;
    // On a win the loser's pawns go dark and all of the winner's pawns light up.
    const resting = victory ? lost : piece.disabled || (piece.spent && piece.level < 5);
    const color = selected
      ? base.map(channel => channel + (1 - channel) * .55)
      : resting
        ? base.map(channel => channel * .55)
        : base;
    // Edge glow: the selected pawn pulses white-hot, resting pawns dim down.
    const glow = selected
      ? base.map(channel => (channel + (1 - channel) * .5) * (1.1 + .3 * Math.sin(time * 6)))
      : resting ? base.map(channel => channel * .3) : base;
    if (piece.kind === "crystal") {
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

    const effect = presentation?.effects.get(piece);
    const progress = effect ? Math.max(0, Math.min(1, (time - effect.start) / .3)) : 1;
    const remaining = 1 - progress;
    // The winner's pawns bounce in a ripple; otherwise the side to play hovers.
    const hover = victory
      ? (piece.team === victory.team ? .05 + .3 * Math.abs(Math.sin(time * 4 + piece.x * .8 + piece.z * 1.3)) : 0)
      : piece.team === game.player ? .06 + .06 * Math.sin(time * 4 + piece.z) : 0;
    const hop = effect?.kind === "move" ? Math.sin(Math.PI * progress) * .38 : 0;
    const shake = effect?.kind === "attack" ? Math.sin(progress * 6 * Math.PI) * remaining * .14 : 0;
    const growth = effect?.kind === "spawn" ? .05 + .95 * progress : 1;
    const offsetX = effect?.kind === "move" ? (effect.x - piece.x) * remaining : 0;
    const offsetZ = effect?.kind === "move" ? (effect.z - piece.z) * remaining : 0;
    const pawn = {
      transform: mult(translate(offsetX + shake, hover + hop, offsetZ), scale(growth, growth, growth)),
      children: [],
    };
    tile.children.push(pawn);

    const level = piece.level || 1;
    for (let layer = 0; layer < level; layer += 1) {
      const width = 1 - layer * .075;
      const pop = effect?.kind === "upgrade" && layer === level - 1
        ? 1 + .22 * Math.sin(Math.PI * progress) : 1;
      pawn.children.push({
        transform: mult(translate(0, layer * .23, 0), scale(width * pop, pop, width * pop)),
        mesh: "layer",
        // Darker glassy body; the glowing edges carry the team color.
        color: color.map(channel => channel * (layer % 2 ? .4 : .52)),
        glow,
        children: [],
      });
    }
  }
  // The destroyed crystal shatters: small crystal shards fly out in a ring,
  // tumble, and fall under gravity while their glow fades.
  if (victory && sinceWin < VICTORY.shardLife) {
    const tile = tiles[victory.z * BOARD_WIDTH + victory.x];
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
