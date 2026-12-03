/**
 * A forced line break between two stretches of running text is a
 * paragraph break the manuscript typed with one newline instead of two.
 *
 * Left as a `<br>`, the second half starts flush left in a book whose
 * paragraphs are indented — the editor counted them as paragraphs "sin
 * sangría". This pass splits such a paragraph in two, so the one rule of the
 * book (first-line indent, none after a title) reaches them as well.
 *
 * Short lines are left alone: an address, a roll of names or a list of charges
 * is broken on purpose.
 */

import { visit, SKIP } from 'unist-util-visit';

/** Both halves must read as prose: at least this many characters each. */
const MIN_PROSE = 90;

const textOf = (nodes) =>
  nodes.map((n) => (n.type === 'text' ? n.value : n.children ? textOf(n.children) : '')).join('');

export function rehypeSplitBreaks() {
  return (tree) => {
    visit(tree, 'element', (node, index, parent) => {
      if (node.tagName !== 'p' || !parent || index === undefined) return undefined;
      if (!node.children.some((c) => c.type === 'element' && c.tagName === 'br')) return undefined;

      const runs = [[]];
      for (const child of node.children) {
        if (child.type === 'element' && child.tagName === 'br') runs.push([]);
        else runs.at(-1).push(child);
      }

      // Join the runs back wherever the break is not between two sentences.
      const parts = [runs[0]];
      for (const run of runs.slice(1)) {
        const before = textOf(parts.at(-1)).trim();
        const after = textOf(run).trim();
        // The manuscript drops the full stop often enough («el 28 de junio de
        // 1968», «(Pág. 18») that the capital after the break is the test.
        const opens = /^[“«"¿¡—–-]?\p{Lu}/u.test(after);
        if (opens && before.length >= MIN_PROSE && after.length >= MIN_PROSE) parts.push(run);
        else parts.at(-1).push({ type: 'element', tagName: 'br', properties: {}, children: [] }, ...run);
      }
      if (parts.length === 1) return undefined;

      const trimEdges = (children) => {
        const first = children[0];
        const last = children.at(-1);
        if (first?.type === 'text') first.value = first.value.replace(/^\s+/, '');
        if (last?.type === 'text') last.value = last.value.replace(/\s+$/, '');
        return children;
      };
      const paragraphs = parts.map((children, k) => ({
        type: 'element',
        tagName: 'p',
        // The id, if any, stays on the first half.
        properties: k === 0 ? node.properties : {},
        children: trimEdges(children),
      }));
      parent.children.splice(index, 1, ...paragraphs.flatMap((p, k) => (k ? [{ type: 'text', value: '\n' }, p] : [p])));
      return [SKIP, index + paragraphs.length * 2 - 1];
    });
  };
}
