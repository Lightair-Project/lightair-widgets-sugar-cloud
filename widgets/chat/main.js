// The packs' shared widget kit, put in front of every widget's own main.js when a pack is built.
// It sits on Lightair's widget bridge (window.lightair, /lightair.js) and gives each widget:
//   - its settings applied live: every field as a CSS variable on <html> (--accent, --textSize)
//     and as a data attribute (data-palette="aqua", data-reduce-motion="true"), on load and
//     whenever the streamer changes one (Lightair sends new values without reloading the page);
//   - small helpers for names, amounts, chat lines, time and storage;
//   - Kit.alerts(): the alert flow for a skin of Lightair's alert box (one alert at a time from
//     Lightair's queue, per-kind on/off and minimums, read-aloud, Skip).
var Kit = (function () {
  var root = document.documentElement;
  var listeners = [];
  var fields = {};

  function kebab(k) { return String(k).replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase(); }

  function apply(f) {
    fields = f || {};
    Object.keys(fields).forEach(function (k) {
      var v = fields[k];
      if (typeof v === 'number') root.style.setProperty('--' + k, String(v));
      else if (typeof v === 'string' && /^(#[0-9a-f]{3,8}|rgba?\(|hsla?\()/i.test(v.trim())) root.style.setProperty('--' + k, v.trim());
      if (typeof v === 'boolean' || (typeof v === 'string' && v.length <= 40 && !/[\n<>"]/.test(v))) {
        root.setAttribute('data-' + kebab(k), String(v));
      }
    });
    var reduce = fields.reduceMotion === true ||
      (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    root.classList.toggle('reduce-motion', !!reduce);
    listeners.forEach(function (fn) { try { fn(fields); } catch (e) { console.error(e); } });
  }

  if (window.lightair) {
    lightair.on('load', function (api) { apply(api.fields); });
    lightair.on('reload', function (api) { apply(api.fields); });
    lightair.on('fields', apply);
  }

  function esc(s) { return window.lightair ? lightair.escape(s) : String(s == null ? '' : s); }

  // what kind of event: follow, sub, paid, cheer, raid, redeem, message, deletion, notice
  function kind(e) {
    if (!e) return '';
    if (e.kind && e.kind.type === 'notice' && e.paid && e.paid.currency === 'CHANNEL_POINTS') return 'redeem';
    if (e.kind && e.kind.type === 'deletion') return 'deletion';
    return window.lightair ? lightair.kindOf(e) : (e.kind && e.kind.type) || '';
  }

  function name(e) { return (e && e.user && (e.user.display_name || e.user.login)) || (e && e.name) || ''; }

  // an event's amount as shown: "$25.00", "500 bits", "84 viewers", "7 months"
  function amount(e) {
    var k = kind(e);
    if (k === 'raid') return (e.kind.viewers || 0) + ' viewers';
    if (e.paid && e.paid.display) return e.paid.display;
    if (k === 'sub' && e.headline) {
      var m = /(\d+)\s*months?/i.exec(e.headline);
      if (m) return m[1] + (m[1] === '1' ? ' month' : ' months');
    }
    return '';
  }

  // the roles Lightair gives a user: broadcaster, moderator, vip, subscriber, member, verified
  function roles(e) { return (e && e.user && e.user.roles || []).map(function (r) { return String(r).toLowerCase(); }); }

  // the most important role, for a badge: broadcaster, mod, vip, sub, or ''
  function badge(e) {
    var r = roles(e);
    if (r.indexOf('broadcaster') >= 0) return 'host';
    if (r.indexOf('moderator') >= 0) return 'mod';
    if (r.indexOf('vip') >= 0) return 'vip';
    if (r.indexOf('subscriber') >= 0 || r.indexOf('member') >= 0) return 'sub';
    return '';
  }

  // a message as safe HTML: text, emotes as pictures, never the sender's own HTML
  function message(e, emoteSize) { return window.lightair ? lightair.render(e, emoteSize) : esc(e && e.text); }

  function icon(platform) { return window.lightair ? lightair.icon(platform) : ''; }

  // "{name} gave {amount}" with an event's values
  function format(template, e) { return window.lightair ? lightair.format(template, e) : String(template || ''); }

  // "2m", "1h", "now"
  function ago(ts, now) {
    var s = Math.max(0, Math.round(((now || Date.now()) - ts) / 1000));
    if (s < 45) return 'now';
    if (s < 3600) return Math.round(s / 60) + 'm';
    if (s < 86400) return Math.round(s / 3600) + 'h';
    return Math.round(s / 86400) + 'd';
  }

  // 3725 s -> "1:02:05"; 125 s -> "2:05"
  function clock(totalSeconds, alwaysHours) {
    var t = Math.max(0, Math.floor(totalSeconds));
    var h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
    var mm = (h || alwaysHours) && m < 10 ? '0' + m : String(m);
    return (h || alwaysHours ? h + ':' : '') + mm + ':' + (s < 10 ? '0' + s : s);
  }

  function get(k, fallback) {
    var v = window.lightair && lightair.storage ? lightair.storage[k] : undefined;
    return v === undefined || v === null ? fallback : v;
  }
  function put(k, v) { if (window.lightair) lightair.store(k, v); }

  // every event Lightair has sent so far (the recent ones first given on load, then live),
  // oldest first, without repeats; fn(list, newest) runs each time it changes
  function history(fn, max) {
    var list = [], seen = {};
    max = max || 100;
    function add(e) {
      if (!e || seen[e.id]) return false;
      seen[e.id] = true;
      if (kind(e) === 'deletion') {
        var k = e.kind;
        list = list.filter(function (x) {
          return !((k.native_id && x.native_id === k.native_id) || (k.user_id && x.user && x.user.id === k.user_id));
        });
        return true;
      }
      list.push(e);
      if (list.length > max) list.shift();
      return true;
    }
    if (window.lightair) {
      lightair.on('load', function (api) { (api.recents || []).forEach(add); fn(list, null); });
      lightair.on('event', function (e) { if (add(e)) fn(list, e); });
    }
    return { list: function () { return list; } };
  }

  // The alert flow for a skin of Lightair's alert box. opts:
  //   show(e, kind, fields): put the alert on screen (return nothing)
  //   hide(): start taking it off
  //   outMs: how long hide's exit takes (default 500)
  // Fields it reads (the built-in alert box's names): duration, speak, <kind>Enabled, paidMin,
  // cheerMin, <kind>Text, <kind>Sound, volume.
  function alerts(opts) {
    var timer = null, showing = false, audio = new Audio();
    function end() {
      if (!showing) return;
      showing = false;
      clearTimeout(timer);
      try { opts.hide(); } catch (err) { console.error(err); }
      setTimeout(function () { lightair.done(); }, opts.outMs == null ? 500 : opts.outMs);
    }
    if (!window.lightair) return;
    lightair.on('skip', end);
    lightair.on('sound', function (m) {
      var a = new Audio(lightair.file(m.file));
      a.volume = Math.min(1, (+m.volume || 100) / 100);
      a.play().catch(function () {});
    });
    lightair.on('alert', function (e) {
      var f = fields, k = kind(e);
      var min = k === 'paid' ? +f.paidMin || 0 : k === 'cheer' ? +f.cheerMin || 0 : 0;
      if (f[k + 'Enabled'] === false || (e.paid && e.paid.amount < min)) return lightair.done();
      showing = true;
      try { opts.show(e, k, f); } catch (err) { console.error(err); }
      var snd = f[k + 'Sound'];
      if (snd) {
        audio.src = lightair.file(snd);
        audio.volume = Math.min(1, (+f.volume || 0) / 100);
        audio.play().catch(function () {});
      }
      if (f.speak && e.text && (k === 'paid' || k === 'cheer')) lightair.speak(e.text);
      clearTimeout(timer);
      timer = setTimeout(end, Math.max(1, +f.duration || 8) * 1000);
    });
  }

  return {
    onFields: function (fn) { listeners.push(fn); if (window.lightair && lightair.loaded) fn(fields); },
    fields: function () { return fields; },
    esc: esc, kind: kind, name: name, amount: amount, roles: roles, badge: badge, message: message,
    icon: icon, format: format, ago: ago, clock: clock, get: get, put: put, history: history, alerts: alerts
  };
})();

// Sugar Cloud's theme and helpers, shared by every widget in the pack.
var SC = (function () {
  var root = document.documentElement;
  var PALETTES = { lilac: '#B9A4F2', mint: '#9FDDC4', peach: '#FFB99C', sky: '#A7D3F7' };
  // the accent: a colour picked away from the default wins; otherwise the palette's
  function accent(f) {
    var a = String(f.accent || '').trim();
    return a && a.toUpperCase() !== '#B9A4F2' ? a : (PALETTES[f.palette] || PALETTES.lilac);
  }
  function theme(f) {
    root.style.setProperty('--ac', accent(f));
    root.style.setProperty('--ts', String(Math.max(100, +f.textSize || 100) / 100));
    root.style.setProperty('--po', String((f.plateOpacity == null ? 94 : +f.plateOpacity) / 100));
  }
  Kit.onFields(theme);

  var KINDS = {
    follow: ['k-follow', 'i-heart'], sub: ['k-sub', 'i-spark'], paid: ['k-don', 'i-coin'],
    cheer: ['k-cheer', 'i-gem'], raid: ['k-raid', 'i-plane'], redeem: ['k-redeem', 'i-heart']
  };
  function kindClass(k) { return (KINDS[k] || KINDS.follow)[0]; }
  function glyph(k) { return '<i class="ic ' + (KINDS[k] || KINDS.follow)[1] + '"></i>'; }

  // sparkles: positions are [left, top, size, delay, pink]; the count comes from the widget's setting
  function sparkles(el, positions, count) {
    var n = Math.max(0, Math.min(positions.length, count == null ? positions.length : +count));
    el.innerHTML = positions.slice(0, n).map(function (s) {
      return '<i class="sp' + (s[4] ? ' pk' : '') + '" style="left:' + s[0] + 'px;top:' + s[1] + 'px;--z:' + s[2] + 'px;--d:' + s[3] + 's"></i>';
    }).join('');
  }

  // what an event says on a recent-events row: "raid 84", "$15.00", "sub, 7 mo", "500 bits", "follow"
  function line(e) {
    var k = Kit.kind(e), a = Kit.amount(e);
    switch (k) {
      case 'follow': return 'follow';
      case 'sub': { var m = /(\d+)/.exec(a); return m ? 'sub, ' + m[1] + ' mo' : 'sub'; }
      case 'paid': return a;
      case 'cheer': return a;
      case 'raid': return 'raid ' + (e.kind.viewers || 0);
      case 'redeem': return 'redeem';
      default: return '';
    }
  }

  // a viewer's name colour (dark enough for cream plates), the same for the same name
  var NAMES = ['#7A5BD6', '#C97A12', '#3F7FCF', '#1F9E6B', '#D2569A'];
  function nameColour(n) {
    var h = 0;
    for (var i = 0; i < n.length; i++) h = (h * 31 + n.charCodeAt(i)) >>> 0;
    return NAMES[h % NAMES.length];
  }
  return { kindClass: kindClass, glyph: glyph, sparkles: sparkles, line: line, nameColour: nameColour };
})();

// Sugar Cloud chat: a name tag (colour dot, role badge, name, platform) over a speech bubble,
// newest at the bottom. Only whole messages stay: the oldest goes when the next one won't fit.
var list = document.getElementById('list');
var ROLE = { host: ['r-bc', 'i-cloud'], mod: ['r-mod', 'i-shield'], vip: ['r-vip', 'i-spark'], sub: ['r-sub', 'i-star'] };
function shown(e, f) {
  if (Kit.kind(e) !== 'message' || !e.user) return false;
  if (f.hideCommands !== false && /^\s*!/.test(e.text || '')) return false;
  var hidden = String(f.hideUsers || '').toLowerCase().split(',').map(function (s) { return s.trim(); }).filter(Boolean);
  return hidden.indexOf(Kit.name(e).toLowerCase()) < 0 && hidden.indexOf((e.user.login || '').toLowerCase()) < 0;
}
function row(e, f) {
  var d = document.createElement('div'), b = Kit.badge(e), role = ROLE[b] || ['r-vw'];
  d.className = 'm ' + role[0];
  d.dataset.id = e.native_id || e.id;
  d.dataset.user = e.user.id;
  var nc = f.ownColours && e.user.color ? Kit.esc(e.user.color) : SC.nameColour(Kit.name(e));
  d.style.setProperty('--nc', nc);
  var tag = '<i class="dot"></i>';
  if (f.showBadges !== false && role[1]) tag += '<span class="rb"><i class="ic ' + role[1] + '"></i></span>';
  tag += '<b>' + Kit.esc(Kit.name(e)) + '</b>';
  if (f.showPlatform !== false && e.platform) tag += '<i class="pf" style="--m:url(\'' + Kit.icon(e.platform) + '\')"></i>';
  d.innerHTML = '<div class="tg">' + tag + '</div><div class="tx">' + Kit.message(e, '1.45em') + '</div>';
  return d;
}
function fit() {
  var max = Math.max(1, +Kit.fields().maxMessages || 6);
  while (list.children.length > max) list.removeChild(list.firstChild);
  function used() {
    var h = 0, n = list.children.length;
    for (var i = 0; i < n; i++) h += list.children[i].offsetHeight;
    return h + 10 * Math.max(0, n - 1) + 6;
  }
  while (list.children.length > 1 && used() > list.clientHeight) list.removeChild(list.firstChild);
}
function add(e, animate) {
  var f = Kit.fields();
  if (!shown(e, f)) return;
  var d = row(e, f);
  if (animate) d.classList.add('rise');
  list.appendChild(d);
  fit();
  var life = +f.lifetime || 0;
  if (life > 0) setTimeout(function () { d.classList.add('gone'); setTimeout(function () { d.remove(); }, 450); }, life * 1000);
}
function remove(e) {
  var k = e.kind || {};
  Array.prototype.slice.call(list.children).forEach(function (d) {
    if ((k.native_id && d.dataset.id === k.native_id) || (k.user_id && d.dataset.user === k.user_id)) d.remove();
  });
}
lightair.on('load', function (api) {
  list.innerHTML = '';
  if (!(+Kit.fields().lifetime > 0)) (api.recents || []).forEach(function (e) { add(e, false); });
});
lightair.on('event', function (e) {
  if (Kit.kind(e) === 'deletion') remove(e);
  else add(e, true);
});
