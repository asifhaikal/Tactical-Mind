"use strict";

const BOARD_WIDTH = 7;
const BOARD_DEPTH = 5;

const COMMANDS = ["upgrade", "spawn", "attack", "disable", "move"];

function createGame() {
  return {
    player: "Red",
    selectedPawn: null,
    turn: 1,
    energy: { Red: 3, Blue: 6 },
    prices: Object.fromEntries(COMMANDS.map(command => [command, 1])),
    usedCommands: new Set(),
    winner: null,
    pieces: [
      { x: 0, z: 2, kind: "crystal", team: "Red" },
      { x: 6, z: 2, kind: "crystal", team: "Blue" },
      { x: 3, z: 1, kind: "crystal", team: "Neutral" },
      { x: 3, z: 3, kind: "crystal", team: "Neutral" },
      ...[1, 2, 3].map(z => ({ x: 1, z, kind: "pawn", team: "Red", level: 1 })),
      ...[1, 2, 3].map(z => ({ x: 5, z, kind: "pawn", team: "Blue", level: 1 })),
    ],
  };
}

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

// Only the current player's pawns can be selected.
function pieceAt(game, x, z) {
  return game.pieces.find(piece => piece.x === x && piece.z === z) || null;
}

function selectPawn(game, x, z) {
  const piece = pieceAt(game, x, z);
  game.selectedPawn = piece && piece.kind === "pawn" && piece.team === game.player ? piece : null;
  return game.selectedPawn;
}

function distance(a, b) {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.z - b.z));
}

function canAct(game, pawn) {
  return !game.winner && pawn?.kind === "pawn" && pawn.team === game.player &&
    game.pieces.includes(pawn) && !pawn.disabled && (pawn.level === 5 || !pawn.spent);
}

function income(game, team) {
  const crystals = game.pieces.filter(piece =>
    piece.kind === "crystal" && (piece.team === team || piece.team === "Neutral"));
  return game.pieces.reduce((sum, pawn) => {
    if (pawn.kind !== "pawn" || pawn.team !== team || pawn.spent || pawn.disabled) return sum;
    return sum + pawn.level * crystals.filter(crystal => distance(pawn, crystal) === 1).length;
  }, 0);
}

function legalTargets(game, command, pawn = game.selectedPawn) {
  if (!canAct(game, pawn) || !COMMANDS.includes(command) ||
      game.energy[game.player] < game.prices[command]) return [];

  const targets = [];
  for (let z = Math.max(0, pawn.z - 1); z <= Math.min(BOARD_DEPTH - 1, pawn.z + 1); z++) {
    for (let x = Math.max(0, pawn.x - 1); x <= Math.min(BOARD_WIDTH - 1, pawn.x + 1); x++) {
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
  }
  return targets;
}

function applyCommand(game, command, x, z) {
  if (!legalTargets(game, command).some(cell => cell.x === x && cell.z === z)) return false;

  const pawn = game.selectedPawn;
  const target = pieceAt(game, x, z);
  game.energy[game.player] -= game.prices[command];
  game.prices[command] += 1;
  game.usedCommands.add(command);
  if (pawn.level < 5) pawn.spent = true;

  switch (command) {
    case "upgrade": target.level += 1; break;
    case "spawn": game.pieces.push({ x, z, kind: "pawn", team: pawn.team, level: 1 }); break;
    case "attack":
      if (target.kind === "crystal") game.winner = pawn.team;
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

function canMovePawn(game, x, z) {
  return legalTargets(game, "move").some(cell => cell.x === x && cell.z === z);
}

function movePawn(game, x, z) {
  return applyCommand(game, "move", x, z);
}

const finalRules = { legalTargets, applyCommand, income };

if (typeof module !== "undefined") {
  module.exports = { COMMANDS, createGame, passTurn, pieceAt, selectPawn, canMovePawn,
    movePawn, distance, legalTargets, applyCommand, income };
}
