(function () {
  'use strict';

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => [...document.querySelectorAll(sel)];
  const wn = new WordNet();
  let guide = null;

  /* ---------- boot ---------- */
  async function boot() {
    try {
      const [, g] = await Promise.all([
        wn.load('data/wordnet.json.gz'),
        fetch('data/guide.json').then((r) => r.json())
      ]);
      guide = g;
    } catch (e) {
      $('#loadingText').textContent = 'Could not load data: ' + e.message;
      return;
    }
    $('#loading').hidden = true;
    $('#tab-lookup').hidden = false;
    const s = wn.stats();
    $('#footStats').textContent =
      s.words.toLocaleString() + ' words · ' + s.senses.toLocaleString() + ' senses';
    wireTabs();
    wireLookup();
    wireReword();
    renderGuide();
    wireGuideSearch();
    registerSW();
    $('#searchInput').focus();
  }

  /* ---------- tabs ---------- */
  function wireTabs() {
    $$('.tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        $$('.tab').forEach((b) => b.classList.toggle('is-active', b === btn));
        const id = btn.dataset.tab;
        $$('.panel').forEach((p) => {
          const on = p.id === 'tab-' + id;
          p.classList.toggle('is-active', on);
          p.hidden = !on;
        });
      });
    });
  }

  /* ---------- thesaurus / dictionary ---------- */
  function wireLookup() {
    const input = $('#searchInput');
    const sugg = $('#suggestions');
    let activeIdx = -1;

    const runSearch = (term) => {
      sugg.hidden = true;
      renderLookup(term);
    };

    input.addEventListener('input', () => {
      const v = input.value.trim();
      if (v.length < 2) { sugg.hidden = true; return; }
      const list = wn.suggest(v, 10);
      if (!list.length) { sugg.hidden = true; return; }
      activeIdx = -1;
      sugg.innerHTML = '';
      list.forEach((w) => {
        const b = document.createElement('button');
        b.textContent = w;
        b.addEventListener('click', () => { input.value = w; runSearch(w); });
        sugg.appendChild(b);
      });
      sugg.hidden = false;
    });

    input.addEventListener('keydown', (e) => {
      const btns = $$('#suggestions button');
      if (e.key === 'Enter') {
        e.preventDefault();
        if (activeIdx >= 0 && btns[activeIdx]) btns[activeIdx].click();
        else runSearch(input.value.trim());
      } else if (e.key === 'ArrowDown' && btns.length) {
        e.preventDefault(); activeIdx = Math.min(activeIdx + 1, btns.length - 1); paint(btns);
      } else if (e.key === 'ArrowUp' && btns.length) {
        e.preventDefault(); activeIdx = Math.max(activeIdx - 1, 0); paint(btns);
      } else if (e.key === 'Escape') { sugg.hidden = true; }
    });
    function paint(btns) { btns.forEach((b, i) => b.classList.toggle('active', i === activeIdx)); }

    document.addEventListener('click', (e) => {
      if (!sugg.contains(e.target) && e.target !== input) sugg.hidden = true;
    });
  }

  function renderLookup(term) {
    const box = $('#lookupResults');
    term = (term || '').trim();
    if (!term) { box.innerHTML = ''; return; }
    const senses = wn.lookup(term);
    if (!senses.length) {
      const near = wn.suggest(term, 8);
      box.innerHTML =
        '<div class="empty">No entry for <b>' + esc(term) + '</b>.' +
        (near.length ? '<div class="chips" style="justify-content:center;margin-top:14px">' +
          near.map((w) => chip(w)).join('') + '</div>' : '') + '</div>';
      bindChips(box);
      return;
    }
    const card = document.createElement('div');
    card.className = 'card';
    card.innerHTML = '<div class="word-head"><h2>' + esc(term) + '</h2></div>';
    senses.forEach((s) => {
      const el = document.createElement('div');
      el.className = 'sense';
      let html = '<span class="pos-badge">' + s.posLabel + '</span> ' +
        '<p class="def" style="display:inline"> ' + esc(s.definition) + '</p>';
      if (s.examples.length) html += '<p class="ex">“' + esc(s.examples[0]) + '”</p>';
      if (s.synonyms.length) {
        html += '<div class="label-mini">Synonyms</div><div class="chips">' +
          s.synonyms.map((w) => chip(w)).join('') + '</div>';
      }
      if (s.similar.length) {
        html += '<div class="label-mini">Related</div><div class="chips">' +
          s.similar.slice(0, 24).map((w) => chip(w)).join('') + '</div>';
      }
      if (s.antonyms.length) {
        html += '<div class="label-mini">Antonyms</div><div class="chips">' +
          s.antonyms.map((w) => chip(w, 'ant')).join('') + '</div>';
      }
      el.innerHTML = html;
      card.appendChild(el);
    });
    box.innerHTML = '';
    box.appendChild(card);
    bindChips(box);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function chip(w, cls) {
    return '<button class="chip ' + (cls || '') + '" data-word="' + esc(w) + '">' + esc(w) + '</button>';
  }
  function bindChips(scope) {
    scope.querySelectorAll('.chip').forEach((c) => {
      c.addEventListener('click', () => {
        $('#searchInput').value = c.dataset.word;
        renderLookup(c.dataset.word);
      });
    });
  }

  /* ---------- reword ---------- */
  function wireReword() {
    const quick = $('#quickWord');
    const broaden = $('#broaden');
    const run = () => renderQuick(quick.value.trim(), broaden.checked);
    quick.addEventListener('input', debounce(run, 120));
    broaden.addEventListener('change', run);

    $('#tokenizeBtn').addEventListener('click', tokenizePrompt);
    $('#variationsBtn').addEventListener('click', suggestVariations);
    $('#copyPromptBtn').addEventListener('click', () => {
      copyText($('#promptBox').value); toast('Prompt copied');
    });
  }

  function renderQuick(term, broaden) {
    const box = $('#quickResults');
    if (!term) { box.innerHTML = ''; return; }
    const groups = wn.synonymsBySense(term, broaden);
    if (!groups.length) {
      const near = wn.suggest(term, 8);
      box.innerHTML = '<div class="empty" style="padding:20px 0">No alternatives for <b>' +
        esc(term) + '</b>.' + (near.length ? '<br><span style="font-size:13px">Try: ' +
        near.slice(0, 6).map(esc).join(', ') + '</span>' : '') + '</div>';
      return;
    }
    const total = new Set(groups.flatMap((g) => g.words)).size;
    let html = '<div class="label-mini">' + total + ' ways to say “' + esc(term) + '”</div>';
    groups.forEach((g) => {
      html += '<div class="card" style="padding:12px 14px">' +
        '<div style="font-size:13px;color:var(--text-dim);margin-bottom:6px">' +
        '<span class="pos-badge">' + g.pos + '</span> ' + esc(g.definition) + '</div>' +
        '<div class="chips">' + g.words.map((w) => chipCopy(w)).join('') + '</div></div>';
    });
    box.innerHTML = html;
    box.querySelectorAll('.chip').forEach((c) =>
      c.addEventListener('click', () => { copyText(c.dataset.word); toast('“' + c.dataset.word + '” copied'); }));
  }
  function chipCopy(w) {
    return '<button class="chip" data-word="' + esc(w) + '" title="Tap to copy">' + esc(w) + '</button>';
  }

  // Tokenize the prompt into clickable words for in-place swapping.
  let promptTokens = [];
  function tokenizePrompt() {
    const text = $('#promptBox').value;
    $('#swapPanel').hidden = true;
    $('#variations').innerHTML = '';
    // split keeping delimiters (spaces & punctuation) so we can reassemble
    promptTokens = text.split(/(\b[a-zA-Z][a-zA-Z'-]*\b)/g).map((t, i) => ({
      text: t,
      isWord: /^[a-zA-Z][a-zA-Z'-]*$/.test(t),
      idx: i,
      swapped: false
    }));
    paintTokens();
  }

  function paintTokens() {
    const box = $('#tokenized');
    box.innerHTML = '';
    promptTokens.forEach((t) => {
      if (!t.isWord) {
        box.appendChild(document.createTextNode(t.text));
        return;
      }
      const has = wn.has(t.text);
      const span = document.createElement('span');
      span.className = 'tok' + (has ? ' word' : '') + (t.swapped ? ' swapped' : '');
      span.textContent = t.text;
      if (has) span.addEventListener('click', () => openSwap(t, span));
      box.appendChild(span);
    });
  }

  function openSwap(token, span) {
    $$('.tok.active').forEach((s) => s.classList.remove('active'));
    span.classList.add('active');
    const panel = $('#swapPanel');
    const groups = wn.synonymsBySense(token.text, $('#broaden').checked);
    let html = '<div class="swap-head"><strong>Replace “' + esc(token.text) +
      '”</strong><button class="close-x" aria-label="close">×</button></div>';
    if (!groups.length) {
      html += '<div style="color:var(--text-dim);font-size:14px">No alternatives found for this word.</div>';
    } else {
      groups.forEach((g) => {
        html += '<div class="label-mini">' + g.pos + ' — ' + esc(truncate(g.definition, 60)) + '</div>' +
          '<div class="chips">' + g.words.map((w) =>
            '<button class="chip" data-swap="' + esc(w) + '">' + esc(w) + '</button>').join('') + '</div>';
      });
    }
    panel.innerHTML = html;
    panel.hidden = false;
    panel.querySelector('.close-x').addEventListener('click', () => {
      panel.hidden = true; span.classList.remove('active');
    });
    panel.querySelectorAll('[data-swap]').forEach((b) =>
      b.addEventListener('click', () => {
        const repl = b.dataset.swap;
        // preserve capitalization of original
        token.text = matchCase(token.text, repl);
        token.swapped = true;
        applyTokensToPrompt();
        paintTokens();
        panel.hidden = true;
        toast('Swapped to “' + repl + '”');
      }));
    panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function applyTokensToPrompt() {
    $('#promptBox').value = promptTokens.map((t) => t.text).join('');
  }

  // Generate N reworded variations by swapping a few content words at random.
  function suggestVariations() {
    const text = $('#promptBox').value.trim();
    if (!text) { toast('Type a prompt first'); return; }
    const tokens = text.split(/(\b[a-zA-Z][a-zA-Z'-]*\b)/g);
    const wordPositions = [];
    tokens.forEach((t, i) => {
      if (/^[a-zA-Z][a-zA-Z'-]*$/.test(t) && t.length > 3 && !STOP.has(t.toLowerCase())) {
        const syns = wn.variantSynonyms(t);
        if (syns.length) wordPositions.push({ i, word: t, syns });
      }
    });
    const box = $('#variations');
    if (!wordPositions.length) {
      box.innerHTML = '<div class="empty" style="padding:20px 0">No confidently-swappable words found. Use “Break into words” to swap by exact meaning.</div>';
      return;
    }
    const variants = [];
    for (let v = 0; v < 3; v++) {
      const parts = tokens.slice();
      const changed = [];
      // deterministic-ish spread: each variant favors different positions
      const picks = pickSpread(wordPositions, v, Math.min(3, wordPositions.length));
      picks.forEach((wp) => {
        const choice = wp.syns[(v + wp.i) % wp.syns.length];
        if (choice && choice.toLowerCase() !== wp.word.toLowerCase()) {
          parts[wp.i] = matchCase(wp.word, choice);
          changed.push(parts[wp.i]);
        }
      });
      variants.push({ text: parts.join(''), changed });
    }
    // de-dup identical variants
    const seen = new Set();
    box.innerHTML = '<div class="label-mini" style="margin-top:0">Draft rewordings — highlighted words were swapped; review before use</div>';
    variants.forEach((vr) => {
      if (seen.has(vr.text) || vr.text === text) return;
      seen.add(vr.text);
      const div = document.createElement('div');
      div.className = 'variation';
      let disp = esc(vr.text);
      vr.changed.forEach((c) => {
        disp = disp.replace(new RegExp('\\b' + escRe(esc(c)) + '\\b'), '<mark>' + esc(c) + '</mark>');
      });
      div.innerHTML = disp + '<button class="copy-mini">copy</button>';
      div.querySelector('.copy-mini').addEventListener('click', () => { copyText(vr.text); toast('Variation copied'); });
      box.appendChild(div);
    });
    if (!box.children.length) box.innerHTML = '<div class="empty" style="padding:20px 0">Couldn\'t find distinct variations — try “Break into words” to swap manually.</div>';
  }

  function pickSpread(arr, offset, n) {
    if (arr.length <= n) return arr;
    const out = [];
    const step = Math.floor(arr.length / n) || 1;
    for (let k = 0; k < n; k++) out.push(arr[(offset + k * step) % arr.length]);
    return out;
  }

  /* ---------- guide ---------- */
  function renderGuide(filter) {
    const box = $('#guideResults');
    if (!guide) return;
    const f = (filter || '').trim().toLowerCase();
    const groups = {};
    guide.sections.forEach((sec) => {
      if (f) {
        const hay = (sec.title + ' ' + sec.body + ' ' + (sec.tags || []).join(' ') + ' ' + sec.group).toLowerCase();
        if (!hay.includes(f)) return;
      }
      (groups[sec.group] || (groups[sec.group] = [])).push(sec);
    });
    const keys = Object.keys(groups);
    if (!keys.length) { box.innerHTML = '<div class="empty">No guide entries match “' + esc(filter) + '”.</div>'; return; }
    let html = '';
    keys.forEach((g) => {
      html += '<div class="guide-group-title">' + esc(g) + '</div>';
      groups[g].forEach((sec) => {
        const open = f ? ' open' : '';
        html += '<details class="guide-card"' + open + '><summary>' + esc(sec.title) + '</summary>' +
          '<div class="guide-body">' + mdParagraphs(sec.body) +
          (sec.example ? '<div class="guide-example"><b>Example</b><code>' + esc(sec.example) + '</code></div>' : '') +
          '</div></details>';
      });
    });
    box.innerHTML = html;
  }
  function wireGuideSearch() {
    $('#guideSearch').addEventListener('input', debounce((e) => renderGuide(e.target.value), 120));
  }

  /* ---------- install / SW ---------- */
  let deferredPrompt = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    $('#installBtn').hidden = false;
  });
  $('#installBtn').addEventListener('click', async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    deferredPrompt = null;
    $('#installBtn').hidden = true;
  });
  window.addEventListener('appinstalled', () => { $('#installBtn').hidden = true; });

  function registerSW() {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
  }

  /* ---------- helpers ---------- */
  const STOP = new Set(('the a an of in on at to and or with for from by as is are be of shot photo image of ' +
    'style very highly detailed background foreground into over under near this that').split(/\s+/));

  function esc(s) { return String(s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  function escRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function truncate(s, n) { return s.length > n ? s.slice(0, n - 1) + '…' : s; }
  function matchCase(orig, repl) {
    if (orig[0] === orig[0].toUpperCase() && orig.slice(1) === orig.slice(1).toLowerCase())
      return repl.charAt(0).toUpperCase() + repl.slice(1);
    if (orig === orig.toUpperCase() && orig.length > 1) return repl.toUpperCase();
    return repl;
  }
  function mdParagraphs(text) {
    return text.split('\n').filter((l) => l.trim()).map((line) => {
      let l = esc(line).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
        .replace(/`([^`]+)`/g, '<code>$1</code>');
      if (/^\d+\.\s/.test(line) || /^[-•]\s/.test(line)) {
        l = l.replace(/^(\d+\.|[-•])\s/, '');
        return '<p style="margin-left:14px;text-indent:-14px">• ' + l + '</p>';
      }
      return '<p>' + l + '</p>';
    }).join('');
  }
  function debounce(fn, ms) { let t; return function (...a) { clearTimeout(t); t = setTimeout(() => fn.apply(this, a), ms); }; }
  function copyText(t) {
    if (navigator.clipboard) navigator.clipboard.writeText(t).catch(() => fallbackCopy(t));
    else fallbackCopy(t);
  }
  function fallbackCopy(t) {
    const ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta);
    ta.select(); try { document.execCommand('copy'); } catch (e) {} document.body.removeChild(ta);
  }
  let toastTimer;
  function toast(msg) {
    let el = $('.toast');
    if (!el) { el = document.createElement('div'); el.className = 'toast'; document.body.appendChild(el); }
    el.textContent = msg; el.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 1600);
  }

  boot();
})();
