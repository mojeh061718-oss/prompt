#!/usr/bin/env node
/*
 * Parse Princeton WordNet 3.1 data.* files into a compact JSON payload for a
 * fully-offline thesaurus + dictionary.
 *
 * Output shape (kept terse to minimize bytes shipped to the browser):
 *   {
 *     s: [ [pos, gloss, [word,...], [[relCode, targetIdx],...] ], ... ]  // synsets
 *     i: { "word": [synsetIdx, ...], ... }                               // lemma index
 *   }
 * relCode: 0=antonym  1=similar-to  2=also-see  3=derived/pertainym
 */
const fs = require('fs');
const path = require('path');

const DICT = path.join(__dirname, 'dict');
const POS_FILES = { n: 'data.noun', v: 'data.verb', a: 'data.adj', r: 'data.adv' };
// WordNet pointer symbols we keep for a thesaurus (relation -> compact code)
const REL = { '!': 0, '&': 1, '^': 2, '\\': 3 };

// First pass: assign a global index to every synset (keyed by pos+offset).
const key = (pos, off) => pos + off;
const idOf = new Map();
const rawLines = {}; // key -> tokens, for second pass

let globalId = 0;
for (const [pos, file] of Object.entries(POS_FILES)) {
  const lines = fs.readFileSync(path.join(DICT, file), 'utf8').split('\n');
  for (const line of lines) {
    // Data lines start with an 8-digit synset offset; license header does not.
    if (!/^\d{8} /.test(line)) continue;
    const off = line.slice(0, 8);
    // adj data uses the same offset space but pos 'a'; satellite adj pos 's'
    // maps onto 'a' for lookup purposes.
    const k = key(pos, off);
    idOf.set(k, globalId++);
    rawLines[k] = { pos, line };
  }
}

const synsets = new Array(globalId);
const index = Object.create(null);

function addIndex(word, id) {
  (index[word] || (index[word] = [])).push(id);
}

for (const [k, { pos, line }] of Object.entries(rawLines)) {
  const id = idOf.get(k);
  const barIdx = line.indexOf('|');
  const gloss = barIdx >= 0 ? line.slice(barIdx + 1).trim() : '';
  const head = (barIdx >= 0 ? line.slice(0, barIdx) : line).trim();
  const tok = head.split(/\s+/);
  // tok: offset lexfilenum ss_type w_cnt (word lex_id)*w_cnt p_cnt (ptr*4)*p_cnt
  let p = 3;
  const wCnt = parseInt(tok[p++], 16);
  const words = [];
  for (let i = 0; i < wCnt; i++) {
    const w = tok[p++].replace(/_/g, ' ').toLowerCase();
    p++; // skip lex_id
    // Strip WordNet's parenthetical adjective-syntax markers e.g. "word(a)"
    words.push(w.replace(/\(.*\)$/, ''));
    addIndex(words[words.length - 1], id);
  }
  const pCnt = parseInt(tok[p++], 10);
  const rels = [];
  for (let i = 0; i < pCnt; i++) {
    const sym = tok[p++];
    const tgtOff = tok[p++];
    const tgtPos = tok[p++]; // n/v/a/r/s
    p++; // src/target byte field
    if (!(sym in REL)) continue;
    const lookupPos = tgtPos === 's' ? 'a' : tgtPos;
    const tid = idOf.get(key(lookupPos, tgtOff));
    if (tid !== undefined) rels.push([REL[sym], tid]);
  }
  const posOut = pos; // n/v/a/r
  synsets[id] = rels.length ? [posOut, gloss, words, rels] : [posOut, gloss, words];
}

const out = { s: synsets, i: index };
const json = JSON.stringify(out);
const outPath = path.join(__dirname, '..', 'data', 'wordnet.json');
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, json);

// Stats
const wordCount = Object.keys(index).length;
console.log(`synsets: ${synsets.length}`);
console.log(`unique lemmas: ${wordCount}`);
console.log(`json bytes: ${json.length} (${(json.length / 1048576).toFixed(1)} MB)`);
