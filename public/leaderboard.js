/**
 * End-of-run leaderboard UI for Asphalt Brawl.
 * Hooked via window.__asphaltOnRunEnd from the game’s endGame().
 */
(function () {
  "use strict";

  var lastRun = null;
  var submittedForRun = false;

  function $(id) {
    return document.getElementById(id);
  }

  function escapeText(s) {
    return String(s == null ? "" : s);
  }

  function setStatus(msg, isError) {
    var el = $("lbStatus");
    if (!el) return;
    el.textContent = msg || "";
    el.className = "lbStatus" + (isError ? " err" : "");
  }

  function formatScore(n) {
    try {
      return Number(n).toLocaleString();
    } catch (e) {
      return String(n);
    }
  }

  function formatDist(km) {
    var n = Number(km);
    if (!Number.isFinite(n)) return "—";
    return n.toFixed(2) + " km";
  }

  function boardTitle(run) {
    if (!run) return "TOP SCORES";
    if (run.mode === "endless") return "TOP ENDLESS";
    var labels = {
      coast: "SUNSET COAST",
      desert: "DESERT RUN",
      neon: "NEON NIGHT",
    };
    return "TOP · " + (labels[run.level] || String(run.level).toUpperCase());
  }

  function renderScores(scores) {
    var list = $("lbList");
    if (!list) return;
    list.textContent = "";
    if (!scores || !scores.length) {
      var empty = document.createElement("li");
      empty.className = "lbEmpty";
      empty.textContent = "No scores yet — be the first.";
      list.appendChild(empty);
      return;
    }
    scores.forEach(function (row, i) {
      var li = document.createElement("li");
      var rank = document.createElement("span");
      rank.className = "lbRank";
      rank.textContent = String(i + 1);
      var name = document.createElement("span");
      name.className = "lbName";
      name.textContent = escapeText(row.name);
      var meta = document.createElement("span");
      meta.className = "lbMeta";
      meta.textContent =
        formatScore(row.score) + " · " + formatDist(row.distance_km);
      li.appendChild(rank);
      li.appendChild(name);
      li.appendChild(meta);
      list.appendChild(li);
    });
  }

  function fetchBoard(run) {
    if (!run) return Promise.resolve();
    var qs =
      "?mode=" +
      encodeURIComponent(run.mode) +
      "&level=" +
      encodeURIComponent(run.level) +
      "&limit=10";
    return fetch("/api/scores" + qs, {
      method: "GET",
      credentials: "same-origin",
      headers: { Accept: "application/json" },
    })
      .then(function (res) {
        return res.json().then(function (data) {
          return { ok: res.ok, status: res.status, data: data };
        });
      })
      .then(function (result) {
        if (!result.ok) {
          setStatus(
            (result.data && result.data.error) || "Could not load leaderboard.",
            true
          );
          renderScores([]);
          return;
        }
        renderScores(result.data.scores || []);
      })
      .catch(function () {
        setStatus("Leaderboard offline.", true);
        renderScores([]);
      });
  }

  function setFormEnabled(on) {
    var name = $("lbName");
    var btn = $("lbSubmit");
    if (name) name.disabled = !on;
    if (btn) btn.disabled = !on;
  }

  function onRunEnd(payload) {
    lastRun = {
      score: Math.round(Number(payload.score) || 0),
      distance_km: Number(payload.distanceKm) || 0,
      mode: String(payload.mode || ""),
      level: String(payload.level || ""),
      finished: !!payload.finished,
    };
    submittedForRun = false;

    var panel = $("lbPanel");
    if (panel) panel.classList.remove("hidden");

    var title = $("lbTitle");
    if (title) title.textContent = boardTitle(lastRun);

    var nameInput = $("lbName");
    if (nameInput) {
      nameInput.value = "";
      nameInput.focus({ preventScroll: true });
    }

    setFormEnabled(true);
    setStatus(
      lastRun.score > 0
        ? "Submit your score to the board."
        : "Ride again for a score worth posting."
    );
    if (lastRun.score <= 0) setFormEnabled(false);

    fetchBoard(lastRun);
  }

  function submitScore(ev) {
    if (ev) ev.preventDefault();
    if (!lastRun || submittedForRun) return;
    if (lastRun.score <= 0) {
      setStatus("Nothing to submit yet.", true);
      return;
    }

    var nameInput = $("lbName");
    var name = nameInput ? nameInput.value : "";
    setFormEnabled(false);
    setStatus("Submitting…");

    fetch("/api/scores", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        name: name,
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
        if (result.status === 429) {
          var wait =
            (result.data && result.data.retry_after_seconds) || "a few";
          setStatus("Slow down — try again in " + wait + "s.", true);
          setFormEnabled(true);
          return;
        }
        if (!result.ok) {
          setStatus(
            (result.data && result.data.error) || "Submit failed.",
            true
          );
          setFormEnabled(true);
          return;
        }
        submittedForRun = true;
        setStatus("Posted! You’re on the board.");
        if (nameInput && result.data && result.data.name) {
          nameInput.value = result.data.name;
        }
        return fetchBoard(lastRun);
      })
      .catch(function () {
        setStatus("Network error — try again.", true);
        setFormEnabled(true);
      });
  }

  function bind() {
    var form = $("lbForm");
    if (form) form.addEventListener("submit", submitScore);
    var btn = $("lbSubmit");
    if (btn) btn.addEventListener("click", submitScore);
  }

  window.__asphaltOnRunEnd = onRunEnd;

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bind);
  } else {
    bind();
  }
})();
