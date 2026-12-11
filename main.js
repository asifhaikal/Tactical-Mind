"use strict";

// Connects input and HUD to the game rules and renderer, and runs the animation loop.

const canvas = document.querySelector("#board");
const turnLabel = document.querySelector("#turn");
const passButton = document.querySelector("#pass");
const resetButton = document.querySelector("#reset");

// Shows startup errors on the page.
function showError(error) {
  const message = document.querySelector("#error");
  message.hidden = false;
  message.textContent = `Could not start Tactical Mind 3D. ${error.message}`;
}

try {
  let mapId = "classic"; // current map
  let game = createGame(mapId);
  fitCameraToBoard(game.board);
  const draw = createRenderer(canvas);
  const hint = document.querySelector("#hint");
  const menu = document.querySelector("#commands");
  // [id, label], in key order 1-5
  const commands = [
    ["upgrade", "Level Up"], ["spawn", "Spawn"], ["attack", "Attack"],
    ["disable", "Disable"], ["move", "Move"],
  ];
  const rules = finalRules;
  const mode = document.querySelector("#mode");
  let computerTimer;
  // is it the computer's turn?
  const computerTurn = () => mode.value === "computer" && game.player !== game.map.side && !game.winner;
  // visual-only state: targets, animations, victory
  const presentation = { targets: [], effects: new Map() };
  const sound = createSound();
  let activeCommand = null; // command waiting for a target

  // ---- Command wheel ----
  // angle = segment direction, x/y = icon position (%)
  const WHEEL = {
    upgrade: { angle: -90, x: 50, y: 13.5, layout: "row" },
    attack: { angle: 180, x: 13.5, y: 50, layout: "vertical" },
    spawn: { center: true, x: 50, y: 50, layout: "vertical" },
    disable: { angle: 0, x: 86.5, y: 50, layout: "vertical" },
    move: { angle: 90, x: 50, y: 86.5, layout: "row" },
  };
  // SVG path for one ring segment.
  function wedgePath(angle, outer = 97, inner = 52, gap = 7) {
    const unit = degrees => [Math.cos(degrees * Math.PI / 180), Math.sin(degrees * Math.PI / 180)];
    const point = (radius, edge, inward) => {
      const [ux, uy] = unit(edge);
      const [nx, ny] = unit(inward);
      const along = Math.sqrt(radius * radius - gap * gap / 4);
      return `${(100 + along * ux + gap / 2 * nx).toFixed(2)} ${(100 + along * uy + gap / 2 * ny).toFixed(2)}`;
    };
    const a = angle - 45;
    const b = angle + 45;
    return `M${point(outer, a, a + 90)} A${outer} ${outer} 0 0 1 ${point(outer, b, b - 90)}` +
      ` L${point(inner, b, b - 90)} A${inner} ${inner} 0 0 0 ${point(inner, a, a + 90)}Z`;
  }
  const SVG_NS = "http://www.w3.org/2000/svg";
  // icon from index.html
  const icon = (name, className) =>
    `<svg class="${className}" aria-hidden="true"><use href="#icon-${name}"/></svg>`;

  // Wheel buttons.
  const buttons = commands.map(([command, label], index) => {
    const spot = WHEEL[command];
    const button = document.createElement("button");
    button.type = "button";
    button.className = "wedge";
    const shape = document.createElementNS(SVG_NS, "svg");
    shape.setAttribute("class", "shape");
    shape.setAttribute("viewBox", "0 0 200 200");
    shape.setAttribute("aria-hidden", "true");
    // Spawn = center square, others = ring segments
    const segment = document.createElementNS(SVG_NS, spot.center ? "rect" : "path");
    segment.setAttribute("class", "seg");
    if (spot.center) {
      for (const [name, value] of [["x", 69], ["y", 69], ["width", 62], ["height", 62], ["rx", 5]]) {
        segment.setAttribute(name, value);
      }
    } else {
      segment.setAttribute("d", wedgePath(spot.angle));
    }
    shape.append(segment);
    // icon + price
    const face = document.createElement("span");
    face.className = `face ${spot.layout}`;
    face.style.left = `${spot.x}%`;
    face.style.top = `${spot.y}%`;
    face.innerHTML = `${icon(command, "icon")}<span class="price"></span>`;
    button.append(shape, face);
    button.addEventListener("click", () => chooseCommand(command));
    // hover shows the description
    const preview = on => { previewCommand = on ? command : null; showInfo(); };
    button.addEventListener("pointerenter", () => preview(true));
    button.addEventListener("pointerleave", () => preview(false));
    button.addEventListener("focus", () => preview(true));
    button.addEventListener("blur", () => preview(false));
    menu.append(button);
    return { command, label, button, key: index + 1, price: face.querySelector(".price") };
  });

  // ---- Rules panel ----
  const DESCRIPTIONS = {
    upgrade: "Raise the selected pawn or an adjacent friendly pawn by one level, up to level 5.",
    spawn: "Place a level 1 pawn on an adjacent empty tile. It can act straight away.",
    attack: "An adjacent pawn loses levels equal to the attacker's level and is removed below level 1. Attack the enemy Starting Crystal to win.",
    disable: "An adjacent enemy pawn misses its next turn and earns no energy on that turn.",
    move: "Move a level 5 pawn to an adjacent empty tile. Only once per turn.",
  };
  const GENERAL_INFO = "Each pawn can only use one command per turn. After it does, it is disabled " +
    "until the player's next turn. Level 5 pawns can use commands until the player runs out of " +
    "energy, with the exception of Move, which can only be used once per turn.";
  const info = document.querySelector("#info");
  let previewCommand = null; // hovered command
  function showInfo() {
    const command = previewCommand || activeCommand;
    if (!command) {
      info.textContent = GENERAL_INFO;
      return;
    }
    const { label, key } = buttons.find(entry => entry.command === command);
    info.innerHTML = `<strong>${label}</strong> · key ${key} · ${game.prices[command]} energy<br>` +
      DESCRIPTIONS[command];
  }

  // team colors for the UI
  const TEAM_COLORS_CSS = { Red: "var(--red)", Blue: "var(--blue)" };
  const huds = [...document.querySelectorAll(".hud")];
  const turnCount = turnLabel.querySelector(".turn-count");
  const turnTitle = turnLabel.querySelector(".turn-title");

  // Legal targets for the player (none during the computer's turn).
  function targetsFor(command) {
    return computerTurn() ? [] : rules.legalTargets(game, command);
  }

  // Refreshes the HUD, wheel, rules panel and hint.
  function updateInterface(message) {
    presentation.targets = activeCommand ? targetsFor(activeCommand) : [];
    const versusComputer = mode.value === "computer";
    const current = game.winner || game.player;
    document.documentElement.style.setProperty("--team", TEAM_COLORS_CSS[current]);
    turnCount.textContent = game.winner ? "Match over" : `Turn ${game.turn}`;
    turnTitle.textContent = game.winner ? `${game.winner} wins!`
      : versusComputer ? (game.player === game.map.side ? "Player turn" : "Computer turn")
      : `${game.player} turn`;
    passButton.disabled = Boolean(game.winner) || computerTurn();
    // energy panels
    for (const hud of huds) {
      const team = hud.dataset.team;
      hud.classList.toggle("active", team === current);
      hud.querySelector(".hud-name").textContent =
        versusComputer && team !== game.map.side ? `${team} AI` : team;
      hud.querySelector(".hud-energy").innerHTML = `${game.energy[team]}${icon("energy", "bolt")}`;
      hud.querySelector(".hud-income").innerHTML = `+${rules.income(game, team)}${icon("energy", "bolt")}`;
      hud.setAttribute("aria-label",
        `${team}: ${game.energy[team]} energy, +${rules.income(game, team)} per turn`);
    }
    // wheel prices and states
    for (const { command, label, button, key, price } of buttons) {
      price.innerHTML = `${game.prices[command]}${icon("energy", "bolt")}`;
      button.disabled = targetsFor(command).length === 0;
      button.setAttribute("aria-pressed", String(command === activeCommand));
      button.setAttribute("aria-label", `${key} · ${label}, ${game.prices[command]} energy`);
      button.title = `${label} (${key})`;
    }
    showInfo();
    // hint line
    hint.textContent = message || (game.winner ? "Reset to start a new match."
      : computerTurn() ? `${game.player} computer is playing.`
      : activeCommand && presentation.targets.length ? "Click a highlighted target."
      : game.selectedPawn?.disabled ? "This pawn is disabled for this turn."
      : game.selectedPawn?.spent && game.selectedPawn.level < 5 ? "This pawn has already acted this turn."
      : game.selectedPawn ? "Choose a command or select another pawn."
      : "Click one of your pawns. Drag to orbit or scroll to zoom.");
  }

  // Picks a command (wheel or number key).
  function chooseCommand(command) {
    if (targetsFor(command).length === 0) return;
    if (command !== activeCommand) sound.choose();
    activeCommand = command;
    updateInterface();
  }

  // Runs a command, then starts its animation and sound.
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

  // ---- Victory ----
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

  // ---- Clicking the board ----
  // target = run command, own pawn = select, empty = deselect
  canvas.addEventListener("click", event => {
    // ignore the click at the end of a drag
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

  // Passes the turn and starts the computer if needed.
  function finishTurn() {
    passTurn(game);
    sound.pass();
    activeCommand = null;
    updateInterface();
    if (computerTurn()) computerTimer = setTimeout(playComputerAction, 400);
  }

  // Computer plays one action every 0.4 s, then passes.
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
  // changing mode restarts the match
  mode.addEventListener("change", () => resetButton.click());
  resetButton.addEventListener("click", () => {
    clearTimeout(computerTimer);
    game = createGame(mapId);
    fitCameraToBoard(game.board);
    activeCommand = null;
    presentation.effects.clear();
    clearVictory();
    updateInterface();
    // computer goes first if it's Red
    if (computerTurn()) computerTimer = setTimeout(playComputerAction, 600);
  });

  // ---- Map select screen ----
  // One card per map, with an SVG preview.
  const mapsScreen = document.querySelector("#maps");
  const mapGrid = mapsScreen.querySelector(".map-grid");
  function mapPreview(map) {
    const { board, pieces } = parseMap(map);
    const owner = new Map(pieces.map(piece => [`${piece.x},${piece.z}`, piece]));
    // hexagon corners
    const hexagon = [0, 1, 2, 3, 4, 5].map(k => {
      const angle = (90 + 60 * k) * Math.PI / 180;
      return `${(.5 * Math.cos(angle)).toFixed(3)},${(.5 * Math.sin(angle)).toFixed(3)}`;
    }).join(" ");
    let shapes = "";
    for (const key of board.cells) {
      const [x, z] = key.split(",").map(Number);
      const [cx, cz] = cellCenter(board, x, z);
      const piece = owner.get(key);
      const team = piece && piece.team !== "Neutral" ? piece.team : "";
      shapes += `<g transform="translate(${cx.toFixed(3)} ${cz.toFixed(3)})">` +
        (board.shape === "hex"
          ? `<polygon class="tile ${team}" points="${hexagon}"/>`
          : `<rect class="tile ${team}" x="-.4" y="-.4" width=".8" height=".8" rx=".14"/>`) +
        // crystal icon
        (piece?.kind === "crystal"
          ? `<use class="bolt-mark ${piece.team}" href="#icon-energy" x="-.25" y="-.25" width=".5" height=".5"/>` : "") +
        "</g>";
    }
    const w = board.halfWidth + .1, d = board.halfDepth + .1;
    return `<svg viewBox="${-w} ${-d} ${2 * w} ${2 * d}" aria-hidden="true">${shapes}</svg>`;
  }
  const mapCards = MAPS.map(map => {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "map-card";
    card.dataset.map = map.id;
    card.setAttribute("aria-label", `${map.name}, ${map.shape} board, you play ${map.side}`);
    card.innerHTML = mapPreview(map) +
      `<span class="map-name">${map.name}</span><span class="map-side ${map.side}">${map.side}</span>`;
    card.addEventListener("click", () => startMap(map.id));
    mapGrid.append(card);
    return card;
  });
  // Opens/closes the map screen.
  function showMaps(open) {
    mapsScreen.hidden = !open;
    if (!open) return;
    for (const card of mapCards) card.setAttribute("aria-pressed", String(card.dataset.map === mapId));
    mapCards.find(card => card.dataset.map === mapId)?.focus();
  }
  function startMap(id) {
    mapId = id;
    showMaps(false);
    sound.select();
    resetButton.click();
  }
  document.querySelector("#maps-button").addEventListener("click", () => showMaps(true));

  // ---- Keyboard ----
  // 1-5 commands, Esc cancel, R reset, L maps, O top view, M mute,
  // Space pass, arrows orbit.
  document.addEventListener("keydown", event => {
    if (event.target.tagName === "SELECT") return;
    if (event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
    const key = event.key.toLowerCase();
    // map screen: only Esc / L close it
    if (!mapsScreen.hidden) {
      if (key === "escape" || key === "l") {
        showMaps(false);
        event.preventDefault();
      }
      return;
    }
    if (key === "l") {
      showMaps(true);
      event.preventDefault();
      return;
    }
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

  // Camera: top view toggle.
  const topViewButton = document.querySelector("#top-view");
  function setTopView(on) {
    CAMERA.ortho = on;
    topViewButton.setAttribute("aria-pressed", String(on));
  }
  topViewButton.addEventListener("click", () => setTopView(!CAMERA.ortho));

  // Sound on/off.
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

  // ---- Camera controls ----
  // Drag to orbit, scroll to zoom.
  let drag = null;
  let dragged = false;
  canvas.addEventListener("pointerdown", event => {
    drag = { x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY };
    if (presentation.victory) presentation.victory.orbit = false; // stop auto-orbit
    dragged = false;
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove", event => {
    if (!drag) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    drag.x = event.clientX;
    drag.y = event.clientY;
    // 4 px threshold before it counts as a drag
    if (Math.hypot(drag.x - drag.startX, drag.y - drag.startY) > 4) dragged = true;
    if (!dragged) return;
    if (CAMERA.ortho) setTopView(false);
    CAMERA.azimuth -= dx * .4;
    CAMERA.elevation = Math.min(CAMERA.maxElevation,
      Math.max(CAMERA.minElevation, CAMERA.elevation + dy * .3));
  });
  const endDrag = () => { drag = null; };
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", endDrag);

  // zoom
  canvas.addEventListener("wheel", event => {
    event.preventDefault();
    CAMERA.radius = Math.min(CAMERA.maxRadius,
      Math.max(CAMERA.minRadius, CAMERA.radius * Math.exp(event.deltaY * .001)));
  }, { passive: false });

  // ---- Animation loop ----
  let lastTime = null;
  const frame = now => {
    try {
      const time = now / 1000;
      const dt = lastTime === null ? 0 : Math.min(.1, time - lastTime);
      lastTime = time;
      if (presentation.victory?.orbit && !CAMERA.ortho) CAMERA.azimuth += dt * 14; // victory orbit
      // remove finished animations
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
  showMaps(true); // start on the map screen
  requestAnimationFrame(frame);
} catch (error) {
  showError(error);
}
