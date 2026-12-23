// שורות בעברית: מקור אחד לכל האתרים והמסמכים (DEV/skills/hebrew-lines). באתר מוצר מעתיקים ל-site-src/src/lib/nb.js.
// 1. מילה שפותחת משפט לא נשארת לבד בסוף שורה. 2. מילת יחס לא נשארת בסוף שורה. שתיהן נקשרות למילה הבאה ברווח קשיח.
// 3. כל משפט מתחיל בשורה חדשה (23.12.2026).
const NBSP = '\u00a0';
// lookbehind ולא קבוצה רגילה, כדי שברצף כמו "של כל תשובה" שתי המילים ייקשרו באותו מעבר
const WORDS = 'ובלי|בלי|ללא|על|של|עם|את|אל|לפי|מול|בין|כל|לכל|או|גם|עד|ועד|לא|אם|כי|כמו';
const PREP = new RegExp(`(?<=^|\\s)(${WORDS})(\\s+)(?=\\S)`, 'g');
const IS_PREP = new RegExp(`^(${WORDS})$`);
// סוף משפט, רווח, המילה הראשונה. משפט של מילה אחת ("כן.") לא נקשר למשפט שאחריו
const CLOSE = '["\'\u05f4\u201d\u2019)\\]]*';
const FIRST = new RegExp(`(?<=[.!?\u2026]${CLOSE}\\s+)(\\S*[^\\s.!?\u2026"'\u201d)\\]])(\\s+)(?=\\S)`, 'g');
const START = /^(\s*)(\S*[^\s.!?\u2026"'\u201d)\]])(\s+)(?=\S)/;
// משפט שני בבלוק מתחיל בשורה חדשה. הביטויים משותפים ל-check.mjs, כדי שהתיקון והבדיקה יסכימו מהו משפט.
// "1. כותרת", "א. כהן", "א.ת." וסימן שעומד לבד ("!" בתוך אייקון) אינם סוף משפט.
export const SENTENCE_END = `[.!?\u2026]${CLOSE}$`;
export const NOT_END = '^["\'(\\[]*(\\d+\\.|([\u05d0-\u05eaA-Za-z]\\.)+)$|^[!?]+$';
export const SENTENCE_OPEN = '^["\'\u05f4\u201c\u201d\u2018(\\[]*[\u05d0-\u05ea]';
const END_RE = new RegExp(SENTENCE_END), NOT_RE = new RegExp(NOT_END), OPEN_RE = new RegExp(SENTENCE_OPEN);
const ENDS = new RegExp(`[.!?\u2026]${CLOSE}\\s*$`);

// keepBreaks: בטקסט עם ירידות שורה מפורשות (white-space: pre-line) לא מוחקים את הירידה
export function bindText(text, { sentenceStart = true, keepBreaks = true } = {}) {
  const join = (gap) => (keepBreaks && /\n/.test(gap) ? gap : NBSP);
  let v = text.replace(PREP, (m, w, gap) => w + join(gap)).replace(FIRST, (m, w, gap) => w + join(gap));
  if (sentenceStart) v = v.replace(START, (m, lead, w, gap) => lead + w + join(gap));
  return v;
}

const isEnd = (w) => END_RE.test(w) && !NOT_RE.test(w);
const lastWord = (t) => (t.match(/(\S+)\s*$/) || [])[1] || '';
const breakSentences = (t) => t.replace(/(\S+)(\s+)(?=(\S+))/g, (m, w, gap, next) => (!/\n/.test(gap) && isEnd(w) && OPEN_RE.test(next) ? w + '\n' : m));

// לטקסט שנבנה בסקריפט: מערך של משפטים, כל אחד לשורה משלו
export const splitSentences = (text) => breakSentences(text.replace(/\s*\n\s*/g, ' ')).split('\n').filter(Boolean);

const SKIP = 'script, style, textarea, input, pre, code, [contenteditable="true"]';
const LINES = 'data-nb-lines';
const written = new WeakMap(); // מה כתבנו בכל צומת, כדי להבדיל בין ירידת שורה שלנו לירידת שורה בקוד המקור
const blockOf = (el) => { while (el.parentElement && ['inline', 'contents'].includes(getComputedStyle(el).display)) el = el.parentElement; return el; };

// משפט שני בבלוק מתחיל בשורה חדשה. לא עוטפים ב-span: React מחזיק את צומת הטקסט, והחלפה שלו מפילה את הדף ברינדור הבא.
// לכן משנים רק את תוכן הצומת (\n) ומדליקים על הבלוק white-space: pre-line. התוצאה על המסך זהה לבלוק לכל משפט.
function sentenceLines(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  const edits = new Map();
  let prevBlock = null, prevText = '';
  while (walker.nextNode()) {
    const n = walker.currentNode;
    if (n.nodeType === 1) { if (n.tagName === 'BR') prevBlock = null; continue; }
    const p = n.parentElement;
    if (!n.nodeValue.trim()) { if (prevBlock) prevText += ' '; continue; }
    if (!p || p.closest(SKIP) || p.closest('[data-lines="free"]')) continue;
    const ps = getComputedStyle(p);
    if (ps.whiteSpace === 'nowrap') { // תגית שלא גולשת: עדיין משפט בשורה, בלי לפתוח אותה לגלישה
      const v = breakSentences(n.nodeValue.replace(/[ \t\r\n]+/g, ' '));
      if (v.includes('\n') && ps.textOverflow !== 'ellipsis') { p.style.whiteSpace = 'pre'; n.nodeValue = v; written.set(n, v); }
      prevBlock = null; continue;
    }
    const block = blockOf(p);
    const ours = block.closest(`[${LINES}]`);
    const authored = getComputedStyle(block).whiteSpace.startsWith('pre') && !ours;
    const flat = authored || written.get(n) === n.nodeValue ? n.nodeValue : n.nodeValue.replace(/[ \t\r]*\n\s*/g, ' ');
    // \n שהוספנו בתחילת צומת תקף רק כל עוד הוא ממשיך את הבלוק. ברוחב אחר אותו span יכול להיות block, ואז זו שורה ריקה
    const lead = written.get(n) === n.nodeValue && flat[0] === '\n';
    let v = breakSentences(lead ? ' ' + flat.slice(1) : flat);
    const joined = block === prevBlock && (/\s$/.test(prevText) || /^\s/.test(v));
    if (joined && isEnd(lastWord(prevText)) && OPEN_RE.test((v.match(/\S+/) || [''])[0]) && !/^\s*\n/.test(v)) v = '\n' + v.trimStart();
    if (v !== flat || lead) if (v !== n.nodeValue) { if (!edits.has(block)) edits.set(block, new Map()); edits.get(block).set(n, v); }
    prevBlock = block; prevText = v;
  }
  for (const [block, nodes] of edits) {
    if (!getComputedStyle(block).whiteSpace.startsWith('pre')) {
      // ירידות שורה של קוד המקור היו רווח רגיל עד עכשיו. מיישרים אותן לפני שמדליקים pre-line
      const all = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
      while (all.nextNode()) {
        const n = all.currentNode;
        if (/\n/.test(n.nodeValue) && !nodes.has(n) && !n.parentElement.closest(SKIP) && !getComputedStyle(n.parentElement).whiteSpace.startsWith('pre')) n.nodeValue = n.nodeValue.replace(/\s*\n\s*/g, ' ');
      }
      block.style.whiteSpace = 'pre-line';
      block.setAttribute(LINES, '');
    }
    for (const [n, v] of nodes) { n.nodeValue = v; written.set(n, v); }
  }
}

export function bindElement(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  let prev = '.';
  nodes.forEach((n) => {
    const p = n.parentElement;
    if (!n.nodeValue.trim() || !p || p.closest(SKIP)) return;
    const sentenceStart = ENDS.test(prev);
    prev = n.nodeValue;
    const keepBreaks = getComputedStyle(p).whiteSpace.startsWith('pre');
    let v = bindText(n.nodeValue, { sentenceStart, keepBreaks });
    // מילה פותחת או מילת יחס בסוף הצומת, כשההמשך יושב בתגית צמודה: "אין <b>לנו</b>"
    const next = n.nextSibling;
    if (next && next.nodeType === 1 && next.tagName !== 'BR' && getComputedStyle(next).display === 'inline') {
      const last = v.match(/(^|\s)(\S+)[ \t\r\n]+$/);
      const before = last && v.slice(0, last.index);
      if (last && (IS_PREP.test(last[2]) || (!ENDS.test(last[2]) && (before.trim() ? ENDS.test(before) : sentenceStart)))) v = v.replace(/\s+$/, NBSP);
    }
    if (v !== n.nodeValue) n.nodeValue = v;
  });
}

// פועל גם על תוכן שנטען בהמשך. השם נשמר כדי שהאתרים הקיימים יוכלו להחליף קובץ בלי לשנות קוד.
// sentences: false מכבה את "משפט בשורה". לתוכן שמשתמשים כותבים מספיק data-lines="free" על האלמנט.
export function bindPrepositions(root, { sentences = true } = {}) {
  const run = (el) => { bindElement(el); if (sentences) sentenceLines(el); };
  run(root);
  // מטפלים רק במה שהשתנה, ובלי לדחות: בדף עם הנפשה רצה debounce לא מגיע לעולם. characterData: React מעדכן טקסט במקום.
  let t = 0;
  const dirty = new Set();
  const obs = new MutationObserver((records) => {
    for (const { target } of records) { const el = target.nodeType === 1 ? target : target.parentElement; if (el) dirty.add(el); }
    if (!t) t = setTimeout(flush, 60);
  });
  function flush() {
    t = 0;
    const blocks = new Set([...dirty].filter((el) => root.contains(el)).map((el) => (el === root ? el : blockOf(el))));
    dirty.clear();
    for (const b of blocks) if (![...blocks].some((o) => o !== b && o.contains(b))) run(root.contains(b) ? b : root);
    obs.takeRecords(); // השינויים שלנו
  }
  obs.observe(root, { childList: true, subtree: true, characterData: true });
  // רוחב אחר יכול להפוך span מ-block ל-inline (block lg:inline), ואז השורות מחושבות מחדש
  let width = innerWidth;
  const onResize = () => { if (innerWidth === width) return; width = innerWidth; dirty.add(root); if (!t) t = setTimeout(flush, 60); };
  addEventListener('resize', onResize);
  return () => { clearTimeout(t); obs.disconnect(); removeEventListener('resize', onResize); };
}
