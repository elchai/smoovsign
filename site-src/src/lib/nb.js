// שורות בעברית: מקור אחד לכל האתרים והמסמכים (DEV/skills/hebrew-lines). באתר מוצר מעתיקים ל-site-src/src/lib/nb.js.
// הכלל מ-30.12.2026 (אלחי): טקסט רץ נכתב רגיל. הוא זורם לבד, ברווח רגיל בין המילים, בלי ירידת שורה אחרי כל משפט,
// בלי רווחים קשיחים ובלי מתיחה לשני הצדדים. הקובץ הזה לא נוגע בפסקאות, ברשימות ובטבלאות.
// רק בכותרת: מילה פותחת ומילת יחס נקשרות למילה הבאה, ורק אם זה לא מוסיף לכותרת שורה.
const NBSP = '\u00a0';
const WORDS = new Set('ובלי בלי ללא על של עם את אל לפי מול בין כל לכל או גם עד ועד לא אם כי כמו'.split(' '));
const SENTENCE_END = /[.!?\u2026]["'\u05f4\u201d\u2019)\]]*$/;
export const TITLES = 'h1, h2, h3, h4';
const SKIP = 'script, style, textarea, input, pre, code, [contenteditable="true"], [data-lines="free"]';

// opening: האם הטקסט פותח משפט. בלי lookbehind, שמפיל אייפונים ישנים.
export function bindTitle(text, opening = true) {
  const parts = text.split(/([ \t\r\n]+)/); // מילה, רווח, מילה, רווח...
  for (let i = 0; i + 2 < parts.length; i += 2) {
    const word = parts[i];
    if (!word) continue;
    if (parts[i + 2] && !SENTENCE_END.test(word) && (opening || WORDS.has(word))) parts[i + 1] = NBSP;
    opening = SENTENCE_END.test(word);
  }
  return parts.join('');
}

const done = new WeakMap(); // לכל צומת טקסט: מה היה בו במקור ומה כתבנו בו

function fitTitle(el) {
  if (el.closest(SKIP) || getComputedStyle(el).whiteSpace.startsWith('pre')) return;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) if (walker.currentNode.nodeValue.trim() && !walker.currentNode.parentElement.closest(SKIP)) nodes.push(walker.currentNode);
  for (const n of nodes) { const d = done.get(n); if (d && n.nodeValue === d.out) n.nodeValue = d.src; }
  // גלישה מעבר לכותרת, או יותר מ-24 פיקסלים אל השוליים של המכל שלה (כותרת ליד אייקון)
  const over = (x, free) => Math.max(0, x.scrollWidth - x.clientWidth - free);
  const spill = () => over(el, 2) + over(el.parentElement, 24);
  const height = el.offsetHeight, before = spill();
  if (!height) return; // כותרת מוסתרת: אין מה למדוד
  const changed = [];
  let opening = true;
  for (const n of nodes) {
    const src = n.nodeValue, out = bindTitle(src, opening);
    opening = SENTENCE_END.test(src.trim());
    if (out !== src) { n.nodeValue = out; done.set(n, { src, out }); changed.push(n); }
  }
  if (changed.length && (el.offsetHeight > height || spill() > before)) for (const n of changed) { n.nodeValue = done.get(n).src; done.delete(n); }
}

// השם נשמר כדי שהאתרים הקיימים יוכלו להחליף קובץ בלי לשנות קוד. עובד גם על כותרות שנטענות בהמשך.
export function bindPrepositions(root) {
  if (!root) return () => {};
  const dirty = new Set();
  let t = 0;
  const all = () => { root.querySelectorAll(TITLES).forEach((el) => dirty.add(el)); flush(); };
  const obs = new MutationObserver((records) => {
    for (const { target } of records) {
      const el = target.nodeType === 1 ? target : target.parentElement;
      if (!el) continue;
      const title = el.closest(TITLES);
      if (title) dirty.add(title); else el.querySelectorAll(TITLES).forEach((x) => dirty.add(x));
    }
    if (dirty.size && !t) t = setTimeout(flush, 60);
  });
  function flush() {
    clearTimeout(t); t = 0;
    for (const el of dirty) if (root.contains(el)) fitTitle(el);
    dirty.clear();
    obs.takeRecords(); // השינויים שלנו
  }
  all();
  obs.observe(root, { childList: true, subtree: true, characterData: true });
  let live = true, width = innerWidth;
  document.fonts?.ready.then(() => live && all()); // הגופן משנה את רוחב השורות
  const onResize = () => { if (innerWidth !== width) { width = innerWidth; all(); } };
  addEventListener('resize', onResize);
  return () => { live = false; clearTimeout(t); obs.disconnect(); removeEventListener('resize', onResize); };
}
