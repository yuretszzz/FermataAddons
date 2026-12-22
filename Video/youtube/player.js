(() => {
  const api = window.fermata;
  if (!api || window.__fermataYt) return;
  window.__fermataYt = true;

  let settings = {};
  let video = null;
  let attached = null;
  let off = null;
  let moveEl = null;
  let quality = null;
  let lastTap = 0;
  let hiddenAt = 0;
  let cmdPauseAt = 0;
  let wasPlaying = false;
  let pausedAt = 0;
  let shown = true;
  let cut = false; // Playback was interrupted by hiding, not by the user: resumed when shown again.
  let fsKey = null;
  let fsTryKey = null;
  let fsTries = 0;
  let zoom = 1;
  let panX = 0;
  let panY = 0;
  let pinch = null;
  let shownId = null;

  const bg = () => !!settings.backgroundPlay;
  const hiddenDesc = Object.getOwnPropertyDescriptor(Document.prototype, 'hidden');
  const realHidden = () => !!(hiddenDesc && hiddenDesc.get && hiddenDesc.get.call(document));
  [['hidden', false], ['visibilityState', 'visible']].forEach(([k, val]) => {
    const d = Object.getOwnPropertyDescriptor(Document.prototype, k);
    if (d && d.get) Object.defineProperty(Document.prototype, k, {
      configurable: true,
      enumerable: d.enumerable,
      get() { return bg() ? val : d.get.call(this); },
    });
  });
  const resumeBg = v => {
    if (!v || !bg() || !v.paused || v.ended) return;
    if (Date.now() - lastTap <= 1000 || Date.now() - cmdPauseAt <= 1000) return;
    v.play()?.catch(() => {});
  };
  const onHide = () => {
    hiddenAt = Date.now();
    // WebView may pause the video before this event.
    if (wasPlaying || hiddenAt - pausedAt < 1500) cut = true;
    if (!bg()) {
      wasPlaying = false;
      video?.pause();
    } else if (wasPlaying && video && video.paused) {
      setTimeout(() => resumeBg(video), 0);
    }
  };
  ['visibilitychange', 'webkitvisibilitychange'].forEach(e => [window, document].forEach(t =>
    t.addEventListener(e, ev => {
      if (!bg()) return;
      ev.stopImmediatePropagation();
      if (realHidden()) onHide();
    }, true)));
  api.on('visible', v => {
    shown = v;
    if (v) {
      if (video && !video.paused) fullscreen();
      else if (cut || startId) armStart();
      cut = false;
      return;
    }
    fsTryKey = null;
    fsTries = 0;
    onHide();
  });
  ['pointerdown', 'click'].forEach(e => document.addEventListener(e, ev => { if (ev.isTrusted) lastTap = Date.now(); }, true));

  const ytPlayer = () => document.querySelector('#movie_player') || document.querySelector('.html5-video-player');

  const videoId = () => {
    try {
      const u = new URL(location.href);
      const v = u.searchParams.get('v');
      if (v) return v;
      const p = u.pathname.split('/').filter(Boolean);
      return p[0] === 'shorts' || p[0] === 'live' ? p[1] || '' : '';
    } catch (e) {
      return '';
    }
  };

  // Only the video reopened on launch or shown again, never subsequent in-page navigation.
  let startId = '';
  let startAt = 0;
  let startChecks = 0;
  const armStart = () => {
    startId = location.pathname.startsWith('/shorts/') ? '' : videoId();
    startAt = Date.now();
    startChecks = 0;
  };
  armStart();
  document.addEventListener('keydown', e => { if (e.isTrusted) startId = ''; }, true);

  const session = () => window.navigator.mediaSession && navigator.mediaSession.metadata;
  const canPlay = fn => { const p = ytPlayer(); return !!p && typeof p[fn] === 'function'; };
  const prevNextBtn = next => { const b = document.querySelectorAll('button.player-middle-controls-prev-next-button')[next ? 1 : 0]; return b && !b.disabled ? b : null; };

  // Getters: player.attach reads them on every report, so they follow the video shown.
  const meta = {
    get id() { return videoId(); },
    get title() { const d = session(); return (d && d.title) || document.title.replace(/ - YouTube$/, ''); },
    get subtitle() { const d = session(); return (d && d.artist) || null; },
    get artwork() {
      const d = session();
      const id = videoId();
      return d && d.artwork && d.artwork.length ? d.artwork[d.artwork.length - 1].src : id ? 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg' : null;
    },
    get canNext() { return canPlay('nextVideo') || !!prevNextBtn(true); },
    get canPrev() { return canPlay('previousVideo') || !!prevNextBtn(false); },
  };

  const requestFs = el => el ? el.requestFullscreen() : Promise.reject(new Error('no element'));

  const playerContainer = () => {
    const fs = document.fullscreenElement;
    if (fs && (!video || fs.contains(video))) return fs;
    return (video && (video.closest('#player-container-id') || video.closest('#movie_player, #shorts-player, .html5-video-player'))) || ytPlayer();
  };

  // A stylesheet with CSS vars on the player container, unlike inline video styles, survives YouTube rewriting the video style.
  const ensureStyle = () => {
    if (document.getElementById('__fermata_yt_zoom')) return;
    const s = document.createElement('style');
    s.id = '__fermata_yt_zoom';
    s.textContent = `
      video[data-fermata-zoom] {
        transform-origin: center center !important;
        transform: translate(var(--fermata-pan-x, 0px), var(--fermata-pan-y, 0px)) scale(var(--fermata-zoom, 1)) !important;
      }
      html[data-fermata-zoom] .html5-video-container {
        overflow: visible !important;
      }
      html[data-fermata-zoom] :is(#player-container-id, #movie_player, #shorts-player) {
        overflow: hidden !important;
      }`;
    (document.head || document.documentElement).appendChild(s);
  };

  let zoomEl = null;
  let zoomFrame = 0;
  // One write per frame: touchmove fires faster than the display refreshes.
  const applyZoom = () => {
    if (zoomFrame) return;
    zoomFrame = requestAnimationFrame(() => {
      zoomFrame = 0;
      const html = document.documentElement;
      const el = zoom > 1 && video ? playerContainer() : null;
      if (zoomEl && zoomEl !== el) ['--fermata-zoom', '--fermata-pan-x', '--fermata-pan-y'].forEach(p => zoomEl.style.removeProperty(p));
      zoomEl = el;
      if (!el) {
        html.removeAttribute('data-fermata-zoom');
        document.querySelectorAll('video[data-fermata-zoom]').forEach(v => v.removeAttribute('data-fermata-zoom'));
        return;
      }
      ensureStyle();
      html.setAttribute('data-fermata-zoom', '1');
      el.style.setProperty('--fermata-zoom', zoom);
      el.style.setProperty('--fermata-pan-x', panX + 'px');
      el.style.setProperty('--fermata-pan-y', panY + 'px');
      video.setAttribute('data-fermata-zoom', '1');
    });
  };

  const resetZoom = () => {
    if (zoom === 1 && panX === 0 && panY === 0) return;
    zoom = 1;
    panX = 0;
    panY = 0;
    pinch = null;
    applyZoom();
  };

  const clampPan = (x, y, s) => {
    const c = playerContainer();
    const cw = (c && c.clientWidth) || (video && video.offsetWidth) || 0;
    const ch = (c && c.clientHeight) || (video && video.offsetHeight) || 0;
    const vw = (video && video.offsetWidth) || cw;
    const vh = (video && video.offsetHeight) || ch;
    const mx = Math.max(0, (vw * s - cw) / 2);
    const my = Math.max(0, (vh * s - ch) / 2);
    return [Math.max(-mx, Math.min(mx, x)), Math.max(-my, Math.min(my, y))];
  };

  const touchSpan = t => {
    const dx = t[0].clientX - t[1].clientX;
    const dy = t[0].clientY - t[1].clientY;
    return {
      dist: Math.hypot(dx, dy),
      mx: (t[0].clientX + t[1].clientX) / 2,
      my: (t[0].clientY + t[1].clientY) / 2,
    };
  };

  // The whole pinch lifecycle, including trailing 1-finger events, is hidden from YouTube, which resets zoom on them.
  let pinching = false;
  let pinchEndAt = 0;
  let canceling = false;
  const pointers = new Map();
  const swallow = e => {
    if (e.cancelable) e.preventDefault();
    e.stopImmediatePropagation();
  };
  const opts = { capture: true, passive: false };

  // Cancel the 1-finger touch/pointer gesture YouTube saw before finger 2 landed, or its long-press timer fires 2x speed.
  const cancelYoutube = e => {
    const changed = new Set(Array.from(e.changedTouches, t => t.identifier));
    const prior = Array.from(e.touches).filter(t => !changed.has(t.identifier));
    const active = Array.from(pointers.values());
    pointers.clear();
    const fallback = playerContainer() || video || document;
    canceling = true;
    try {
      if (prior.length && typeof TouchEvent === 'function') {
        try {
          const target = prior[0].target && prior[0].target.isConnected ? prior[0].target : fallback;
          target.dispatchEvent(new TouchEvent('touchcancel', {
            bubbles: true, cancelable: false, composed: true,
            touches: [], targetTouches: [], changedTouches: prior,
          }));
        } catch (err) {}
      }
      if (typeof PointerEvent === 'function') {
        active.forEach(p => {
          const target = p.target && p.target.isConnected ? p.target : fallback;
          target.dispatchEvent(new PointerEvent('pointercancel', {
            bubbles: true, cancelable: false, composed: true,
            pointerId: p.pointerId, pointerType: p.pointerType, isPrimary: p.isPrimary,
            clientX: p.clientX, clientY: p.clientY,
          }));
        });
      }
    } finally {
      canceling = false;
    }
  };

  window.addEventListener('touchstart', e => {
    if (canceling) return;
    if (e.touches.length === 2 && video && (pinching || playerContainer()?.contains(e.target))) {
      e.stopImmediatePropagation();
      if (!pinching) cancelYoutube(e);
      const s = touchSpan(e.touches);
      pinch = { dist: s.dist || 1, mx: s.mx, my: s.my, zoom, panX, panY };
      pinching = true;
    } else if (pinching) e.stopImmediatePropagation();
  }, { capture: true, passive: true });

  // Added to the player container by attach(): non-passive on window, it would block compositor scrolling everywhere.
  const onMove = e => {
    if (pinching) swallow(e);
    if (!pinch || e.touches.length !== 2 || !video) return;
    const s = touchSpan(e.touches);
    zoom = Math.max(1, Math.min(8, pinch.zoom * (s.dist / pinch.dist)));
    [panX, panY] = clampPan(pinch.panX + (s.mx - pinch.mx), pinch.panY + (s.my - pinch.my), zoom);
    applyZoom();
  };

  const endPinch = e => {
    if (canceling) return;
    if (pinching) swallow(e);
    const cancel = e.type === 'touchcancel';
    if (cancel || e.touches.length < 2) {
      pinch = null;
      if (zoom <= 1.03) resetZoom();
    }
    if (pinching && (cancel || e.touches.length === 0)) {
      pinching = false;
      pinchEndAt = Date.now();
    }
  };
  ['touchend', 'touchcancel'].forEach(t => window.addEventListener(t, endPinch, opts));
  window.addEventListener('pointerdown', e => {
    if (canceling) return;
    if (pinching) return swallow(e);
    if (e.pointerType === 'touch') pointers.set(e.pointerId, e);
  }, opts);
  // Trailing pointer/click events after a pinch would let YouTube toggle controls or reset zoom.
  ['pointermove', 'pointerup', 'pointercancel', 'click'].forEach(t => window.addEventListener(t, e => {
    if (canceling) return;
    if (t === 'pointerup' || t === 'pointercancel') pointers.delete(e.pointerId);
    if (pinching || Date.now() - pinchEndAt < 400) swallow(e);
  }, opts));

  const reclamp = () => {
    if (zoom <= 1) return;
    [panX, panY] = clampPan(panX, panY, zoom);
    applyZoom();
  };
  window.addEventListener('resize', reclamp);
  document.addEventListener('fullscreenchange', () => {
    if (document.fullscreenElement) fsKey = videoId();
    reclamp();
  });

  const fullscreen = () => {
    const key = videoId();
    if (!key || key === fsKey || location.pathname.startsWith('/shorts/') || document.fullscreenElement) return;
    if (fsTryKey !== key) { fsTryKey = key; fsTries = 0; }
    if (fsTries >= 3) return;
    fsTries++;
    const go = () => {
      const c = (video && video.closest('#player-container-id')) || ytPlayer();
      const b = (c || document).querySelector('button.fullscreen-icon, .ytp-fullscreen-button');
      const fs = () => requestFs(c).catch(() => requestFs(ytPlayer())).catch(() => requestFs(video)).catch(e => api.log.w('fullscreen failed', e));
      if (b) {
        b.click();
        setTimeout(() => { if (!document.fullscreenElement && fsKey !== key) fs(); }, 1500);
      } else {
        fs();
      }
    };
    if (api.ui && typeof api.ui.fullscreen === 'function') api.ui.fullscreen(go);
    else go();
  };

  // YouTube mutes playback started without a tap, e.g. resumed on start; a mute the user saved stays.
  const unmute = v => {
    if (!v.muted || lastTap || (v.__fermataUnmute || 0) >= 5) return;
    try {
      if (JSON.parse(JSON.parse(localStorage.getItem('yt-player-volume')).data).muted) return;
    } catch (e) {}
    v.__fermataUnmute = (v.__fermataUnmute || 0) + 1;
    const u = document.querySelector('button.ytp-unmute, .ytp-unmute, button.ytm-unmute-button');
    if (u && u.offsetParent) u.click();
    const p = ytPlayer();
    if (p && typeof p.unMute === 'function') p.unMute();
    v.muted = false;
  };

  const detach = () => {
    if (off) off();
    moveEl?.removeEventListener('touchmove', onMove, opts);
    off = attached = moveEl = null;
  };

  const attach = v => {
    if (v === attached) return;
    detach();
    if (video && video !== v) video.removeAttribute('data-fermata-zoom');
    attached = video = v;
    moveEl = playerContainer();
    moveEl?.addEventListener('touchmove', onMove, opts);
    if (!v.__fermata) {
      v.__fermata = true;
      v.addEventListener('playing', () => { video = v; wasPlaying = true; cut = false; unmute(v); fullscreen(); });
      v.addEventListener('volumechange', () => { if (!v.paused) unmute(v); });
      // Android WebView pauses video natively when hidden/detached despite visibilitychange suppression.
      v.addEventListener('pause', () => {
        const now = Date.now();
        const hiding = now - hiddenAt < 1500;
        const forced = !v.ended && now - lastTap > 1000 && now - cmdPauseAt > 1000;
        if (forced) pausedAt = now;
        if (!hiding) cut = false;
        if (bg() && hiding && forced) {
          setTimeout(() => resumeBg(v), 0);
        } else {
          wasPlaying = false;
        }
      });
      v.addEventListener('ended', () => { wasPlaying = false; });
      v.addEventListener('error', () => { if (v.error) api.notify('Playback failed: ' + (v.error.message || v.error.code), { error: true }); });
    }
    if (!v.paused) { wasPlaying = true; unmute(v); fullscreen(); }
    if (zoom > 1) applyZoom();
    off = api.player.attach(v, meta);
  };

  const findVideo = () => {
    const id = videoId();
    if (id !== shownId) {
      shownId = id;
      if (fsKey !== id) fsKey = null; // fullscreenchange may have keyed the new video already
    }
    if (attached && !attached.isConnected) detach();
    const v = document.querySelector('#movie_player video.html5-main-video, #shorts-player video.html5-main-video')
      || document.querySelector('video.html5-main-video, #player-container-id video');
    if (v) attach(v);
    if (startId) {
      if (id !== startId || lastTap > startAt || cmdPauseAt > startAt || v?.ended || v?.error || (v && !v.paused && v.readyState >= 3)) {
        startId = '';
      } else if (v?.paused && shown && !realHidden()) {
        // A paused player can be offscreen, out of reach from the car.
        const p = ytPlayer();
        if (!startChecks) {
          v.scrollIntoView({ block: 'center' });
          startChecks++;
        } else if (startChecks === 1 && typeof p?.playVideo === 'function') {
          startChecks++;
          p.playVideo();
        } else if (v.readyState || v.currentSrc) {
          startId = '';
          v.play()?.catch(() => {});
        }
      }
    }
    if (zoom > 1 && video && !video.hasAttribute('data-fermata-zoom')) applyZoom();
    if (settings.autoHighestQuality && !quality) highestQuality();
    skipAd();
  };

  const skipAd = () => {
    if (!settings.skipAds) return;
    const b = document.querySelector('.ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button');
    if (b) return b.click();
    const p = ytPlayer();
    const v = video;
    if (p && v && p.classList.contains('ad-showing') && Number.isFinite(v.duration) && v.duration > 0
      && v.readyState >= 2 && v.currentTime < v.duration - 0.5) v.currentTime = v.duration;
  };

  // Heights of the YouTube quality levels.
  const LEVEL_HEIGHT = { highres: 4320, hd2880: 2880, hd2160: 2160, hd1440: 1440, hd1080: 1080, hd720: 720, large: 480, medium: 360, small: 240, tiny: 144 };
  // The short side of the screen in device pixels: on a car screen, the car display (1280x720 at 209 dpi gives 721,
  // as the CSS size and the density are rounded; hence the slack of 16 pixels below).
  const screenSide = () => Math.round(Math.min(screen.width, screen.height) * (window.devicePixelRatio || 1));

  // The highest level that the screen can show: more is not seen, only downloaded. A screen smaller than every
  // level gets the lowest one.
  const applyHighest = p => {
    if (!p || typeof p.getAvailableQualityLevels !== 'function') return;
    const levels = (p.getAvailableQualityLevels() || []).filter(l => LEVEL_HEIGHT[l]);
    const side = screenSide() + 16;
    const byHeight = (a, b) => LEVEL_HEIGHT[b] - LEVEL_HEIGHT[a];
    const best = levels.filter(l => LEVEL_HEIGHT[l] <= side).sort(byHeight)[0] ?? levels.sort(byHeight).pop();
    if (!best || (p.getPlaybackQuality && p.getPlaybackQuality() === best)) return;
    if (typeof p.setPlaybackQualityRange === 'function') p.setPlaybackQualityRange(best, best);
    else if (typeof p.setPlaybackQuality === 'function') p.setPlaybackQuality(best);
  };

  const highestQuality = () => {
    const p = ytPlayer();
    if (!p || typeof p.addEventListener !== 'function') return;
    quality = { p, h: s => { if (s === 1 || s === 3) applyHighest(ytPlayer() || p); } };
    p.addEventListener('onStateChange', quality.h);
    applyHighest(p);
  };

  const clearQuality = () => {
    if (!quality) return;
    try { quality.p.removeEventListener('onStateChange', quality.h); } catch (e) {}
    quality = null;
  };

  const prevNext = next => {
    const p = ytPlayer();
    const fn = next ? 'nextVideo' : 'previousVideo';
    if (p && typeof p[fn] === 'function') return p[fn]();
    prevNextBtn(next)?.click();
  };

  // The other commands are done by player.attach.
  api.player.on('command', c => {
    if (c.cmd === 'pause' || c.cmd === 'stop') {
      // A pause sent while already paused by hiding, e.g. on car disconnect, is not the user's.
      if (wasPlaying || c.cmd === 'stop') cut = false;
      if (c.cmd === 'stop') startId = '';
      cmdPauseAt = Date.now();
      wasPlaying = false;
    } else if (c.cmd === 'next' || c.cmd === 'prev') prevNext(c.cmd === 'next');
  });
  // progress arrives via evaluateJavascript, which carries user activation for fullscreen on resume.
  api.player.on('progress', () => { if (video && !video.paused) fullscreen(); });

  const configure = s => {
    settings = s || {};
    if (!settings.autoHighestQuality) clearQuality();
    findVideo();
  };

  api.on('settings', configure);
  api.settings.get().then(configure, e => api.log.w('settings.get failed', e));
  setInterval(findVideo, 1000);
})();
