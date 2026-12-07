import test from 'node:test';
import assert from 'node:assert/strict';

import { LanTransport, DEFAULT_PORT } from '../src/net/LanTransport.js';
import { CrateMenu } from '../src/ui/CrateMenu.js';
import { GunsmithMenu, modelBaseStats } from '../src/ui/GunsmithMenu.js';
import { Wallet } from '../src/progression/Crates.js';
import { GunsmithStore } from '../src/progression/Gunsmith.js';

function memoryStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

class FakeElement {
  constructor(tag = 'div', id = '') {
    this.tagName = tag.toUpperCase();
    this.id = id;
    this.className = '';
    this.textContent = '';
    this.value = '';
    this.title = '';
    this.disabled = false;
    this.hidden = false;
    this.clientWidth = 420;
    this.children = [];
    this.listeners = new Map();
    this._html = '';
    this.classList = {
      add: (...cls) => {
        const set = new Set(String(this.className || '').split(/\s+/).filter(Boolean));
        for (const c of cls) set.add(c);
        this.className = [...set].join(' ');
      },
      remove: (...cls) => {
        const set = new Set(String(this.className || '').split(/\s+/).filter(Boolean));
        for (const c of cls) set.delete(c);
        this.className = [...set].join(' ');
      },
    };
    const props = {};
    this.style = {
      setProperty(k, v) { props[k] = v; },
      getPropertyValue(k) { return props[k] || ''; },
    };
  }
  get innerHTML() { return this._html; }
  set innerHTML(v) {
    this._html = String(v);
    this.children = [];
  }
  replaceChildren(...nodes) {
    this.children = nodes.flat();
    for (const n of this.children) if (n && typeof n === 'object') n.parentElement = this;
  }
  append(...nodes) {
    for (const n of nodes) {
      if (n && typeof n === 'object') n.parentElement = this;
      this.children.push(n);
    }
  }
  addEventListener(type, fn) {
    const list = this.listeners.get(type) || [];
    list.push(fn);
    this.listeners.set(type, list);
  }
  dispatch(type, event = {}) {
    for (const fn of this.listeners.get(type) || []) fn({ preventDefault() {}, stopPropagation() {}, ...event });
  }
  click() {
    if (this.disabled) return;
    this.dispatch('click', { type: 'click' });
  }
  select() {}
  get offsetWidth() { return this.clientWidth; }
  findByClass(cls) {
    const out = [];
    const walk = (n) => {
      if (!n || typeof n !== 'object') return;
      if (String(n.className || '').split(/\s+/).includes(cls)) out.push(n);
      for (const c of n.children || []) walk(c);
    };
    walk(this);
    return out;
  }
}

function makeCrateFakeEnv() {
  const byId = new Map([
    ['crate-list', new FakeElement('div', 'crate-list')],
    ['crate-reel', new FakeElement('div', 'crate-reel')],
    ['crate-strip', new FakeElement('div', 'crate-strip')],
    ['crate-odds', new FakeElement('div', 'crate-odds')],
    ['crate-reveal', new FakeElement('div', 'crate-reveal')],
  ]);
  const coinTags = [new FakeElement('span')];
  const ownedTags = [new FakeElement('span')];

  function createTreeForHtml(el, html) {
    // Minimal synthetic children needed by CrateMenu
    el.children = [];
    if (html.includes('crate-actions')) {
      const strong = new FakeElement('strong');
      const blurb = new FakeElement('small'); blurb.className = 'crate-blurb';
      const openBtn = new FakeElement('button'); openBtn.className = 'crate-open';
      const oddsBtn = new FakeElement('button'); oddsBtn.className = 'crate-odds-btn';
      el.children.push(strong, blurb, openBtn, oddsBtn);
      el._map = { strong, '.crate-blurb': blurb, '.crate-open': openBtn, '.crate-odds-btn': oddsBtn };
    } else if (html.includes('<ul></ul>')) {
      const ul = new FakeElement('ul');
      el.children.push(ul);
      el._map = { ul };
    } else if (html.includes('<strong></strong><small>') || html.includes('crate-equip')) {
      const strong = new FakeElement('strong');
      const p = new FakeElement('p');
      const equip = new FakeElement('button'); equip.className = 'crate-equip';
      el.children.push(strong, p, equip);
      el._map = { strong, p, '.crate-equip': equip };
    } else if (html.includes('odds-title')) {
      const title = new FakeElement('p'); title.className = 'odds-title';
      el.children.push(title);
      el._map = { '.odds-title': title };
    }
  }

  class SmartEl extends FakeElement {
    set innerHTML(v) {
      super.innerHTML = v;
      createTreeForHtml(this, this._html);
    }
    get innerHTML() { return super.innerHTML; }
    querySelector(sel) {
      if (this._map?.[sel]) return this._map[sel];
      if (sel.startsWith('#')) return byId.get(sel.slice(1)) || null;
      return null;
    }
  }

  for (const [k] of byId) byId.set(k, new SmartEl('div', k));
  const root = new SmartEl('div', 'start-screen');
  root.querySelector = (sel) => (sel.startsWith('#') ? byId.get(sel.slice(1)) || null : null);

  const prev = {
    document: globalThis.document,
    addEventListener: globalThis.addEventListener,
    matchMedia: globalThis.matchMedia,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    getComputedStyle: globalThis.getComputedStyle,
    DOMMatrixReadOnly: globalThis.DOMMatrixReadOnly,
  };
  globalThis.document = {
    createElement: (tag) => new SmartEl(tag),
    querySelectorAll: (sel) => (sel === '[data-coins]' ? coinTags : sel === '[data-owned]' ? ownedTags : []),
  };
  globalThis.addEventListener = () => {};
  globalThis.matchMedia = () => ({ matches: true });
  globalThis.requestAnimationFrame = () => 0;
  globalThis.getComputedStyle = () => ({ transform: 'none' });
  globalThis.DOMMatrixReadOnly = class { constructor() { this.m41 = 0; } };

  return {
    root,
    byId,
    coinTags,
    ownedTags,
    restore() { Object.assign(globalThis, prev); },
  };
}

function makeGunsmithFakeEnv() {
  const classes = new Map();
  class GsEl extends FakeElement {
    set innerHTML(v) {
      super.innerHTML = v;
      if (this._html.includes('gs-slots')) {
        for (const cls of ['gs-slots', 'gs-options', 'gs-bars', 'gs-code', 'gs-copy', 'gs-apply', 'gs-presets', 'gs-msg']) {
          const c = new GsEl('div'); c.className = cls;
          classes.set(cls, c);
        }
      } else if (this._html.includes('<small></small><strong></strong>')) {
        this._sub = { small: new GsEl('small'), strong: new GsEl('strong') };
      } else if (this._html.includes('gs-notes')) {
        this._sub = { strong: new GsEl('strong'), '.gs-notes': new GsEl('span') };
      } else if (this._html.includes('<span></span>')) {
        this._sub = { span: new GsEl('span') };
      }
    }
    get innerHTML() { return super.innerHTML; }
    querySelector(sel) {
      if (this._sub?.[sel]) return this._sub[sel];
      if (sel.startsWith('.')) return classes.get(sel.slice(1)) || null;
      return null;
    }
  }
  const el = new GsEl('div', 'gs-root');
  const prevDoc = globalThis.document;
  globalThis.document = {
    createElement: (tag) => new GsEl(tag),
    execCommand: () => false,
  };
  return { el, classes, restore() { globalThis.document = prevDoc; } };
}

test('LanTransport guards browser/non-native environments safely', async () => {
  assert.equal(DEFAULT_PORT, 24180);
  const lan = new LanTransport();
  assert.equal(lan.available, false);
  assert.equal(await lan.listen('msg', () => {}), null);
  await assert.rejects(() => lan.startHost(), /اندروید/);
  await assert.rejects(() => lan.connect('192.168.1.2'), /اندروید/);
  await assert.rejects(() => lan.send('hi'), /اندروید/);
  await assert.rejects(() => lan.sendTo('p1', 'hi'), /اندروید/);
  await lan.close('host');
  assert.equal(lan.role, null);
});

test('CrateMenu renders crates, odds sheet, opens & skips reel, and equips reward', () => {
  const env = makeCrateFakeEnv();
  try {
    const storage = memoryStorage();
    const wallet = new Wallet(storage, () => 1000);
    wallet.grantCrate('field', 2);
    const events = { wins: 0, equipped: null, openSfx: 0, revealSfx: 0 };

    const menu = new CrateMenu(env.root, {
      wallet,
      swatch: () => '#112233',
      onWin: () => { events.wins++; },
      onEquip: (skin) => { events.equipped = skin; },
      sound: { open: () => { events.openSfx++; }, reveal: () => { events.revealSfx++; }, tick: () => {} },
    });

    const listEl = env.byId.get('crate-list');
    assert.ok(listEl.children.length >= 4);
    assert.ok(env.coinTags[0].textContent.length > 0);
    assert.match(env.ownedTags[0].textContent, /صندوق/);

    menu.showOdds('field');
    const oddsEl = env.byId.get('crate-odds');
    assert.equal(oddsEl.hidden, false);
    assert.match(oddsEl.querySelector('.odds-title').textContent, /احتمال‌های/);

    const result = menu.open('field', () => 0.42);
    assert.ok(result && result.skin);
    assert.equal(menu.busy, true);
    assert.equal(menu.open('field', () => 0.42), null); // busy lock
    assert.equal(events.openSfx, 1);

    menu.skip();
    assert.equal(menu.busy, false);
    assert.equal(events.wins, 1);
    assert.equal(events.revealSfx, 1);
    const revealEl = env.byId.get('crate-reveal');
    assert.equal(revealEl.hidden, false);
    assert.equal(revealEl.querySelector('strong').textContent, result.skin.name);

    revealEl.querySelector('.crate-equip').click();
    assert.equal(events.equipped?.id, result.skin.id);
  } finally {
    env.restore();
  }
});

test('GunsmithMenu renders slots/bars, equips attachments, saves presets, and applies share codes', () => {
  const env = makeGunsmithFakeEnv();
  try {
    const store = new GunsmithStore(memoryStorage());
    const loadout = {
      rifle: { model: 'ak', skin: 'factory' },
      pistol: { model: 'glock', skin: 'factory' },
      shotgun: { model: 'pump', skin: 'factory' },
      sniper: { model: 'awp', skin: 'factory' },
    };
    let changes = 0;
    let applied = null;

    const base = modelBaseStats('rifle', 'ak');
    assert.ok(Number.isFinite(base.damage) && base.damage > 0);

    const menu = new GunsmithMenu(env.el, {
      store,
      getLoadout: () => loadout,
      onChange: () => { changes++; },
      applyShare: (decoded) => { applied = decoded; return true; },
    });

    menu.render('rifle', 'ak');
    assert.equal(env.classes.get('gs-slots').children.length, 9);
    assert.ok(env.classes.get('gs-bars').children.length >= 4);
    assert.match(env.classes.get('gs-code').value, /^RF1-/);

    // Equip an unlocked level-1 muzzle attachment
    menu.slotId = 'muzzle';
    menu.set('rifle', 'ak', 'suppressor');
    assert.equal(changes, 1);
    assert.equal(store.build('ak', 'rifle').muzzle, 'suppressor');

    // Locked attachment rejects and reports unlock level without calling onChange
    menu.slotId = 'optic';
    menu.set('rifle', 'ak', 'holo');
    assert.equal(changes, 1);
    assert.match(env.classes.get('gs-msg').textContent, /سطح/);

    // Invalid vs valid share code
    env.classes.get('gs-code').value = 'bad-code';
    env.classes.get('gs-apply').click();
    assert.match(env.classes.get('gs-msg').textContent, /معتبر نیست/);

    const validMenu = new GunsmithMenu(env.el, {
      store,
      getLoadout: () => loadout,
      onChange: () => {},
      applyShare: (d) => { applied = d; return true; },
    });
    validMenu.render('rifle', 'ak');
    validMenu.el.querySelector('.gs-apply').click();
    assert.ok(applied?.builds?.ak?.muzzle === 'suppressor');

    // Save preset button creates a preset in GunsmithStore
    const presetButtons = env.classes.get('gs-presets').children;
    presetButtons[presetButtons.length - 1].click();
    assert.equal(store.presets.length, 1);
  } finally {
    env.restore();
  }
});
