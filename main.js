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
  const updateLabel = () => {
    turnLabel.textContent = `Turn ${game.turn} · ${game.player} to play${game.selectedPawn ? " · Pawn selected: click an empty nearby tile" : " · Click one of your pawns"}`;
  };

  // A picking pass returns the board cell under the mouse, including pawn surfaces.
  canvas.addEventListener("click", event => {
    // A click that ends an orbit drag should not select or move anything.
    if (dragged) { dragged = false; return; }
    const cell = draw.pick(game, performance.now() / 1000, event.clientX, event.clientY);
    if (!cell) {
      game.selectedPawn = null;
    } else {
      const piece = pieceAt(game, cell.x, cell.z);
      if (piece && piece.kind === "pawn" && piece.team === game.player) {
        selectPawn(game, cell.x, cell.z);
      } else if (!movePawn(game, cell.x, cell.z)) {
        // Invalid targets do not consume a turn or discard the selected pawn.
        turnLabel.textContent = `Turn ${game.turn} · ${game.player}: choose an empty adjacent tile`;
        return;
      }
    }
    updateLabel();
  });

  passButton.addEventListener("click", () => {
    passTurn(game);
    updateLabel();
  });
  resetButton.addEventListener("click", () => {
    game = createGame();
    updateLabel();
  });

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
      draw(game, now / 1000);
      requestAnimationFrame(frame);
    } catch (error) {
      showError(error);
    }
  };

  updateLabel();
  draw(game, performance.now() / 1000);
  passButton.disabled = false;
  resetButton.disabled = false;
  requestAnimationFrame(frame);
} catch (error) {
  showError(error);
}
