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

// Sugar Cloud alerts: a cloud pops in with a coloured bubble, a kind chip, the headline and a
// line under it; redeems get a pulsing heart with small hearts popping around it.
var al = document.getElementById('al');
var BUMPS = {
  follow: [[70, 10, 160], [210, 0, 200], [-100, 18, 150]], sub: [[90, 14, 150], [260, 0, 210], [-70, 6, 170]],
  paid: [[60, 18, 140], [230, 0, 190], [-110, 10, 160]], cheer: [[80, 6, 170], [250, 14, 150], [-80, 0, 190]],
  raid: [[100, 12, 150], [240, 0, 200], [-90, 16, 140]], redeem: [[70, 14, 170], [250, 2, 190], [-100, 10, 160]]
};
var SPARK = [[-14, 46, 30, 0, 0], [826, 20, 34, .6, 1], [842, 236, 26, 1.2, 0], [24, 248, 24, 1.8, 1], [430, -8, 28, .9, 0], [740, 272, 24, .3, 1]];
function bumps(k) {
  var b = BUMPS[k] || BUMPS.follow;
  [1, 2, 3].forEach(function (n, i) {
    var el = document.getElementById('b' + n), s = b[i];
    el.style.cssText = (s[0] < 0 ? 'right:' + (-s[0]) + 'px' : 'left:' + s[0] + 'px') + ';top:' + s[1] + 'px;width:' + s[2] + 'px;height:' + s[2] + 'px';
  });
}
function lines(e, k, f) {
  var name = Kit.name(e), a = Kit.amount(e), label = f[k + 'Text'] || k, chip = label, head, sub;
  var msg = f.showMessage !== false && e.text && k !== 'redeem' && k !== 'raid' ? Kit.message(e, '1.2em') : '';
  var reward = Kit.esc(e.headline || e.text || 'a reward');
  switch (k) {
    case 'follow': head = Kit.esc(name) + ' followed!'; sub = 'welcome to the cloud, say hi in chat'; break;
    case 'sub':
      head = Kit.esc(name) + ' subscribed!'; if (a) chip += ' · ' + a;
      sub = a ? a + ' of fluffy support' : 'thank you for the fluffy support'; break;
    case 'paid': head = Kit.esc(name) + ' sent ' + Kit.esc(a); chip += ' · ' + a; sub = 'thank you, that means so much'; break;
    case 'cheer': head = Kit.esc(name) + ' cheered ' + Kit.esc(e.paid ? e.paid.amount : '') + '!'; chip += ' · ' + a; sub = 'big stream energy today'; break;
    case 'raid': head = Kit.esc(name) + ' is raiding!'; chip += ' · ' + a; sub = (e.kind.viewers || 0) + ' friends brought snacks'; break;
    default: head = Kit.esc(name) + ' redeemed ' + reward + (/[!?.]$/.test(String(e.headline || e.text || '')) ? '' : '!'); chip += ' · ' + (e.headline || e.text || ''); sub = 'chat is watching';
  }
  return { chip: Kit.esc(chip), head: head, sub: msg || sub };
}
Kit.alerts({
  outMs: 320,
  show: function (e, k, f) {
    var t = lines(e, k, f);
    document.getElementById('chip').innerHTML = t.chip;
    document.getElementById('hd').innerHTML = t.head;
    document.getElementById('sb').innerHTML = t.sub;
    document.getElementById('bub').innerHTML = SC.glyph(k);
    al.className = 'al ' + SC.kindClass(k) + (k === 'redeem' ? ' is-heart' : ' is-bub');
    bumps(k);
    SC.sparkles(document.getElementById('spk'), SPARK, f.sparkle);
    void al.offsetWidth;
    al.classList.add('on');
  },
  hide: function () { al.classList.remove('on'); al.classList.add('out'); }
});
