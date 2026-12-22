// sutalog.js を**本当に実行してみる**検査。
// ★ node --check は構文しか見ない。v10.2 で
//   「1606行の const svg を 532行で呼ぶ」という順番の誤りを出してしまい、
//   読み込んだ瞬間に Cannot access 'svg' before initialization で全部止まった。
//   それを素通りさせたので、ここで実際に走らせる。
const fs = require('fs'), vm = require('vm');

const 何でも = new Proxy(function () {}, {
  get: (t, k) => {
    if (k === '__sutalogWatcher') return undefined;        // 二重起動の番人をすり抜ける
    if (k === Symbol.toPrimitive || k === 'toString') return () => '';
    if (k === Symbol.iterator) return function* () {};
    if (k === 'then') return undefined;                    // await で詰まらせない
    return 何でも;
  },
  set: () => true,
  apply: () => 何でも,
  construct: () => 何でも,
  has: () => true,
});

const 箱 = vm.createContext({
  window: 何でも, document: 何でも, location: 何でも, navigator: 何でも,
  fetch: () => Promise.reject(new Error('検査中は通信しない')),
  setTimeout: () => 0, setInterval: () => 0, clearTimeout: () => {},
  requestAnimationFrame: () => 0, MutationObserver: function () { return 何でも; },
  console: { log(){}, warn(){}, error(){} },
  addEventListener: () => {}, removeEventListener: () => {}, getComputedStyle: () => 何でも,
  localStorage: 何でも, sessionStorage: 何でも, CSS: 何でも, Node: 何でも, Element: 何でも,
  URLSearchParams: URLSearchParams, Date, Math, JSON, Promise, Array, Object, String, Number, RegExp, Map, Set,
});
箱.globalThis = 箱;

try {
  vm.runInContext(fs.readFileSync('sutalog.js', 'utf8'), 箱, { filename: 'sutalog.js' });
  console.log('読み込み OK');
} catch (e) {
  console.error('読み込みで落ちた:', e.message);
  process.exit(1);
}
