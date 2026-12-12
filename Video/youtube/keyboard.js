(() => {
  // A keyboard of the chosen languages for the text fields of the site on the car screen. The Android Auto keyboard,
  // which the car screen shows for web pages, has Latin letters only and no language switch.
  const api = window.fermata;
  if (!api || window.__fermataCarKeyboard) return;
  window.__fermataCarKeyboard = true;

  let settings = {};

  // fermata.info.car is false on the car screen (Fermata 3.0.0), so the car screen is also told by its size: an
  // Android touch screen in landscape with the short side up to 1100 device pixels and a low density (1280x720 at
  // 209 dpi is 980x552 CSS pixels at 1.306). A stopgap until info.car is right there.
  const onCar = () => {
    if (api.info?.car) return true;
    if (!/android/i.test(String(api.info?.platform ?? navigator.userAgent))) return false;
    if (!matchMedia('(pointer: coarse)').matches) return false;
    const r = window.devicePixelRatio || 1;
    const w = screen.width * r;
    const h = screen.height * r;
    return w > h && h <= 1100 && r < 2;
  };

  // Letter rows of the languages, and the letters that do not fit there, shown with the digits.
  const LAYOUTS = {
    en: ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'],
    ru: ['йцукенгшщзхъ', 'фывапролджэ', 'ячсмитьбюё'],
    uk: ['йцукенгшщзхї', 'фівапролджє', "ячсмитьбюґ'"],
    be: ["йцукенгшўзх'", 'фывапролджэ', 'ячсмітьбюё'],
    de: ['qwertzuiopü', 'asdfghjklöä', 'yxcvbnmß'],
    fr: ['azertyuiop', 'qsdfghjklm', 'wxcvbnéèàçù', 'âêîôûëïüÿœ'],
    es: ['qwertyuiop', 'asdfghjklñ', 'zxcvbnmáéíóú', 'ü'],
    it: ['qwertyuiop', 'asdfghjkl', 'zxcvbnmàèéìòù'],
    pt: ['qwertyuiop', 'asdfghjklç', 'zxcvbnmãõáâéêíóú', 'àô'],
    pl: ['qwertyuiop', 'asdfghjklął', 'zxcvbnmęóśżźćń'],
    cs: ['qwertzuiopú', 'asdfghjklůě', 'yxcvbnmščřžýáíé', 'ďňťó'],
    tr: ['qwertyuıopğü', 'asdfghjklşi', 'zxcvbnmöç'],
  };
  const NUM = ['1234567890', '-/:;()«»"+', '.,?!\'@#&_='];
  // The chosen languages, or those of Fermata and of the phone (the page gets the phone languages), and English.
  const langs = () => {
    const chosen = (settings.keyboardLanguages || []).filter(l => LAYOUTS[l]);
    if (chosen.length) return chosen;
    const own = [api.info?.locale, ...(navigator.languages || [])].map(l => String(l || '').slice(0, 2).toLowerCase());
    return [...new Set([...own.filter(l => LAYOUTS[l] && l !== 'en'), 'en'])];
  };
  const enabled = () => {
    const k = settings.keyboard || 'car';
    return k === 'always' || (k === 'car' && onCar());
  };

  const TEXT = /^(text|search|email|url|tel)$/;
  const isField = el => (el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && TEXT.test(el.type)))
    && !el.readOnly && !el.disabled;
  // The field itself, also inside an open shadow root (the event is retargeted to its host there).
  const fieldOf = e => { const t = e.composedPath()[0]; return isField(t) ? t : null; };

  let lang = null;
  let numbers = false;
  let upper = false;
  let field = null;
  let host = null;
  let root = null;
  let pageTapAt = 0;
  let keyTapAt = 0;

  const setValue = (el, v, inputType, data = null) => {
    if (el.maxLength >= 0 && v.length > el.maxLength) return false;
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
    el.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType, data }));
    return true;
  };
  const caret = el => {
    try { return [el.selectionStart ?? el.value.length, el.selectionEnd ?? el.value.length]; } catch (e) { return [el.value.length, el.value.length]; }
  };
  const place = (el, at) => { try { el.setSelectionRange(at, at); } catch (e) { /* not for this type */ } };
  const live = () => field?.isConnected ? field : (hide(), null);
  const type = text => {
    const el = live();
    if (!el) return;
    const [a, b] = caret(el);
    if (setValue(el, el.value.slice(0, a) + text + el.value.slice(b), 'insertText', text)) place(el, a + text.length);
  };
  const erase = () => {
    const el = live();
    if (!el) return;
    let [a, b] = caret(el);
    if (a === b && a > 0) a -= 1;
    setValue(el, el.value.slice(0, a) + el.value.slice(b), 'deleteContentBackward');
    place(el, a);
  };
  const keyEvent = (el, type) => {
    const e = new KeyboardEvent(type, { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true, composed: true });
    // keyCode/which in the init dictionary are not honoured everywhere; some handlers still test them.
    for (const k of ['keyCode', 'which']) Object.defineProperty(e, k, { get: () => 13 });
    return el.dispatchEvent(e);
  };
  const enter = () => {
    const el = live();
    if (!el) return;
    const down = keyEvent(el, 'keydown');
    const press = keyEvent(el, 'keypress');
    keyEvent(el, 'keyup');
    if (el instanceof HTMLTextAreaElement) {
      if (down && press) type('\n');
      return;
    }
    const form = el.form;
    if (down && press && form) {
      const submit = form.querySelector('button[type=submit], button:not([type]), input[type=submit]');
      if (form.requestSubmit) form.requestSubmit(submit || undefined); else form.submit();
    }
    hide();
  };

  const CSS = `
    :host { all: initial; }
    .kb { position: fixed; left: 0; right: 0; bottom: 0; z-index: 2147483647; background: #1f2023; padding: 6px 4px 8px;
      box-shadow: 0 -2px 8px rgba(0,0,0,.4); font: 20px/1 Roboto, Arial, sans-serif; user-select: none; touch-action: manipulation; }
    .row { display: flex; gap: 5px; margin: 5px 0; }
    button { flex: 1 1 0; min-width: 0; height: 48px; border: 0; border-radius: 6px; background: #3c3e42; color: #fff;
      font: inherit; padding: 0; }
    button:active { background: #5a5d63; }
    .wide { flex-grow: 1.6; }
    .space { flex-grow: 5; }
    .act { background: #2d5bd6; }
    .on { background: #6b6f76; }
  `;

  const key = (label, act, cls = '') => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    if (cls) b.className = cls;
    // Keep the focus where it is: the keys must not take it.
    b.addEventListener('pointerdown', e => e.preventDefault());
    b.addEventListener('mousedown', e => e.preventDefault());
    b.addEventListener('click', e => { e.preventDefault(); act(); });
    return b;
  };

  const render = () => {
    if (!root) return;
    const kb = root.querySelector('.kb');
    kb.textContent = '';
    const list = langs();
    if (!list.includes(lang)) lang = list[0];
    const [r1, r2, r3, extra] = LAYOUTS[lang];
    const rows = numbers ? [...NUM, ...(extra ? [extra] : [])] : [r1, r2, r3];
    rows.forEach((chars, i) => {
      const row = document.createElement('div');
      row.className = 'row';
      const shift = !numbers && i === 2;
      if (shift) row.append(key('⇧', () => { upper = !upper; render(); }, `wide${upper ? ' on' : ''}`));
      for (const c of chars) {
        // ß has no one-letter capital in toUpperCase.
        const ch = upper && c !== 'ß' ? c.toLocaleUpperCase(lang) : c;
        row.append(key(ch, () => { type(ch); if (upper) { upper = false; render(); } }));
      }
      if (shift || (numbers && i === 2)) row.append(key('⌫', erase, 'wide'));
      kb.append(row);
    });
    const last = document.createElement('div');
    last.className = 'row';
    const next = list[(list.indexOf(lang) + 1) % list.length];
    last.append(
      key(numbers ? (/[а-яіїєґў]/.test(r1) ? 'АБВ' : 'ABC') : '123', () => { numbers = !numbers; render(); }, 'wide'),
      ...(list.length > 1 ? [key(next.toUpperCase(), () => { lang = next; numbers = false; upper = false; render(); }, 'wide')] : []),
      key(' ', () => type(' '), 'space'),
      key('⌄', () => hide(), 'wide'),
      key('⏎', enter, 'wide act'),
    );
    kb.append(last);
  };

  const OUTLINE = 'data-fermata-kb-target';
  const show = el => {
    if (field && field !== el) field.removeAttribute(OUTLINE);
    field = el;
    el.setAttribute(OUTLINE, '');
    if (!document.getElementById('fermata-car-keyboard-style')) {
      const st = document.createElement('style');
      st.id = 'fermata-car-keyboard-style';
      st.textContent = `[${OUTLINE}] { outline: 2px solid #2d5bd6 !important; outline-offset: 1px; }`;
      (document.head || document.documentElement).append(st);
    }
    if (!host) {
      host = document.createElement('div');
      host.id = 'fermata-car-keyboard';
      root = host.attachShadow({ mode: 'closed' });
      const st = document.createElement('style');
      st.textContent = CSS;
      const kb = document.createElement('div');
      kb.className = 'kb';
      root.append(st, kb);
      // The taps on the keys are not the page's: its "tap outside" handlers must not see them.
      for (const t of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend', 'click'])
        host.addEventListener(t, e => e.stopPropagation());
    }
    if (!host.isConnected) document.documentElement.append(host);
    place(el, el.value.length);
    render();
    el.scrollIntoView({ block: 'nearest' });
  };
  function hide() {
    if (field) {
      field.removeAttribute(OUTLINE);
      field.dispatchEvent(new Event('change', { bubbles: true }));
    }
    field = null;
    host?.remove();
  }

  // A tap on a field, or on a button that opens one, shows the keyboard. The field gets no focus: Fermata opens the
  // Android Auto keyboard for a focused field of the page after a tap. inputmode=none, set before the focus, keeps
  // the system keyboard away meanwhile. Focus with no tap (a hardware keyboard, a rotary controller) is left alone,
  // except just after a key of this keyboard, when the site focuses the field again (after a search).
  document.addEventListener('pointerdown', e => {
    const path = e.composedPath();
    if (host && path.includes(host)) {
      keyTapAt = Date.now();
      return;
    }
    pageTapAt = Date.now();
    const el = fieldOf(e);
    if (el && enabled()) el.setAttribute('inputmode', 'none');
    if (field && !path.includes(field)) hide();
  }, true);
  document.addEventListener('focusin', e => {
    const el = fieldOf(e);
    if (!el || !enabled()) return;
    const now = Date.now();
    if (now - pageTapAt < 800) show(el);
    else if (now - keyTapAt >= 2000) return;
    el.blur();
  }, true);

  const onSettings = s => {
    settings = s || {};
    if (!enabled()) hide();
    else if (host?.isConnected) render();
  };
  api.on('settings', onSettings);
  api.settings.get().then(onSettings, e => api.log.w('settings.get failed', e));
})();
