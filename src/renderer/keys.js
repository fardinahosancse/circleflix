// Keyboard shortcuts of the player: [action, what it does, its key]. Settings shows this list and lets the
// viewer choose other keys, saved per profile as { action: key }.
export const SHORTCUTS = [
  ['toggle', 'Play or pause', ' '], ['back', 'Skip back', 'arrowleft'], ['fwd', 'Skip forward', 'arrowright'], ['skipPart', 'Skip intro or credits', 'o'],
  ['next', 'Next episode', 'n'], ['prev', 'Previous episode', 'p'], ['chapterNext', 'Next chapter', 'pageup'], ['chapterPrev', 'Previous chapter', 'pagedown'],
  ['start', 'Go to the start', 'home'], ['marks', 'Jump to a time', 'g'], ['bookmark', 'Add a bookmark', 'b'],
  ['volUp', 'Louder', 'arrowup'], ['volDown', 'Quieter', 'arrowdown'], ['mute', 'Mute', 'm'], ['audio', 'Audio panel', 'a'],
  ['subs', 'Subtitle panel', 'c'], ['subToggle', 'Subtitles on or off', 't'], ['subEarlier', 'Subtitles earlier', 'z'], ['subLater', 'Subtitles later', 'x'],
  ['fs', 'Full screen', 'f'], ['pip', 'Picture in picture', 'i'], ['video', 'Picture and tools', 'v'], ['eps', 'Episode list', 'e'],
  ['slower', 'Slower', '['], ['faster', 'Faster', ']'], ['normal', 'Normal speed', 'backspace'],
  ['frameBack', 'Previous frame', ','], ['frame', 'Next frame', '.'], ['ab', 'Repeat a part', 'r'], ['shot', 'Screenshot', 's'], ['stats', 'Playback details', 'd'],
];
const NAMES = { ' ': 'Space', arrowleft: '←', arrowright: '→', arrowup: '↑', arrowdown: '↓', pageup: 'Page up', pagedown: 'Page down', backspace: 'Backspace', home: 'Home', end: 'End', enter: 'Enter', delete: 'Delete', insert: 'Insert' };
export const keyName = (k) => (k ? NAMES[k] || (k.length === 1 ? k.toUpperCase() : k[0].toUpperCase() + k.slice(1)) : 'None');
// Which key belongs to which action. An empty string means: no key.
export const keyOf = (id, own = {}) => own[id] ?? SHORTCUTS.find((s) => s[0] === id)[2];
// Keys the player needs for itself: digits jump, Esc closes.
export const RESERVED = /^([0-9]|escape|tab|shift|control|alt|altgraph|meta|capslock|contextmenu|dead|process|unidentified|f\d+)$/;
