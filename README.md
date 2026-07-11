# Lexicon & Prompt Studio

A **fully offline, installable** web app (PWA) for prompt craft. It bundles a
complete thesaurus + dictionary and a hands-on image‑prompting reference, so you
can find precise wording and improve prompts with no network connection.

Add it to your home screen and it works with the connection off — dictionary and
all.

## What's inside

- **Thesaurus & Dictionary** — the complete [Princeton WordNet 3.1] lexical
  database: **147,478 words** across **117,791 senses**, with definitions,
  example sentences, synonyms, near‑synonyms (related), and antonyms. Tap any
  word to explore it.
- **Reword** — the tool for "give me another way to say this":
  - A quick box that returns *every* alternative for a single term, grouped by
    meaning (e.g. **78** ways to say *bright*, **130** for *big*), each group
    labeled with its definition so you pick the right sense.
  - Paste a full prompt, tap any word, and swap it in place by exact meaning.
  - "Suggest variations" generates draft rewordings automatically (grammatically
    safe swaps only — review before use).
- **Prompt Guide** — a searchable, practical reference for image generation:
  - **Fundamentals** — prompt anatomy, specificity over adjectives.
  - **Stable Diffusion 1.5** — token/CLIP behavior, attention weighting
    `(word:1.2)`, negative prompts, samplers/steps/CFG, LoRA, ControlNet,
    IP‑Adapter, img2img.
  - **Nano Banana** (Google Gemini image) — natural‑language prompting,
    reference‑guided editing, consistency, multi‑image composition.
  - **Recreating scenes from a reference** — a layered workflow using structure
    conditioning (depth/pose/edges) and lighting/lens description.
  - **Descriptor libraries** — lighting, camera/lens/composition, style/medium
    vocabularies that pair with the thesaurus.
  - **Troubleshooting** — common failure modes and fixes.

## Run it

It's a static site — no build step, no server code. Serve the folder over HTTP
(a service worker is required, which needs `http://` or `https://`, not
`file://`):

```sh
python3 -m http.server 8099
# then open http://localhost:8099/
```

Open it once online so the service worker can cache everything; after that it
runs offline. On a phone, use your browser's **Add to Home Screen** to install
it as a standalone app.

To host it, put these files behind any static host (GitHub Pages, Netlify, etc.):
`index.html`, `css/`, `js/`, `data/`, `icons/`, `manifest.webmanifest`, `sw.js`.

## Regenerating the data

The shipped dictionary (`data/wordnet.json.gz`, ~5.4 MB) and icons are generated
by the scripts in `build/`:

```sh
# Dictionary: downloads WordNet 3.1 and compiles the compact payload
curl -sSL -o build/wn31.tar.gz https://wordnetcode.princeton.edu/wn3.1.dict.tar.gz
tar xzf build/wn31.tar.gz -C build
node build/parse_wordnet.js
gzip -9 -k -f data/wordnet.json && rm data/wordnet.json

# Icons
python3 build/make_icons.py
```

## Data & license

Lexical data © Princeton University, from **WordNet 3.1**, used under the WordNet
license (free use with attribution). See <https://wordnet.princeton.edu/>.

[Princeton WordNet 3.1]: https://wordnet.princeton.edu/
