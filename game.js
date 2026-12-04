const STORAGE_KEY = "gala-feud-state-v2";
const HISTORY_LIMIT = 25;

const elements = {
  questionNumber: document.querySelector("#question-number"),
  questionText: document.querySelector("#question-text"),
  answerBoard: document.querySelector("#answer-board"),
  presentationRevealAll: document.querySelector("#presentation-reveal-all"),
  roundSelector: document.querySelector("#round-selector"),
  roundState: document.querySelector("#round-state"),
  turnBanner: document.querySelector("#turn-banner"),
  hostMessage: document.querySelector("#host-message"),
  revealButton: document.querySelector("#reveal-button"),
  revealAllButton: document.querySelector("#reveal-all-button"),
  advanceButton: document.querySelector("#advance-button"),
  soundToggle: document.querySelector("#sound-toggle"),
  presentationToggle: document.querySelector("#presentation-toggle"),
  undoButton: document.querySelector("#undo-button"),
  resetButton: document.querySelector("#reset-button"),
  saveStatus: document.querySelector("#save-status"),
  announcement: document.querySelector("#announcement"),
};

let questions = [];
let audioContext;
let announcementTimer;
let revealTimer;
let revealAllRunning = false;
let game = createInitialGame();
let past = [];

function createInitialGame() {
  return {
    roundIndex: 0,
    revealed: [],
    phase: "playing",
    soundOn: true,
    message: "Reveal answers as they’re called out.",
    messageTone: "",
  };
}

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
}

function loadSavedGame() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (!saved || saved.version !== 2) return;
    const restored = saved.game;
    if (!Number.isInteger(restored.roundIndex)) return;
    if (restored.roundIndex < 0 || restored.roundIndex >= questions.length) return;
    if (!Array.isArray(restored.revealed) || !["playing", "steal", "complete"].includes(restored.phase)) return;
    game = { ...createInitialGame(), ...restored };
    game.revealed = [...new Set(restored.revealed.filter((answer) => Number.isInteger(answer) && answer >= 0 && answer < 6))];
    past = Array.isArray(saved.past) ? saved.past.slice(-HISTORY_LIMIT) : [];
  } catch {
    game = createInitialGame();
    past = [];
  }
}

function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 2, game, past }));
    elements.saveStatus.textContent = "Progress saved";
  } catch {
    elements.saveStatus.textContent = "Session only";
  }
}

function commit(change) {
  past.push(JSON.parse(JSON.stringify(game)));
  if (past.length > HISTORY_LIMIT) past.shift();
  change();
  persist();
  render();
}

function round() {
  return questions[game.roundIndex];
}

function announce(message) {
  elements.announcement.textContent = message;
  elements.announcement.classList.add("visible");
  clearTimeout(announcementTimer);
  announcementTimer = setTimeout(() => elements.announcement.classList.remove("visible"), 2100);
}

function playSound(kind) {
  if (!game.soundOn) return;
  try {
    audioContext ??= new window.AudioContext();
    if (audioContext.state === "suspended") audioContext.resume();
    const now = audioContext.currentTime;
    const notes = kind === "complete" ? [523, 659, 784, 1047] : [392, 587];
    notes.forEach((frequency, index) => {
      const start = now + index * 0.09;
      const oscillator = audioContext.createOscillator();
      const volume = audioContext.createGain();
      oscillator.type = kind === "complete" ? "triangle" : "sine";
      oscillator.frequency.setValueAtTime(frequency, start);
      volume.gain.setValueAtTime(0.0001, start);
      volume.gain.exponentialRampToValueAtTime(0.12, start + 0.015);
      volume.gain.exponentialRampToValueAtTime(0.0001, start + 0.22);
      oscillator.connect(volume);
      volume.connect(audioContext.destination);
      oscillator.start(start);
      oscillator.stop(start + 0.23);
    });
  } catch {
    elements.saveStatus.textContent = "Audio unavailable";
  }
}

function setMessage(message, tone = "") {
  game.message = message;
  game.messageTone = tone;
}

function revealAnswer(index) {
  if (game.phase === "complete" || game.revealed.includes(index)) return;
  commit(() => {
    game.revealed.push(index);
    const answer = round().answers[index];
    setMessage(`${answer.text} revealed.`, "good");
    if (game.revealed.length === round().answers.length) {
      game.phase = "complete";
      setMessage("The board is clear! Ready for the next round.", "good");
      playSound("complete");
    } else {
      playSound("reveal");
    }
  });
  const revealedTile = elements.answerBoard.querySelector(`[data-answer="${index}"]`);
  if (revealedTile) {
    revealedTile.classList.add("reveal-flash");
    revealedTile.addEventListener("animationend", () => revealedTile.classList.remove("reveal-flash"), { once: true });
  }
}

function revealRemainingSequentially() {
  if (game.phase === "complete" || revealAllRunning) return;
  const remaining = round().answers
    .map((answer, index) => index)
    .filter((index) => !game.revealed.includes(index))
    .reverse();
  if (remaining.length === 0) return;

  revealAllRunning = true;
  render();
  const revealNext = () => {
    if (game.phase === "complete" || remaining.length === 0) {
      revealAllRunning = false;
      revealTimer = undefined;
      render();
      return;
    }
    revealAnswer(remaining.shift());
    if (remaining.length > 0) {
      revealTimer = window.setTimeout(revealNext, 700);
    } else {
      revealAllRunning = false;
      revealTimer = undefined;
      render();
    }
  };
  revealNext();
}

function stopSequentialReveal() {
  window.clearTimeout(revealTimer);
  revealTimer = undefined;
  revealAllRunning = false;
}

function selectRound(index) {
  if (index === game.roundIndex || index < 0 || index >= questions.length) return;
  stopSequentialReveal();
  commit(() => {
    game.roundIndex = index;
    game.revealed = [];
    game.phase = "playing";
    setMessage("Reveal answers as they’re called out.");
  });
}

function render() {
  const currentRound = round();
  elements.questionNumber.textContent = String(game.roundIndex + 1).padStart(2, "0");
  elements.questionText.textContent = currentRound.question;
  elements.roundSelector.innerHTML = questions.map((question, index) => `<button type="button" class="round-tab ${game.roundIndex === index ? "active" : ""}" data-round="${index}" aria-pressed="${game.roundIndex === index}" aria-label="Round ${index + 1}">${String(index + 1).padStart(2, "0")}</button>`).join("");
  if (elements.answerBoard.dataset.roundIndex !== String(game.roundIndex)) {
    elements.answerBoard.innerHTML = currentRound.answers.map((answer, index) => `<button type="button" class="answer-tile hidden-answer" data-answer="${index}" aria-label="Reveal answer ${index + 1}" aria-pressed="false">
      <span class="answer-rank">${String(index + 1).padStart(2, "0")}</span>
      <span class="answer-text">? ? ? ? ?</span>
      <span class="answer-points"></span>
    </button>`).join("");
    elements.answerBoard.dataset.roundIndex = String(game.roundIndex);
  }
  const answerTiles = elements.answerBoard.querySelectorAll(".answer-tile");
  currentRound.answers.forEach((answer, index) => {
    const tile = answerTiles[index];
    const isRevealed = game.revealed.includes(index);
    tile.classList.toggle("revealed-answer", isRevealed);
    tile.classList.toggle("hidden-answer", !isRevealed);
    tile.disabled = game.phase === "complete" || isRevealed;
    tile.setAttribute("aria-label", isRevealed ? `${answer.text}, ${answer.points} points` : `Reveal answer ${index + 1}`);
    tile.setAttribute("aria-pressed", String(isRevealed));
    tile.querySelector(".answer-text").textContent = isRevealed ? answer.text : "? ? ? ? ?";
    tile.querySelector(".answer-points").textContent = isRevealed ? String(answer.points) : "";
  });

  elements.hostMessage.textContent = game.message;
  elements.hostMessage.className = `host-message ${game.messageTone}`;
  elements.turnBanner.textContent = game.phase === "complete" ? "BOARD CLEARED" : "ROUND IN PLAY";
  elements.roundState.textContent = game.phase === "complete" ? "BOARD CLEARED" : "IN PLAY";
  elements.roundState.className = `round-state ${game.phase === "complete" ? "complete" : ""}`;
  elements.revealButton.disabled = game.phase === "complete" || game.revealed.length === currentRound.answers.length;
  elements.revealAllButton.disabled = game.phase === "complete" || revealAllRunning;
  elements.revealAllButton.textContent = revealAllRunning ? "Revealing…" : "Reveal all answers";
  elements.presentationRevealAll.disabled = game.phase === "complete" || revealAllRunning;
  elements.presentationRevealAll.textContent = revealAllRunning ? "Revealing…" : "Reveal all answers";
  elements.advanceButton.disabled = game.roundIndex === questions.length - 1;
  elements.undoButton.disabled = past.length === 0;
  elements.soundToggle.textContent = game.soundOn ? "Sound on" : "Sound off";
  elements.soundToggle.setAttribute("aria-pressed", String(game.soundOn));
  elements.presentationToggle.setAttribute("aria-pressed", String(document.body.classList.contains("presentation-mode")));
  elements.presentationToggle.textContent = document.body.classList.contains("presentation-mode") ? "Exit present" : "Present";
}

async function start() {
  try {
    const response = await fetch("data/questions.json");
    if (!response.ok) throw new Error("Question file could not be loaded.");
    questions = await response.json();
    if (!Array.isArray(questions) || questions.length !== 15 || questions.some((item) => !item.question || !Array.isArray(item.answers) || item.answers.length !== 6)) {
      throw new Error("The question file must contain 15 rounds with six answers each.");
    }
    loadSavedGame();
    render();
  } catch (error) {
    elements.questionText.textContent = "Could not load the game questions.";
    elements.hostMessage.textContent = `${error.message} Open this game from a web server, then try again.`;
    elements.hostMessage.classList.add("bad");
    elements.revealButton.disabled = true;
    elements.revealAllButton.disabled = true;
    elements.saveStatus.textContent = "Setup needed";
  }
}

elements.answerBoard.addEventListener("click", (event) => {
  const tile = event.target.closest("[data-answer]");
  if (tile) revealAnswer(Number(tile.dataset.answer));
});

elements.revealButton.addEventListener("click", () => {
  const nextAnswer = round().answers.findIndex((answer, index) => !game.revealed.includes(index));
  if (nextAnswer !== -1) revealAnswer(nextAnswer);
});

elements.revealAllButton.addEventListener("click", () => {
  revealRemainingSequentially();
});
elements.presentationRevealAll.addEventListener("click", () => {
  revealRemainingSequentially();
});

elements.roundSelector.addEventListener("click", (event) => {
  const button = event.target.closest("[data-round]");
  if (button) selectRound(Number(button.dataset.round));
});
elements.advanceButton.addEventListener("click", () => selectRound(game.roundIndex + 1));
elements.presentationToggle.addEventListener("click", () => {
  document.body.classList.toggle("presentation-mode");
  if (document.body.classList.contains("presentation-mode")) document.documentElement.requestFullscreen?.().catch(() => {});
  else if (document.fullscreenElement) document.exitFullscreen?.();
  render();
});
document.addEventListener("fullscreenchange", () => {
  if (!document.fullscreenElement) document.body.classList.remove("presentation-mode");
  render();
});
document.addEventListener("keydown", (event) => {
  if (event.altKey || event.ctrlKey || event.metaKey || event.target.matches("input, select, textarea")) return;
  if (event.key >= "1" && event.key <= "6") revealAnswer(Number(event.key) - 1);
  if (event.key === "ArrowLeft") selectRound(game.roundIndex - 1);
  if (event.key === "ArrowRight") selectRound(game.roundIndex + 1);
  if (event.key === " ") {
    event.preventDefault();
    const nextAnswer = round().answers.findIndex((answer, index) => !game.revealed.includes(index));
    if (nextAnswer !== -1) revealAnswer(nextAnswer);
  }
  if (event.key.toLowerCase() === "f") elements.presentationToggle.click();
});
elements.soundToggle.addEventListener("click", () => {
  game.soundOn = !game.soundOn;
  persist();
  render();
});
elements.undoButton.addEventListener("click", () => {
  stopSequentialReveal();
  const previous = past.pop();
  if (!previous) return;
  game = previous;
  persist();
  render();
  announce("Last action undone");
});
elements.resetButton.addEventListener("click", () => {
  if (!window.confirm("Start a new game? This hides all answers and returns to round one.")) return;
  stopSequentialReveal();
  past = [];
  game = createInitialGame();
  persist();
  render();
  announce("New game ready");
});

start();