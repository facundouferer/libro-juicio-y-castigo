/**
 * Reads the paginated book out of Chrome for the LibreOffice Draw edition.
 *
 * `extractInPage` runs on a "simulated paged" copy of the whole print document:
 * the same multi-column container scripts/lib/print-layout.mjs uses, one text
 * box wide and one text box tall, so every column is a page. Unlike a real
 * print, a column layout can be measured: each block reports one rectangle per
 * column it crosses, and a range reports where every word landed.
 *
 * What comes back is a flat list of items in document order, each placed in the
 * coordinates of its own text box (CSS pixels from the top left of the box):
 *
 *   text    one block of running text on one page, as paragraphs of styled runs
 *   image   a photograph, already reduced to the area the picture really covers
 *   line    a rule (separators, the rule over a sign-off, the edge of a note)
 *   rect    a frame or a filled ground
 *
 * A paragraph that crosses a page comes back as two text items. Where Chrome
 * hyphenated a word at the end of a line the text carries a soft hyphen, so the
 * paragraph stays one continuous, editable string and still breaks where the
 * book does.
 *
 * The function is serialised by Playwright, so it must not reference anything
 * outside itself.
 */
export function extractInPage() {
  const sim = document.getElementById('sim');
  const simBox = sim.getBoundingClientRect();
  const colWidth = simBox.width;

  const px = (v) => Number.parseFloat(v) || 0;
  const frags = (el) => [...el.getClientRects()].filter((r) => r.width > 0 || r.height > 0);
  const colOf = (r) => Math.floor((r.left - simBox.left) / colWidth + 1e-3);
  const place = (r, col = colOf(r)) => ({
    col,
    x: r.left - simBox.left - col * colWidth,
    y: r.top - simBox.top,
    w: r.width,
    h: r.height,
  });
  const isLetter = (ch) => /\p{L}/u.test(ch ?? '');

  /** `rgb(…)` to `#rrggbb`; null for a fully transparent colour. */
  const hex = (color) => {
    const m = /rgba?\(([^)]+)\)/.exec(color ?? '');
    if (!m) return null;
    const [r, g, b, a = 1] = m[1].split(/[,\s/]+/).filter(Boolean).map(Number);
    if (a === 0) return null;
    return `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
  };

  const items = [];
  /** Pages that print no folio: blanks, the half title, epigraphs, credits, covers. */
  const noFolio = new Set();

  // ── Type ──────────────────────────────────────────────────────────────────

  const styleCache = new WeakMap();
  const styleOf = (el) => {
    if (!styleCache.has(el)) {
      const cs = getComputedStyle(el);
      styleCache.set(el, {
        font: cs.fontFamily.split(',')[0].trim().replace(/^["']|["']$/g, ''),
        size: px(cs.fontSize),
        weight: Number(cs.fontWeight) || 400,
        italic: cs.fontStyle === 'italic',
        color: hex(cs.color) ?? '#000000',
        spacing: cs.letterSpacing === 'normal' ? 0 : px(cs.letterSpacing),
        upper: cs.textTransform === 'uppercase',
        smallCaps: cs.fontVariantCaps === 'small-caps',
      });
    }
    return styleCache.get(el);
  };

  /** Ascent and descent of the font a block is set in, for placing its baseline. */
  const canvas = document.createElement('canvas').getContext('2d');
  const metricCache = new Map();
  const metricsOf = (cs) => {
    const key = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    if (!metricCache.has(key)) {
      canvas.font = key;
      const m = canvas.measureText('Hg');
      metricCache.set(key, { asc: m.fontBoundingBoxAscent, desc: m.fontBoundingBoxDescent });
    }
    return metricCache.get(key);
  };

  const lineHeightOf = (cs) => (cs.lineHeight === 'normal' ? px(cs.fontSize) * 1.2 : px(cs.lineHeight));
  const alignOf = (cs) =>
    ({ justify: 'justify', center: 'center', right: 'end', end: 'end' })[cs.textAlign] ?? 'start';

  const groupIds = new WeakMap();
  let groupCount = 0;
  /** Blocks that share a group are stacked into one text box on their page. */
  const groupOf = (el) => {
    const owner = el.closest('aside, figcaption, header, .page-title-block, .toc-list') ?? el.closest('section') ?? sim;
    if (!groupIds.has(owner)) groupIds.set(owner, `g${(groupCount += 1)}`);
    return groupIds.get(owner);
  };

  // ── Words and lines ───────────────────────────────────────────────────────

  const range = document.createRange();
  const rectsOf = (node, from, to) => {
    range.setStart(node, from);
    range.setEnd(node, to);
    return [...range.getClientRects()].filter((r) => r.width > 0);
  };
  const mid = (r) => (r.top + r.bottom) / 2;

  /**
   * The words of a run of inline content, each with the line it landed on.
   * A word Chrome broke across two lines comes back as two pieces.
   */
  function piecesOf(nodes, lh) {
    const out = [];
    let space = false;

    const push = (text, r, style) => {
      const piece = { text, col: colOf(r), mid: mid(r), top: r.top, bottom: r.bottom, h: r.height, style, space };
      out.push(piece);
      space = false;
      return piece;
    };
    const sameLine = (r, piece) => colOf(r) === piece.col && Math.abs(mid(r) - piece.mid) < lh / 2;

    const visit = (node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        const style = styleOf(node.parentElement);
        const text = node.data;
        const words = /\S+/g;
        let last = 0;
        for (let m = words.exec(text); m; m = words.exec(text)) {
          if (m.index > last) space = true;
          last = m.index + m[0].length;
          const rects = rectsOf(node, m.index, last);
          if (!rects.length) continue;

          const first = { col: colOf(rects[0]), mid: mid(rects[0]) };
          if (rects.every((r) => sameLine(r, first))) {
            push(m[0], rects[0], style);
            continue;
          }
          // The word sits on two lines: find the letter it breaks at. The
          // first letter of the new line also reports the hyphen Chrome drew
          // at the end of the old one, so its own box is the last.
          let current = null;
          for (let i = m.index; i < last; i += 1) {
            const r = rectsOf(node, i, i + 1).at(-1);
            if (r && (!current || !sameLine(r, current))) current = push(text[i], r, style);
            else if (current) current.text += text[i];
          }
        }
        if (last < text.length) space = true;
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      if (node.tagName === 'BR') {
        out.push({ br: true });
        space = false;
        return;
      }
      if (getComputedStyle(node).display === 'none') return;
      for (const child of node.childNodes) visit(child);
    };

    for (const node of nodes) visit(node);
    return out;
  }

  /**
   * Pieces into page fragments, and each fragment into paragraphs of runs.
   *
   * A `<br>` ends a paragraph rather than a line: LibreOffice stretches a
   * justified line that ends in a manual break, and a paragraph end does not.
   */
  function fragmentsOf(pieces, lh) {
    const out = [];
    let frag = null;
    let prev = null;
    let afterBreak = false;

    const add = (text, style) => {
      const runs = frag.paras.at(-1).runs;
      const tail = runs.at(-1);
      if (tail && tail.style === style) tail.text += text;
      else runs.push({ text, style });
    };

    for (const piece of pieces) {
      if (piece.br) {
        if (frag) {
          frag.paras.push({ runs: [] });
          frag.endsWithBreak = true;
        }
        afterBreak = true;
        prev = null;
        continue;
      }

      const cut = prev && !piece.space && isLetter(prev.text.at(-1)) && isLetter(piece.text[0]);
      if (!frag || piece.col !== frag.col) {
        // A word cut by the page keeps the hyphen Chrome printed.
        if (frag && cut) add('-', prev.style);
        frag = { col: piece.col, paras: [{ runs: [] }], top: Infinity, bottom: -Infinity, endsWithBreak: false };
        out.push(frag);
        add(piece.text, piece.style);
      } else {
        const newLine = prev && Math.abs(piece.mid - prev.mid) >= lh / 2;
        const lead = afterBreak ? '' : newLine && cut ? '­' : piece.space ? ' ' : '';
        add(lead + piece.text, piece.style);
      }
      frag.endsWithBreak = false;
      // Grown from the inline box to the whole line it stands on.
      frag.top = Math.min(frag.top, piece.top - (lh - piece.h) / 2);
      frag.bottom = Math.max(frag.bottom, piece.bottom + (lh - piece.h) / 2);
      afterBreak = false;
      prev = piece;
    }

    for (const f of out) f.paras = f.paras.filter((p) => p.runs.length);
    return out.filter((f) => f.paras.length);
  }

  /**
   * One block of text: an element that holds inline content, or the loose
   * inline content of an element that also holds blocks (`anonymous`).
   */
  function textBlock(el, cs, nodes, anonymous) {
    const lh = lineHeightOf(cs);
    const fragments = fragmentsOf(piecesOf(nodes, lh), lh);
    if (!fragments.length) return;

    const rects = frags(el);
    const align = alignOf(cs);
    const { asc, desc } = metricsOf(cs);
    const inset = {
      left: px(cs.paddingLeft) + px(cs.borderLeftWidth),
      right: px(cs.paddingRight) + px(cs.borderRightWidth),
      top: px(cs.paddingTop) + px(cs.borderTopWidth),
      bottom: px(cs.paddingBottom) + px(cs.borderBottomWidth),
    };

    fragments.forEach((f, i) => {
      const r = rects.find((rect) => colOf(rect) === f.col);
      if (!r) return;
      const box = place(r, f.col);
      box.x += inset.left;
      box.w -= inset.left + inset.right;
      if (anonymous) {
        box.y = f.top - simBox.top;
        box.h = f.bottom - f.top;
      } else {
        const top = r === rects[0] ? inset.top : 0;
        const bottom = r === rects.at(-1) ? inset.bottom : 0;
        box.y += top;
        box.h -= top + bottom;
      }
      items.push({
        type: 'text',
        group: groupOf(el),
        ...box,
        align,
        indent: i === 0 && !anonymous ? px(cs.textIndent) : 0,
        lh,
        asc,
        desc,
        base: styleOf(el),
        paras: f.paras,
        // The last line of a paragraph that goes on overleaf is a full line.
        stretchLast: i < fragments.length - 1 && align === 'justify' && !f.endsWithBreak,
      });
    });
  }

  /** A line of the contents page: title, leader, folio — one paragraph with a tab. */
  function tocLine(li, cs) {
    const [r] = frags(li);
    if (!r) return;
    const title = li.querySelector('.toc-t');
    const number = li.querySelector('.toc-n');
    const dots = li.querySelector('.toc-dots');
    const box = place(r);
    const indent = px(cs.paddingLeft);

    const runs = [{ text: title.textContent.replace(/\s+/g, ' ').trim(), style: styleOf(title) }];
    const folio = number?.textContent.trim() ?? '';
    if (indent) runs.unshift({ tab: true });
    if (folio) runs.push({ tab: true }, { text: folio, style: styleOf(number) });
    const { asc, desc } = metricsOf(cs);

    items.push({
      type: 'text',
      group: groupOf(li),
      ...box,
      align: 'start',
      indent: 0,
      lh: lineHeightOf(cs),
      asc,
      desc,
      base: styleOf(li),
      paras: [{ runs }],
      tab: folio || indent ? { indent, leader: dots && hex(getComputedStyle(dots).borderBottomColor) ? '.' : '' } : null,
      stretchLast: false,
    });
  }

  /** The numeral or bullet of a list item, which is not in the document's text. */
  function listMarker(li, cs) {
    const list = li.parentElement;
    const listStyle = getComputedStyle(list);
    if (listStyle.listStyleType === 'none') return;
    const [r] = frags(li);
    if (!r) return;

    const ordered = list.tagName === 'OL';
    const siblings = [...list.children].filter((c) => c.tagName === 'LI');
    const text = ordered ? `${siblings.indexOf(li) + (Number(list.getAttribute('start')) || 1)}.` : '•';
    const box = place(r);
    const room = px(listStyle.paddingLeft);
    const gap = px(cs.fontSize) * (ordered ? 0.2 : 0.4);
    const lh = lineHeightOf(cs);
    const { asc, desc } = metricsOf(cs);

    items.push({
      type: 'text',
      group: `marker${items.length}`,
      col: box.col,
      x: box.x - room,
      y: box.y,
      w: room - gap,
      h: lh,
      align: 'end',
      indent: 0,
      lh,
      asc,
      desc,
      base: styleOf(li),
      paras: [{ runs: [{ text, style: styleOf(li) }] }],
      stretchLast: false,
    });
  }

  // ── Pictures and rules ────────────────────────────────────────────────────

  function image(img, cs) {
    const [r] = frags(img);
    if (!r || !img.naturalWidth) return;
    const box = place(r);
    // `object-fit: contain` letterboxes the picture inside its box: keep the
    // area the picture really covers, so the frame in Draw is the photograph.
    if (cs.objectFit === 'contain') {
      const scale = Math.min(box.w / img.naturalWidth, box.h / img.naturalHeight);
      const w = img.naturalWidth * scale;
      const h = img.naturalHeight * scale;
      const [ox, oy] = cs.objectPosition.split(' ').map((v) => px(v) / 100);
      box.x += (box.w - w) * ox;
      box.y += (box.h - h) * oy;
      box.w = w;
      box.h = h;
    }
    items.push({ type: 'image', ...box, src: img.getAttribute('src'), alt: img.getAttribute('alt') ?? '' });
  }

  /** Borders, the rules drawn as backgrounds, and the hairline frame of the CIP card. */
  function decorate(el, cs) {
    const rects = frags(el);
    if (!rects.length) return;

    const fill = hex(cs.backgroundColor);
    if (fill) for (const r of rects) items.push({ type: 'rect', ...place(r), fill });

    // A rule: `linear-gradient(c, c) <position> / 100% <thickness> no-repeat`.
    const gradient = /^linear-gradient\((rgba?\([^)]+\))/.exec(cs.backgroundImage);
    if (gradient) {
      const box = place(rects[0]);
      const thickness = px(cs.backgroundSize.split(' ')[1]);
      const at = px(cs.backgroundPositionY) / 100;
      const y = box.y + (box.h - thickness) * at + thickness / 2;
      items.push({ type: 'line', col: box.col, x1: box.x, y1: y, x2: box.x + box.w, y2: y, width: thickness, color: hex(gradient[1]) });
    }

    const frame = /^(rgba?\([^)]+\)) 0px 0px 0px ([\d.]+)px inset/.exec(cs.boxShadow);
    if (frame) {
      const box = place(rects[0]);
      const width = px(frame[2]);
      items.push({ type: 'rect', col: box.col, x: box.x + width / 2, y: box.y + width / 2, w: box.w - width, h: box.h - width, stroke: hex(frame[1]), width });
    }

    for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
      const width = px(cs[`border${side}Width`]);
      const color = hex(cs[`border${side}Color`]);
      if (!width || !color || cs[`border${side}Style`] === 'none') continue;
      for (const r of side === 'Top' ? [rects[0]] : side === 'Bottom' ? [rects.at(-1)] : rects) {
        const b = place(r);
        const line = {
          Top: [b.x, b.y + width / 2, b.x + b.w, b.y + width / 2],
          Bottom: [b.x, b.y + b.h - width / 2, b.x + b.w, b.y + b.h - width / 2],
          Left: [b.x + width / 2, b.y, b.x + width / 2, b.y + b.h],
          Right: [b.x + b.w - width / 2, b.y, b.x + b.w - width / 2, b.y + b.h],
        }[side];
        items.push({ type: 'line', col: b.col, x1: line[0], y1: line[1], x2: line[2], y2: line[3], width, color });
      }
    }
  }

  // ── The walk ──────────────────────────────────────────────────────────────

  const isBlock = (node) =>
    node.nodeType === Node.ELEMENT_NODE && node.tagName !== 'BR' && !getComputedStyle(node).display.startsWith('inline');
  const hasText = (node) => node.nodeType === Node.ELEMENT_NODE || /\S/.test(node.data ?? '');

  function walk(el) {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return;

    // A courtesy blank that follows a text starts under its last line and runs
    // over to the next page: the page it leaves blank is the one it ends on.
    // The blank inside a chronicle is counted where it starts, as the PDF does.
    if (el.matches('.page-blank, .page-title, .page-citations, .page-colophon, .page-part, .tail-group.is-blank')) {
      const r = el.matches('.tail-group') ? frags(el)[0] : frags(el).at(-1);
      if (r) noFolio.add(colOf(r));
    }

    decorate(el, cs);
    if (el.tagName === 'IMG') return image(el, cs);
    if (el.matches('.toc-list > li')) return tocLine(el, cs);
    if (cs.display === 'list-item') listMarker(el, cs);

    const children = [...el.childNodes];
    if (!children.some(isBlock)) return textBlock(el, cs, children, false);

    // Blocks and loose inline content side by side: the inline runs between
    // two blocks make a block of their own.
    let loose = [];
    const flush = () => {
      if (loose.some(hasText)) textBlock(el, cs, loose, true);
      loose = [];
    };
    for (const child of children) {
      if (isBlock(child)) {
        flush();
        walk(child);
      } else {
        loose.push(child);
      }
    }
    flush();
  }

  for (const child of sim.children) walk(child);

  return {
    pages: Math.round(sim.scrollWidth / colWidth),
    items,
    noFolio: [...noFolio],
  };
}
