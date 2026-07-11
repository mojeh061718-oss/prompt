/*
 * Offline WordNet engine.
 * Loads data/wordnet.json.gz, decompresses in-browser, and answers
 * definition / synonym / antonym / related queries fully offline.
 */
(function () {
  'use strict';

  const POS_LABEL = { n: 'noun', v: 'verb', a: 'adjective', r: 'adverb' };
  const REL = { ANTONYM: 0, SIMILAR: 1, ALSO_SEE: 2, DERIVED: 3 };

  // WordNet-style morphological detachment rules (lightweight "morphy").
  const RULES = [
    // suffix, replacement, applicable POS set
    ['ing', '', 'v'], ['ing', 'e', 'v'],
    ['ed', '', 'v'], ['ed', 'e', 'v'],
    ['s', '', 'nv'], ['es', '', 'nv'], ['es', 'e', 'nv'],
    ['ies', 'y', 'nv'], ['ves', 'f', 'n'], ['ves', 'fe', 'n'],
    ['ses', 's', 'n'], ['xes', 'x', 'n'], ['zes', 'z', 'n'],
    ['ches', 'ch', 'n'], ['shes', 'sh', 'n'], ['men', 'man', 'n'],
    ['er', '', 'a'], ['er', 'e', 'a'], ['est', '', 'a'], ['est', 'e', 'a'],
    ['ly', '', 'r']
  ];

  class WordNet {
    constructor() {
      this.s = null; // synsets
      this.i = null; // index: word -> [synsetId]
      this.ready = false;
      this._keys = null; // sorted lemma list, built lazily for suggestions
    }

    async load(url, onProgress) {
      const res = await fetch(url);
      if (!res.ok) throw new Error('Failed to fetch dictionary: ' + res.status);
      let json;
      if (typeof DecompressionStream !== 'undefined' && res.body) {
        const ds = new DecompressionStream('gzip');
        const stream = res.body.pipeThrough(ds);
        json = await new Response(stream).text();
      } else {
        // Fallback: assume server already decompressed (Content-Encoding)
        json = await res.text();
      }
      const data = JSON.parse(json);
      this.s = data.s;
      this.i = data.i;
      this.ready = true;
      if (onProgress) onProgress(1);
      return this;
    }

    _norm(w) {
      return String(w).trim().toLowerCase().replace(/\s+/g, ' ');
    }

    // Return the base form(s) present in the index for a possibly-inflected word.
    _baseForms(word) {
      const forms = new Set();
      if (this.i[word]) forms.add(word);
      for (const [suf, rep, pos] of RULES) {
        if (word.length > suf.length + 1 && word.endsWith(suf)) {
          const cand = word.slice(0, word.length - suf.length) + rep;
          if (this.i[cand]) forms.add(cand);
        }
      }
      // multi-word: try singularizing the head noun ("running shoes" -> "running shoe")
      return [...forms];
    }

    has(word) {
      const w = this._norm(word);
      return !!(this.i[w] || this._baseForms(w).length);
    }

    // Full sense breakdown: [{pos, definition, examples, synonyms:[], antonyms:[], similar:[]}]
    lookup(word) {
      if (!this.ready) return [];
      const w = this._norm(word);
      const forms = this.i[w] ? [w] : this._baseForms(w);
      const seen = new Set();
      const senses = [];
      for (const form of forms) {
        const ids = this.i[form] || [];
        for (const id of ids) {
          if (seen.has(id)) continue;
          seen.add(id);
          const syn = this.s[id];
          if (!syn) continue;
          const [pos, gloss, words, rels] = syn;
          const { def, examples } = splitGloss(gloss);
          const synonyms = words.filter((x) => x !== form && x !== w);
          const antonyms = [];
          const similar = [];
          if (rels) {
            for (const [code, tid] of rels) {
              const t = this.s[tid];
              if (!t) continue;
              const tw = t[2] || [];
              if (code === REL.ANTONYM) antonyms.push(...tw);
              else if (code === REL.SIMILAR) similar.push(...tw);
            }
          }
          senses.push({
            pos,
            posLabel: POS_LABEL[pos] || pos,
            definition: def,
            examples,
            synonyms: uniq(synonyms),
            antonyms: uniq(antonyms),
            similar: uniq(similar.filter((x) => x !== form && x !== w)),
            baseForm: form
          });
        }
      }
      // group nouns/verbs/adj/adv order
      const order = { n: 0, v: 1, a: 2, r: 3 };
      senses.sort((x, y) => (order[x.pos] ?? 9) - (order[y.pos] ?? 9));
      return senses;
    }

    // Flat, de-duplicated list of "other ways to say this" across every sense.
    // broaden=true also pulls adjective "similar-to" clusters for a wider net.
    synonyms(word, broaden) {
      const senses = this.lookup(word);
      const w = this._norm(word);
      const out = [];
      const push = (arr) => { for (const x of arr) if (x !== w) out.push(x); };
      for (const s of senses) {
        push(s.synonyms);
        if (broaden) push(s.similar);
      }
      return uniq(out);
    }

    // Synonyms grouped by sense (so the user can pick the right meaning).
    synonymsBySense(word, broaden) {
      return this.lookup(word)
        .map((s) => ({
          pos: s.posLabel,
          definition: s.definition,
          words: uniq(broaden ? s.synonyms.concat(s.similar) : s.synonyms)
        }))
        .filter((g) => g.words.length);
    }

    antonyms(word) {
      const senses = this.lookup(word);
      const out = [];
      for (const s of senses) out.push(...s.antonyms);
      return uniq(out);
    }

    // Conservative synonyms for AUTOMATIC swapping (the "variations" feature).
    // Without a context part-of-speech tagger, cross-sense swaps produce
    // grammatical nonsense (boat -> "gravy holder", harbor[noun] -> "nurse"[verb]).
    // So we only auto-swap words whose senses ALL share one part of speech, and
    // only with single-token replacements. Everything ambiguous is left to the
    // precise, per-sense manual swap panel where the user picks the meaning.
    variantSynonyms(word) {
      const senses = this.lookup(word);
      if (!senses.length) return [];
      const posSet = new Set(senses.map((s) => s.pos));
      if (posSet.size !== 1) return []; // ambiguous POS -> defer to manual swap
      // Use only the richest single sense (most synonyms + near-synonyms). This
      // keeps auto-swaps within one coherent meaning instead of leaking rare
      // senses (e.g. golden -> "euphonious", the golden-voice meaning).
      let best = senses[0];
      let bestN = -1;
      for (const s of senses) {
        const n = s.synonyms.length + s.similar.length;
        if (n > bestN) { bestN = n; best = s; }
      }
      const out = [...best.synonyms, ...best.similar];
      return uniq(out.filter((x) => /^[a-z][a-z'-]*$/i.test(x) && !x.includes(' ')));
    }

    // Prefix / fuzzy suggestions for the search box and "did you mean".
    suggest(prefix, limit) {
      limit = limit || 12;
      const p = this._norm(prefix);
      if (!p) return [];
      if (!this._keys) this._keys = Object.keys(this.i);
      const starts = [];
      const contains = [];
      for (const k of this._keys) {
        if (k === p) continue;
        if (k.startsWith(p)) starts.push(k);
        else if (starts.length < limit * 3 && k.indexOf(p) > 0) {
          if (contains.length < limit) contains.push(k);
        }
        if (starts.length >= limit * 3) break;
      }
      starts.sort((a, b) => a.length - b.length || a.localeCompare(b));
      return uniq(starts.concat(contains)).slice(0, limit);
    }

    stats() {
      return {
        words: this.i ? Object.keys(this.i).length : 0,
        senses: this.s ? this.s.length : 0
      };
    }
  }

  function splitGloss(gloss) {
    // WordNet gloss = "definition; \"example one\"; \"example two\""
    const parts = [];
    let buf = '';
    let inQuote = false;
    for (const ch of gloss) {
      if (ch === '"') inQuote = !inQuote;
      if (ch === ';' && !inQuote) { parts.push(buf); buf = ''; }
      else buf += ch;
    }
    parts.push(buf);
    const def = (parts.shift() || '').trim();
    const examples = parts
      .map((p) => p.trim().replace(/^"|"$/g, '').trim())
      .filter(Boolean);
    return { def, examples };
  }

  function uniq(arr) {
    return [...new Set(arr)];
  }

  window.WordNet = WordNet;
})();
