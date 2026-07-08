// Clean Recipe — frontend logic. Talks to /api/recipe, renders a tidy, cookable recipe card.
(() => {
  'use strict';

  const API = './api/recipe';
  const HISTORY_KEY = 'cleanRecipe.history.v1';
  const MAX_HISTORY = 12;

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const els = {
    form: $('#searchForm'),
    input: $('#urlInput'),
    submit: $('#submitBtn'),
    paste: $('#pasteBtn'),
    empty: $('#emptyState'),
    loading: $('#loadingState'),
    error: $('#errorState'),
    errorMsg: $('#errorMsg'),
    errorLink: $('#errorLink'),
    errorRetry: $('#errorRetry'),
    recipe: $('#recipe'),
    historyBtn: $('#historyBtn'),
    awakeBtn: $('#awakeBtn'),
    sheet: $('#historySheet'),
    historyList: $('#historyList'),
    historyClear: $('#historyClear'),
    brand: $('.brand'),
  };

  const state = { wakeLock: null, awakeWanted: false, ingredients: [], factor: 1, checked: new Set() };

  /* ----------------------------------------------------------- view switch */
  function showView(name) {
    for (const [k, el] of Object.entries({ empty: els.empty, loading: els.loading, error: els.error, recipe: els.recipe })) {
      el.hidden = k !== name;
    }
  }

  /* ----------------------------------------------------------- load + render */
  async function loadRecipe(rawUrl, opts = {}) {
    const url = (rawUrl || '').trim();
    if (!url) { els.input.focus(); return; }

    els.submit.disabled = true;
    els.submit.textContent = 'Cleaning…';
    showView('loading');
    if (!opts.silent) els.brand.focus?.(); // move focus off input on mobile keyboards
    window.scrollTo({ top: 0, behavior: 'smooth' });

    try {
      const res = await fetch(`${API}?url=${encodeURIComponent(url)}`);
      let data;
      try { data = await res.json(); } catch { throw new Error('bad-json'); }

      if (!res.ok || !data) {
        showError(data?.error || `Couldn't load that recipe (status ${res.status}).`, url);
        return;
      }
      if (data.ok === false) {
        showError(data.error || "Couldn't find a structured recipe on this page.", url, data.title);
        return;
      }
      renderRecipe(data);
      saveHistory(data);
    } catch (e) {
      showError("Network hiccup — check your connection and try again.", url);
    } finally {
      els.submit.disabled = false;
      els.submit.textContent = 'Clean it';
    }
  }

  function renderRecipe(data) {
    const r = data.recipe;
    document.title = r.name ? `${r.name} · Clean Recipe` : 'Clean Recipe';

    const byline = [r.author && `by ${esc(r.author)}`, `<a href="${esc(data.url)}" target="_blank" rel="noopener">${esc(data.host)}</a>`]
      .filter(Boolean).join(' · ');

    const stats = [
      r.totalTime && ['Total time', r.totalTime],
      r.prepTime && ['Prep', r.prepTime],
      r.cookTime && ['Cook', r.cookTime],
      r.yield && ['Serves', r.yield],
      r.rating && ['Rating', r.rating],
      r.cuisine && ['Cuisine', r.cuisine],
    ].filter(Boolean)
      .map(([l, v]) => `<div class="stat"><dt>${esc(l)}</dt><dd>${esc(v)}</dd></div>`).join('');

    const hero = r.image
      ? `<div class="recipe-hero"><img src="${esc(r.image)}" alt="${esc(r.name || 'recipe')}" referrerpolicy="no-referrer" loading="lazy" /></div>`
      : '';

    els.recipe.innerHTML = `
      ${hero}
      <h1 class="recipe-title">${esc(r.name || data.title || 'Recipe')}</h1>
      ${byline ? `<p class="recipe-byline">${byline}</p>` : ''}
      ${stats ? `<dl class="stats">${stats}</dl>` : ''}
      ${r.description ? `<p class="recipe-desc">${esc(r.description)}</p>` : ''}
      <section id="ingredientsSection"></section>
      <section id="methodSection"></section>
      <div class="recipe-foot">
        <span class="src">Recipe from <a href="${esc(data.url)}" target="_blank" rel="noopener">${esc(data.host)}</a></span>
        <div class="actions">
          <button class="chip" id="shareBtn" type="button">Share</button>
          <button class="chip" id="printBtn" type="button">Print</button>
        </div>
      </div>`;

    state.ingredients = r.ingredients || [];
    state.factor = 1;
    state.checked = new Set();
    renderIngredients();
    renderMethod(r.instructions || []);
    showView('recipe');

    const img = $('.recipe-hero img');
    if (img) img.addEventListener('error', () => { img.parentElement.remove(); }, { once: true });

    $('#printBtn').addEventListener('click', () => window.print());
    $('#shareBtn').addEventListener('click', share);
  }

  function renderIngredients() {
    const sec = $('#ingredientsSection');
    const items = state.ingredients;
    if (!items.length) { sec.innerHTML = ''; return; }
    sec.innerHTML = `
      <div class="section-head">
        <h2>Ingredients</h2>
        <div class="ing-controls">
          <label class="scale"><span>Scale</span>
            <select id="scaleSelect" aria-label="Scale recipe">
              <option value="0.5">½×</option>
              <option value="1">1×</option>
              <option value="2">2×</option>
              <option value="3">3×</option>
              <option value="4">4×</option>
            </select>
          </label>
          <button class="toggle-all" type="button" data-toggle="ingredients">Check all</button>
        </div>
      </div>
      <ul class="ingredients"></ul>`;
    const sel = $('#scaleSelect');
    sel.value = String(state.factor);
    sel.addEventListener('change', onScale);
    const ul = $('.ingredients', sec);
    ul.append(...items.map((text, i) => {
      const li = row('ingredient', scaleIngredient(text, state.factor));
      li.dataset.idx = i;
      if (state.checked.has(i)) markChecked(li, true);
      return li;
    }));
    updateToggleAllLabel();
  }

  function onScale(e) {
    state.factor = parseFloat(e.target.value);
    if (!state.factor || !isFinite(state.factor)) state.factor = 1;
    renderIngredients(); // re-renders scaled amounts, keeps checked items
  }

  function markChecked(li, on) {
    li.classList.toggle('checked', on);
    li.setAttribute('aria-pressed', on ? 'true' : 'false');
  }

  function updateToggleAllLabel() {
    const btn = $('[data-toggle="ingredients"]', els.recipe);
    if (!btn) return;
    const items = $$('.ingredient', els.recipe);
    const allOn = items.length > 0 && items.every((i) => i.classList.contains('checked'));
    btn.textContent = allOn ? 'Uncheck all' : 'Check all';
  }

  function renderMethod(steps) {
    const sec = $('#methodSection');
    if (!steps.length) { sec.innerHTML = ''; return; }
    sec.innerHTML = `
      <div class="section-head"><h2>Method</h2></div>
      <ol class="method"></ol>`;
    const ol = $('.method', sec);
    let n = 0;
    for (const s of steps) {
      if (s.type === 'section') {
        const h = document.createElement('li');
        h.className = 'step-section';
        h.textContent = s.name;
        ol.append(h);
        n = 0; // restart numbering under each heading
      } else {
        n++;
        const li = row('step', s.text);
        $('.num', li).dataset.num = n;
        $('.num', li).textContent = n;
        ol.append(li);
      }
    }
  }

  // Build a tappable row. type ∈ {'ingredient','step'}.
  function row(type, text) {
    const li = document.createElement('li');
    li.className = type;
    li.setAttribute('role', 'button');
    li.setAttribute('tabindex', '0');
    li.setAttribute('aria-pressed', 'false');
    if (type === 'ingredient') {
      li.innerHTML = `<span class="dot" aria-hidden="true"></span><span class="txt"></span>`;
    } else {
      li.innerHTML = `<span class="num" aria-hidden="true"></span><span class="body"></span>`;
    }
    li.querySelector('.txt, .body').textContent = text;
    return li;
  }

  // Delegated toggling for ingredients, steps, and "check all".
  els.recipe.addEventListener('click', (e) => {
    const allBtn = e.target.closest('[data-toggle="ingredients"]');
    if (allBtn) {
      const items = $$('.ingredient', els.recipe);
      const turnOn = !items.every((i) => i.classList.contains('checked'));
      items.forEach((li) => {
        markChecked(li, turnOn);
        const idx = +li.dataset.idx;
        if (turnOn) state.checked.add(idx); else state.checked.delete(idx);
      });
      updateToggleAllLabel();
      return;
    }
    const step = e.target.closest('.step');
    if (step) { toggleRow(step, !step.classList.contains('done')); return; }
    const ing = e.target.closest('.ingredient');
    if (ing) {
      const idx = +ing.dataset.idx;
      const turnOn = !ing.classList.contains('checked');
      markChecked(ing, turnOn);
      if (turnOn) state.checked.add(idx); else state.checked.delete(idx);
      updateToggleAllLabel();
    }
  });
  els.recipe.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const li = e.target.closest('.ingredient, .step');
    if (li) { e.preventDefault(); li.click(); }
  });

  function toggleRow(li, on) {
    const isStep = li.classList.contains('step');
    const cls = isStep ? 'done' : 'checked';
    li.classList.toggle(cls, on);
    li.setAttribute('aria-pressed', on ? 'true' : 'false');
    if (isStep) {
      const num = $('.num', li);
      num.textContent = on ? '✓' : num.dataset.num;
    }
  }

  /* ----------------------------------------------------------- errors */
  function showError(message, url, title) {
    document.title = 'Clean Recipe';
    els.errorMsg.textContent = message;
    if (url) { els.errorLink.hidden = false; els.errorLink.href = url; }
    else els.errorLink.hidden = true;
    showView('error');
  }
  els.errorRetry.addEventListener('click', () => loadRecipe(els.input.value));

  /* ----------------------------------------------------------- history */
  function getHistory() { try { return JSON.parse(localStorage.getItem(HISTORY_KEY)) || []; } catch { return []; } }
  function saveHistory(data) {
    const r = data.recipe;
    const list = getHistory().filter((h) => h.url !== data.url);
    list.unshift({ name: r.name || data.title || data.host, url: data.url, host: data.host, image: r.image || '', ts: Date.now() });
    localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, MAX_HISTORY)));
  }
  function renderHistory() {
    const list = getHistory();
    els.historyList.innerHTML = '';
    if (!list.length) {
      els.historyList.innerHTML = `<li class="history-empty">No recipes yet — paste a link to get started.</li>`;
      return;
    }
    els.historyList.append(...list.map((h) => {
      const li = document.createElement('li');
      li.className = 'history-item';
      li.setAttribute('role', 'button');
      li.tabIndex = 0;
      const thumb = h.image
        ? `<img class="history-thumb" src="${esc(h.image)}" alt="" referrerpolicy="no-referrer" />`
        : `<span class="history-thumb fallback"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 11h16a8 8 0 0 1-16 0Z"/></svg></span>`;
      li.innerHTML = `${thumb}<span class="history-meta"><span class="t">${esc(h.name)}</span><span class="h">${esc(h.host)}</span></span>`;
      const go = () => { closeHistory(); els.input.value = h.url; loadRecipe(h.url); };
      li.addEventListener('click', go);
      li.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
      return li;
    }));
  }
  function openHistory() { renderHistory(); els.sheet.hidden = false; els.historyBtn.setAttribute('aria-expanded', 'true'); }
  function closeHistory() { els.sheet.hidden = true; els.historyBtn.setAttribute('aria-expanded', 'false'); }
  els.historyBtn.addEventListener('click', () => (els.sheet.hidden ? openHistory() : closeHistory()));
  els.historyClear.addEventListener('click', () => { localStorage.removeItem(HISTORY_KEY); renderHistory(); });
  $$('.sheet [data-close-history], .sheet-backdrop').forEach((el) => el.addEventListener('click', closeHistory));

  /* ----------------------------------------------------------- wake lock */
  async function setAwake(on) {
    state.awakeWanted = on;
    els.awakeBtn.setAttribute('aria-pressed', String(on));
    if (!on) { if (state.wakeLock) { await state.wakeLock.release().catch(() => {}); state.wakeLock = null; } return; }
    if (!('wakeLock' in navigator)) { els.awakeBtn.title = 'Screen wake-lock not supported on this browser'; return; }
    try { state.wakeLock = await navigator.wakeLock.request('screen'); state.wakeLock.addEventListener('release', () => { state.wakeLock = null; }); }
    catch { /* user denied or unsupported — ignore */ }
  }
  els.awakeBtn.addEventListener('click', () => setAwake(!state.awakeWanted));
  // Re-acquire if the tab comes back visible and the user still wants it on.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.awakeWanted && !state.wakeLock) setAwake(true);
  });

  /* ----------------------------------------------------------- paste + share */
  els.paste.addEventListener('click', async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) { els.input.value = text.trim(); loadRecipe(text); }
      else els.input.focus();
    } catch { els.input.focus(); /* clipboard blocked — let user paste manually */ }
  });

  async function share() {
    const url = location.origin + location.pathname + '?url=' + encodeURIComponent(els.input.value);
    try {
      if (navigator.share) await navigator.share({ title: document.title, url });
      else { await navigator.clipboard.writeText(url); flashShare('Copied!'); }
    } catch { /* user cancelled share — ignore */ }
  }
  function flashShare(msg) {
    const b = $('#shareBtn'); if (!b) return;
    const old = b.textContent; b.textContent = msg;
    setTimeout(() => { b.textContent = old; }, 1500);
  }

  /* ----------------------------------------------------------- wiring */
  els.form.addEventListener('submit', (e) => { e.preventDefault(); loadRecipe(els.input.value); });
  els.brand.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
  $$('.example').forEach((b) => b.addEventListener('click', () => { els.input.value = b.dataset.url; loadRecipe(b.dataset.url); }));

  // ?url=... deep link, so shared links open straight to the recipe.
  const deep = new URLSearchParams(location.search).get('url');
  if (deep) { els.input.value = deep; loadRecipe(deep, { silent: true }); }
})();
