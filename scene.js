"use strict";

function buildBoardScene(game, time, presentation) {
  const root = {
    transform: translate(-(BOARD_WIDTH - 1) / 2, 0, -(BOARD_DEPTH - 1) / 2),
    children: [],
  };
  const tiles = [];
  for (let z = 0; z < BOARD_DEPTH; z += 1) {
    for (let x = 0; x < BOARD_WIDTH; x += 1) {
      const highlighted = presentation?.targets.some(cell => cell.x === x && cell.z === z);
      const tile = {
        cell: { x, z },
        transform: translate(x, 0, z),
        mesh: "tile",
        color: highlighted ? [.36, .88, .59] : TILE_COLORS[(x + z) % 2],
        children: [],
      };
      tiles.push(tile);
      root.children.push(tile);
    }
  }

  for (const piece of game.pieces) {
    const tile = tiles[piece.z * BOARD_WIDTH + piece.x];
    const base = TEAM_COLORS[piece.team];
    const color = piece === game.selectedPawn
      ? base.map(channel => channel + (1 - channel) * .55)
      : piece.disabled || (piece.spent && piece.level < 5)
        ? base.map(channel => channel * .55)
        : base;
    if (piece.kind === "crystal") {
      const bob = .08 + .06 * Math.sin(time * 2 + piece.x + piece.z);
      tile.children.push({
        transform: mult(translate(0, bob, 0), rotateY(time * 45)),
        mesh: "crystal",
        color,
        children: [],
      });
      continue;
    }

    const effect = presentation?.effects.get(piece);
    const progress = effect ? Math.max(0, Math.min(1, (time - effect.start) / .3)) : 1;
    const remaining = 1 - progress;
    const hover = piece.team === game.player ? .06 + .06 * Math.sin(time * 4 + piece.z) : 0;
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
        color: layer % 2 ? color.map(channel => channel * .77) : color,
        children: [],
      });
    }
  }
  return root;
}
