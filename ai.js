"use strict";

const chooseComputerAction = (({ COMMANDS, legalTargets, pieceAt, distance }) => {

  function choose(game) {
    if (game.winner) return null;

    const crystals = game.pieces.filter(piece => piece.kind === "crystal");
    const home = crystals.find(crystal => crystal.team === game.player);
    const enemy = crystals.find(crystal => crystal.team !== game.player && crystal.team !== "Neutral");
    const pawns = game.pieces.filter(piece => piece.kind === "pawn" && piece.team === game.player);
    const yieldAt = (cell, team) => crystals.filter(crystal =>
      (crystal.team === team || crystal.team === "Neutral") && distance(cell, crystal) === 1).length;

    function score(pawn, command, cell) {
      const target = pieceAt(game, cell.x, cell.z);
      const remainingEnergy = game.energy[game.player] - game.prices[command];
      const nearEnemy = distance(cell, enemy);
      let value;
      switch (command) {
        case "attack":
          if (target === enemy) return Infinity;
          if (target.team === game.player) return -Infinity;
          value = target.level <= pawn.level ? 14 + 7 * target.level : 5 * pawn.level;
          value += 2 * Math.min(target.level, pawn.level) * yieldAt(target, target.team);
          if (distance(target, home) === 1) value += 120;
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
          if (target.level === 4) value += 10;
          if (nearEnemy <= 2) value += 3;
          break;
        case "move":
          value = nearEnemy < distance(pawn, enemy) ? 6 : -2;
          if (nearEnemy === 1 && remainingEnergy >= game.prices.attack) value += 30;
          value += 2 * (yieldAt(cell, pawn.team) - yieldAt(pawn, pawn.team));
          break;
      }
      const lostIncome = pawn.level < 5 ? pawn.level * yieldAt(pawn, pawn.team) : 0;
      const reserve = remainingEnergy < 2 && value < 40 ? 1.5 : 0;
      return value - game.prices[command] - lostIncome - reserve;
    }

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

if (typeof module !== "undefined") module.exports = { chooseComputerAction };
