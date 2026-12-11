// Rules tests. Run with `node --test`.

"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createGame, passTurn, pieceAt, selectPawn, legalTargets, applyCommand, income } = require("../game");

// Selects a pawn and runs a command, failing if either step fails.
function play(game, x, z, command, targetX, targetZ) {
  assert.ok(selectPawn(game, x, z));
  assert.ok(applyCommand(game, command, targetX, targetZ), command);
}

// Same match as the README demo.
test("complete local match from the starting board with shared prices and a crystal victory", () => {
  const game = createGame();
  assert.deepEqual(game.energy, { Red: 3, Blue: 6 });
  // spawn costs 1, now 2 for both
  play(game, 1, 2, "spawn", 2, 2);
  assert.equal(game.player, "Red");
  assert.equal(game.prices.spawn, 2);
  assert.equal(income(game, "Red"), 4);
  // the new pawn already acted
  assert.equal(applyCommand(game, "spawn", 2, 3), false);
  // 2 energy left + 4 income = 6
  passTurn(game);
  assert.equal(game.energy.Red, 6);
  play(game, 5, 1, "spawn", 4, 0);
  assert.equal(game.energy.Blue, 4);
  assert.equal(game.prices.spawn, 3);
  passTurn(game);

  play(game, 2, 2, "spawn", 3, 2);
  passTurn(game);
  passTurn(game);
  assert.equal(game.prices.spawn, 3);
  play(game, 3, 2, "spawn", 4, 2);
  passTurn(game);
  passTurn(game);
  // Blue pawn removed
  play(game, 4, 2, "attack", 5, 2);
  assert.equal(pieceAt(game, 5, 2), null);
  passTurn(game);
  passTurn(game);
  // spawn next to the Blue crystal and attack it
  play(game, 4, 2, "spawn", 5, 2);
  play(game, 5, 2, "attack", 6, 2);
  assert.equal(game.winner, "Red");
  assert.equal(pieceAt(game, 6, 2), null);
  assert.equal(applyCommand(game, "attack", 6, 2), false);
  // no passing after a win
  const turn = game.turn;
  passTurn(game);
  assert.equal(game.turn, turn);
});

// Level 5 pawns keep acting but move only once.
test("upgrade and move enforce level and per-pawn limits", () => {
  const game = createGame();
  const pawn = selectPawn(game, 1, 2);
  assert.deepEqual(legalTargets(game, "move"), []);
  // set to level 4
  pawn.level = 4;
  play(game, 1, 2, "upgrade", 1, 2);
  assert.equal(pawn.level, 5);
  play(game, 1, 2, "move", 2, 2);
  assert.equal(game.player, "Red");
  assert.equal(pieceAt(game, 2, 2), pawn);
  assert.deepEqual(legalTargets(game, "move"), []);
  play(game, 2, 2, "spawn", 2, 1);
  passTurn(game);
  passTurn(game);
  selectPawn(game, 2, 2);
  assert.ok(legalTargets(game, "move").length);
});

// Disabled pawns can't act or earn next turn.
test("disable denies the opponent an action and income through their turn", () => {
  const game = createGame();
  const red = pieceAt(game, 1, 2);
  // move a Red pawn next to Blue
  red.x = 4;
  const blue = pieceAt(game, 5, 2);
  play(game, 4, 2, "disable", 5, 2);
  passTurn(game);
  assert.equal(income(game, "Blue"), 2);
  selectPawn(game, 5, 2);
  assert.deepEqual(legalTargets(game, "upgrade"), []);
  passTurn(game);
  assert.equal(game.energy.Blue, 8);
  assert.equal(blue.disabled, false);
  assert.equal(game.prices.disable, 1);
});

// Invalid targets cost nothing.
test("illegal attacks leave the board, energy, and price unchanged", () => {
  const game = createGame();
  selectPawn(game, 1, 2);
  // invalid targets
  for (const [x, z] of [[6, 2], [0, 2], [3, 1], [1, 2], [1.5, 2]]) {
    assert.equal(applyCommand(game, "attack", x, z), false);
  }
  assert.equal(game.energy.Red, 3);
  assert.equal(game.prices.attack, 1);
  assert.equal(game.pieces.length, 10);
});

// The computer takes a winning attack and passes when broke.
test("computer picks an affordable crystal attack and passes if it cannot afford any action", () => {
  const { chooseComputerAction } = require("../ai");
  const game = createGame();
  passTurn(game);
  const blue = pieceAt(game, 5, 2);
  blue.x = 1;
  blue.z = 4;
  game.pieces = game.pieces.filter(piece => piece.kind !== "pawn" || piece.team !== "Red" || piece.z !== 3);
  blue.z = 3;
  // Blue pawn next to the Red crystal
  assert.equal(game.selectedPawn, null);
  const action = chooseComputerAction(game);
  assert.deepEqual(action, { pawn: blue, command: "attack", cell: { x: 0, z: 2 } });
  game.energy.Blue = 0;
  assert.equal(chooseComputerAction(game), null);
});

// Every map: both crystals, 3 pawns per side, starting income.
test("every map has both Starting Crystals with their pawns next to them", () => {
  const { MAPS, distance } = require("../game");
  for (const map of MAPS) {
    const game = createGame(map.id);
    assert.equal(game.map.id, map.id);
    for (const team of ["Red", "Blue"]) {
      const crystal = game.pieces.find(piece => piece.kind === "crystal" && piece.team === team);
      assert.ok(crystal, `${map.id} ${team} crystal`);
      const pawns = game.pieces.filter(piece => piece.kind === "pawn" && piece.team === team);
      assert.equal(pawns.length, 3, `${map.id} ${team} pawns`);
      for (const pawn of pawns) assert.equal(distance(pawn, crystal, game.board), 1, `${map.id} ${team} pawn`);
    }
    assert.ok(income(game, "Red") > 0 && income(game, "Blue") > 0, `${map.id} income`);
  }
});

// Hex neighbors.
test("hex maps give each tile six neighbors and skip missing tiles", () => {
  const { nearbyCells } = require("../game");
  const game = createGame("lvl4");
  // (3, 3): itself plus six neighbors
  assert.deepEqual(nearbyCells(game.board, { x: 3, z: 3 }), [
    { x: 3, z: 2 }, { x: 4, z: 2 }, { x: 2, z: 3 }, { x: 3, z: 3 }, { x: 4, z: 3 }, { x: 3, z: 4 }, { x: 4, z: 4 },
  ]);
  // Red crystal corner
  assert.deepEqual(nearbyCells(game.board, { x: 0, z: 3 }),
    [{ x: 1, z: 2 }, { x: 0, z: 3 }, { x: 1, z: 3 }, { x: 1, z: 4 }]);
  // (1, 2): two empty neighbors to spawn on
  selectPawn(game, 1, 2);
  assert.deepEqual(legalTargets(game, "spawn"), [{ x: 1, z: 1 }, { x: 2, z: 2 }]);
});

// Default or unknown map = Classic.
test("unknown map ids fall back to the Classic map", () => {
  assert.equal(createGame("nope").map.id, "classic");
  assert.equal(createGame().pieces.length, 10);
});
