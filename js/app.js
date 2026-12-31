// flame-lily WebGL2 — clean full-bleed loop (no HUD, no loader)
(function () {
  const FL = window.FlameLily;
  const { T_END, FlameLilyRenderer, PRESETS } = FL;

  const canvas = document.getElementById('glCanvas');
  const params = new URLSearchParams(window.location.search);

  // Pick smooth default quality automatically (mobile -> mobile preset, desktop -> balanced)
  const isMobile = /Android|iPhone|iPad|iPod|Mobi/i.test(navigator.userAgent) ||
    (navigator.maxTouchPoints > 1 && Math.min(screen.width, screen.height) < 900);
  const defaultPreset = isMobile ? 'mobile' : 'balanced';
  const preset = PRESETS[params.get('q')] ? params.get('q') : defaultPreset;

  let playing = params.get('pause') !== '1';
  let simTime = 0;
  if (params.has('t')) {
    const tVal = parseFloat(params.get('t'));
    if (!Number.isNaN(tVal)) simTime = ((tVal % T_END) + T_END) % T_END;
  }

  let renderer = null;
  let lastPerf = 0;

  try {
    renderer = new FlameLilyRenderer(canvas, preset, 14);
    renderer.init();
  } catch (err) {
    console.error(err);
    return;
  }

  window.__flameLily = {
    renderer,
    setTime: (t) => {
      simTime = ((t % T_END) + T_END) % T_END;
      renderer.render(simTime);
    },
    setPlaying: (v) => { playing = !!v; },
  };

  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space') {
      e.preventDefault();
      simTime = 0;
      renderer.render(simTime);
    }
  });

  function tick(now) {
    requestAnimationFrame(tick);
    if (lastPerf === 0) lastPerf = now;
    const dt = Math.min((now - lastPerf) / 1000, 0.1);
    lastPerf = now;
    if (playing) {
      simTime = (simTime + dt) % T_END;
    }
    renderer.render(simTime);
  }

  renderer.render(simTime);
  requestAnimationFrame(tick);
})();
