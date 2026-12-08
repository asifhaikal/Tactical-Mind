"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createGame, passTurn, pieceAt, selectPawn, legalTargets, applyCommand, income } = require("../game");

function play(game, x, z, command, targetX, targetZ) {
  assert.ok(selectPawn(game, x, z));
  assert.ok(applyCommand(game, command, targetX, targetZ), command);
}

test("complete local match from the starting board with shared prices and a crystal victory", () => {
  const game = createGame();
  assert.deepEqual(game.energy, { Red: 3, Blue: 6 });
  play(game, 1, 2, "spawn", 2, 2);
  assert.equal(game.player, "Red");
  assert.equal(game.prices.spawn, 2);
  assert.equal(income(game, "Red"), 4);
  assert.equal(applyCommand(game, "spawn", 2, 3), false);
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
  play(game, 4, 2, "attack", 5, 2);
  assert.equal(pieceAt(game, 5, 2), null);
  passTurn(game);
  passTurn(game);
  play(game, 4, 2, "spawn", 5, 2);
  play(game, 5, 2, "attack", 6, 2);
  assert.equal(game.winner, "Red");
  assert.equal(pieceAt(game, 6, 2), null);
  assert.equal(applyCommand(game, "attack", 6, 2), false);
  const turn = game.turn;
  passTurn(game);
  assert.equal(game.turn, turn);
});

test("upgrade and move enforce level and per-pawn limits", () => {
  const game = createGame();
  const pawn = selectPawn(game, 1, 2);
  assert.deepEqual(legalTargets(game, "move"), []);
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

test("disable denies the opponent an action and income through their turn", () => {
  const game = createGame();
  const red = pieceAt(game, 1, 2);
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

test("illegal attacks leave the board, energy, and price unchanged", () => {
  const game = createGame();
  selectPawn(game, 1, 2);
  for (const [x, z] of [[6, 2], [0, 2], [3, 1], [1, 2], [1.5, 2]]) {
    assert.equal(applyCommand(game, "attack", x, z), false);
  }
  assert.equal(game.energy.Red, 3);
  assert.equal(game.prices.attack, 1);
  assert.equal(game.pieces.length, 10);
});

test("computer picks an affordable crystal attack and passes if it cannot afford any action", () => {
  const { chooseComputerAction } = require("../ai");
  const game = createGame();
  passTurn(game);
  const blue = pieceAt(game, 5, 2);
  blue.x = 1;
  blue.z = 4;
  game.pieces = game.pieces.filter(piece => piece.kind !== "pawn" || piece.team !== "Red" || piece.z !== 3);
  blue.z = 3;
  assert.equal(game.selectedPawn, null);
  const action = chooseComputerAction(game);
  assert.deepEqual(action, { pawn: blue, command: "attack", cell: { x: 0, z: 2 } });
  game.energy.Blue = 0;
  assert.equal(chooseComputerAction(game), null);
});
