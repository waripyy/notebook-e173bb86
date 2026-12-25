'use strict';
const $ = (s) => document.querySelector(s);
const STEP = 80;
let M = [], title = '', byId = new Map(), days = new Map(), plain = [];
let lo = 0, hi = 0;
let head = [], album = new Map();

function el(tag, props = {}, ...kids) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids.filter((k) => k !== null && k !== undefined && k !== false));
  return node;
}
const url = (path) => 'media/' + path.split('/').map(encodeURIComponent).join('/');
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const dayName = (d, opts = { day: 'numeric', month: 'long', year: 'numeric' }) =>
  d ? new Date(d + 'T12:00').toLocaleDateString('ru', opts) : '';
const shortDay = (m) => `${dayName(m.day, { day: 'numeric', month: 'short' })}, ${m.time}`;
const mine = (m) => !m.from.startsWith(title);

const KINDS = {
  photo: 'Фото', video: 'Видео', voice: 'Голосовые', round: 'Кружочки', audio: 'Музыка', file: 'Файлы',
};

function summary(i) {
  if (plain[i]) return plain[i];
  const media = (M[i].media || [])[0];
  if (!media) return M[i].service || '';
  return { photo: 'Фото', video: 'Видео', voice: 'Голосовое сообщение', round: 'Кружочек', sticker: 'Стикер ' + (media.emoji || ''), gif: 'GIF' }[media.type] || media.title || 'Вложение';
}

/* ---------- вход ---------- */

async function start() {
  const res = await fetch('api/data');
  if (res.status === 401) {
    $('#login').hidden = false;
    $('#password').focus();
    return;
  }
  const data = await res.json();
  M = data.messages;
  title = data.title;
  const scratch = document.createElement('textarea');
  M.forEach((m, i) => {
    byId.set(m.id, i);
    if (!days.has(m.day)) days.set(m.day, []);
    days.get(m.day).push(i);
    scratch.innerHTML = (m.text || '').replace(/<br>|<\/p>/g, ' ').replace(/<[^>]+>/g, '');
    plain[i] = scratch.value.trim();
  });
  $('#login').hidden = true;
  $('#app').hidden = false;
  $('#home').textContent = title;
  document.title = title;
  buildAlbums();
  buildDays();
  buildKinds();
  const saved = byId.get(Number(localStorage.getItem('pos')));
  jump(saved ?? 0, false);
  buildCover(saved);
}

/* ---------- обложка ---------- */

const count = (n) => n.toLocaleString('ru');

function buildCover(saved) {
  const keys = [...days.keys()].filter(Boolean);
  const total = (kind) => ofKind(kind).length;
  const seconds = ofKind('voice').reduce((sum, [, x]) => sum + (x.dur || 0), 0);
  const rows = [
    ['Дней', keys.length],
    ['Сообщений', M.filter((m) => !m.service).length],
    ['Фотографий', total('photo')],
    ['Видео и кружочков', total('video') + total('round')],
    ['Голосовых', total('voice')],
  ].filter(([, n]) => n);
  const items = rows.map(([label, n]) => el('li', {}, label, el('b', {}, count(n))));
  if (seconds >= 60) {
    const h = Math.floor(seconds / 3600), min = Math.round(seconds % 3600 / 60);
    items.push(el('li', {}, 'Голоса', el('b', {}, h ? `${h} ч ${min} мин` : `${min} мин`)));
  }
  $('#stats').replaceChildren(...items);
  $('#cover-title').textContent = title;
  $('#cover-dates').textContent = keys.length ? `${dayName(keys[0])} — ${dayName(keys.at(-1))}` : '';
  $('#cover-continue').hidden = saved === undefined;
  $('#cover-continue').onclick = () => jump(saved);
  $('#cover').hidden = false;
}

function randomMoment() {
  const pool = [...M.keys()].filter((i) => !M[i].service);
  jump(pool[Math.floor(Math.random() * pool.length)]);
}
$('#cover-start').onclick = () => jump(0, false);
$('#cover-random').onclick = randomMoment;
$('#random').onclick = randomMoment;
$('#home').onclick = () => buildCover(byId.get(Number(localStorage.getItem('pos'))));

function theme(name) {
  document.documentElement.dataset.theme = name;
  localStorage.setItem('theme', name);
}
theme(localStorage.getItem('theme') || 'day');
$('#theme').onclick = () => theme(document.documentElement.dataset.theme === 'day' ? 'evening' : 'day');

/* ---------- альбомы: фото, присланные подряд ---------- */

function buildAlbums() {
  const single = (m) => m && !m.service && !m.text && !m.reply && !m.fwd && !m.reactions
    && m.media?.length === 1 && m.media[0].type === 'photo' && m.media[0].src;
  M.forEach((m, i) => {
    const prev = M[i - 1];
    const join = single(m) && single(prev) && prev.from === m.from && prev.day === m.day
      && prev.time === m.time && album.get(head[i - 1])?.length !== 9;
    head[i] = join ? head[i - 1] : i;
    if (join) {
      if (!album.has(head[i])) album.set(head[i], [head[i]]);
      album.get(head[i]).push(i);
    }
  });
}

$('#login').onsubmit = async (e) => {
  e.preventDefault();
  const res = await fetch('login', { method: 'POST', body: JSON.stringify({ password: $('#password').value }) });
  if (res.ok) {
    $('#password').value = '';
    start();
  } else $('#login-error').textContent = await res.text();
};
$('#logout').onclick = async () => {
  await fetch('logout', { method: 'POST' });
  location.reload();
};

/* ---------- лента ---------- */

function daySep(day) {
  return el('div', { className: 'sep' }, el('strong', {}, dayName(day, { day: 'numeric', month: 'long' })),
    el('span', {}, `${dayName(day, { weekday: 'long' })}, сообщений: ${count(days.get(day).length)}`));
}

function render(i) {
  const m = M[i];
  if (head[i] !== i) return el('div', { hidden: true });
  if (m.service) return el('div', { className: 'note' }, m.service);
  const prev = M[i - 1];
  const first = !prev || prev.service || prev.from !== m.from || prev.day !== m.day;
  const body = el('div');
  if (first) body.append(el('div', { className: 'name' }, m.from));
  if (m.fwd) body.append(el('div', { className: 'muted' }, `Переслано от ${m.fwd.from} ${m.fwd.date}`));
  if (m.reply !== undefined) {
    const j = byId.get(m.reply);
    body.append(j === undefined
      ? el('div', { className: 'quote muted' }, 'Ответ на сообщение вне экспорта')
      : el('button', { className: 'quote', onclick: () => jump(j) },
        el('div', { className: 'name' }, M[j].from || ''), el('div', {}, summary(j))));
  }
  const group = album.get(i);
  if (group) {
    body.append(el('div', { className: `album${group.length > 4 ? ' three' : ''}` },
      ...group.map((j) => attachment(j, M[j].media[0]))));
  } else (m.media || []).forEach((x) => body.append(attachment(i, x)));
  if (m.text) {
    const text = el('div', { className: 'text' });
    text.innerHTML = m.text; // очищено на сервере
    body.append(text);
  }
  if (m.reactions) body.append(el('div', { className: 'react' }, ...m.reactions.map(([e, n]) => el('span', {}, n > 1 ? `${e} ${n}` : e))));
  return el('div', { className: `entry${mine(m) ? '' : ' them'}${first ? ' first' : ''}` },
    el('time', { title: dayName(m.day) }, m.time), body);
}

function sized(node, x, max) {
  const w = x.w || max, h = x.h || max * 0.75;
  const scale = Math.min(max / w, 1.4);
  node.style.width = `${Math.round(w * scale)}px`;
  node.style.aspectRatio = `${w} / ${h}`;
  return node;
}

function attachment(i, x) {
  const img = (src) => el('img', { src: url(src), loading: 'lazy', alt: '' });
  if (x.type === 'voice' || x.type === 'audio') return x.src ? voice(i, x) : missing(x);
  if (x.type === 'photo' && x.src) {
    return sized(el('button', { className: 'photo', onclick: () => openBox(i) }, img(x.thumb || x.src)), x, 300);
  }
  if (x.type === 'video' && x.src) {
    return sized(el('button', { className: 'video', onclick: () => openBox(i) },
      x.thumb && img(x.thumb), el('span', { className: 'play' }, '▶'), el('span', { className: 'badge' }, clock(x.dur || 0))), x, 300);
  }
  if (x.type === 'round' && x.src) return round(x);
  if (x.type === 'sticker' || x.type === 'gif') {
    if (x.src && /\.(webm|mp4)$/i.test(x.src)) {
      const video = el('video', { className: 'sticker', src: url(x.src), muted: true, loop: true, playsInline: true, preload: 'none' });
      video.dataset.loop = '1';
      if (x.thumb) video.poster = url(x.thumb);
      seen.observe(video);
      return video;
    }
    const src = x.src && !/\.tgs$/i.test(x.src) ? x.src : x.thumb;
    return src ? el('img', { className: 'sticker', src: url(src), loading: 'lazy', alt: x.emoji || 'Стикер' })
      : el('div', { className: 'sticker emoji' }, x.emoji || '🙂');
  }
  if (x.type === 'file') return el('a', { className: 'file', href: url(x.src), download: '' }, `📎 ${x.title} ${x.note || ''}`);
  return missing(x);
}
const missing = (x) => el('div', { className: 'muted' }, `${x.title || 'Вложение'} ${x.note || ''} (нет в экспорте)`);

const seen = new IntersectionObserver((entries) => entries.forEach((e) => {
  if (e.isIntersecting) e.target.play().catch(() => {});
  else e.target.pause();
}));

function round(x) {
  const box = el('button', { className: 'video round' }, x.thumb && el('img', { src: url(x.thumb), alt: '' }),
    el('span', { className: 'play' }, '▶'), el('span', { className: 'badge' }, clock(x.dur || 0)));
  box.onclick = () => {
    let video = box.querySelector('video');
    if (!video) {
      video = el('video', { src: url(x.src), playsInline: true });
      video.onended = video.onpause = () => box.querySelector('.play').hidden = false;
      video.onplay = () => box.querySelector('.play').hidden = true;
      box.querySelector('img')?.remove();
      box.querySelector('.badge').remove();
      box.prepend(video);
    }
    if (video.paused) video.play();
    else video.pause();
  };
  return box;
}

function node(i) {
  const n = render(i);
  n.dataset.i = i;
  return n;
}

function range(from, to) {
  const out = document.createDocumentFragment();
  for (let i = from; i < to; i++) {
    if (i === 0 || M[i].day !== M[i - 1].day) out.append(daySep(M[i].day));
    out.append(node(i));
  }
  return out;
}

function jump(i, flash = true) {
  seen.disconnect();
  $('#cover').hidden = true;
  i = head[i] ?? i;
  lo = head[Math.max(0, i - 40)] ?? 0;
  hi = Math.min(M.length, i + STEP);
  $('#stream').replaceChildren(range(lo, hi));
  const target = $(`#stream [data-i="${i}"]`);
  const chat = $('#chat');
  const before = target?.previousElementSibling;
  const anchor = before?.className === 'sep' ? before : target;
  chat.scrollTop = i === 0 || !anchor ? 0 : chat.scrollTop + anchor.getBoundingClientRect().top - chat.getBoundingClientRect().top - 8;
  if (flash) target?.classList.add('flash');
  const stream = $('#stream');
  stream.classList.remove('turned');
  void stream.offsetWidth;
  stream.classList.add('turned');
  $('#side').classList.remove('open');
  closeBox();
  onScroll();
}

let saveTimer;
function onScroll() {
  const chat = $('#chat');
  if (chat.scrollTop < 900 && lo > 0) {
    const from = head[Math.max(0, lo - STEP)];
    const height = chat.scrollHeight, top = chat.scrollTop;
    $('#stream').prepend(range(from, lo));
    // разделитель дня на стыке принадлежит только началу дня
    lo = from;
    chat.scrollTop = top + chat.scrollHeight - height;
  }
  if (chat.scrollHeight - chat.scrollTop - chat.clientHeight < 900 && hi < M.length) {
    const to = Math.min(M.length, hi + STEP);
    $('#stream').append(range(hi, to));
    hi = to;
  }
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const r = chat.getBoundingClientRect();
    const hit = [...$('#stream').children].find((n) => n.dataset.i && n.getBoundingClientRect().bottom > r.top + 20);
    if (!hit) return;
    const m = M[hit.dataset.i];
    $('#now').textContent = dayName(m.day, { day: 'numeric', month: 'long' });
    localStorage.setItem('pos', m.id);
  }, 120);
}
$('#chat').addEventListener('scroll', onScroll, { passive: true });
$('#stream').addEventListener('click', (e) => e.target.closest('.spoiler')?.classList.toggle('shown'));

/* ---------- голосовые и музыка ---------- */

const audio = new Audio();
const needM4a = !audio.canPlayType('audio/ogg; codecs=opus');
let playing = null; // номер сообщения
let speed = Number(localStorage.getItem('speed')) || 1;

function voiceOf(i) {
  return M[i]?.media?.find((x) => x.src && (x.type === 'voice' || x.type === 'audio'));
}

function play(i) {
  if (playing === i) {
    if (audio.paused) audio.play();
    else audio.pause();
    return;
  }
  const x = voiceOf(i);
  playing = i;
  audio.src = url(x.src) + (needM4a && x.src.endsWith('.ogg') ? '?as=m4a' : '');
  audio.playbackRate = audio.defaultPlaybackRate = x.type === 'voice' ? speed : 1;
  audio.play().catch(() => {});
  $('#player').hidden = false;
  $('#p-name').textContent = `${M[i].from} · ${shortDay(M[i])}`;
  paint();
}

function total(x) {
  return Number.isFinite(audio.duration) ? audio.duration : x.dur || 1;
}

const waves = new Map();
const nearby = new IntersectionObserver((entries) => entries.forEach(async (e) => {
  if (!e.isIntersecting) return;
  nearby.unobserve(e.target);
  const src = e.target.dataset.src;
  if (!waves.has(src)) {
    waves.set(src, fetch(url(src).replace('media/', 'api/wave/')).then((r) => r.ok ? r.json() : []).catch(() => []));
  }
  const heights = await waves.get(src);
  e.target.querySelectorAll('i').forEach((bar, n) => bar.style.height = `${heights[n] ?? 8}%`);
}), { rootMargin: '300px' });

function voice(i, x) {
  const btn = el('button', { className: 'btn', type: 'button', onclick: () => play(i) }, '▶');
  btn.setAttribute('aria-label', 'Играть');
  const bar = el('input', { type: 'range', min: 0, max: 1000, value: 0 });
  bar.setAttribute('aria-label', 'Перемотка');
  bar.oninput = () => {
    if (playing !== i) play(i);
    const seek = () => audio.currentTime = bar.value / 1000 * total(x);
    if (audio.readyState) seek();
    else audio.addEventListener('loadedmetadata', seek, { once: true });
  };
  const wave = el('div', { className: 'wave' }, ...Array.from({ length: 44 }, () => el('i')), bar);
  wave.dataset.src = x.src;
  nearby.observe(wave);
  const box = el('div', { className: 'voice' }, btn, el('div', { className: 'info' },
    x.type === 'audio' && el('div', { className: 'label' }, x.title || 'Аудио'), wave,
    el('div', { className: 'time' }, clock(x.dur || 0))));
  box.dataset.a = i;
  queueMicrotask(paint);
  return box;
}

function paint() {
  document.querySelectorAll('[data-a]').forEach((box) => {
    const i = Number(box.dataset.a), on = i === playing, x = voiceOf(i);
    const part = on ? audio.currentTime / total(x) : 0;
    box.querySelector('.btn').textContent = on && !audio.paused ? '❚❚' : '▶';
    box.querySelector('input').value = part * 1000;
    box.querySelectorAll('.wave i').forEach((bar, n, all) => bar.classList.toggle('done', n < part * all.length));
    box.querySelector('.time').textContent = on ? `${clock(audio.currentTime)} / ${clock(total(x))}` : clock(x.dur || 0);
  });
  $('#p-toggle').textContent = audio.paused ? '▶' : '❚❚';
  $('#p-speed').textContent = `${speed}×`;
}

['play', 'pause', 'timeupdate', 'loadedmetadata'].forEach((name) => audio.addEventListener(name, paint));
audio.addEventListener('play', () => document.querySelectorAll('video:not([data-loop])').forEach((v) => v.pause()));
document.addEventListener('play', (e) => {
  if (e.target.tagName !== 'VIDEO' || e.target.dataset.loop) return;
  audio.pause();
  document.querySelectorAll('video:not([data-loop])').forEach((v) => v !== e.target && v.pause());
}, true);
audio.addEventListener('ended', () => {
  // следующее голосовое играет само, как в Telegram
  if (voiceOf(playing)?.type !== 'voice') return;
  for (let j = playing + 1; j < Math.min(M.length, playing + 4); j++) {
    if (voiceOf(j)?.type === 'voice') return play(j);
  }
});
$('#p-toggle').onclick = () => play(playing);
$('#p-name').onclick = () => jump(playing);
$('#p-speed').onclick = () => {
  speed = { 1: 1.5, 1.5: 2, 2: 1 }[speed] || 1;
  localStorage.setItem('speed', speed);
  audio.playbackRate = audio.defaultPlaybackRate = speed;
  paint();
};
$('#p-stop').onclick = () => {
  audio.pause();
  playing = null;
  $('#player').hidden = true;
  paint();
};

/* ---------- боковая панель ---------- */

$('#menu').onclick = () => $('#side').classList.add('open');
$('#side-close').onclick = () => $('#side').classList.remove('open');
document.querySelectorAll('[data-tab]').forEach((tab) => {
  tab.onclick = () => document.querySelectorAll('[data-tab]').forEach((t) => {
    t.classList.toggle('on', t === tab);
    $(`#tab-${t.dataset.tab}`).hidden = t !== tab;
  });
});

function buildDays() {
  const list = $('#days');
  const keys = [...days.keys()].filter(Boolean);
  let month = '';
  list.replaceChildren();
  for (const day of keys) {
    const name = dayName(day, { month: 'long', year: 'numeric' });
    if (name !== month) list.append(el('div', { className: 'month display' }, month = name));
    const hours = Array.from({ length: 24 }, () => []);
    for (const i of days.get(day)) if (M[i].time) hours[Number(M[i].time.slice(0, 2))].push(i);
    const top = Math.max(...hours.map((h) => h.length), 1);
    const cells = hours.map((list_, h) => {
      const cell = el('button', { disabled: !list_.length, title: `${h}:00, сообщений: ${list_.length}` }, String(h));
      if (list_.length) {
        const heat = Math.round(12 + 88 * list_.length / top);
        cell.style.setProperty('--heat', `${heat}%`);
        cell.classList.toggle('hot', heat > 55);
        cell.onclick = () => jump(list_[0]);
      }
      return cell;
    });
    const top_ = el('button', { onclick: () => jump(days.get(day)[0]) },
      el('span', {}, dayName(day, { day: 'numeric', month: 'long', weekday: 'short' })),
      el('span', { className: 'muted' }, count(days.get(day).length)));
    list.append(el('div', { className: 'day' }, top_, el('div', { className: 'hours' }, ...cells)));
  }
  const input = $('#date-input');
  input.min = keys[0];
  input.max = keys.at(-1);
  input.onchange = () => {
    if (!input.value) return;
    const day = keys.find((d) => d >= input.value) || keys.at(-1);
    jump(days.get(day)[0]);
  };
}
$('#go-start').onclick = () => jump(0, false);
$('#go-end').onclick = () => {
  jump(M.length - 1, false);
  $('#chat').scrollTop = $('#chat').scrollHeight;
};

let searchTimer;
$('#query').oninput = () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(search, 200);
};
function search() {
  const q = $('#query').value.trim().toLowerCase();
  const hits = [];
  if (q.length >= 2) plain.forEach((t, i) => t.toLowerCase().includes(q) && hits.push(i));
  $('#found').textContent = q.length < 2 ? '' : `Найдено: ${hits.length}${hits.length > 300 ? ', показаны первые 300' : ''}`;
  $('#results').replaceChildren(...hits.slice(0, 300).map((i) => {
    const t = plain[i], at = t.toLowerCase().indexOf(q), from = Math.max(0, at - 40);
    return el('button', { className: 'hit', onclick: () => jump(i) },
      el('div', { className: 'muted' }, `${M[i].from} · ${shortDay(M[i])}`),
      (from ? '…' : '') + t.slice(from, at), el('mark', {}, t.slice(at, at + q.length)), t.slice(at + q.length, at + 100));
  }));
}

function ofKind(kind) {
  const out = [];
  M.forEach((m, i) => (m.media || []).forEach((x) => x.type === kind && x.src && out.push([i, x])));
  return out;
}

function buildKinds() {
  const chips = Object.entries(KINDS).map(([kind, label]) => {
    const list = ofKind(kind);
    if (!list.length) return null;
    const chip = el('button', {}, `${label} ${list.length}`);
    chip.onclick = () => {
      $('#kinds').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === chip));
      gallery(kind, list);
    };
    return chip;
  }).filter(Boolean);
  $('#kinds').replaceChildren(...chips);
  chips[0]?.click();
}

function gallery(kind, list) {
  const tiles = kind === 'photo' || kind === 'video' || kind === 'round';
  const out = el('div', { className: tiles ? 'grid' : '' });
  let day = '';
  for (const [i, x] of list) {
    if (M[i].day !== day) out.append(el('div', { className: 'grid-day' }, dayName(day = M[i].day)));
    if (tiles) {
      const open = kind === 'round' ? () => jump(i) : () => openBox(i);
      out.append(el('button', { onclick: open, title: shortDay(M[i]) },
        x.thumb && el('img', { src: url(x.thumb), loading: 'lazy', alt: '' }), kind !== 'photo' && el('span', {}, clock(x.dur || 0))));
    } else {
      out.append(el('div', { className: 'item' },
        el('div', { className: 'meta' }, el('span', { className: 'muted' }, `${M[i].from} · ${M[i].time}`),
          el('button', { className: 'link', onclick: () => jump(i) }, 'в чате →')),
        attachment(i, x)));
    }
  }
  $('#gallery').replaceChildren(out);
}

/* ---------- просмотр фото и видео ---------- */

let viewer = [], at = 0;
function openBox(i) {
  viewer = [...ofKind('photo'), ...ofKind('video')].sort((a, b) => a[0] - b[0]);
  at = viewer.findIndex(([j]) => j === i);
  $('#box').hidden = false;
  show();
}
function show() {
  const [i, x] = viewer[at];
  const node = x.type === 'photo'
    ? el('img', { src: url(x.src), alt: '' })
    : el('video', { src: url(x.src), controls: true, autoplay: true, playsInline: true });
  if (x.type === 'video' && x.thumb) node.poster = url(x.thumb);
  $('#box-stage').replaceChildren(node);
  $('#box-info').textContent = `${M[i].from} · ${shortDay(M[i])} · ${at + 1} из ${viewer.length}`;
  $('#box-go').onclick = () => jump(i);
}
function closeBox() {
  $('#box').hidden = true;
  $('#box-stage').replaceChildren();
}
function turn(d) {
  if (viewer[at + d]) {
    at += d;
    show();
  }
}
$('#box-close').onclick = closeBox;
$('#box-prev').onclick = () => turn(-1);
$('#box-next').onclick = () => turn(1);
document.addEventListener('keydown', (e) => {
  if ($('#box').hidden) return;
  if (e.key === 'Escape') closeBox();
  if (e.key === 'ArrowLeft') turn(-1);
  if (e.key === 'ArrowRight') turn(1);
});
let touchX = null;
$('#box').addEventListener('touchstart', (e) => touchX = e.touches.length === 1 ? e.touches[0].clientX : null, { passive: true });
$('#box').addEventListener('touchend', (e) => {
  const dx = e.changedTouches[0].clientX - (touchX ?? e.changedTouches[0].clientX);
  if (Math.abs(dx) > 60) turn(dx < 0 ? 1 : -1);
}, { passive: true });

navigator.serviceWorker.register('sw.js').then(async () => {
  await navigator.serviceWorker.ready;
  if (!navigator.serviceWorker.controller) {
    await new Promise((done) => navigator.serviceWorker.addEventListener('controllerchange', done, { once: true }));
  }
  start();
});
