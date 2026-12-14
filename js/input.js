/* Klavye + fare girdisi. Kenar (pressed/released) bayrakları main.js tarafından
   ilk simülasyon adımından sonra Input.endFrame() ile temizlenir. */
(function () {
  'use strict';
  const down = new Set(), pressed = new Set(), released = new Set();

  const mouse = {
    x: 0, y: 0,        // ekran (CSS piksel)
    wx: 0, wy: 0,      // dünya (main.js her karede günceller)
    down: false, pressed: false, released: false,
    rdown: false, rpressed: false,
  };

  const BLOCK = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab']);

  const Input = {
    mouse,
    enabled: true,
    /** Tuş basılı mı? code: KeyboardEvent.code ('KeyW', 'Digit1', 'ShiftLeft' ...) */
    down: (code) => down.has(code),
    pressed: (code) => pressed.has(code),
    released: (code) => released.has(code),
    anyDown: (...codes) => codes.some((c) => down.has(c)),
    anyPressed: (...codes) => codes.some((c) => pressed.has(c)),
    anyReleased: (...codes) => codes.some((c) => released.has(c)),
    /** Hareket ekseni (normalize) {x,y} — WASD + yön tuşları */
    axis() {
      let x = 0, y = 0;
      if (down.has('KeyA') || down.has('ArrowLeft')) x -= 1;
      if (down.has('KeyD') || down.has('ArrowRight')) x += 1;
      if (down.has('KeyW') || down.has('ArrowUp')) y -= 1;
      if (down.has('KeyS') || down.has('ArrowDown')) y += 1;
      if (x && y) { x *= Math.SQRT1_2; y *= Math.SQRT1_2; }
      return { x, y };
    },
    // Yetenek/aksiyon kısayolları
    interactPressed: () => pressed.has('KeyE'),
    dashPressed: () => pressed.has('ShiftLeft') || pressed.has('ShiftRight') || pressed.has('Space'),
    firePressed: () => pressed.has('Digit1') || pressed.has('Numpad1'),
    tkDown: () => down.has('Digit2') || down.has('Numpad2'),
    tkPressed: () => pressed.has('Digit2') || pressed.has('Numpad2'),
    tkReleased: () => released.has('Digit2') || released.has('Numpad2'),

    endFrame() {
      pressed.clear(); released.clear();
      mouse.pressed = false; mouse.released = false; mouse.rpressed = false;
    },
    reset() { down.clear(); Input.endFrame(); mouse.down = false; mouse.rdown = false; },

    /** Test kancası: sanal tuş olayı (smoke testleri için). */
    simulateKey(code, isDown) {
      if (isDown) { if (!down.has(code)) pressed.add(code); down.add(code); }
      else { if (down.has(code)) released.add(code); down.delete(code); }
    },
    simulateMouse(isDown) {
      if (isDown) { if (!mouse.down) mouse.pressed = true; mouse.down = true; }
      else { if (mouse.down) mouse.released = true; mouse.down = false; }
    },

    attach(canvas) {
      window.addEventListener('keydown', (e) => {
        if (BLOCK.has(e.code)) e.preventDefault();
        if (e.repeat) return;
        Input.simulateKey(e.code, true);
      });
      window.addEventListener('keyup', (e) => Input.simulateKey(e.code, false));
      window.addEventListener('blur', () => Input.reset());
      const pos = (e) => { mouse.x = e.clientX; mouse.y = e.clientY; };
      window.addEventListener('mousemove', pos);
      canvas.addEventListener('mousedown', (e) => {
        pos(e);
        if (e.button === 0) Input.simulateMouse(true);
        if (e.button === 2) { mouse.rdown = true; mouse.rpressed = true; }
      });
      window.addEventListener('mouseup', (e) => {
        if (e.button === 0) Input.simulateMouse(false);
        if (e.button === 2) mouse.rdown = false;
      });
      canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    },
  };

  LV.Input = Input;
})();
