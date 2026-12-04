const STORAGE_KEY = "gala-feud-state-v2";
const HISTORY_LIMIT = 25;
const QUESTION_TIME_SECONDS = 30;

const elements = {
  welcomeScreen: document.querySelector("#welcome-screen"),
  welcomeEnter: document.querySelector("#welcome-enter"),
  instructionsScreen: document.querySelector("#instructions-screen"),
  instructionsStart: document.querySelector("#instructions-start"),
  instructionsBack: document.querySelector("#instructions-back"),
  appShell: document.querySelector(".app-shell"),
  questionNumber: document.querySelector("#question-number"),
  questionText: document.querySelector("#question-text"),
  answerBoard: document.querySelector("#answer-board"),
  presentationRevealAll: document.querySelector("#presentation-reveal-all"),
  roundSelector: document.querySelector("#round-selector"),
  roundState: document.querySelector("#round-state"),
  questionTimer: document.querySelector("#question-timer"),
  timerReadout: document.querySelector("#timer-readout"),
  timerProgress: document.querySelector("#timer-progress"),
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
let questionTimerInterval;
let questionTimerDeadline;
let revealAllRunning = false;
let game = createInitialGame();
let past = [];
let gameStarted = true;
let presentationLaunch = false;
let lobbyStage = "game";

function showHowToPlay() {
  if (gameStarted || lobbyStage !== "welcome") return;
  lobbyStage = "instructions";
  elements.welcomeScreen.setAttribute("aria-hidden", "true");
  elements.welcomeScreen.classList.add("leaving");
  elements.instructionsScreen.hidden = false;
  elements.instructionsScreen.removeAttribute("aria-hidden");
  elements.instructionsScreen.classList.add("entering");
  elements.instructionsStart.focus();
  window.setTimeout(() => {
    elements.welcomeScreen.hidden = true;
    elements.welcomeScreen.classList.remove("leaving");
    elements.instructionsScreen.classList.remove("entering");
  }, 720);
}

function returnToWelcome() {
  if (gameStarted || lobbyStage !== "instructions") return;
  lobbyStage = "welcome";
  elements.instructionsScreen.setAttribute("aria-hidden", "true");
  elements.instructionsScreen.classList.add("leaving");
  elements.welcomeScreen.hidden = false;
  elements.welcomeScreen.removeAttribute("aria-hidden");
  elements.welcomeScreen.classList.remove("leaving");
  elements.welcomeEnter.focus();
  window.setTimeout(() => {
    elements.instructionsScreen.hidden = true;
    elements.instructionsScreen.classList.remove("leaving");
  }, 720);
}

function enterGame() {
  if (gameStarted || lobbyStage !== "instructions") return;
  lobbyStage = "game";
  gameStarted = true;
  game.timerPaused = false;
  document.body.classList.add("game-started");
  if (presentationLaunch) document.body.classList.add("presentation-mode");
  elements.appShell.setAttribute("aria-hidden", "false");
  elements.instructionsScreen.setAttribute("aria-hidden", "true");
  elements.instructionsScreen.classList.add("leaving");
  persist();
  render();
  startQuestionTimer();
  window.setTimeout(() => {
    elements.instructionsScreen.hidden = true;
    elements.instructionsScreen.classList.remove("leaving");
  }, 720);
}

function presentNewGame() {
  stopQuestionTimer();
  stopSequentialReveal();
  const soundOn = game.soundOn;
  game = createInitialGame();
  game.soundOn = soundOn;
  game.timerPaused = true;
  past = [];
  persist();
  render();

  gameStarted = false;
  presentationLaunch = true;
  lobbyStage = "welcome";
  document.body.classList.remove("game-started");
  document.body.classList.add("presentation-mode");
  elements.appShell.setAttribute("aria-hidden", "true");
  elements.welcomeScreen.hidden = false;
  elements.welcomeScreen.removeAttribute("aria-hidden");
  elements.welcomeScreen.classList.remove("leaving");
  elements.instructionsScreen.hidden = true;
  elements.instructionsScreen.setAttribute("aria-hidden", "true");
  elements.instructionsScreen.classList.remove("entering", "leaving");
  document.documentElement.requestFullscreen?.().catch(() => {});
  elements.welcomeEnter.focus();
}

function createInitialGame() {
  return {
    roundIndex: 0,
    revealed: [],
    remainingSeconds: QUESTION_TIME_SECONDS,
    timerPaused: false,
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
    game.revealed = [...new Set(restored.revealed.filter((answer) => Number.isInteger(answer) && answer >= 0 && answer < questions[restored.roundIndex].answers.length))];
    game.remainingSeconds = Number.isFinite(restored.remainingSeconds)
      ? Math.max(0, Math.min(QUESTION_TIME_SECONDS, Math.floor(restored.remainingSeconds)))
      : QUESTION_TIME_SECONDS;
    game.timerPaused = game.remainingSeconds === 0 || game.phase === "complete";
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
    if (kind === "timeout") {
      [
        { frequency: 392, offset: 0, duration: 0.38, level: 0.09 },
        { frequency: 330, offset: 0.22, duration: 0.5, level: 0.06 },
        { frequency: 262, offset: 0.46, duration: 0.68, level: 0.035 },
      ].forEach(({ frequency, offset, duration, level }) => {
        const start = now + offset;
        const oscillator = audioContext.createOscillator();
        const volume = audioContext.createGain();
        oscillator.type = "triangle";
        oscillator.frequency.setValueAtTime(frequency, start);
        volume.gain.setValueAtTime(0.0001, start);
        volume.gain.exponentialRampToValueAtTime(level, start + 0.06);
        volume.gain.setValueAtTime(level, start + 0.14);
        volume.gain.exponentialRampToValueAtTime(0.0001, start + duration);
        oscillator.connect(volume);
        volume.connect(audioContext.destination);
        oscillator.start(start);
        oscillator.stop(start + duration + 0.02);
      });
      return;
    }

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

function startQuestionTimer() {
  window.clearInterval(questionTimerInterval);
  questionTimerInterval = undefined;
  questionTimerDeadline = undefined;
  if (!gameStarted || game.timerPaused || game.remainingSeconds <= 0 || game.phase === "complete") return;

  questionTimerDeadline = Date.now() + game.remainingSeconds * 1000;
  updateQuestionTimerDisplay(questionTimerDeadline - Date.now());
  questionTimerInterval = window.setInterval(() => {
    const millisecondsRemaining = Math.max(0, questionTimerDeadline - Date.now());
    const secondsRemaining = Math.ceil(millisecondsRemaining / 1000);
    const secondChanged = secondsRemaining !== game.remainingSeconds;
    game.remainingSeconds = secondsRemaining;
    updateQuestionTimerDisplay(millisecondsRemaining);

    if (secondsRemaining === 0) {
      game.timerPaused = true;
      stopQuestionTimer();
      setMessage("Time is up!", "bad");
      persist();
      render();
      playSound("timeout");
    } else if (secondChanged) {
      persist();
    }
  }, 100);
}

function stopQuestionTimer() {
  window.clearInterval(questionTimerInterval);
  questionTimerInterval = undefined;
  questionTimerDeadline = undefined;
}

function updateQuestionTimerDisplay(millisecondsRemaining) {
  const clampedTime = Math.max(0, Math.min(QUESTION_TIME_SECONDS * 1000, millisecondsRemaining));
  const seconds = Math.ceil(clampedTime / 1000);
  elements.timerReadout.textContent = `00:${String(seconds).padStart(2, "0")}`;
  elements.questionTimer.setAttribute("aria-label", `${seconds} seconds remaining`);
  elements.questionTimer.classList.toggle("urgent", seconds <= 10 && seconds > 0);
  elements.questionTimer.classList.toggle("expired", seconds === 0);
  elements.timerProgress.style.width = `${(clampedTime / (QUESTION_TIME_SECONDS * 1000)) * 100}%`;
}

function revealAnswer(index) {
  if (game.phase === "complete" || index < 0 || index >= round().answers.length || game.revealed.includes(index)) return;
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
  if (game.phase === "complete") stopQuestionTimer();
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
  stopQuestionTimer();
  stopSequentialReveal();
  commit(() => {
    game.roundIndex = index;
    game.revealed = [];
    game.remainingSeconds = QUESTION_TIME_SECONDS;
    game.timerPaused = false;
    game.phase = "playing";
    setMessage("Reveal answers as they’re called out.");
  });
  startQuestionTimer();
}

function render() {
  const currentRound = round();
  elements.questionNumber.textContent = String(game.roundIndex + 1).padStart(2, "0");
  elements.questionText.textContent = currentRound.question;
  if (elements.roundSelector.childElementCount !== questions.length) {
    elements.roundSelector.innerHTML = questions.map((question, index) => `<button type="button" class="round-tab" data-round="${index}" aria-pressed="false" aria-label="Round ${index + 1}">${String(index + 1).padStart(2, "0")}</button>`).join("");
  }
  elements.roundSelector.querySelectorAll(".round-tab").forEach((button, index) => {
    const selected = game.roundIndex === index;
    button.classList.toggle("active", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
  elements.answerBoard.setAttribute("aria-label", `${currentRound.answers.length} answers`);
  const millisecondsRemaining = questionTimerDeadline && !game.timerPaused
    ? questionTimerDeadline - Date.now()
    : game.remainingSeconds * 1000;
  updateQuestionTimerDisplay(millisecondsRemaining);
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
  elements.revealAllButton.disabled = game.phase === "complete" || revealAllRunning || game.remainingSeconds > 0;
  elements.revealAllButton.textContent = revealAllRunning ? "Revealing…" : "Reveal all answers";
  elements.presentationRevealAll.disabled = game.phase === "complete" || revealAllRunning || game.remainingSeconds > 0;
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
    if (!Array.isArray(questions) || questions.length !== 15 || questions.some((item) => !item.question || !Array.isArray(item.answers) || item.answers.length < 4 || item.answers.length > 6)) {
      throw new Error("The question file must contain 15 rounds with four to six answers each.");
    }
    loadSavedGame();
    render();
    startQuestionTimer();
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
elements.presentationToggle.addEventListener("click", presentNewGame);
elements.welcomeEnter.addEventListener("click", showHowToPlay);
elements.instructionsStart.addEventListener("click", enterGame);
elements.instructionsBack.addEventListener("click", returnToWelcome);
document.addEventListener("fullscreenchange", () => {
  if (!document.fullscreenElement) {
    document.body.classList.remove("presentation-mode");
    if (!gameStarted) presentationLaunch = false;
  }
  render();
});
document.addEventListener("keydown", (event) => {
  if (!gameStarted && event.key === "Enter") {
    event.preventDefault();
    if (lobbyStage === "welcome") showHowToPlay();
    else if (lobbyStage === "instructions") enterGame();
    return;
  }
  if (!gameStarted && event.key === "Escape" && lobbyStage === "instructions") {
    returnToWelcome();
    return;
  }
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
  stopQuestionTimer();
  stopSequentialReveal();
  past = [];
  game = createInitialGame();
  persist();
  render();
  startQuestionTimer();
  announce("New game ready");
});

start();