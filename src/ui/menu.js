// SAO 风格菜单：主列逐条下落 → 橙色高亮(带停留进度条) → 子列与信息面板侧向展开
// 同时支持手势光标(停留或捏合确认)和手指触屏
import { icon } from './icons.js';
import { sfx } from '../audio.js';

const DWELL_CAT = 420, DWELL_ITEM = 1100;

export class Menu {
  constructor(root, build) { this.root = root; this.build = build; this.open_ = false; this.trace = []; root.innerHTML = '<div class="col main"></div><div class="col sub"></div><div class="info"></div>'; [this.main, this.sub, this.info] = root.children; root.addEventListener('click', (e) => { const b = e.target.closest('.row'); if (b) { this.hover(b); this.commit(b); } }); }
  get isOpen() { return this.open_; }

  open(x, y, cx = x, lean = 0) { // lean = 前臂倾向(右手>0 左手<0)，手竖直时退回用手掌位置 cx 判断
    clearTimeout(this.timer); this.tree = this.build(); this.open_ = true; this.cat = null; this.row = null; this.trace = []; this.openedAt = performance.now(); this.sub.innerHTML = this.info.innerHTML = '';
    const W = innerWidth, H = innerHeight, cw = Math.min(128, W * 0.31), flip = Math.abs(lean) > 0.2 ? lean < 0 : cx < W * 0.4; const total = this.tree.length * 50; this.flip = flip;
    this.root.className = `menu show${flip ? ' flip' : ''}`; this.root.style.setProperty('--cw', `${cw}px`); this.main.style.top = this.sub.style.top = this.info.style.top = '';
    // 主列贴着手指内侧；左手使用时整体镜像
    const wide = cw * 3 + 26, left = flip ? Math.min(Math.max(8, x - cw * 0.5), Math.max(8, W - wide - 8)) : Math.max(Math.min(W - 8, x + cw * 0.5), Math.min(W - 8, wide + 8)) - cw;
    // 后置镜头里手从画面下方伸入：条目放在指尖上方，去指最下面一条时手也不会出画
    this.ox = left; this.oy = Math.min(Math.max(70, y - total * 0.85), Math.max(70, H * 0.8 - total)); this.root.style.transform = `translate(${this.ox}px,${this.oy}px)`;
    this.main.innerHTML = this.tree.map((c, i) => this.rowHTML(c, i, 'c')).join(''); sfx('open'); this.tree.forEach((_, i) => setTimeout(() => this.open_ && sfx('row', i), 90 + i * 55));
  }

  rowHTML(d, i, k) { return `<button class="row" data-k="${k}" data-i="${i}" style="--i:${i}"><span class="ic">${icon(d.icon)}</span><span class="tx"><b>${d.zh}</b><small>${d.en || ''}</small></span><i class="bar"></i></button>`; }
  close(silent) { if (!this.open_) return; this.open_ = false; this.row = null; this.root.classList.add('bye'); if (!silent) sfx('close'); this.timer = setTimeout(() => { this.root.className = 'menu'; this.main.innerHTML = this.sub.innerHTML = this.info.innerHTML = ''; }, 260); }
  data(b) { return b.dataset.k === 'c' ? this.tree[b.dataset.i] : this.cat.items[b.dataset.i]; }

  hover(b) {
    if (b === this.row) return; this.row?.classList.remove('hot'); this.row?.style.removeProperty('--p'); this.row = b; this.since = performance.now(); this.done = false; if (!b) return;
    b.classList.add('hot'); sfx('hover'); if (b.dataset.k === 's') this.showInfo(this.data(b));
  }

  showInfo(d) { this.info.innerHTML = `<h3>${d.zh}</h3><em>${d.meta || d.en || ''}</em><p>${d.desc || ''}</p><u>${d.hint || '捏合 或 停留 确认'}</u>`; this.info.classList.remove('in'); void this.info.offsetWidth; this.info.classList.add('in'); }

  commit(b) {
    if (!b) return; const d = this.data(b);
    if (b.dataset.k === 'c') {
      if (this.cat === d) return; this.cat = d; for (const r of this.main.children) r.classList.toggle('sel', r === b);
      this.sub.innerHTML = d.items.map((x, i) => this.rowHTML(x, i, 's')).join(''); const h = d.items.length * 46, H = innerHeight; let top = b.offsetTop - h * 0.4 + 20; top = Math.min(Math.max(top, 60 - this.oy), H - 90 - h - this.oy); this.sub.style.top = `${top}px`; this.info.style.top = `${Math.min(top, H - 90 - 190 - this.oy)}px`; this.sub.style.setProperty('--ay', `${b.offsetTop + 16 - top}px`);
      this.sub.classList.remove('in'); void this.sub.offsetWidth; this.sub.classList.add('in'); this.showInfo({ zh: d.zh, meta: d.en, desc: d.desc, hint: '指向左右两侧的条目' }); sfx('sub'); return;
    }
    b.classList.add('pick'); sfx('select'); const keep = d.run(); if (keep) { b.querySelector('b').textContent = keep; b.classList.remove('pick'); this.since = performance.now() + 700; } else setTimeout(() => this.close(true), 130);
  }

  hit(x, y) { // 吸附：命中区比视觉更大，当前条目还有额外的粘滞
    let best = null, bd = Infinity;
    for (const b of this.root.querySelectorAll('.row')) { const r = b.getBoundingClientRect(), m = b === this.row ? 16 : 7; const dx = Math.max(r.left - x, 0, x - r.right), dy = Math.max(r.top - y, 0, y - r.bottom); if (dx > m + 6 || dy > m) continue; const d = dx + dy * 2 - (b === this.row ? 6 : 0); if (d < bd) { bd = d; best = b; } }
    return best;
  }

  // 手势光标
  cursor(x, y, t) {
    if (!this.open_ || performance.now() - this.openedAt < 380) return 0; const b = this.hit(x, y); this.hover(b); this.trace.push({ t, b }); while (this.trace.length && t - this.trace[0].t > 220) this.trace.shift(); if (!b) return 0;
    const need = b.dataset.k === 'c' ? DWELL_CAT : DWELL_ITEM; const p = this.done || (b.dataset.k === 'c' && this.data(b) === this.cat) ? 0 : Math.min(1, Math.max(0, performance.now() - this.since) / need); b.style.setProperty('--p', p);
    if (p >= 1) { this.done = true; b.style.setProperty('--p', 0); this.commit(b); } return p;
  }

  pinch() { if (!this.open_) return; const b = this.trace.find((k) => k.b && k.b.isConnected)?.b || this.row; if (b) { this.hover(b); this.done = true; this.commit(b); } } // 捏合瞬间指尖会偏移，取 ~200ms 前指着的那条
  leave() { this.hover(null); }
}
