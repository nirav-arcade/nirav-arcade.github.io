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
