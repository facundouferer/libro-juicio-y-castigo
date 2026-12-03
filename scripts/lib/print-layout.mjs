/**
 * The print layout pass: snaps every figure to the baseline grid and builds the
 * anchored photo block at the tail of a chronicle.
 *
 * `layoutInPage` runs inside Chrome, on a "simulated paged" copy of one block:
 * a multi-column container exactly one text box wide and one text box tall, so
 * its columns are the pages (Chrome fragments a column and a page with the same
 * engine, which is what makes the simulation faithful). From there it can read
 * where the text of the block ends, how many baselines are left under it, and
 * lay the figures out accordingly. It returns the block's markup with the
 * result baked in as plain elements and inline styles, so the real print needs
 * no script.
 *
 * The function is serialised by Playwright, so it must not reference anything
 * outside itself.
 *
 * Vocabulary: a unit is a figure or a figure module (a pair, the 2 × 2 grid);
 * a group is the units that share a page; the anchored group is the one that
 * rests on the foot of the page where the text ends.
 */

/**
 * @param {{ lhPx: number, boxLines: number, rescue: number, minLines: number }} opts
 */
export function layoutInPage(opts) {
  const { lhPx, boxLines, rescue, minLines } = opts;
  const cap = boxLines * lhPx;
  const EPS = 0.3;
  const sim = document.getElementById('sim');
  const simBox = sim.getBoundingClientRect();
  const colWidth = simBox.width;
  const root = sim.firstElementChild;
  const warnings = [];

  const frags = (el) => [...el.getClientRects()].filter((r) => r.width > 0 || r.height > 0);
  const colOf = (r) => Math.floor((r.left - simBox.left) / colWidth + 1e-3);
  const bottomOf = (r) => r.bottom - simBox.top;
  const pagesOf = (el) => {
    const f = frags(el);
    return f.length ? colOf(f.at(-1)) + 1 : 1;
  };

  // ── 0. The photo block gathers every figure of the block ──────────────────
  // An image never interrupts the reading: the ones the anchoring left inside
  // the running text travel to the end of the block, in document order, and
  // consecutive fichas pair into a row of two.
  let tail = root.querySelector('.tail-figures');
  const moved = [];
  /** A pencil or ink portrait: the caption says so. */
  const isDrawing = (f) => /dibujo|ilustraci[oó]n/i.test(f.querySelector('figcaption')?.textContent ?? '');
  const inline = [...root.querySelectorAll('figure.figure, .fig-module')].filter(
    (el) => !el.closest('.tail-figures') && !el.parentElement.closest('.fig-module'),
  );
  if (inline.length) {
    if (!tail) {
      tail = document.createElement('div');
      tail.className = 'tail-figures';
      root.append(tail);
    }
    for (const el of inline) {
      moved.push((el.id || el.querySelector('figure')?.id || '').replace('fig-', ''));
      tail.append(el);
    }
  }
  if (tail) {
    const kids = [...tail.children];
    for (let k = 0; k < kids.length - 1; k += 1) {
      const a = kids[k];
      const b = kids[k + 1];
      // Two portraits of the same kind sit side by side at the same width; a
      // drawing never shares a row, or a page, with a photograph.
      if (a.matches('figure.box-ficha') && b.matches('figure.box-ficha') && !isDrawing(a) && !isDrawing(b)) {
        const duo = document.createElement('div');
        duo.className = 'fig-module fig-duo';
        a.before(duo);
        a.classList.add('in-module');
        b.classList.add('in-module');
        duo.append(a, b);
        k += 1;
      }
    }
  }

  // The width modules of the book (docs/version4): one image takes the full
  // width of the text box; two share one width, side by side or stacked; never
  // two widths on a page. So a figure outside a pair is always a full-width
  // one — there is no half-width figure standing alone — and every drawing
  // takes a page for itself, at the same scale wherever it appears.
  if (tail) {
    for (const fig of tail.querySelectorAll('figure.figure')) {
      if (fig.closest('.fig-module')) continue;
      if (fig.classList.contains('box-ficha')) fig.classList.replace('box-ficha', 'box-caja');
      fig.classList.add('full-width');
      if (isDrawing(fig)) fig.classList.add('own-page');
    }
  }

  // ── 1. Figures: image + caption snapped to whole baselines ────────────────
  const figures = [...root.querySelectorAll('figure.figure')];
  /** Shrinks the image a little when the remainder is small, pads otherwise. */
  const SHRINK_MAX = (5 / 72) * 96; // five points
  const snapFigure = (fig) => {
    const img = fig.querySelector('img');
    fig.style.paddingBottom = '';
    img.style.height = '';
    for (let pass = 0; pass < 3; pass += 1) {
      const total = fig.getBoundingClientRect().height;
      const imgH = img.getBoundingClientRect().height;
      let rem = total % lhPx;
      if (total > cap + EPS) {
        img.style.height = `${imgH - (total - cap)}px`;
        continue;
      }
      if (rem < EPS || lhPx - rem < EPS) return;
      if (rem <= SHRINK_MAX && pass < 2) {
        img.style.height = `${imgH - rem}px`;
      } else {
        fig.style.paddingBottom = `${lhPx - rem}px`;
        return;
      }
    }
  };
  // The 2 × 2 grid is laid out as a whole: every cell gets the same image
  // frame, so both rows and the caption tops line up (see fitGrid).
  const loose = figures.filter((f) => !f.closest('.fig-grid2x2'));
  const snapAll = () => loose.forEach(snapFigure);
  const fitGrid = (grid) => {
    const figs = [...grid.querySelectorAll('figure.figure')];
    for (const f of figs) {
      const img = f.querySelector('img');
      img.style.maxHeight = 'none';
      img.style.height = '10px';
      f.style.paddingBottom = '';
    }
    const caps = figs.map((f) => f.getBoundingClientRect().height - 10);
    const rows = [];
    for (let k = 0; k < caps.length; k += 2) rows.push(Math.max(caps[k], caps[k + 1] ?? 0));
    const frame = Math.floor((cap - (rows.length - 1) * lhPx - rows.reduce((a, b) => a + b, 0)) / rows.length - 1);
    figs.forEach((f) => { f.querySelector('img').style.height = `${frame}px`; });
    const h = grid.getBoundingClientRect().height;
    grid.style.paddingBottom = `${Math.ceil(h / lhPx - 1e-3) * lhPx - h}px`;
  };
  snapAll();
  (tail ? [...tail.querySelectorAll('.fig-grid2x2')] : []).forEach(fitGrid);

  let units = tail ? [...tail.children] : [];
  // A module taller than the box (a long caption on a 2 × 2 grid) shrinks its
  // images until it holds.
  for (let guard = 0; guard < 8; guard += 1) {
    const over = units.filter((u) => u.getBoundingClientRect().height > cap + EPS);
    if (!over.length) break;
    for (const u of over) {
      for (const img of u.querySelectorAll('img')) {
        img.style.maxHeight = `${img.getBoundingClientRect().height * 0.94}px`;
      }
    }
    snapAll();
  }
  const lineMap = new Map();
  const measureUnit = (u) => {
    const h = u.getBoundingClientRect().height;
    const n = Math.round(h / lhPx);
    if (Math.abs(h - n * lhPx) > 1.2) warnings.push(`unit off grid by ${(h - n * lhPx).toFixed(2)}px`);
    lineMap.set(u, Math.max(1, n));
    return lineMap.get(u);
  };
  units.forEach(measureUnit);
  const linesOf = (u) => lineMap.get(u);

  /**
   * Two photographs that do not quite fit one page at full size share it
   * anyway when their images give up at most a quarter of their height.
   */
  const compress = (group) => {
    tail.style.display = '';
    const result = compressShown(group);
    tail.style.display = 'none';
    return result;
  };
  const compressShown = (group) => {
    const imgs = group.flatMap((u) => [...u.querySelectorAll('img')]);
    const before = imgs.map((img) => [img.style.maxHeight, img.getBoundingClientRect().height]);
    const total = group.reduce((a, u) => a + u.getBoundingClientRect().height, 0) + (group.length - 1) * lhPx;
    const imgSum = before.reduce((a, [, h]) => a + h, 0);
    let scale = (cap - (total - imgSum) - 2 * lhPx) / imgSum;
    for (let attempt = 0; attempt < 3 && scale >= 0.75; attempt += 1, scale *= 0.97) {
      imgs.forEach((img, i) => { img.style.maxHeight = `${before[i][1] * scale}px`; });
      snapAll();
      const lines = group.reduce((a, u) => a + measureUnit(u), 0) + group.length - 1;
      if (lines <= boxLines) return true;
    }
    imgs.forEach((img, i) => { img.style.maxHeight = before[i][0]; });
    snapAll();
    group.forEach(measureUnit);
    return false;
  };

  // ── 2. Where does the text end? ───────────────────────────────────────────
  // Rescue ladder for a stranded tail (see build-pdf.mjs): 1 asks for a longer
  // widow on the last two paragraphs; 2 keeps the last paragraph whole; 3 keeps
  // the last two whole. The leading and the tracking of the book never change.
  if (rescue) {
    const paragraphs = [...root.children].filter((e) => e.tagName === 'P');
    if (rescue === 1) paragraphs.slice(-2).forEach((p) => p.classList.add('rescue'));
    if (rescue === 2) paragraphs.slice(-1).forEach((p) => p.classList.add('rescue-keep'));
    if (rescue === 3) paragraphs.slice(-2).forEach((p) => p.classList.add('rescue-keep'));
  }
  // ── 2a. Hyphenation ───────────────────────────────────────────────────────
  // Chrome hyphenates greedily and has no `hyphenate-limit-lines`. With the
  // text in place, every word cut at a line end is found by its geometry (a
  // word drawn in two boxes), and the ones the house rules forbid are marked
  // `.nh` — kept whole — one at a time, re-reading the paragraph after each:
  //   · a word cut across two pages;
  //   · a proper noun (any capitalised word) or a figure;
  //   · the third line in a row ending in a hyphen.
  // Fewer hyphens mean looser word spaces; that is the trade the editor asked for.
  const WORD = /[\p{L}\p{N}]+(?:[-‐’'][\p{L}\p{N}]+)*/gu;
  const lineKey = (r) => colOf(r) * 1000 + Math.round((r.top - simBox.top) / lhPx);
  const wordRange = document.createRange();
  const cutWords = (p) => {
    const out = [];
    const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.parentElement.closest('.nh')) continue;
      for (const m of node.data.matchAll(WORD)) {
        if (m[0].length < 6 && !/[-‐]/.test(m[0])) continue;
        wordRange.setStart(node, m.index);
        wordRange.setEnd(node, m.index + m[0].length);
        const rects = wordRange.getClientRects();
        if (rects.length < 2) continue;
        const a = rects[0];
        const b = rects[rects.length - 1];
        const acrossPages = colOf(a) !== colOf(b);
        if (!acrossPages && Math.abs(a.top - b.top) < 2) continue;
        out.push({ node, start: m.index, end: m.index + m[0].length, text: m[0], line: lineKey(a), acrossPages });
      }
    }
    return out;
  };
  let keptWhole = 0;
  const fixHyphens = (p) => {
    let changed = false;
    for (let guard = 0; guard < 60; guard += 1) {
      const cut = cutWords(p);
      let target = cut.find((w) => w.acrossPages || /^\p{Lu}/u.test(w.text) || /\p{N}/u.test(w.text));
      if (!target) {
        let run = 0;
        let prev = null;
        for (const w of cut) {
          run = prev !== null && w.line === prev + 1 ? run + 1 : 1;
          prev = w.line;
          if (run === 3) {
            target = w;
            break;
          }
        }
      }
      if (!target) break;
      wordRange.setStart(target.node, target.start);
      wordRange.setEnd(target.node, target.end);
      const span = document.createElement('span');
      span.className = 'nh';
      wordRange.surroundContents(span);
      keptWhole += 1;
      changed = true;
    }
    return changed;
  };
  const prose = [...root.querySelectorAll('p, li')].filter(
    (el) =>
      !el.closest('.tail-figures, figure, header') &&
      !(el.tagName === 'LI' && el.querySelector('p')) &&
      getComputedStyle(el).hyphens === 'auto',
  );
  // A word kept whole moves every line after it, so the pages are read again
  // until a whole pass changes nothing.
  for (let pass = 0; pass < 5; pass += 1) {
    let any = false;
    for (const p of prose) any = fixHyphens(p) || any;
    if (!any) break;
  }

  // The author's note rests on the foot of the box: its top margin takes up
  // whatever the last paragraph leaves, so the note ends on the last baseline.
  const note = root.querySelector(':scope > aside.note-foot');
  let noteFoot = null;
  if (note) {
    note.style.marginTop = '';
    const prev = note.previousElementSibling;
    const prevEnd = prev ? frags(prev).at(-1) : null;
    const noteFrags = frags(note);
    if (prevEnd && noteFrags.length === 1) {
      const room = cap - bottomOf(prevEnd) - noteFrags[0].height;
      if (colOf(noteFrags[0]) === colOf(prevEnd) && room > 0) {
        note.style.marginTop = `${room - 0.5}px`;
        // A margin measured from the last paragraph moves with every line the
        // print breaks differently from this simulation (widows, orphans), so
        // the print gets a position counted from the top of the block instead:
        // the foot of the page the note lands on (see the end of this pass).
        noteFoot = { note, top: (colOf(noteFrags[0]) + 1) * cap - noteFrags[0].height - 0.5 };
      } else warnings.push('the author note does not fit under the last paragraph');
    }
  }
  if (tail) tail.style.display = 'none';
  const lastEl = tail ? tail.previousElementSibling : root.lastElementChild;
  const lastFrags = lastEl ? frags(lastEl) : [];
  const endFrag = lastFrags.at(-1);
  const textPages = endFrag ? colOf(endFrag) + 1 : pagesOf(root);
  const endLines = endFrag ? Math.ceil((bottomOf(endFrag) - EPS) / lhPx) : 0;
  const remaining = boxLines - endLines;

  // ── 3. Groups ─────────────────────────────────────────────────────────────
  const isPlano = (u) => u.matches('figure.box-plano');
  const isGrid = (u) => u.classList.contains('fig-grid2x2');
  // Set by hand (OWN_PAGE_IMAGES in the manifest): alone on a page of its own.
  const isOwnPage = (u) => u.matches('figure.own-page') || !!u.querySelector('figure.own-page');
  // A pair is two half widths, a single figure one full width: they do not mix.
  const kind = (u) => (u.classList.contains('fig-module') ? 'module' : 'plain');
  const sameKind = (group, u) => !group.length || kind(group[0]) === kind(u);
  const groups = [];
  let i = 0;
  const first = { units: [], lines: 0 };
  while (
    i < units.length &&
    !isPlano(units[i]) &&
    !isGrid(units[i]) &&
    !isOwnPage(units[i]) &&
    sameKind(first.units, units[i]) &&
    // one baseline of air between the text and the figures
    1 + first.lines + (first.units.length ? 1 : 0) + linesOf(units[i]) <= remaining
  ) {
    first.lines += (first.units.length ? 1 : 0) + linesOf(units[i]);
    first.units.push(units[i]);
    i += 1;
  }
  if (first.units.length) groups.push({ ...first, anchored: true });

  let page = null;
  for (; i < units.length; i += 1) {
    const u = units[i];
    if (isPlano(u) || isGrid(u) || isOwnPage(u)) {
      page = null;
      groups.push({ units: [u], lines: linesOf(units[i]), plano: isPlano(u), own: isOwnPage(u) });
      continue;
    }
    const plain = (x) => x.matches('figure.box-caja');
    if (page && sameKind(page.units, u) && page.lines + 1 + linesOf(units[i]) <= boxLines) {
      page.units.push(u);
      page.lines += 1 + linesOf(units[i]);
    } else if (page && plain(u) && page.units.every(plain) && compress([...page.units, u])) {
      page.units.push(u);
      page.lines = page.units.reduce((a, x) => a + linesOf(x), 0) + page.units.length - 1;
    } else {
      page = { units: [u], lines: linesOf(units[i]) };
      groups.push(page);
    }
  }

  // A lone small ficha on a page of its own looks lost: when the page before it
  // has two or more units, it takes the last of them across so the page holds a pair.
  const lastGroup = groups.at(-1);
  const prevGroup = groups.at(-2);
  if (
    lastGroup && prevGroup && !lastGroup.anchored && !prevGroup.anchored && !lastGroup.plano && !prevGroup.plano &&
    !lastGroup.own && !prevGroup.own &&
    lastGroup.units.length === 1 && lastGroup.units[0].matches('figure.box-ficha') &&
    prevGroup.units.length > 1 && !isGrid(prevGroup.units[0])
  ) {
    const moved = prevGroup.units.pop();
    const movedLines = linesOf(moved);
    if (movedLines + 1 + lastGroup.lines <= boxLines) {
      lastGroup.units.unshift(moved);
      lastGroup.lines += 1 + movedLines;
    } else {
      prevGroup.units.push(moved);
    }
  }

  // ── 3b. Full-width figures grow into what their page leaves ───────────────
  // Only now, with every page decided: a figure marked `.full-width` widens
  // towards the full text box (its column, inside a pair). All the marked
  // figures of a page move together from their present width (t = 0) towards
  // their full width (t = 1), each by the same fraction of its own way, and
  // the page takes the largest t at which it still holds, captions included.
  // Width drives the height, so nothing is distorted or cropped, and no figure
  // ends up smaller than it was.
  const visibleWidth = (img) => {
    const r = img.getBoundingClientRect();
    const ar = img.naturalWidth && img.naturalHeight ? img.naturalWidth / img.naturalHeight : r.width / (r.height || 1);
    return Math.min(r.width, r.height * ar);
  };
  const growGroup = (g) => {
    const imgs = g.units.flatMap((u) => [...u.querySelectorAll('figure.full-width img')]);
    if (!imgs.length) return;
    // One baseline short of the box: a page filled to the last pixel spills
    // over in the print on rounding alone.
    const limit = (g.anchored ? remaining - 1 : boxLines) - 1;
    const figs = imgs.map((img) => img.closest('figure'));
    const saved = imgs.map((img, k) => [img.style.cssText, figs[k].style.cssText]);
    tail.style.display = '';
    const was = imgs.map(visibleWidth);
    figs.forEach((f) => { if (!f.classList.contains('in-module')) f.style.width = '100%'; });
    imgs.forEach((img) => Object.assign(img.style, { width: '100%', maxWidth: '100%', maxHeight: 'none', height: '' }));
    const full = imgs.map((img, k) => Math.max(img.getBoundingClientRect().width, was[k]));
    const linesNow = () => g.units.reduce((a, u) => a + measureUnit(u), 0) + g.units.length - 1;
    const tryT = (t) => {
      imgs.forEach((img, k) => { img.style.width = `${was[k] + t * (full[k] - was[k])}px`; });
      snapAll();
      return linesNow() <= limit;
    };
    // Binary search on t; the page held at the old sizes, so t = 0 is the floor.
    let lo = 0;
    let hi = 1;
    let fits = tryT(1);
    if (fits) lo = 1;
    else {
      for (let step = 0; step < 9; step += 1) {
        const mid = (lo + hi) / 2;
        if (tryT(mid)) lo = mid;
        else hi = mid;
      }
      fits = lo > 0.02 && tryT(lo);
    }
    if (!fits) {
      imgs.forEach((img, k) => { img.style.cssText = saved[k][0]; figs[k].style.cssText = saved[k][1]; });
      snapAll();
    }
    g.lines = linesNow();
    tail.style.display = 'none';
  };
  // Stacked figures end up with one width: where a tall picture could not reach
  // the full box, the others come down to it, so both share the same two edges.
  const evenGroup = (g) => {
    const imgs = g.units.filter((u) => kind(u) === 'plain').flatMap((u) => [...u.querySelectorAll('img')]);
    if (imgs.length < 2) return;
    tail.style.display = '';
    const widths = imgs.map(visibleWidth);
    const target = Math.min(...widths);
    // Only a small difference is evened out. Bringing a full-width photograph
    // down to the width of a narrow one would leave two stamps on an empty page.
    if (Math.max(...widths) - target > 1.5 && target >= 0.75 * Math.max(...widths)) {
      imgs.forEach((img) => Object.assign(img.style, { width: `${target}px`, maxWidth: '100%', maxHeight: 'none', height: '' }));
      snapAll();
      g.lines = g.units.reduce((a, u) => a + measureUnit(u), 0) + g.units.length - 1;
    }
    tail.style.display = 'none';
  };
  /** Stacked figures whose widths still differ: they cannot share a page. */
  const mismatched = (g) => {
    const imgs = g.units.filter((u) => kind(u) === 'plain').flatMap((u) => [...u.querySelectorAll('img')]);
    if (imgs.length < 2) return false;
    tail.style.display = '';
    const widths = imgs.map(visibleWidth);
    tail.style.display = 'none';
    return Math.max(...widths) - Math.min(...widths) > 1.5;
  };
  const resetGroup = (g) => {
    tail.style.display = '';
    for (const u of g.units) {
      for (const img of u.querySelectorAll('img')) img.style.cssText = '';
      for (const f of [u, ...u.querySelectorAll('figure')]) f.style.width = '';
    }
    snapAll();
    g.lines = g.units.reduce((a, u) => a + measureUnit(u), 0) + g.units.length - 1;
    tail.style.display = 'none';
  };
  if (tail) {
    groups.forEach(growGroup);
    groups.forEach(evenGroup);
    // A tall picture and a wide one on the same page end up with two widths
    // whatever is done to them. Each then takes its own page, at full width.
    for (let k = 0; k < groups.length; k += 1) {
      const g = groups[k];
      if (!mismatched(g)) continue;
      const fresh = g.units.splice(1).map((u) => ({ units: [u], lines: linesOf(u) }));
      groups.splice(k + 1, 0, ...fresh);
      for (const x of [g, ...fresh]) {
        resetGroup(x);
        growGroup(x);
      }
    }
  }

  // ── 4. Build the markup, with a recto for every plano ─────────────────────
  if (tail) {
    tail.style.display = '';
    tail.textContent = '';
  }
  let pageCount = textPages;
  const blankIndex = [];
  /** Pages made of figures only, and whether each may travel into the text. */
  const platePages = [];
  for (const g of groups) {
    if (g.plano && pageCount % 2 === 1) {
      const blank = document.createElement('div');
      blank.className = 'tail-group is-blank is-next-page';
      blank.setAttribute('aria-hidden', 'true');
      tail.append(blank);
      blankIndex.push(pageCount);
      platePages.push({ col: pageCount, movable: false });
      pageCount += 1;
    }
    const el = document.createElement('div');
    el.className = `tail-group${g.anchored ? ' is-anchored' : ' is-next-page'}`;
    if (g.anchored) {
      // Hangs one baseline under the last line of the text, so text and image
      // read as one block and the white of the page falls below both — never a
      // hole between three lines of text and a photograph at the foot.
      el.style.paddingTop = `${lhPx}px`;
    } else {
      // A plano keeps the recto it was given, at the end of its chronicle.
      platePages.push({ col: pageCount, movable: !g.plano });
      pageCount += 1;
    }
    for (const u of g.units) el.append(u);
    tail.append(el);
  }

  // ── 5. Read the result back ───────────────────────────────────────────────
  const pages = pagesOf(root);
  const headingCols = {};
  for (const el of [root, ...root.querySelectorAll('[id]')]) {
    const f = frags(el)[0];
    if (el.id && f && !(el.id in headingCols)) headingCols[el.id] = colOf(f);
  }
  const blankCols = [...root.querySelectorAll('.tail-group.is-blank')].map((el) => colOf(frags(el)[0]));
  if (pages !== pageCount) warnings.push(`expected ${pageCount} pages, simulated ${pages}`);

  // Figures whose image sits short of its box (a gap between picture and caption).
  const gapFigs = figures.filter((f) => {
    const img = f.querySelector('img');
    const b = img.getBoundingClientRect();
    if (!b.height || !img.naturalWidth) return false;
    const visual = Math.min(b.height, b.width * (img.naturalHeight / img.naturalWidth));
    return b.height - visual > 3 && !f.closest('.fig-module');
  }).length;
  const debug = groups.map((g) => `${g.anchored ? 'A' : 'N'}${g.lines}[${g.units.map((u) => `${u.className.slice(0, 20)}:${u.getBoundingClientRect().height.toFixed(0)}`).join(',')}]`);
  // Out of the flow, the note no longer depends on where the print breaks the
  // lines above it; only on the page count, which the build already checks.
  if (noteFoot) {
    root.style.position = 'relative';
    Object.assign(noteFoot.note.style, { position: 'absolute', left: '0', right: '0', marginTop: '0', top: `${noteFoot.top}px` });
  }
  return {
    debug,
    gapFigs,
    html: root.outerHTML,
    pages,
    expected: pageCount,
    textPages,
    endLines,
    anchored: groups.some((g) => g.anchored),
    shortTail: textPages > 1 && endLines > 0 && endLines < minLines && !groups.some((g) => g.anchored),
    headingCols,
    blankCols,
    blankIndex,
    platePages,
    moved,
    keptWhole,
    warnings,
  };
}
