const CONFIG = {
  owner: "sanjikun106",
  repo: "leaderboard",
  branch: "main",
  dataPath: "data/leaderboard.json"
};

const TOKEN_KEY = "leaderbaord.ownerToken";
const ACCENTS = ["#c8ff2f", "#67f7ff", "#ff634d", "#7affb6", "#f8c64f"];

const state = {
  board: null,
  players: [],
  remoteSha: null,
  source: "Loading signal",
  token: localStorage.getItem(TOKEN_KEY) || "",
  ownerOpen: true,
  adminUnlocked: false,
  dirty: false,
  busy: false
};

const els = {};

document.addEventListener("DOMContentLoaded", () => {
  cacheElements();
  bindEvents();
  els.tokenInput.value = state.token;
  applyOwnerState();
  loadBoard();
  if (state.token) {
    unlockOwnerDeck({ silent: true });
  }
});

function cacheElements() {
  Object.assign(els, {
    championStack: document.querySelector("#championStack"),
    rankList: document.querySelector("#rankList"),
    editorList: document.querySelector("#editorList"),
    updatedLabel: document.querySelector("#updatedLabel"),
    sourceLabel: document.querySelector("#sourceLabel"),
    entryCount: document.querySelector("#entryCount"),
    highScore: document.querySelector("#highScore"),
    saveState: document.querySelector("#saveState"),
    saveCopy: document.querySelector("#saveCopy"),
    authStatus: document.querySelector("#authStatus"),
    modeChip: document.querySelector("#modeChip"),
    ownerDeck: document.querySelector("#ownerDeck"),
    tokenInput: document.querySelector("#tokenInput"),
    tokenForm: document.querySelector("#tokenForm"),
    addForm: document.querySelector("#addForm"),
    newName: document.querySelector("#newName"),
    newScore: document.querySelector("#newScore"),
    ownerToggle: document.querySelector("[data-action='toggle-owner']"),
    saveButton: document.querySelector("[data-action='save']")
  });
}

function bindEvents() {
  document.addEventListener("click", (event) => {
    const actionButton = event.target.closest("[data-action]");
    if (!actionButton) return;

    const action = actionButton.dataset.action;
    if (action === "refresh") loadBoard({ force: true });
    if (action === "toggle-owner") toggleOwnerDeck();
    if (action === "collapse-owner") toggleOwnerDeck(false);
    if (action === "toggle-token") toggleTokenVisibility(actionButton);
    if (action === "forget-token") forgetToken();
    if (action === "save") saveChanges();
  });

  els.tokenForm.addEventListener("submit", (event) => {
    event.preventDefault();
    state.token = els.tokenInput.value.trim();
    if (state.token) {
      localStorage.setItem(TOKEN_KEY, state.token);
    }
    unlockOwnerDeck();
  });

  els.addForm.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!state.adminUnlocked) return;
    addContender();
  });

  els.editorList.addEventListener("input", (event) => {
    if (!state.adminUnlocked) return;
    const row = event.target.closest("[data-id]");
    if (!row) return;
    const player = state.players.find((item) => item.id === row.dataset.id);
    if (!player) return;

    if (event.target.matches("[data-field='name']")) {
      player.name = event.target.value;
    }
    if (event.target.matches("[data-field='score']")) {
      player.score = clampScore(event.target.value);
    }
    markDirty();
    renderBoardOnly();
  });

  els.editorList.addEventListener("click", (event) => {
    if (!state.adminUnlocked) return;
    const button = event.target.closest("[data-edit]");
    if (!button) return;
    const row = button.closest("[data-id]");
    const player = state.players.find((item) => item.id === row.dataset.id);
    if (!player) return;

    if (button.dataset.edit === "increment") {
      player.score += 10;
    }
    if (button.dataset.edit === "decrement") {
      player.score = Math.max(0, player.score - 10);
    }
    if (button.dataset.edit === "remove") {
      state.players = state.players.filter((item) => item.id !== player.id);
    }

    markDirty();
    render();
  });
}

async function loadBoard({ force = false } = {}) {
  if (state.dirty && !force) return;
  setBusy(true, "Syncing with GitHub");
  try {
    const remote = await fetchBoard();
    state.board = remote.board;
    state.players = clonePlayers(remote.board.players || []);
    state.remoteSha = remote.sha;
    state.source = remote.source;
    state.dirty = false;
    setStatus("Board synced", "clean");
  } catch (error) {
    setStatus(error.message || "Could not load board", "error");
  } finally {
    setBusy(false);
    render();
  }
}

async function fetchBoard() {
  if (isLocalPreview()) {
    return fetchLocalBoard();
  }

  try {
    const fromApi = await fetchGitHubFile();
    return { ...fromApi, source: "Updated from GitHub" };
  } catch (apiError) {
    return fetchLocalBoard();
  }
}

async function fetchLocalBoard() {
  const localUrl = new URL(CONFIG.dataPath, window.location.href);
  localUrl.searchParams.set("v", String(Date.now()));
  const response = await fetch(localUrl);
  if (!response.ok) {
    throw new Error("Leaderboard data is not available");
  }
  return {
    board: await response.json(),
    sha: null,
    source: "Local fallback"
  };
}

function isLocalPreview() {
  return ["localhost", "127.0.0.1", ""].includes(window.location.hostname);
}

async function fetchGitHubFile(token = "") {
  const apiUrl = githubContentUrl();
  const response = await fetch(apiUrl, {
    headers: githubHeaders(token),
    cache: "no-store"
  });

  if (!response.ok) {
    throw new Error(`GitHub read failed: ${response.status}`);
  }

  const payload = await response.json();
  return {
    board: JSON.parse(decodeBase64(payload.content || "")),
    sha: payload.sha
  };
}

async function unlockOwnerDeck({ silent = false } = {}) {
  const token = els.tokenInput.value.trim() || state.token;
  if (!token) {
    state.adminUnlocked = false;
    applyOwnerState();
    if (!silent) setStatus("Token required", "error");
    return;
  }

  setBusy(true, "Checking owner access");
  try {
    const remote = await fetchGitHubFile(token);
    state.token = token;
    localStorage.setItem(TOKEN_KEY, token);
    state.remoteSha = remote.sha;
    state.adminUnlocked = true;
    setStatus("Owner deck unlocked", "saved");
  } catch (error) {
    state.adminUnlocked = false;
    if (!silent) {
      setStatus("Token could not access this repo", "error");
    }
  } finally {
    setBusy(false);
    applyOwnerState();
    render();
  }
}

async function saveChanges() {
  if (!state.adminUnlocked || state.busy) return;
  const token = els.tokenInput.value.trim() || state.token;
  if (!token) {
    setStatus("Token required", "error");
    return;
  }

  const invalidName = state.players.some((player) => !player.name.trim());
  if (invalidName) {
    setStatus("Every contender needs a name", "error");
    return;
  }

  setBusy(true, "Saving to GitHub");
  try {
    const latest = await fetchGitHubFile(token);
    const previousRanks = getRankMap(latest.board.players || []);
    const savedBoard = {
      title: "Leaderbaord",
      updatedAt: new Date().toISOString(),
      players: sortedPlayers(state.players).map((player) => ({
        id: player.id,
        name: player.name.trim(),
        score: clampScore(player.score),
        accent: player.accent || pickAccent(player.name),
        previousRank: previousRanks.get(player.id) || null
      }))
    };

    const response = await fetch(githubContentUrl({ cacheBust: false }), {
      method: "PUT",
      headers: githubHeaders(token),
      body: JSON.stringify({
        message: `Update leaderboard ${new Date().toISOString()}`,
        content: encodeBase64(JSON.stringify(savedBoard, null, 2) + "\n"),
        sha: latest.sha,
        branch: CONFIG.branch
      })
    });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(text || `GitHub save failed: ${response.status}`);
    }

    const payload = await response.json();
    state.board = savedBoard;
    state.players = clonePlayers(savedBoard.players);
    state.remoteSha = payload.content?.sha || latest.sha;
    state.source = "Updated from GitHub";
    state.dirty = false;
    setStatus("All changes saved", "saved");
  } catch (error) {
    setStatus("Save failed. Refresh and try again.", "error");
  } finally {
    setBusy(false);
    render();
  }
}

function render() {
  const players = sortedPlayers(state.players);
  renderBoard(players);
  renderEditor(players);
}

function renderBoardOnly() {
  renderBoard(sortedPlayers(state.players));
}

function renderBoard(players) {
  renderChampionStack(players);
  renderRankList(players);
  renderStats(players);
  applyOwnerState();
}

function renderChampionStack(players) {
  const topThree = players.slice(0, 3);
  els.championStack.innerHTML = topThree
    .map((player, index) => {
      const rank = index + 1;
      return `
        <article class="champion-card rank-${rank}" style="--accent: ${safeColor(player.accent)}">
          <div class="halo-ring" aria-hidden="true"></div>
          <span class="champion-label">${rank === 1 ? "Champion" : `Rank ${rank}`}</span>
          <strong>${rank}</strong>
          <h2>${escapeHtml(player.name)}</h2>
          <p>${formatNumber(player.score)} pts</p>
        </article>
      `;
    })
    .join("");
}

function renderRankList(players) {
  const maxScore = Math.max(...players.map((player) => player.score), 1);
  const rows = players
    .map((player, index) => ({ player, rank: index + 1 }))
    .slice(players.length > 3 ? 3 : 0);

  els.rankList.innerHTML = rows
    .map(({ player, rank }) => {
      const progress = Math.max(3, Math.round((player.score / maxScore) * 100));
      const drift = getDrift(player, rank);
      return `
        <article class="rank-row" style="--accent: ${safeColor(player.accent)}; --score-width: ${progress}%">
          <span class="rank-number">${rank}</span>
          <span class="avatar-sigil" aria-hidden="true">${initials(player.name)}</span>
          <div class="contender-cell">
            <strong>${escapeHtml(player.name)}</strong>
            <span class="score-track"><i></i></span>
          </div>
          <span class="points">${formatNumber(player.score)}</span>
          <span class="drift ${drift.className}">${drift.label}</span>
        </article>
      `;
    })
    .join("");
}

function renderEditor(players) {
  const disabled = state.adminUnlocked ? "" : "disabled";
  els.editorList.innerHTML = players
    .map((player) => `
      <div class="editor-row" data-id="${escapeHtml(player.id)}" style="--accent: ${safeColor(player.accent)}">
        <input
          data-field="name"
          type="text"
          maxlength="32"
          value="${escapeAttribute(player.name)}"
          aria-label="Name for ${escapeAttribute(player.name)}"
          ${disabled}
        >
        <div class="score-stepper">
          <button type="button" data-edit="decrement" aria-label="Decrease ${escapeAttribute(player.name)} score" ${disabled}>-</button>
          <input
            data-field="score"
            type="number"
            min="0"
            step="1"
            value="${Number(player.score)}"
            aria-label="Score for ${escapeAttribute(player.name)}"
            ${disabled}
          >
          <button type="button" data-edit="increment" aria-label="Increase ${escapeAttribute(player.name)} score" ${disabled}>+</button>
        </div>
        <button class="delete-button" type="button" data-edit="remove" aria-label="Remove ${escapeAttribute(player.name)}" ${disabled}>
          <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 7h16M10 11v6M14 11v6M6 7l1 14h10l1-14M9 7V4h6v3"></path>
          </svg>
        </button>
      </div>
    `)
    .join("");
}

function renderStats(players) {
  const count = players.length;
  const high = players[0]?.score || 0;
  const updatedAt = state.board?.updatedAt ? new Date(state.board.updatedAt) : null;
  els.updatedLabel.textContent = updatedAt
    ? `Last updated ${updatedAt.toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}`
    : "Last updated pending";
  els.sourceLabel.textContent = state.source;
  els.entryCount.textContent = `${count} contender${count === 1 ? "" : "s"}`;
  els.highScore.textContent = `${formatNumber(high)} pts`;
  els.saveState.textContent = state.dirty ? "Unsaved" : "Clean";
  els.saveButton.disabled = !state.adminUnlocked || !state.dirty || state.busy;
}

function applyOwnerState() {
  els.ownerDeck.classList.toggle("is-collapsed", !state.ownerOpen);
  els.ownerDeck.classList.toggle("is-unlocked", state.adminUnlocked);
  els.ownerToggle.setAttribute("aria-expanded", String(state.ownerOpen));
  els.modeChip.classList.toggle("owner-mode", state.adminUnlocked);
  els.modeChip.querySelector("span:last-child").textContent = state.adminUnlocked
    ? "Owner mode"
    : "Viewer mode";
  els.authStatus.textContent = state.adminUnlocked ? "Authenticated" : "Read only";
  els.addForm.querySelectorAll("input, button").forEach((input) => {
    input.disabled = !state.adminUnlocked;
  });
  els.saveButton.disabled = !state.adminUnlocked || !state.dirty || state.busy;
}

function addContender() {
  const name = els.newName.value.trim();
  const score = clampScore(els.newScore.value);
  if (!name) {
    setStatus("Name required", "error");
    return;
  }

  state.players.push({
    id: createId(name),
    name,
    score,
    accent: pickAccent(name),
    previousRank: null
  });

  els.newName.value = "";
  els.newScore.value = "0";
  markDirty();
  render();
}

function toggleOwnerDeck(force) {
  state.ownerOpen = typeof force === "boolean" ? force : !state.ownerOpen;
  applyOwnerState();
}

function toggleTokenVisibility(button) {
  const isPassword = els.tokenInput.type === "password";
  els.tokenInput.type = isPassword ? "text" : "password";
  button.setAttribute("aria-label", isPassword ? "Hide token" : "Show token");
}

function forgetToken() {
  localStorage.removeItem(TOKEN_KEY);
  state.token = "";
  state.adminUnlocked = false;
  els.tokenInput.value = "";
  setStatus("Token forgotten", "clean");
  render();
}

function markDirty() {
  state.dirty = true;
  setStatus("Unsaved draft", "dirty");
}

function setBusy(isBusy, label = "") {
  state.busy = isBusy;
  document.body.classList.toggle("is-busy", isBusy);
  if (label) setStatus(label, "busy");
}

function setStatus(message, tone = "clean") {
  els.saveCopy.textContent = message;
  els.saveCopy.dataset.tone = tone;
}

function sortedPlayers(players = state.players) {
  return [...players].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.name.localeCompare(b.name);
  });
}

function getRankMap(players) {
  const ranks = new Map();
  sortedPlayers(players).forEach((player, index) => {
    ranks.set(player.id, index + 1);
  });
  return ranks;
}

function getDrift(player, currentRank) {
  if (!player.previousRank || player.previousRank === currentRank) {
    return { label: "-", className: "flat" };
  }
  const delta = player.previousRank - currentRank;
  if (delta > 0) {
    return { label: `UP ${delta}`, className: "up" };
  }
  return { label: `DOWN ${Math.abs(delta)}`, className: "down" };
}

function githubContentUrl({ cacheBust = true } = {}) {
  const path = encodeURIComponent(CONFIG.dataPath).replace(/%2F/g, "/");
  const url = new URL(`https://api.github.com/repos/${CONFIG.owner}/${CONFIG.repo}/contents/${path}`);
  if (cacheBust) {
    url.searchParams.set("ref", CONFIG.branch);
    url.searchParams.set("v", String(Date.now()));
  }
  return url.toString();
}

function githubHeaders(token = "") {
  const headers = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28"
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

function clonePlayers(players) {
  return players.map((player) => ({
    id: player.id || createId(player.name),
    name: String(player.name || ""),
    score: clampScore(player.score),
    accent: safeColor(player.accent || pickAccent(player.name)),
    previousRank: player.previousRank || null
  }));
}

function clampScore(value) {
  const numeric = Number.parseInt(value, 10);
  if (!Number.isFinite(numeric) || numeric < 0) return 0;
  return numeric;
}

function createId(name) {
  const base = String(name || "contender")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 28) || "contender";
  let id = base;
  let suffix = 2;
  const taken = new Set(state.players.map((player) => player.id));
  while (taken.has(id)) {
    id = `${base}-${suffix}`;
    suffix += 1;
  }
  return id;
}

function pickAccent(seed) {
  const input = String(seed || "");
  const total = [...input].reduce((sum, char) => sum + char.charCodeAt(0), 0);
  return ACCENTS[total % ACCENTS.length];
}

function initials(name) {
  return String(name || "?")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || "")
    .join("") || "?";
}

function formatNumber(value) {
  return new Intl.NumberFormat().format(clampScore(value));
}

function encodeBase64(value) {
  return btoa(String.fromCharCode(...new TextEncoder().encode(value)));
}

function decodeBase64(value) {
  const binary = atob(String(value).replace(/\s/g, ""));
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function safeColor(value) {
  const color = String(value || "").trim();
  return /^#[0-9a-f]{6}$/i.test(color) ? color : ACCENTS[0];
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function escapeAttribute(value) {
  return escapeHtml(value).replace(/`/g, "&#096;");
}
