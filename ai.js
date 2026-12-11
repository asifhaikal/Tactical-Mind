"use strict";

// Computer opponent. Greedy: scores every legal action and plays the best,
// or passes if nothing is worth it. Uses legalTargets() so it follows the same rules.

const chooseComputerAction = (({ COMMANDS, legalTargets, pieceAt, distance: boardDistance }) => {

  // Returns { pawn, command, cell } or null to pass.
  function choose(game) {
    if (game.winner) return null;
    const distance = (a, b) => boardDistance(a, b, game.board);

    const crystals = game.pieces.filter(piece => piece.kind === "crystal");
    const home = crystals.find(crystal => crystal.team === game.player);     // our crystal
    const enemy = crystals.find(crystal => crystal.team !== game.player && crystal.team !== "Neutral"); // their crystal
    const pawns = game.pieces.filter(piece => piece.kind === "pawn" && piece.team === game.player);
    // number of energy crystals next to a tile
    const yieldAt = (cell, team) => crystals.filter(crystal =>
      (crystal.team === team || crystal.team === "Neutral") && distance(cell, crystal) === 1).length;

    // Score for one action. Weights tuned by hand.
    function score(pawn, command, cell) {
      const target = pieceAt(game, cell.x, cell.z);
      const remainingEnergy = game.energy[game.player] - game.prices[command];
      const nearEnemy = distance(cell, enemy);
      let value;
      switch (command) {
        case "attack":
          if (target === enemy) return Infinity;              // winning move
          if (target.team === game.player) return -Infinity;  // own pawn
          value = target.level <= pawn.level ? 14 + 7 * target.level : 5 * pawn.level;
          value += 2 * Math.min(target.level, pawn.level) * yieldAt(target, target.team);
          if (distance(target, home) === 1) value += 120;     // defend our crystal
          break;
        case "disable":
          value = 1 + 1.5 * target.level * yieldAt(target, target.team);
          if (distance(target, home) === 1) value += 90;
          break;
        case "spawn":
          value = (7 * yieldAt(cell, pawn.team) || 1.5) - .4 * pawns.length;
          if (nearEnemy < distance(pawn, enemy)) value += 2;
          if (nearEnemy === 1 && remainingEnergy >= game.prices.attack) value += 40;
          break;
        case "upgrade":
          value = 2 + 5 * yieldAt(cell, pawn.team);
          if (target.level === 4) value += 10;       // level 5 unlocks Move
          if (nearEnemy <= 2) value += 3;
          break;
        case "move":
          value = nearEnemy < distance(pawn, enemy) ? 6 : -2;
          if (nearEnemy === 1 && remainingEnergy >= game.prices.attack) value += 30;
          value += 2 * (yieldAt(cell, pawn.team) - yieldAt(pawn, pawn.team));
          break;
      }
      // subtract cost, lost income and a small reserve penalty
      const lostIncome = pawn.level < 5 ? pawn.level * yieldAt(pawn, pawn.team) : 0;
      const reserve = remainingEnergy < 2 && value < 40 ? 1.5 : 0;
      return value - game.prices[command] - lostIncome - reserve;
    }

    // Try every pawn, command and target; keep the best.
    let best = null;
    let bestScore = .5;
    for (const pawn of pawns) {
      for (const command of COMMANDS) {
        for (const cell of legalTargets(game, command, pawn)) {
          const candidateScore = score(pawn, command, cell);
          if (candidateScore > bestScore) {
            best = { pawn, command, cell };
            bestScore = candidateScore;
          }
        }
      }
    }
    return best;
  }

  return choose;
})(typeof module === "undefined" ? { COMMANDS, legalTargets, pieceAt, distance } : require("./game"));

// for the tests
if (typeof module !== "undefined") module.exports = { chooseComputerAction };
