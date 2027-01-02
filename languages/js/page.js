// What a page can do, as data: what each name reads and changes of it. A name that is not here may do anything.
//
//   tree        what is in what, and in which order        text      what is written in it
//   attributes  and what has a field of its own (id, href) classes   styles
//   value       what somebody has typed or chosen          place     focus, selection, how far it is scrolled
//   storage     address     title     listeners     others (what is elsewhere, and answers)
const LOOK = ['tree', 'text', 'attributes', 'classes', 'styles', 'value', 'place'], FOUND = ['tree', 'attributes', 'classes', 'value', 'place'], ALL = ['tree', 'text', 'attributes', 'classes', 'value'];
const all = (names, what) => Object.fromEntries(names.trim().split(/\s+/).map((n) => [n, what])), ask = (names, reads = [], writes = [], more = {}) => all(names, { looks: 1, calm: 1, reads, writes, ...more }), takes = { looks: 0, later: 1 };

/** What can be called, on something in the page or by itself. */
export const asks = {
  ...ask('createElement createElementNS createDocumentFragment createTextNode createComment createRange createTreeWalker importNode cloneNode'),
  ...ask('querySelector querySelectorAll closest matches getElementsByClassName getElementsByTagName getElementsByName elementFromPoint', FOUND), ...ask('getElementById', ['tree', 'attributes']),
  ...ask('contains compareDocumentPosition hasChildNodes getRootNode isEqualNode', ['tree']),
  ...ask('append appendChild prepend insertBefore before after replaceChildren replaceWith replaceChild remove removeChild insertAdjacentElement insertAdjacentText insertAdjacentHTML insertRow insertCell deleteRow normalize write writeln', [], ALL),
  ...ask('getAttribute hasAttribute', ['attributes', 'classes', 'styles'], [], { plain: 1 }), ...ask('getAttributeNames', ['attributes', 'classes', 'styles']), ...ask('setAttribute removeAttribute toggleAttribute setAttributeNS', ['attributes'], ['attributes', 'classes', 'styles', 'value']),
  ...ask('getPropertyValue', ['styles', 'attributes'], [], { plain: 1 }), ...ask('setProperty removeProperty', [], ['styles', 'attributes']), ...ask('getComputedStyle getBoundingClientRect getClientRects', LOOK, [], { any: 1 }),
  ...ask('focus blur select setSelectionRange setRangeText scrollIntoView scrollTo scrollBy scroll', [], ['place', 'value']), ...ask('getSelection getRangeAt', ['place']),
  ...ask('click requestSubmit submit reset dispatchEvent showModal', ['*'], ['*'], { looks: 0 }),
  ...ask('preventDefault stopPropagation stopImmediatePropagation composedPath'), ...ask('addEventListener window.addEventListener document.addEventListener', [], ['listeners'], takes), ...ask('removeEventListener', [], ['listeners'], { looks: 0, later: 1 }),
  ...ask('getItem', ['storage'], [], { plain: 1 }), ...ask('setItem removeItem', [], ['storage'], { calm: 0 }), ...ask('pushState replaceState', [], ['address'], { calm: 0 }), ...ask('assign reload', [], ['address']),
  ...ask('alert', [], ['output']), ...ask('confirm prompt', ['others'], ['output'], { plain: 1 }), ...ask('matchMedia', ['styles']),
  ...ask('requestAnimationFrame requestIdleCallback', [], ['timers'], { ...takes, timer: 1 }), ...ask('cancelAnimationFrame cancelIdleCallback', [], ['timers']),
  'new EventSource': { looks: 1, calm: 1, writes: ['others'] }, 'new WebSocket': { looks: 1, calm: 1, writes: ['others'] }, 'new AbortController': { looks: 1, calm: 1 }, 'new FormData': { looks: 1, calm: 1, reads: ['tree', 'value', 'attributes'] }, 'new Image': { looks: 1, calm: 1 }, 'new Event': { looks: 1, calm: 1 }, 'new CustomEvent': { calm: 1 }, 'new EventTarget': { looks: 1, calm: 1 }, 'new Blob': { looks: 1, calm: 1 },
  'new MutationObserver': { calm: 1, later: 1, writes: ['listeners'] }, 'new ResizeObserver': { calm: 1, later: 1, writes: ['listeners'] }, 'new IntersectionObserver': { calm: 1, later: 1, writes: ['listeners'] }, ...ask('observe unobserve disconnect', [], ['listeners'], takes),
  'fetch': { looks: 1, reads: ['others'], writes: ['others'], gives: 'later' }, ...ask('abort', [], ['others']), ...ask('send', [], ['others'], { calm: 0 }),
};
/** Who waits for these is called before `focus` and the others have come back. */
export const stirred = /['"`](focus|blur|focusin|focusout)['"`]|\bon(focus|blur)/, stirs = ask('focus blur remove removeChild replaceChildren replaceWith', ['*'], ['*'], { looks: 0 });
/** Fields that make a text of whatever is put there. Nobody uses these names for anything else. */
export const texts = ['textContent', 'innerText', 'innerHTML', 'outerHTML', 'className', 'nodeValue', 'cssText'];
/** What one of these says where something has happened, as in `e.target.value`, is a text, a number, or yes or no. */
export const written = /^(value|checked|valueAsNumber|textContent|innerText|innerHTML|className|id|name|type|href|selectionStart|selectionEnd|scrollTop|scrollLeft)$/, target = /^(target|currentTarget)$/;
/** Fields that something in the page has, and what they say. */
export const gets = {
  ...all('textContent innerText text nodeValue', ['text', 'tree', 'title']), ...all('innerHTML outerHTML', ALL), ...all('value checked selectedIndex selectedOptions files valueAsNumber', ['value']), ...all('validity', ['value', 'attributes']),
  ...all('childNodes firstChild lastChild', ['tree', 'text']), ...all('children firstElementChild lastElementChild nextSibling previousSibling nextElementSibling previousElementSibling parentNode parentElement childElementCount isConnected options rows cells elements forms', ['tree']),
  ...all('className classList', ['classes', 'attributes']), ...all('cssText', ['styles', 'attributes']), ...all('activeElement selectionStart selectionEnd scrollTop scrollLeft scrollX scrollY', ['place']),
  ...all('offsetWidth offsetHeight offsetTop offsetLeft clientWidth clientHeight clientTop clientLeft scrollWidth scrollHeight', ['*', ...LOOK]),
  ...all('id title lang dir hidden name type href src alt placeholder disabled readOnly required min max step htmlFor tabIndex rel target width height action method contentEditable draggable open selected multiple colSpan rowSpan', ['attributes']),
  ...all('dataset', ['attributes']), ...all('location hash search pathname', ['address']),
};
/** What is in a list to choose from, or in a field of several lines, can be what its `value` is. So where a page has one of these, whoever asks for a value also depends on whatever anybody puts anywhere (`put`). A library that
 *  shows things says itself what it puts into one of these, and nothing of the rest matters. */
export const filled = /<(textarea|select|output)|['"`](textarea|select|option|output)\b/i;
/** Where the page begins with a field of several lines and nothing else of this kind, it is enough that nobody puts anything in there but its `value`. The page looks after that itself while it
 * runs (`fields` in js/agent.js): if somebody does, nothing goes in any more until the next start. */
export const watched = (text, html) => html !== undefined && /<textarea\b/i.test(html) && !/<(select|output|option)\b/i.test(html) && !filled.test(text) && !pieces.some((k) => text.includes(k));
export const withPut = (a) => Array.isArray(a) ? a.includes('value') ? [...a, 'put'] : a : { ...a, reads: withPut(a.reads ?? []), writes: (a.writes ?? []).some((t) => t === 'text' || t === 'tree' || t === 'value') ? [...a.writes, 'put'] : a.writes ?? [] };
/** What is only read by whoever looks at the page. */
export const shown = ['textContent', 'innerText', 'document.title'];
/** And these leave nothing else in there, whatever the text is. */
export const empties = ['textContent', 'innerText', 'innerHTML', 'outerHTML'];
/** Who can have a piece of text in hand, and not only what it is in, has one of these names. Otherwise `data` is what came with a message. */
export const pieces = ['childNodes', 'firstChild', 'lastChild', 'nextSibling', 'previousSibling', 'createTextNode', 'createTreeWalker', 'createComment', 'splitText', 'anchorNode', 'focusNode', 'startContainer', 'endContainer', 'commonAncestorContainer', 'getSelection', 'MutationObserver'];
export const pieceGets = all('data', ['text', 'tree', 'title']);
/** What has one of these can have the document itself in hand without its name being written there. Then any `title` can be that of the window. */
export const loose = /ownerDocument|contentDocument|getRootNode|[.\]]\s*document\b|\bdocument\b(?!\s*\??\.)|\b(target|currentTarget|srcElement|composedPath|this|event)\b/, looseGets = { title: ['attributes', 'title'] }, looseSets = { title: ['attributes', 'title'] };
export const sets = {
  ...all('textContent innerText text nodeValue data', ['text']), ...all('innerHTML outerHTML', [...ALL, 'styles']), ...all('value checked selectedIndex valueAsNumber', ['value']), ...all('className', ['classes', 'attributes']), ...all('cssText', ['styles', 'attributes']),
  'document.title': ['title'], ...all('selectionStart selectionEnd scrollTop scrollLeft', ['place']), ...all('location hash search pathname', ['address']),
  // What can be in a field follows from some of them, and which of several is chosen.
  ...all('name type min max step selected multiple', ['attributes', 'value']),
  ...all('id title lang dir hidden href src alt placeholder disabled readOnly required htmlFor tabIndex rel target width height action method contentEditable draggable open colSpan rowSpan', ['attributes']),
};
