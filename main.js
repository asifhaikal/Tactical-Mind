"use strict";

const canvas = document.querySelector("#board");
const turnLabel = document.querySelector("#turn");
const passButton = document.querySelector("#pass");
const resetButton = document.querySelector("#reset");

function showError(error) {
  const message = document.querySelector("#error");
  message.hidden = false;
  message.textContent = `Could not start Tactical Mind 3D. ${error.message}`;
}

try {
  let game = createGame();
  const draw = createRenderer(canvas);
  const economy = document.querySelector("#economy");
  const hint = document.querySelector("#hint");
  const menu = document.querySelector("#commands");
  const commands = [
    ["upgrade", "Level Up"], ["spawn", "Spawn"], ["attack", "Attack"],
    ["disable", "Disable"], ["move", "Move"],
  ];
  const rules = finalRules;
  const mode = document.querySelector("#mode");
  let computerTimer;
  const computerTurn = () => mode.value === "computer" && game.player === "Blue" && !game.winner;
  const presentation = { targets: [], effects: new Map() };
  const sound = createSound();
  let activeCommand = null;

  const buttons = commands.map(([command, label], index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.addEventListener("click", () => chooseCommand(command));
    menu.append(button);
    return { command, label, button, key: index + 1 };
  });

  function targetsFor(command) {
    return computerTurn() ? [] : rules.legalTargets(game, command);
  }

  function updateInterface(message) {
    presentation.targets = activeCommand ? targetsFor(activeCommand) : [];
    turnLabel.textContent = game.winner
      ? `${game.winner} wins!`
      : `Turn ${game.turn} · ${game.player} to play`;
    passButton.disabled = Boolean(game.winner) || computerTurn();
    economy.textContent = ["Red", "Blue"].map(team =>
      `${team}: ${game.energy[team]} energy (+${rules.income(game, team)})`
    ).join(" · ");
    for (const { command, label, button, key } of buttons) {
      button.textContent = `${key} · ${label} (${game.prices[command]})`;
      button.disabled = targetsFor(command).length === 0;
      button.setAttribute("aria-pressed", String(command === activeCommand));
    }
    hint.textContent = message || (game.winner ? "Reset to start a new match."
      : computerTurn() ? "Blue computer is playing."
      : activeCommand && presentation.targets.length ? "Click a highlighted target."
      : game.selectedPawn?.disabled ? "This pawn is disabled for this turn."
      : game.selectedPawn?.spent && game.selectedPawn.level < 5 ? "This pawn has already acted this turn."
      : game.selectedPawn ? "Choose a command or select another pawn."
      : "Click one of your pawns. Drag to orbit or scroll to zoom.");
  }

  function chooseCommand(command) {
    if (targetsFor(command).length === 0) return;
    if (command !== activeCommand) sound.choose();
    activeCommand = command;
    updateInterface();
  }

  function performCommand(command, cell, time) {
    const before = new Map(game.pieces.map(piece => [piece, { ...piece }]));
    const wasWon = Boolean(game.winner);
    const target = pieceAt(game, cell.x, cell.z);
    const actor = game.selectedPawn;
    const applied = rules.applyCommand(game, command, cell.x, cell.z);
    if (!applied) {
      return false;
    }
    for (const piece of game.pieces) {
      const previous = before.get(piece);
      if (!previous) presentation.effects.set(piece, { kind: "spawn", start: time });
      else if (piece.x !== previous.x || piece.z !== previous.z) {
        presentation.effects.set(piece, { kind: "move", start: time, x: previous.x, z: previous.z });
      } else if (piece.level > previous.level) {
        presentation.effects.set(piece, { kind: "upgrade", start: time });
      } else if (command === "attack" && (piece === target || piece === actor)) {
        presentation.effects.set(piece, { kind: "attack", start: time });
      }
    }
    if (game.winner && !wasWon) {
      startVictory(game.winner, cell, time);
      sound.victory(game.winner);
    } else {
      sound[command]();
    }
    activeCommand = null;
    const label = buttons.find(button => button.command === command).label;
    const price = game.prices[command];
    updateInterface(game.winner
      ? `${game.winner} destroyed the enemy Starting Crystal. Reset to play again.`
      : `${actor.team} used ${label} for ${price - 1} energy. It now costs ${price} for both players.`);
    return true;
  }

  // Victory sequence: the 3D part (shattering crystal, color wave, bouncing
  // pawns) is drawn in scene.js from presentation.victory; the camera slowly
  // circles the board until the player drags; the banner is HTML + CSS.
  const victoryBanner = document.querySelector("#victory");
  const VICTORY_COLORS = { Red: "#ff4d55", Blue: "#40a8ff" };
  function startVictory(team, cell, time) {
    const loser = team === "Red" ? "Blue" : "Red";
    presentation.victory = { team, loser, x: cell.x, z: cell.z, start: time, orbit: true };
    victoryBanner.style.setProperty("--team", VICTORY_COLORS[team]);
    victoryBanner.querySelector(".victory-title").textContent = `${team} wins!`;
    victoryBanner.hidden = false;
  }
  function clearVictory() {
    presentation.victory = null;
    victoryBanner.hidden = true;
  }

  canvas.addEventListener("click", event => {
    if (dragged) { dragged = false; return; }
    if (game.winner || computerTurn()) return;
    const time = performance.now() / 1000;
    const cell = draw.pick(game, time, event.clientX, event.clientY, presentation);
    if (cell && presentation.targets.some(target => target.x === cell.x && target.z === cell.z)) {
      if (!performCommand(activeCommand, cell, time)) {
        sound.invalid();
        updateInterface("That command is unavailable.");
      }
      return;
    }
    if (!cell) {
      game.selectedPawn = null;
    } else {
      const piece = pieceAt(game, cell.x, cell.z);
      if (!piece || piece.kind !== "pawn" || piece.team !== game.player) {
        sound.invalid();
        updateInterface("Select a friendly pawn or click a highlighted target.");
        return;
      }
      selectPawn(game, cell.x, cell.z);
      sound.select();
    }
    activeCommand = null;
    updateInterface();
  });

  function finishTurn() {
    passTurn(game);
    sound.pass();
    activeCommand = null;
    updateInterface();
    if (computerTurn()) computerTimer = setTimeout(playComputerAction, 400);
  }

  function playComputerAction() {
    if (!computerTurn()) return;
    const action = chooseComputerAction(game);
    if (!action) {
      finishTurn();
      return;
    }
    game.selectedPawn = action.pawn;
    if (!performCommand(action.command, action.cell, performance.now() / 1000)) {
      finishTurn();
      return;
    }
    if (computerTurn()) computerTimer = setTimeout(playComputerAction, 400);
  }

  passButton.addEventListener("click", () => {
    if (!game.winner && !computerTurn()) finishTurn();
  });
  mode.addEventListener("change", () => resetButton.click());
  resetButton.addEventListener("click", () => {
    clearTimeout(computerTimer);
    game = createGame();
    activeCommand = null;
    presentation.effects.clear();
    clearVictory();
    updateInterface();
  });

  document.addEventListener("keydown", event => {
    if (event.target.tagName === "SELECT") return;
    if (event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
    const key = event.key.toLowerCase();
    const command = buttons.find(button => String(button.key) === key);
    if (command) chooseCommand(command.command);
    else if (key === "escape" && !computerTurn()) {
      activeCommand = null;
      game.selectedPawn = null;
      updateInterface();
    } else if (key === "r") resetButton.click();
    else if (key === "o") setTopView(!CAMERA.ortho);
    else if (key === "m") soundButton.click();
    else if (key === " " && event.target.tagName !== "BUTTON") passButton.click();
    else if (key === "arrowleft" || key === "arrowright") {
      setTopView(false);
      CAMERA.azimuth += key === "arrowleft" ? -6 : 6;
    } else if (key === "arrowup" || key === "arrowdown") {
      setTopView(false);
      CAMERA.elevation = Math.min(CAMERA.maxElevation, Math.max(CAMERA.minElevation,
        CAMERA.elevation + (key === "arrowup" ? 4 : -4)));
    } else return;
    event.preventDefault();
  });

  // Top view: an orthographic projection looking straight down (renderer.js).
  const topViewButton = document.querySelector("#top-view");
  function setTopView(on) {
    CAMERA.ortho = on;
    topViewButton.setAttribute("aria-pressed", String(on));
  }
  topViewButton.addEventListener("click", () => setTopView(!CAMERA.ortho));

  // Sound on/off (M key). The choice is remembered in this browser.
  const soundButton = document.querySelector("#sound");
  function showSound() {
    soundButton.textContent = sound.muted ? "Sound off" : "Sound on";
    soundButton.setAttribute("aria-pressed", String(!sound.muted));
  }
  soundButton.addEventListener("click", () => {
    sound.setMuted(!sound.muted);
    showSound();
    if (!sound.muted) sound.select();
  });
  showSound();

  // Camera controls: drag to orbit, scroll to zoom. Pointer events cover the
  // mouse, pen and touch; pointer capture keeps the drag going off the canvas.
  let drag = null;
  let dragged = false;
  canvas.addEventListener("pointerdown", event => {
    drag = { x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY };
    if (presentation.victory) presentation.victory.orbit = false;
    dragged = false;
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove", event => {
    if (!drag) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    drag.x = event.clientX;
    drag.y = event.clientY;
    // Moving more than a few pixels turns the press into a drag, not a click.
    if (Math.hypot(drag.x - drag.startX, drag.y - drag.startY) > 4) dragged = true;
    if (!dragged) return;
    // Orbiting only makes sense in perspective, so a drag leaves the top view.
    if (CAMERA.ortho) setTopView(false);
    // Horizontal drag spins around the board, vertical drag tilts it.
    CAMERA.azimuth -= dx * .4;
    CAMERA.elevation = Math.min(CAMERA.maxElevation,
      Math.max(CAMERA.minElevation, CAMERA.elevation + dy * .3));
  });
  const endDrag = () => { drag = null; };
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", endDrag);

  // Exponential zoom feels even at every distance; passive: false so the
  // page does not scroll while zooming.
  canvas.addEventListener("wheel", event => {
    event.preventDefault();
    CAMERA.radius = Math.min(CAMERA.maxRadius,
      Math.max(CAMERA.minRadius, CAMERA.radius * Math.exp(event.deltaY * .001)));
  }, { passive: false });

  // Animation loop: redraws every frame, so resizing is handled here too.
  let lastTime = null;
  const frame = now => {
    try {
      const time = now / 1000;
      const dt = lastTime === null ? 0 : Math.min(.1, time - lastTime);
      lastTime = time;
      if (presentation.victory?.orbit && !CAMERA.ortho) CAMERA.azimuth += dt * 14;
      for (const [piece, effect] of presentation.effects) {
        if (time - effect.start >= .3) presentation.effects.delete(piece);
      }
      draw(game, time, presentation);
      requestAnimationFrame(frame);
    } catch (error) {
      showError(error);
    }
  };

  updateInterface();
  draw(game, performance.now() / 1000, presentation);
  resetButton.disabled = false;
  requestAnimationFrame(frame);
} catch (error) {
  showError(error);
}
