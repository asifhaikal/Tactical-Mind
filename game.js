"use strict";

// Game rules only (no drawing), so the tests can run it in Node.
// x = column, z = row.

// Classic board size.
const BOARD_WIDTH = 7;
const BOARD_DEPTH = 5;

// Commands, in number key order (1-5).
const COMMANDS = ["upgrade", "spawn", "attack", "disable", "move"];

// Maps, one string per row:
//   .  empty tile      (space)  hole
//   R / B  Starting Crystal     N  neutral crystal
//   r / b  level 1 pawn
// "square" = 8 neighbors, "hex" = 6 neighbors (odd rows shifted right).
// `side` = the player's color against the computer.
const MAPS = [
  { id: "classic", name: "Classic", shape: "square", side: "Red", rows: [
    ".......",
    ".r.N.b.",
    "Rr...bB",
    ".r.N.b.",
    ".......",
  ] },
  { id: "lvl1", name: "LVL 1", shape: "square", side: "Red", rows: [
    "  ...  ",
    "r.....b",
    "RrNNNbB",
    "r.....b",
    "  ...  ",
  ] },
  { id: "lvl2", name: "LVL 2", shape: "hex", side: "Red", rows: [
    " ..... ",
    "r....b ",
    "RrN.NbB",
    "r....b ",
    " ..... ",
  ] },
  { id: "lvl3", name: "LVL 3", shape: "square", side: "Red", rows: [
    ".......",
    "r..N..b",
    "RrN.NbB",
    "r..N..b",
    ".......",
  ] },
  { id: "lvl4", name: "LVL 4", shape: "hex", side: "Red", rows: [
    "  .... ",
    " ...N. ",
    " r....b",
    "Rr.N.bB",
    " r....b",
    " .N... ",
    "  .... ",
  ] },
  // LVL 5 and 6: boards of 3 and 4, played as Blue
  { id: "lvl5", name: "LVL 5", shape: "square", side: "Blue", rows: [
    ".......",
    "r..N..b",
    "RrN.NbB",
    "r..N..b",
    ".......",
  ] },
  { id: "lvl6", name: "LVL 6", shape: "hex", side: "Blue", rows: [
    "  .... ",
    " ...N. ",
    " r....b",
    "Rr.N.bB",
    " r....b",
    " .N... ",
    "  .... ",
  ] },
];

// Spacing between hex rows.
const HEX_ROW = Math.sqrt(3) / 2;

// Turns a map's rows into a board and starting pieces.
function parseMap(map) {
  const cells = new Set(); // "x,z" keys
  const found = { R: [], B: [], N: [], r: [], b: [] };
  map.rows.forEach((row, z) => [...row].forEach((char, x) => {
    if (char === " ") return; // hole
    cells.add(`${x},${z}`);
    found[char]?.push({ x, z });
  }));
  const board = {
    shape: map.shape,
    width: Math.max(...map.rows.map(row => row.length)),
    depth: map.rows.length,
    cells,
    center: [0, 0],
  };
  // Center the board on the origin.
  const centers = [...cells].map(key => cellCenter(board, ...key.split(",").map(Number)));
  const xs = centers.map(c => c[0]), zs = centers.map(c => c[1]);
  board.center = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2];
  board.halfWidth = (Math.max(...xs) - Math.min(...xs)) / 2 + .5;
  board.halfDepth = (Math.max(...zs) - Math.min(...zs)) / 2 + .5;
  const pieces = [
    ...found.R.map(cell => ({ ...cell, kind: "crystal", team: "Red" })),
    ...found.B.map(cell => ({ ...cell, kind: "crystal", team: "Blue" })),
    ...found.N.map(cell => ({ ...cell, kind: "crystal", team: "Neutral" })),
    ...found.r.map(cell => ({ ...cell, kind: "pawn", team: "Red", level: 1 })),
    ...found.b.map(cell => ({ ...cell, kind: "pawn", team: "Blue", level: 1 })),
  ];
  return { board, pieces };
}

// World position [x, z] of a tile's center.
function cellCenter(board, x, z) {
  const [cx, cz] = board.center;
  return board.shape === "hex"
    ? [x + (z % 2 ? .5 : 0) - cx, z * HEX_ROW - cz]
    : [x - cx, z - cz];
}

// Is there a tile at (x, z)?
function hasCell(board, x, z) {
  return board.cells.has(`${x},${z}`);
}

// New match (defaults to Classic).
function createGame(mapId = "classic") {
  const map = MAPS.find(entry => entry.id === mapId) || MAPS[0];
  const { board, pieces } = parseMap(map);
  return {
    map: { id: map.id, name: map.name, side: map.side },
    board,
    player: "Red",       // Red goes first
    selectedPawn: null,
    turn: 1,
    energy: { Red: 3, Blue: 6 },
    // shared prices, all start at 1
    prices: Object.fromEntries(COMMANDS.map(command => [command, 1])),
    usedCommands: new Set(), // used this turn
    winner: null,
    pieces,
  };
}

// Ends the turn: collect income, unused commands get cheaper, reset pawns, switch player.
function passTurn(game) {
  if (game.winner) return;
  game.energy[game.player] += income(game, game.player);
  for (const command of COMMANDS) {
    if (!game.usedCommands.has(command)) game.prices[command] = Math.max(1, game.prices[command] - 1);
  }
  game.usedCommands.clear();
  for (const pawn of game.pieces) {
    if (pawn.kind !== "pawn" || pawn.team !== game.player) continue;
    pawn.spent = false;
    pawn.moved = false;
    pawn.disabled = false;
  }
  game.selectedPawn = null;
  game.player = game.player === "Red" ? "Blue" : "Red";
  game.turn += 1;
}

// Piece at (x, z), or null.
function pieceAt(game, x, z) {
  return game.pieces.find(piece => piece.x === x && piece.z === z) || null;
}

// Selects the current player's pawn at (x, z), or clears the selection.
function selectPawn(game, x, z) {
  const piece = pieceAt(game, x, z);
  game.selectedPawn = piece && piece.kind === "pawn" && piece.team === game.player ? piece : null;
  return game.selectedPawn;
}

// Steps between two tiles (square or hex).
function distance(a, b, board) {
  if (board?.shape !== "hex") return Math.max(Math.abs(a.x - b.x), Math.abs(a.z - b.z));
  const q = cell => cell.x - (cell.z - (cell.z & 1)) / 2; // to axial q
  const dq = q(a) - q(b);
  const dr = a.z - b.z;
  return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
}

// The tile and its neighbors.
function nearbyCells(board, cell) {
  const cells = [];
  for (let z = cell.z - 1; z <= cell.z + 1; z++) {
    for (let x = cell.x - 1; x <= cell.x + 1; x++) {
      if (hasCell(board, x, z) && distance(cell, { x, z }, board) <= 1) cells.push({ x, z });
    }
  }
  return cells;
}

// Can this pawn act right now?
function canAct(game, pawn) {
  return !game.winner && pawn?.kind === "pawn" && pawn.team === game.player &&
    game.pieces.includes(pawn) && !pawn.disabled && (pawn.level === 5 || !pawn.spent);
}

// Income: each idle pawn earns its level per crystal next to it.
function income(game, team) {
  const crystals = game.pieces.filter(piece =>
    piece.kind === "crystal" && (piece.team === team || piece.team === "Neutral"));
  return game.pieces.reduce((sum, pawn) => {
    if (pawn.kind !== "pawn" || pawn.team !== team || pawn.spent || pawn.disabled) return sum;
    return sum + pawn.level * crystals.filter(crystal => distance(pawn, crystal, game.board) === 1).length;
  }, 0);
}

// Tiles where `pawn` can use `command`.
function legalTargets(game, command, pawn = game.selectedPawn) {
  if (!canAct(game, pawn) || !COMMANDS.includes(command) ||
      game.energy[game.player] < game.prices[command]) return [];

  const targets = [];
  for (const { x, z } of nearbyCells(game.board, pawn)) {
    const target = pieceAt(game, x, z);
    const friendly = target?.team === pawn.team;
    const isPawn = target?.kind === "pawn";
    let legal;
    switch (command) {
      case "upgrade": legal = isPawn && friendly && target.level < 5; break;
      case "spawn": legal = !target; break;
      case "attack": legal = target !== pawn && (isPawn || (target && !friendly && target.team !== "Neutral")); break;
      case "disable": legal = isPawn && !friendly && !target.disabled; break;
      case "move": legal = pawn.level === 5 && !pawn.moved && !target; break;
    }
    if (legal) targets.push({ x, z });
  }
  return targets;
}

// Runs a command on (x, z). Returns false if it isn't legal.
function applyCommand(game, command, x, z) {
  if (!legalTargets(game, command).some(cell => cell.x === x && cell.z === z)) return false;

  const pawn = game.selectedPawn;
  const target = pieceAt(game, x, z);
  // pay, and the shared price goes up
  game.energy[game.player] -= game.prices[command];
  game.prices[command] += 1;
  game.usedCommands.add(command);
  if (pawn.level < 5) pawn.spent = true;

  switch (command) {
    case "upgrade": target.level += 1; break;
    case "spawn": game.pieces.push({ x, z, kind: "pawn", team: pawn.team, level: 1 }); break;
    case "attack":
      if (target.kind === "crystal") game.winner = pawn.team; // crystal hit = win
      else target.level -= pawn.level;
      if (game.winner || target.level < 1) game.pieces.splice(game.pieces.indexOf(target), 1);
      if (game.winner) game.selectedPawn = null;
      break;
    case "disable": target.disabled = true; break;
    case "move":
      pawn.x = x;
      pawn.z = z;
      pawn.moved = true;
      break;
  }
  return true;
}

// Older helpers, kept for the tests.
function canMovePawn(game, x, z) {
  return legalTargets(game, "move").some(cell => cell.x === x && cell.z === z);
}

function movePawn(game, x, z) {
  return applyCommand(game, "move", x, z);
}

// Rule functions used by main.js.
const finalRules = { legalTargets, applyCommand, income };

// Exports for the tests (Node).
if (typeof module !== "undefined") {
  module.exports = { COMMANDS, MAPS, createGame, cellCenter, hasCell, nearbyCells, passTurn, pieceAt, selectPawn, canMovePawn,
    movePawn, distance, legalTargets, applyCommand, income };
}
