/* NXgram — Shorts inside the reels section.
   Loads short videos into the reels feed (beside the profile tab) and keeps
   the main feed to posts only. Player is the official embed; nothing is
   downloaded or re-hosted. */
(function () {
  "use strict";

  /* 1. Main feed goes back to posts only. */
  try { nxYtItems = []; } catch (e) {}
  try { nxYtLoad = function () {}; } catch (e) {}
  try { nxBuildFeed = function (posts) { return Array.isArray(posts) ? posts : []; }; } catch (e) {}
  try { localStorage.removeItem("nx_feed_videos_v1"); } catch (e) {}

  /* 2. Shorts. */
  var KEY = "AIzaSyDaDcSoFSmnDfRCuQRbyx_jhSFjuAj-cxA";
  var API = "https://www.googleapis.com/youtube/v3/";
  var CACHE = "nx_shorts_v1";
  var TTL = 6 * 60 * 60 * 1000;
  var MAX_SECONDS = 60;

  var shorts = [];
  var playing = null;
  var injecting = false;
  var observer = null;
  var liked = {};
  try { liked = JSON.parse(localStorage.getItem("nx_short_liked") || "{}") || {}; } catch (e) { liked = {}; }

  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function seconds(iso) {
    var m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso || "");
    if (!m) return 0;
    return (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0);
  }

  function clock(iso) {
    var s = seconds(iso);
    if (!s) return "";
    var m = Math.floor(s / 60);
    return m + ":" + String(s % 60).padStart(2, "0");
  }

  function ago(iso) {
    var t = Date.parse(iso || "");
    if (!t) return "";
    var s = Math.max(0, (Date.now() - t) / 1000);
    if (s < 3600) return Math.max(1, Math.floor(s / 60)) + "m";
    if (s < 86400) return Math.floor(s / 3600) + "h";
    if (s < 2592000) return Math.floor(s / 86400) + "d";
    if (s < 31536000) return Math.floor(s / 2592000) + "mo";
    return Math.floor(s / 31536000) + "y";
  }

  function count(n) {
    n = Number(n) || 0;
    if (n >= 1e7) return (n / 1e7).toFixed(n >= 1e8 ? 0 : 1).replace(/\.0$/, "") + "Cr";
    if (n >= 1e5) return (n / 1e5).toFixed(n >= 1e6 ? 0 : 1).replace(/\.0$/, "") + "L";
    if (n >= 1e3) return (n / 1e3).toFixed(n >= 1e4 ? 0 : 1).replace(/\.0$/, "") + "K";
    return String(n);
  }

  function get(path, params) {
    var qs = new URLSearchParams(Object.assign({}, params, { key: KEY }));
    return fetch(API + path + "?" + qs.toString()).then(function (r) { return r.json(); }).then(function (d) {
      if (d && d.error) throw new Error("api");
      return d;
    });
  }

  function letterAvatar(name) {
    var n = name || "?";
    return "data:image/svg+xml;utf8," + encodeURIComponent(
      "<svg xmlns='http://www.w3.org/2000/svg' width='200' height='200'><rect width='200' height='200' fill='#5851db'/><text x='100' y='130' font-size='100' font-family='Arial' font-weight='bold' fill='#fff' text-anchor='middle'>" +
      esc(n.charAt(0)).toUpperCase() + "</text></svg>");
  }

  function isShortMarker(text) {
    return /#short|#ytshort|#viralshort|#shortvideo|#reels/i.test(text || "");
  }

  function build(items) {
    return items.map(function (it) {
      var sn = it.snippet || {}, st = it.statistics || {}, cd = it.contentDetails || {};
      var th = (sn.thumbnails && (sn.thumbnails.maxres || sn.thumbnails.standard || sn.thumbnails.high)) || {};
      return {
        id: it.id,
        title: sn.title || "",
        channel: sn.channelTitle || "",
        channelId: sn.channelId || "",
        avatar: "",
        thumb: "https://i.ytimg.com/vi/" + it.id + "/maxresdefault.jpg",
        thumbFallback: th.url || ("https://i.ytimg.com/vi/" + it.id + "/hqdefault.jpg"),
        length: clock(cd.duration),
        seconds: seconds(cd.duration),
        views: count(st.viewCount),
        likes: count(st.likeCount),
        ago: ago(sn.publishedAt)
      };
    });
  }

  function loadShorts() {
    var cached = null;
    try { cached = JSON.parse(localStorage.getItem(CACHE) || "null"); } catch (e) {}
    if (cached && cached.items && cached.items.length) {
      shorts = cached.items;
      paint();
      if (Date.now() - (cached.t || 0) < TTL) return;
    }
    var after = new Date(Date.now() - 45 * 86400000).toISOString();
    get("search", {
      part: "snippet", q: "#shorts", type: "video", videoDuration: "short",
      regionCode: "IN", relevanceLanguage: "hi", order: "viewCount",
      maxResults: 50, publishedAfter: after
    }).then(function (found) {
      var ids = (found.items || []).map(function (i) { return i.id && i.id.videoId; }).filter(Boolean);
      if (!ids.length) return null;
      return get("videos", { part: "snippet,statistics,contentDetails", id: ids.join(","), maxResults: 50 });
    }).then(function (vids) {
      if (!vids) return null;
      var keep = (vids.items || []).filter(function (v) {
        var s = seconds(v.contentDetails && v.contentDetails.duration);
        if (!s || s > MAX_SECONDS) return false;
        var text = (v.snippet && (v.snippet.title + " " + v.snippet.description)) || "";
        return isShortMarker(text);
      });
      if (!keep.length) return null;
      var chIds = Array.from(new Set(keep.map(function (v) { return v.snippet.channelId; }).filter(Boolean))).slice(0, 50);
      return get("channels", { part: "snippet", id: chIds.join(","), maxResults: 50 }).then(function (chs) {
        var info = {};
        (chs.items || []).forEach(function (c) {
          var t = (c.snippet && c.snippet.thumbnails && (c.snippet.thumbnails.medium || c.snippet.thumbnails.default)) || {};
          info[c.id] = { country: c.snippet.country || "", avatar: t.url || "" };
        });
        var indian = [], other = [];
        keep.forEach(function (v) {
          var meta = info[v.snippet.channelId] || {};
          var item = build([v])[0];
          var url = meta.avatar || "";
          item.avatar = url.indexOf("//") === 0 ? "https:" + url : url;
          (meta.country === "IN" ? indian : other).push(item);
        });
        return indian.concat(other).slice(0, 20);
      });
    }).then(function (list) {
      if (!list || !list.length) return;
      shorts = list;
      try { localStorage.setItem(CACHE, JSON.stringify({ t: Date.now(), items: list })); } catch (e) {}
      paint();
    }).catch(function () {});
  }

  function style() {
    if (document.getElementById("nxShortStyle")) return;
    var el = document.createElement("style");
    el.id = "nxShortStyle";
    el.textContent = [
      ".nx-short-media{position:absolute;inset:0;background:#000;cursor:pointer;overflow:hidden}",
      ".nx-short-media .reel-bg-media{object-fit:cover}",
      ".nx-short-play{position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);width:66px;height:66px;border-radius:50%;background:rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center;padding-left:5px;box-sizing:border-box}",
      ".nx-short-badge{position:absolute;right:10px;top:14px;background:rgba(0,0,0,.65);color:#fff;font-size:11px;font-weight:600;padding:3px 7px;border-radius:5px;letter-spacing:.3px}",
      ".nx-short-frame{position:absolute;inset:0;width:100%;height:100%;border:0}"
    ].join("");
    document.head.appendChild(el);
  }

  function card(v) {
    var on = !!liked[v.id];
    return '<div class="reel-card" data-nxshort="1" id="nxsh_' + v.id + '">' +
      '<div class="nx-short-media" id="nxshm_' + v.id + '" onclick="nxShortPlay(\'' + v.id + '\')">' +
      '<img class="reel-bg-media" src="' + v.thumb + '" alt="" loading="lazy" onerror="this.onerror=null;this.src=\'' + v.thumbFallback + '\'">' +
      '<span class="nx-short-play"><svg width="26" height="26" viewBox="0 0 24 24" fill="#ffffff"><path d="M8 5v14l11-7z"></path></svg></span>' +
      (v.length ? '<span class="nx-short-badge">' + esc(v.length) + '</span>' : "") +
      "</div>" +
      '<div class="reel-gradient"></div>' +
      '<div class="reel-bottom-info">' +
      '<div class="reel-user-row"><img src="' + (v.avatar || letterAvatar(v.channel)) + '" alt="" onerror="this.onerror=null;this.src=\'' + letterAvatar(v.channel) + '\'">' +
      '<span style="font-weight:600; font-size:14px;">' + esc(v.channel) + "</span>" +
      '<span style="font-size:12px;opacity:.8;margin-left:4px;">' + esc(v.ago) + " · " + esc(v.views) + " views</span></div>" +
      '<div class="reel-caption">' + esc(v.title) + "</div>" +
      "</div>" +
      '<div class="reel-side-actions"><button class="reel-action-unit" onclick="nxShortLike(\'' + v.id + '\', this)">' +
      '<svg width="28" height="28" viewBox="0 0 24 24" fill="' + (on ? "#ff3040" : "none") + '" stroke="' + (on ? "#ff3040" : "#ffffff") + '" stroke-width="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"></path></svg>' +
      "<span>" + esc(v.likes) + "</span></button></div>" +
      "</div>";
  }

  function paint() {
    var box = document.getElementById("reelsFeedContainer");
    if (!box || !shorts.length) return;
    injecting = true;
    Array.prototype.forEach.call(box.querySelectorAll("[data-nxshort]"), function (el) { el.remove(); });
    box.insertAdjacentHTML("beforeend", shorts.map(card).join(""));
    injecting = false;
  }

  window.nxShortPlay = function (id) {
    var v = null;
    for (var i = 0; i < shorts.length; i++) if (shorts[i].id === id) v = shorts[i];
    if (!v) return;
    window.nxShortStop();
    var box = document.getElementById("nxshm_" + id);
    if (!box) return;
    playing = { id: id, html: box.innerHTML };
    var frame = document.createElement("iframe");
    frame.className = "nx-short-frame";
    frame.src = "https://www.youtube.com/embed/" + encodeURIComponent(id) + "?autoplay=1&playsinline=1&rel=0&loop=1&playlist=" + encodeURIComponent(id);
    frame.title = v.title || "Short";
    frame.allow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen";
    frame.allowFullscreen = true;
    frame.setAttribute("referrerpolicy", "strict-origin-when-cross-origin");
    box.innerHTML = "";
    box.appendChild(frame);
  };

  window.nxShortStop = function () {
    if (!playing) return;
    var box = document.getElementById("nxshm_" + playing.id);
    if (box) box.innerHTML = playing.html;
    playing = null;
  };

  window.nxShortLike = function (id, btn) {
    if (liked[id]) delete liked[id]; else liked[id] = 1;
    var on = !!liked[id];
    if (btn) {
      btn.classList.toggle("liked", on);
      var svg = btn.querySelector("svg");
      if (svg) { svg.setAttribute("fill", on ? "#ff3040" : "none"); svg.setAttribute("stroke", on ? "#ff3040" : "#ffffff"); }
    }
    try { localStorage.setItem("nx_short_liked", JSON.stringify(liked)); } catch (e) {}
  };

  function watch() {
    var box = document.getElementById("reelsFeedContainer");
    if (!box || observer) return;
    observer = new MutationObserver(function () {
      if (injecting) return;
      if (!box.querySelector("[data-nxshort]")) paint();
    });
    observer.observe(box, { childList: true });
  }

  function start() {
    style();
    watch();
    paint();
    loadShorts();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
})();

/* ---- autoplay layer: the short in view plays by itself, no tap ---- */
(function () {
  var root = document.getElementById("reelsFeedContainer");
  if (!root || root.__nxAuto) return;
  root.__nxAuto = 1;
  try { window.nxShortPlay = function () {}; } catch (e) {}
  var st = document.createElement("style");
  st.textContent =
    ".nx-short-media .nx-short-play{display:none!important}" +
    ".nx-auto-frame{position:absolute;inset:0;width:100%;height:100%;border:0;background:#000;opacity:0;transition:opacity .25s ease}" +
    ".nx-auto-frame.on{opacity:1}" +
    ".nx-auto-sound{position:absolute;left:14px;bottom:118px;z-index:6;width:40px;height:40px;border-radius:50%;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;border:0;cursor:pointer}" +
    ".nx-auto-sound svg{width:20px;height:20px;fill:#fff}";
  document.head.appendChild(st);

  var soundOn = false;
  try { soundOn = localStorage.getItem("nx_short_sound") === "1"; } catch (e) {}
  var cur = null;

  function icon(up) {
    return up
      ? '<svg viewBox="0 0 24 24"><path d="M3 9v6h4l5 4V5L7 9H3zm13.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z"/></svg>'
      : '<svg viewBox="0 0 24 24"><path d="M3 9v6h4l5 4V5L7 9H3zm18.6 3l1.4-1.4-1.1-1.1L20.5 11l-1.4-1.5-1.1 1.1L19.4 12l-1.4 1.4 1.1 1.1 1.4-1.4 1.4 1.4 1.1-1.1z"/></svg>';
  }

  function stop() {
    if (!cur) return;
    if (cur.frame && cur.frame.parentNode) cur.frame.parentNode.removeChild(cur.frame);
    cur = null;
  }

  function play(card) {
    var id = (card.id || "").replace(/^nxsh_/, "");
    if (!id || (cur && cur.id === id)) return;
    stop();
    var box = document.getElementById("nxshm_" + id);
    if (!box) return;
    var f = document.createElement("iframe");
    f.className = "nx-auto-frame";
    f.setAttribute("allow", "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen");
    f.allowFullscreen = true;
    f.setAttribute("referrerpolicy", "strict-origin-when-cross-origin");
    f.setAttribute("title", "Short");
    f.src = "https://www.youtube.com/embed/" + encodeURIComponent(id) +
      "?autoplay=1&mute=" + (soundOn ? "0" : "1") +
      "&playsinline=1&rel=0&loop=1&playlist=" + encodeURIComponent(id) +
      "&enablejsapi=1&origin=" + encodeURIComponent(location.origin);
    f.onload = function () { f.classList.add("on"); };
    box.appendChild(f);
    cur = { id: id, frame: f };
  }

  function setSound(up) {
    soundOn = up;
    try { localStorage.setItem("nx_short_sound", up ? "1" : "0"); } catch (e) {}
    if (cur && cur.frame && cur.frame.contentWindow) {
      try { cur.frame.contentWindow.postMessage(JSON.stringify({ event: "command", func: up ? "unMute" : "mute", args: [] }), "*"); } catch (e) {}
    }
    var bs = document.querySelectorAll(".nx-auto-sound");
    for (var i = 0; i < bs.length; i++) bs[i].innerHTML = icon(up);
  }

  function addSound(card) {
    var b = document.createElement("button");
    b.className = "nx-auto-sound";
    b.innerHTML = icon(soundOn);
    b.addEventListener("click", function (ev) { ev.stopPropagation(); ev.preventDefault(); setSound(!soundOn); });
    card.appendChild(b);
  }

  function observe() {
    var cards = root.querySelectorAll("[data-nxshort]");
    for (var i = 0; i < cards.length; i++) {
      io.observe(cards[i]);
      if (!cards[i].__nxSnd) { cards[i].__nxSnd = 1; addSound(cards[i]); }
    }
  }

  var io = new IntersectionObserver(function (entries) {
    var best = null;
    entries.forEach(function (en) {
      if (en.isIntersecting) {
        if (!best || en.intersectionRatio > best.intersectionRatio) best = en;
      } else if (cur && en.target.id === "nxsh_" + cur.id) {
        stop();
      }
    });
    if (best && best.intersectionRatio >= 0.55) play(best.target);
  }, { root: root, threshold: [0, 0.55, 0.9] });

  new MutationObserver(function () { observe(); }).observe(root, { childList: true });
  observe();
})();


/* ---- Instagram-style caption block, three-dot menu, share/save ---- */
(function () {
  var root = document.getElementById("reelsFeedContainer");
  if (!root || root.__nxDeco) return;
  root.__nxDeco = 1;
  var KEY = "AIzaSyDaDcSoFSmnDfRCuQRbyx_jhSFjuAj-cxA";
  var DESC_CACHE = "nx_short_desc_v1";
  var desc = {};
  try { desc = JSON.parse(localStorage.getItem(DESC_CACHE) || "{}") || {}; } catch (e) { desc = {}; }
  var saved = {};
  try { saved = JSON.parse(localStorage.getItem("nx_short_saved") || "{}") || {}; } catch (e) { saved = {}; }

  var st = document.createElement("style");
  st.textContent =
    ".reel-card[data-nxshort]{display:flex;flex-direction:column;justify-content:flex-end}" +
    ".reel-card[data-nxshort] .reel-bottom-info{position:relative;z-index:5;padding:0 64px 20px 14px;margin:0}" +
    ".nx-name-row{display:flex;align-items:center;gap:8px;margin-bottom:7px}" +
    ".nx-name-row img{width:32px;height:32px;border-radius:50%;object-fit:cover;border:1px solid rgba(255,255,255,.35)}" +
    ".nx-name{font-weight:700;font-size:14px;color:#fff}" +
    ".nx-dot,.nx-views{font-size:12px;color:rgba(255,255,255,.82)}" +
    ".nx-caption{display:flex;align-items:flex-start;gap:8px}" +
    ".nx-title{flex:1;font-size:13.5px;line-height:1.35;color:#fff;display:-webkit-box;-webkit-line-clamp:1;-webkit-box-orient:vertical;overflow:hidden}" +
    ".nx-more{flex:0 0 auto;background:transparent;border:0;color:#fff;font-size:20px;line-height:1;padding:0 2px;margin-top:-4px;cursor:pointer}" +
    ".nx-desc{font-size:12.5px;line-height:1.35;color:rgba(255,255,255,.8);margin-top:4px;display:-webkit-box;-webkit-line-clamp:1;-webkit-box-orient:vertical;overflow:hidden}" +
    "#nxSheet{position:fixed;inset:0;z-index:99990;background:rgba(0,0,0,.55);display:none;align-items:flex-end}" +
    "#nxSheet.on{display:flex}" +
    "#nxSheet .nx-box{position:relative;background:#161616;color:#fff;width:100%;max-height:74vh;overflow:auto;border-radius:16px 16px 0 0;padding:14px 16px 26px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif}" +
    "#nxSheet .nx-hd{display:flex;align-items:center;gap:10px;margin-bottom:10px}" +
    "#nxSheet .nx-hd img{width:38px;height:38px;border-radius:50%;object-fit:cover}" +
    "#nxSheet .nx-hd b{font-size:15px}" +
    "#nxSheet .nx-hd span{display:block;font-size:12px;color:#9a9a9a}" +
    "#nxSheet .nx-t{font-size:14px;line-height:1.45;margin:0 0 8px;font-weight:600}" +
    "#nxSheet .nx-d{font-size:13px;line-height:1.5;color:#cfcfcf;white-space:pre-wrap;margin:0}" +
    "#nxSheet .nx-x{position:absolute;top:10px;right:14px;background:transparent;border:0;color:#fff;font-size:22px;cursor:pointer}";
  document.head.appendChild(st);

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function sheet() {
    var s = document.getElementById("nxSheet");
    if (s) return s;
    s = el("div", "");
    s.id = "nxSheet";
    s.innerHTML = '<div class="nx-box"><button class="nx-x" aria-label="Close">&times;</button>' +
      '<div class="nx-hd"><img alt=""><div><b></b><span></span></div></div>' +
      '<p class="nx-t"></p><p class="nx-d"></p></div>';
    s.addEventListener("click", function (ev) {
      if (ev.target === s || ev.target.className === "nx-x") s.classList.remove("on");
    });
    document.body.appendChild(s);
    return s;
  }

  function openSheet(card) {
    var id = (card.id || "").replace(/^nxsh_/, "");
    var name = card.querySelector(".nx-name");
    var views = card.querySelector(".nx-views");
    var av = card.querySelector(".nx-name-row img");
    var title = card.querySelector(".nx-title");
    var s = sheet();
    s.querySelector(".nx-hd img").src = av ? av.src : "";
    s.querySelector(".nx-hd b").textContent = name ? name.textContent : "";
    s.querySelector(".nx-hd span").textContent = views ? views.textContent : "";
    s.querySelector(".nx-t").textContent = title ? title.textContent : "";
    var dEl = s.querySelector(".nx-d");
    var dTxt = (desc[id] || "").trim();
    dEl.textContent = dTxt;
    dEl.style.display = dTxt ? "block" : "none";
    s.classList.add("on");
  }

  function fetchDesc() {
    var cards = root.querySelectorAll("[data-nxshort]");
    var ids = [];
    for (var i = 0; i < cards.length; i++) {
      var id = (cards[i].id || "").replace(/^nxsh_/, "");
      if (id && !desc[id]) ids.push(id);
    }
    if (!ids.length) return;
    fetch("https://www.googleapis.com/youtube/v3/videos?part=snippet&id=" + ids.slice(0, 50).join(",") + "&key=" + KEY)
      .then(function (r) { return r.json(); })
      .then(function (d) {
        (d.items || []).forEach(function (v) { desc[v.id] = (v.snippet && v.snippet.description) || ""; });
        try { localStorage.setItem(DESC_CACHE, JSON.stringify(desc)); } catch (e) {}
        fill();
      }).catch(function () {});
  }

  function fill() {
    var cards = root.querySelectorAll("[data-nxshort]");
    for (var i = 0; i < cards.length; i++) {
      var id = (cards[i].id || "").replace(/^nxsh_/, "");
      var d = cards[i].querySelector(".nx-desc");
      if (d && desc[id]) d.textContent = desc[id].split("\n")[0];
    }
  }

  function decorate(card) {
    if (card.__nxDec) return;
    card.__nxDec = 1;
    var info = card.querySelector(".reel-bottom-info");
    if (!info) return;
    var id = (card.id || "").replace(/^nxsh_/, "");
    var row = info.querySelector(".reel-user-row");
    var cap = info.querySelector(".reel-caption");
    var name = row ? row.querySelector("span") : null;
    var meta = row ? row.querySelectorAll("span")[1] : null;
    var av = row ? row.querySelector("img") : null;
    var title = cap ? cap.textContent : "";

    info.innerHTML = "";
    var nameRow = el("div", "nx-name-row");
    if (av) { var im = el("img"); im.src = av.src; im.alt = ""; nameRow.appendChild(im); }
    nameRow.appendChild(el("span", "nx-name", name ? name.textContent : ""));
    nameRow.appendChild(el("span", "nx-dot", "·"));
    nameRow.appendChild(el("span", "nx-views", meta ? meta.textContent.replace(/^·\s*/, "").trim() : ""));
    info.appendChild(nameRow);

    var capRow = el("div", "nx-caption");
    capRow.appendChild(el("span", "nx-title", title));
    var more = el("button", "nx-more", "⋮");
    more.setAttribute("aria-label", "More");
    more.addEventListener("click", function (ev) { ev.stopPropagation(); ev.preventDefault(); openSheet(card); });
    capRow.appendChild(more);
    info.appendChild(capRow);

    var d = el("div", "nx-desc");
    if (desc[id]) d.textContent = desc[id].split("\n")[0];
    info.appendChild(d);

    var side = card.querySelector(".reel-side-actions");
    if (side && !side.querySelector(".nx-share")) {
      var share = el("button", "reel-action-unit");
      share.innerHTML = '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2"><line x1="22" y1="2" x2="11" y2="13"></line><polygon points="22 2 15 22 11 13 2 9 22 2"></polygon></svg>';
      share.addEventListener("click", function (ev) {
        ev.stopPropagation();
        try { navigator.clipboard.writeText("https://youtu.be/" + id); } catch (e) {}
        if (window.showToast) showToast("Link copied");
      });
      side.appendChild(share);
      var save = el("button", "reel-action-unit");
      save.innerHTML = '<svg width="26" height="26" viewBox="0 0 24 24" fill="' + (saved[id] ? "#ffffff" : "none") + '" stroke="#ffffff" stroke-width="2"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"></path></svg>';
      save.addEventListener("click", function (ev) {
        ev.stopPropagation();
        saved[id] = !saved[id];
        try { localStorage.setItem("nx_short_saved", JSON.stringify(saved)); } catch (e) {}
        save.querySelector("svg").setAttribute("fill", saved[id] ? "#ffffff" : "none");
      });
      side.appendChild(save);
    }
  }

  function run() {
    var cards = root.querySelectorAll("[data-nxshort]");
    for (var i = 0; i < cards.length; i++) decorate(cards[i]);
    fill();
    fetchDesc();
  }

  new MutationObserver(function () { run(); }).observe(root, { childList: true });
  run();
})();
