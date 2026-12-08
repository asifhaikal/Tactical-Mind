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
  const rules = typeof finalRules === "undefined" ? null : finalRules;
  const presentation = { targets: [], effects: new Map() };
  let activeCommand = null;

  const buttons = commands.map(([command, label], index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.addEventListener("click", () => chooseCommand(command));
    menu.append(button);
    return { command, label, button, key: index + 1 };
  });

  function targetsFor(command) {
    if (!game.selectedPawn || game.winner) return [];
    if (rules) return rules.legalTargets(game, command);
    if (command !== "move") return [];
    const targets = [];
    for (let z = 0; z < BOARD_DEPTH; z += 1) {
      for (let x = 0; x < BOARD_WIDTH; x += 1) {
        if (canMovePawn(game, x, z)) targets.push({ x, z });
      }
    }
    return targets;
  }

  function updateInterface(message) {
    presentation.targets = activeCommand ? targetsFor(activeCommand) : [];
    turnLabel.textContent = game.winner
      ? `${game.winner} wins!`
      : `Turn ${game.turn} · ${game.player} to play`;
    passButton.disabled = Boolean(game.winner);
    economy.hidden = !rules;
    if (rules) {
      economy.textContent = ["Red", "Blue"].map(team =>
        `${team}: ${game.energy[team]} energy (+${rules.income(game, team)})`
      ).join(" · ");
    }
    menu.hidden = !game.selectedPawn || Boolean(game.winner);
    for (const { command, label, button, key } of buttons) {
      button.textContent = rules ? `${key} · ${label} (${game.prices[command]})` : `${key} · ${label}`;
      button.disabled = targetsFor(command).length === 0;
      button.setAttribute("aria-pressed", String(command === activeCommand));
    }
    hint.textContent = message || (game.winner ? "Reset to start a new match."
      : activeCommand && presentation.targets.length ? "Click a highlighted target."
      : game.selectedPawn ? "Choose a command or select another pawn."
      : "Click one of your pawns. Drag to orbit or scroll to zoom.");
  }

  function chooseCommand(command) {
    if (targetsFor(command).length === 0) return;
    activeCommand = command;
    updateInterface();
  }

  function applyTarget(cell, time) {
    if (!presentation.targets.some(target => target.x === cell.x && target.z === cell.z)) return false;
    const before = new Map(game.pieces.map(piece => [piece, { ...piece }]));
    const target = pieceAt(game, cell.x, cell.z);
    const actor = game.selectedPawn;
    const applied = rules
      ? rules.applyCommand(game, activeCommand, cell.x, cell.z)
      : movePawn(game, cell.x, cell.z);
    if (!applied) {
      updateInterface("That command is unavailable.");
      return true;
    }
    for (const piece of game.pieces) {
      const previous = before.get(piece);
      if (!previous) presentation.effects.set(piece, { kind: "spawn", start: time });
      else if (piece.x !== previous.x || piece.z !== previous.z) {
        presentation.effects.set(piece, { kind: "move", start: time, x: previous.x, z: previous.z });
      } else if (piece.level > previous.level) {
        presentation.effects.set(piece, { kind: "upgrade", start: time });
      } else if (activeCommand === "attack" && (piece === target || piece === actor)) {
        presentation.effects.set(piece, { kind: "attack", start: time });
      }
    }
    activeCommand = null;
    updateInterface();
    return true;
  }

  canvas.addEventListener("click", event => {
    if (dragged) { dragged = false; return; }
    if (game.winner) return;
    const time = performance.now() / 1000;
    const cell = draw.pick(game, time, event.clientX, event.clientY, presentation);
    if (cell && applyTarget(cell, time)) return;
    if (!cell) {
      game.selectedPawn = null;
    } else {
      const piece = pieceAt(game, cell.x, cell.z);
      if (!piece || piece.kind !== "pawn" || piece.team !== game.player) {
        updateInterface("Select a friendly pawn or click a highlighted target.");
        return;
      }
      selectPawn(game, cell.x, cell.z);
    }
    activeCommand = !rules && targetsFor("move").length ? "move" : null;
    updateInterface();
  });

  passButton.addEventListener("click", () => {
    if (game.winner) return;
    passTurn(game);
    activeCommand = null;
    updateInterface();
  });
  resetButton.addEventListener("click", () => {
    game = createGame();
    activeCommand = null;
    presentation.effects.clear();
    updateInterface();
  });

  document.addEventListener("keydown", event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
    const key = event.key.toLowerCase();
    const command = buttons.find(button => String(button.key) === key);
    if (command) chooseCommand(command.command);
    else if (key === "escape") {
      activeCommand = null;
      game.selectedPawn = null;
      updateInterface();
    } else if (key === "r") resetButton.click();
    else if (key === "o") setTopView(!CAMERA.ortho);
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

  // Camera controls: drag to orbit, scroll to zoom. Pointer events cover the
  // mouse, pen and touch; pointer capture keeps the drag going off the canvas.
  let drag = null;
  let dragged = false;
  canvas.addEventListener("pointerdown", event => {
    drag = { x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY };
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
  const frame = now => {
    try {
      const time = now / 1000;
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
