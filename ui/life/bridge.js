/* The tab „Leben“ (formerly the app Life Studio) runs in a frame inside Plan Studio. This file comes first:
   - it uses Plan Studio's connection to Rust (the frame's own may be missing) and asks for the commands Plan Studio has
     under the same name (texts, export_file, import_file) as life_*;
   - it marks the page as embedded (html.embedded): Plan Studio shows the title bar, the tool rail and the status bar;
   - it follows Plan Studio's theme, layout and language as soon as they change there. */
(() => {
  'use strict';
  const host = window.parent !== window ? window.parent : null;
  const T = (host && host.__TAURI__) || window.__TAURI__;
  window.LIFE_EMBEDDED = !!host;
  if (host) document.documentElement.classList.add('embedded');
  if (!T) return;
  const RENAME = {texts: 'life_texts', export_file: 'life_export_file', import_file: 'life_import_file'};
  const invoke = (cmd, args, opts) => T.core.invoke(RENAME[cmd] || cmd, args, opts);
  const mine = {...T, core: {...T.core, invoke}};
  try { window.__TAURI__ = mine; } catch (e) {}
  if (window.__TAURI__ !== mine) try { Object.defineProperty(window, '__TAURI__', {value: mine, configurable: true, writable: true}); } catch (e) {}
  if (!host) return;
  // Theme, layout and language: take over what Plan Studio's window shows (and read shared.json again).
  const root = document.documentElement, top = host.document.documentElement;
  const copy = () => {
    for (const a of [...root.attributes]) if (/^data-(theme|layout|l-)/.test(a.name) && !top.hasAttribute(a.name)) root.removeAttribute(a.name);
    for (const a of [...top.attributes]) if (/^data-(theme|layout|l-)/.test(a.name)) root.setAttribute(a.name, a.value);
  };
  // The theme's colors as Plan Studio defines them (its CSS variables), so a theme this page doesn't know looks right too.
  let set = [];
  const colors = () => {
    const th = top.dataset.theme || 'dark', want = `[data-theme="${th}"]`, vars = {};
    for (const sheet of host.document.styleSheets) {
      let rules; try { rules = sheet.cssRules; } catch (e) { continue; }
      for (const r of rules) {
        if (!r.selectorText || !r.style || !r.selectorText.split(',').some(x => x.trim() === want)) continue;
        for (const p of r.style) if (p.startsWith('--')) vars[p] = r.style.getPropertyValue(p);
      }
    }
    for (const p of set) root.style.removeProperty(p);
    set = Object.keys(vars);
    for (const p of set) root.style.setProperty(p, vars[p]);
  };
  copy(); colors();
  let later = 0;
  new MutationObserver(() => {
    copy(); colors();
    clearTimeout(later);
    later = setTimeout(() => { if (window.Shared) window.Shared.pull(); }, 250);
  }).observe(top, {attributes: true});
})();
