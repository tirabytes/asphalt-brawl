/**
 * Leaderboard integration for Asphalt Brawl (Snow build).
 *
 * The game keeps a single end-of-run name form (#lbForm) and tables
 * (#endLbBody / #startLbBody). Game code lives inside __initGame(), so
 * this file uses the small window.__asphalt* hooks the HTML installs:
 *   __asphaltOnRunEnd / __asphaltOnLevelChange  (events)
 *   __asphaltSubmitScore                        (we assign; game calls)
 *   __asphaltLocalSubmit / __asphaltRenderLeaderboard / get|setLeaderboard
 *
 * Scores go to GET/POST /api/scores. On API failure, the original
 * in-memory session board is used.
 */
(function () {
  "use strict";

  var LEVEL_LABELS = {
    coast: "Sunset Coast",
    desert: "Desert Run",
    neon: "Neon Night",
    endless: "Endless",
  };

  var lastRun = null;
  var remoteScores = null;
  var remoteOk = false;
  var preferLocal = false;
  var pendingHighlightName = null;
  var submitting = false;

  function $(id) {
    return document.getElementById(id);
  }

  function levelLabel(id) {
    return LEVEL_LABELS[id] || String(id || "").toUpperCase();
  }

  function formatScore(n) {
    try {
      return Number(n).toLocaleString();
    } catch (e) {
      return String(n);
    }
  }

  function formatDistKm(km) {
    var n = Number(km);
    if (!Number.isFinite(n)) return "—";
    return n.toFixed(2) + " km";
  }

  function currentModeLevel() {
    if (lastRun && lastRun.mode && lastRun.level) {
      return { mode: lastRun.mode, level: lastRun.level };
    }
    return { mode: "arcade", level: "coast" };
  }

  function setDone(msg, isError) {
    var done = $("lbDone");
    if (!done) return;
    done.style.display = msg ? "block" : "none";
    done.textContent = msg || "";
    done.style.color = isError ? "#ff8e8e" : "";
  }

  function setNote(msg) {
    var note = document.querySelector("#lbForm .lbNote");
    if (note && msg) note.textContent = msg;
  }

  function setFormEnabled(on) {
    var nameInput = $("lbName");
    var submitBtn = $("lbSubmit");
    if (nameInput) nameInput.disabled = !on;
    if (submitBtn) submitBtn.disabled = !on;
  }

  function renderRows(scores, highlightName) {
    var tables = [
      ["endLbBody", 10],
      ["startLbBody", 5],
    ];
    tables.forEach(function (pair) {
      var body = $(pair[0]);
      if (!body) return;
      while (body.firstChild) body.removeChild(body.firstChild);
      (scores || []).slice(0, pair[1]).forEach(function (e, i) {
        var tr = document.createElement("tr");
        if (
          highlightName &&
          e.name &&
          String(e.name).toUpperCase() === String(highlightName).toUpperCase()
        ) {
          tr.className = "me";
        }
        var distKm =
          e.distance_km != null ? e.distance_km : (Number(e.dist) || 0) / 1000;
        var cells = [
          String(i + 1),
          e.name,
          formatScore(e.score),
          e.ko == null ? "—" : String(e.ko),
          formatDistKm(distKm),
          e.levelLabel ||
            levelLabel(e.levelId || e.level) ||
            String(e.level || ""),
        ];
        cells.forEach(function (v, j) {
          var td = document.createElement("td");
          td.textContent = v;
          if (j === 0) td.className = "rank";
          tr.appendChild(td);
        });
        body.appendChild(tr);
      });
    });

    var empty = $("lbEmpty");
    if (empty) empty.style.display = scores && scores.length ? "none" : "";
    var startLb = $("startLb");
    if (startLb) {
      startLb.style.display = scores && scores.length ? "block" : "none";
    }
  }

  function toDisplayRows(apiScores) {
    return (apiScores || []).map(function (row) {
      return {
        name: row.name,
        score: row.score,
        ko: null,
        distance_km: row.distance_km,
        levelId: row.level,
        levelLabel: levelLabel(row.level),
      };
    });
  }

  function localDisplayRows() {
    var board = [];
    try {
      if (typeof window.__asphaltGetLeaderboard === "function") {
        board = window.__asphaltGetLeaderboard() || [];
      }
    } catch (e) {}
    return board.map(function (e) {
      return {
        name: e.name,
        score: e.score,
        ko: e.ko,
        dist: e.dist,
        levelLabel: e.level,
      };
    });
  }

  function paintBoard(highlightName) {
    var name = highlightName || pendingHighlightName;
    if (!preferLocal && remoteOk && remoteScores) {
      renderRows(toDisplayRows(remoteScores), name);
      return;
    }
    renderRows(localDisplayRows(), name);
  }

  function fetchBoard(run) {
    var pair = run || currentModeLevel();
    if (!pair.mode || !pair.level) return Promise.resolve(false);
    // Ignore stale GETs after an offline/local fallback for this run.
    if (preferLocal) return Promise.resolve(false);

    var qs =
      "?mode=" +
      encodeURIComponent(pair.mode) +
      "&level=" +
      encodeURIComponent(pair.level) +
      "&limit=10";

    return fetch("/api/scores" + qs, {
      method: "GET",
      credentials: "same-origin",
      headers: { Accept: "application/json" },
    })
      .then(function (res) {
        return res.json().then(function (data) {
          return { ok: res.ok, data: data };
        });
      })
      .then(function (result) {
        if (preferLocal) return false;
        if (!result.ok) {
          remoteOk = false;
          remoteScores = null;
          paintBoard();
          setNote(
            "Top 10 this session (board offline). Press Enter to submit."
          );
          return false;
        }
        remoteOk = true;
        remoteScores = result.data.scores || [];
        paintBoard();
        setNote("Top 10 for this track. Press Enter to submit.");
        return true;
      })
      .catch(function () {
        if (preferLocal) return false;
        remoteOk = false;
        remoteScores = null;
        paintBoard();
        setNote(
          "Top 10 this session (board offline). Press Enter to submit."
        );
        return false;
      });
  }

  function callLocalSubmit(name) {
    if (typeof window.__asphaltLocalSubmit === "function") {
      return window.__asphaltLocalSubmit(name);
    }
  }

  function setSubmitted(v) {
    try {
      if (typeof window.__asphaltSetSubmitted === "function") {
        window.__asphaltSetSubmitted(v);
      }
    } catch (e) {}
  }

  function setLastName(v) {
    try {
      if (typeof window.__asphaltSetLastName === "function") {
        window.__asphaltSetLastName(v);
      }
    } catch (e) {}
  }

  function saveLocalFallback(name, message) {
    setSubmitted(false);
    preferLocal = true;
    remoteOk = false;
    remoteScores = null;

    // Build the session row from lastRun so we don't depend on live G
    // (which may already have been reset when the API call fails late).
    if (lastRun && typeof window.__asphaltGetLeaderboard === "function") {
      var board = window.__asphaltGetLeaderboard() || [];
      var entry = {
        id: Date.now(),
        name: name,
        score: lastRun.score,
        ko: lastRun.ko || 0,
        dist: (lastRun.distance_km || 0) * 1000,
        level: levelLabel(lastRun.level),
      };
      board = board.concat([entry]);
      board.sort(function (a, b) {
        return b.score - a.score || b.dist - a.dist;
      });
      board = board.slice(0, 10);
      if (typeof window.__asphaltSetLeaderboard === "function") {
        window.__asphaltSetLeaderboard(board);
      }
      setSubmitted(true);
      setLastName(name);
      var form = $("lbForm");
      if (form) form.style.display = "none";
      paintBoard(name);
    } else {
      callLocalSubmit(name);
      paintBoard(name);
    }
    setDone(message, true);
  }

  function playSubmitChime() {
    try {
      if (typeof window.blip === "function") {
        window.blip(784, 0.22, "triangle", 0.18);
        setTimeout(function () {
          window.blip(1046, 0.34, "triangle", 0.18);
        }, 140);
      }
    } catch (e) {}
  }

  function apiSubmit(name) {
    var cleaned = String(name == null ? "" : name)
      .replace(/[<>&"']/g, "")
      .trim()
      .slice(0, 16);
    if (!cleaned) cleaned = "RIDER";

    if (!lastRun || !lastRun.mode || !lastRun.level) {
      callLocalSubmit(cleaned);
      return;
    }
    if (submitting) return;
    submitting = true;
    setSubmitted(true);
    setFormEnabled(false);
    setDone("Submitting…");

    fetch("/api/scores", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        name: cleaned,
        mode: lastRun.mode,
        level: lastRun.level,
        score: lastRun.score,
        distance_km: lastRun.distance_km,
      }),
    })
      .then(function (res) {
        return res.json().then(function (data) {
          return { ok: res.ok, status: res.status, data: data };
        });
      })
      .then(function (result) {
        submitting = false;

        if (result.status === 429) {
          var wait =
            (result.data && result.data.retry_after_seconds) || "a few";
          setSubmitted(false);
          setFormEnabled(true);
          setDone("Slow down — try again in " + wait + "s.", true);
          return;
        }

        if (!result.ok) {
          setFormEnabled(true);
          saveLocalFallback(
            cleaned,
            ((result.data && result.data.error) || "Board unreachable") +
              " — saved this session only."
          );
          return;
        }

        var savedName = (result.data && result.data.name) || cleaned;
        pendingHighlightName = savedName;
        setLastName(savedName);
        setSubmitted(true);

        var form = $("lbForm");
        if (form) form.style.display = "none";
        var nameInput = $("lbName");
        if (nameInput) nameInput.value = savedName;
        setFormEnabled(true);

        return fetchBoard(lastRun).then(function (ok) {
          if (ok) {
            setDone("🏆 " + savedName + " — posted to the board!");
          } else {
            saveLocalFallback(
              savedName,
              "🏆 " + savedName + " — saved this session (board offline)."
            );
          }
          playSubmitChime();
        });
      })
      .catch(function () {
        submitting = false;
        setFormEnabled(true);
        saveLocalFallback(cleaned, "Network error — saved this session only.");
      });
  }

  function onRunEnd(payload) {
    lastRun = {
      score: Math.round(Number(payload.score) || 0),
      distance_km: Number(payload.distanceKm) || 0,
      mode: String(payload.mode || ""),
      level: String(payload.level || ""),
      finished: !!payload.finished,
      ko: Math.round(Number(payload.ko) || 0),
    };
    pendingHighlightName = null;
    submitting = false;
    preferLocal = false;
    remoteOk = false;
    remoteScores = null;

    var nameInput = $("lbName");
    if (nameInput) nameInput.maxLength = 16;
    setFormEnabled(true);
    fetchBoard(lastRun);
  }

  function onLevelChange(mode, levelId) {
    lastRun = {
      score: 0,
      distance_km: 0,
      mode: String(mode || ""),
      level: String(levelId || ""),
      finished: false,
      ko: 0,
    };
    pendingHighlightName = null;
    preferLocal = false;
    fetchBoard(lastRun);
  }

  window.__asphaltOnRunEnd = onRunEnd;
  window.__asphaltOnLevelChange = onLevelChange;
  window.__asphaltSubmitScore = apiSubmit;

  function boot() {
    var nameInput = $("lbName");
    if (nameInput) nameInput.maxLength = 16;
    // Default board for coast until the game reports a level change.
    lastRun = {
      score: 0,
      distance_km: 0,
      mode: "arcade",
      level: "coast",
      finished: false,
      ko: 0,
    };
    fetchBoard(lastRun);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
