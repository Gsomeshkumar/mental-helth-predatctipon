const pages = [...document.querySelectorAll(".page")];
const navButtons = [...document.querySelectorAll(".desktop-nav button, .bottom-nav button")];
const form = document.querySelector("#prediction-form");
const steps = [...document.querySelectorAll(".form-step")];
const errorBox = document.querySelector("#form-error");
const numericFields = ["Age", "Study_Hours", "Avg_Daily_Usage_Hours", "Daily_Unlocks", "Sleep_Hours_Per_Night", "Physical_Activity_Hours", "Stress_Level"];
const fieldNames = {Age:"Age",Gender:"Gender",Academic_Level:"Academic level",Purpose_Of_Use:"Main social media purpose",Country_Grouped:"Country",Most_Used_Platform:"Most used platform",Study_Hours:"Study hours",Avg_Daily_Usage_Hours:"Social media use",Daily_Unlocks:"Daily phone unlocks",Sleep_Hours_Per_Night:"Sleep",Physical_Activity_Hours:"Physical activity",Stress_Level:"Stress level"};
let currentStep = 1;
let lastPrediction = null;
let breathingTimer = null;

function showResultState(state) {
  for (const name of ["empty", "loading", "filled", "error"]) {
    document.querySelector(`#results-${name}`).hidden = name !== state;
  }
  document.querySelector("#result-context-panel").hidden = state !== "filled";
  document.querySelector("#result-support").hidden = state !== "filled";
}

function navigate(name, updateHash = true) {
  const page = document.querySelector(`#page-${name}`);
  if (!page) return;
  pages.forEach(item => item.classList.toggle("active", item === page));
  navButtons.forEach(item => item.classList.toggle("active", item.dataset.page === name));
  document.querySelector("#page-name").textContent = name.charAt(0).toUpperCase() + name.slice(1);
  if (updateHash) history.replaceState(null, "", `#${name}`);
  window.scrollTo({top:0,behavior:document.documentElement.classList.contains("reduce-motion") ? "instant" : "smooth"});
}
document.querySelectorAll("[data-page]").forEach(item => item.addEventListener("click", event => {event.preventDefault(); navigate(item.dataset.page); }));
window.addEventListener("hashchange", () => navigate(location.hash.slice(1) || "home", false));
navigate(location.hash.slice(1) || "home", false);
document.querySelector("#today-date").textContent = new Intl.DateTimeFormat(undefined,{month:"short",day:"numeric",year:"numeric"}).format(new Date());

function selectMood(value) {
  document.querySelectorAll("[data-mood]").forEach(item => item.classList.toggle("selected", item.dataset.mood === value));
  document.querySelector("#mood-selected").textContent = `You chose “${value}.” Thanks for checking in with yourself.`;
}
document.querySelectorAll("[data-mood]").forEach(item => item.addEventListener("click", () => {selectMood(item.dataset.mood); navigate("mood");}));

const search = document.querySelector("#session-search");
const filterButtons = [...document.querySelectorAll("[data-filter]")];
let filter = "All";
function updateSessions() {
  const query = search.value.trim().toLowerCase();
  let visible = 0;
  document.querySelectorAll(".session-item").forEach(item => {
    const match = (filter === "All" || item.dataset.category === filter) && item.textContent.toLowerCase().includes(query);
    item.hidden = !match;
    if (match) visible++;
  });
  document.querySelector("#search-empty").hidden = visible > 0;
}
filterButtons.forEach(item => item.addEventListener("click", () => {
  filter = item.dataset.filter;
  filterButtons.forEach(button => button.classList.toggle("active", button === item));
  updateSessions();
}));
search.addEventListener("input", updateSessions);

function showStep(number) {
  currentStep = number;
  steps.forEach(item => item.classList.toggle("active", Number(item.dataset.step) === number));
  document.querySelector("#step-count").textContent = `STEP ${number} OF 3`;
  document.querySelector("#step-progress").style.width = `${number / 3 * 100}%`;
  document.querySelector("#previous-step").hidden = number === 1;
  document.querySelector("#next-step").hidden = number === 3;
  document.querySelector("#submit-button").hidden = number !== 3;
  errorBox.hidden = true;
}
function validateStep(number) {
  for (const input of steps[number-1].querySelectorAll("input,select")) {
    if (!input.checkValidity()) {
      input.setAttribute("aria-invalid","true");
      errorBox.textContent = input.validity.valueMissing ? `Please enter ${fieldNames[input.name].toLowerCase()}.` : `Please enter a valid value for ${fieldNames[input.name].toLowerCase()}.`;
      errorBox.hidden = false;
      input.focus();
      return false;
    }
    input.removeAttribute("aria-invalid");
  }
  return true;
}
function getPayload() {
  const payload = Object.fromEntries(new FormData(form));
  numericFields.forEach(name => {payload[name] = Number(payload[name]);});
  return payload;
}
function showReview() {
  const review = document.querySelector("#review-list");
  review.replaceChildren(...Object.entries(getPayload()).map(([key,value]) => {
    const row = document.createElement("div");
    const label = document.createElement("small");
    const text = document.createElement("strong");
    label.textContent = fieldNames[key]; text.textContent = String(value);
    row.append(label,text); return row;
  }));
}
document.querySelector("#next-step").addEventListener("click", () => {
  if (!validateStep(currentStep)) return;
  if (currentStep === 2) showReview();
  showStep(Math.min(3,currentStep+1));
});
document.querySelector("#previous-step").addEventListener("click", () => showStep(Math.max(1,currentStep-1)));
form.addEventListener("input", event => {event.target?.removeAttribute?.("aria-invalid");errorBox.hidden=true;});
form.addEventListener("change", event => {event.target?.removeAttribute?.("aria-invalid");errorBox.hidden=true;});
form.addEventListener("submit", async event => {
  event.preventDefault();
  if (!validateStep(1)) {showStep(1);validateStep(1);return;}
  if (!validateStep(2)) {showStep(2);validateStep(2);return;}
  const submit = document.querySelector("#submit-button");
  const payload = getPayload();
  submit.disabled = true;
  document.querySelector("#button-spinner").hidden = false;
  showResultState("loading");
  navigate("results");
  try {
    const response = await fetch("/predict",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status === 422 && Array.isArray(data.detail)) {
        const issue=data.detail[0];
        throw new Error(`${fieldNames[issue.loc?.at(-1)] || "Input"}: ${issue.msg || "Please check your answer."}`);
      }
      throw new Error(typeof data.detail === "string" ? data.detail : `The server returned an error (${response.status}).`);
    }
    const score=Number(data.predicted_mental_health_score);
    if (!Number.isFinite(score)) throw new Error("The server returned an invalid score.");
    lastPrediction={score,payload};
    renderResult();
  } catch (error) {
    const message=error instanceof TypeError ? "Could not reach the prediction server. Check that FastAPI is running." : error.message;
    document.querySelector("#result-error-message").textContent=message;
    showResultState("error");
  } finally {
    submit.disabled=false;
    document.querySelector("#button-spinner").hidden=true;
  }
});
function renderResult() {
  if (!lastPrediction) return;
  showResultState("filled");
  document.querySelector("#score-value").textContent=lastPrediction.score.toFixed(2);
  const arc=document.querySelector("#score-arc");
  arc.style.strokeDasharray=`${Math.max(0,Math.min(100,lastPrediction.score*10))} 100`;
  // These are the 25th and 75th percentile scores of the training split, not clinical thresholds.
  const band=lastPrediction.score<5.1 ? "lower" : lastPrediction.score>=7.1 ? "higher" : "middle";
  const bandLabel={lower:"Lower range",middle:"Middle range",higher:"Higher range"};
  const bandNote={lower:"Below about three quarters of training scores.",middle:"Within the middle half of training scores.",higher:"As high as or higher than about three quarters of training scores."};
  const badge=document.querySelector("#score-band");
  badge.textContent=bandLabel[band];
  badge.className=`signal-band ${band}`;
  document.querySelector("#score-band-note").textContent=bandNote[band];
  document.querySelector("#guidance-title").textContent=`Your score is in the ${bandLabel[band].toLowerCase()}`;
  document.querySelector("#guidance-text").textContent=`This is a comparison with scores in the project's training data. It tells you whether your predicted point is relatively lower, typical, or higher in that dataset. It is not a clinical rating of your mental health. Your own experience matters more than one prediction.`;
  document.querySelector("#routine-snapshot").replaceChildren(...["Academic_Level","Purpose_Of_Use","Study_Hours","Sleep_Hours_Per_Night","Avg_Daily_Usage_Hours","Physical_Activity_Hours","Stress_Level","Most_Used_Platform"].map(key => {
    const row=document.createElement("div"); const title=document.createElement("dt"); const value=document.createElement("dd");
    title.textContent=fieldNames[key];value.textContent=String(lastPrediction.payload[key]);row.append(title,value);return row;
  }));
}

const modal=document.querySelector("#breathing-modal");
function stopBreathing() {
  clearInterval(breathingTimer);breathingTimer=null;
  document.querySelector("#breathing-orb").classList.remove("running");
  document.querySelector("#breathing-label").textContent="Ready";
  document.querySelector("#breathing-status").textContent="A one-minute breathing exercise.";
  document.querySelector("#breathing-toggle").textContent="Start breathing";
}
function openBreathing() {modal.hidden=false;document.querySelector("#close-breathing").focus();}
function closeBreathing() {stopBreathing();modal.hidden=true;}
document.querySelectorAll('[data-action="breathing"]').forEach(item => item.addEventListener("click",openBreathing));
document.querySelector("#close-breathing").addEventListener("click",closeBreathing);
modal.addEventListener("click",event => {if(event.target===modal) closeBreathing();});
document.addEventListener("keydown",event => {if(event.key==="Escape" && !modal.hidden) closeBreathing();});
document.querySelector("#breathing-toggle").addEventListener("click",() => {
  if (breathingTimer) {stopBreathing();return;}
  let elapsed=0;
  document.querySelector("#breathing-orb").classList.add("running");
  document.querySelector("#breathing-toggle").textContent="Stop session";
  breathingTimer=setInterval(() => {
    elapsed++;
    document.querySelector("#breathing-label").textContent=elapsed%8<4 ? "Breathe in" : "Breathe out";
    document.querySelector("#breathing-status").textContent=`${60-elapsed} seconds remaining`;
    if(elapsed>=60) stopBreathing();
  },1000);
});

const practices = {
  meditation: {
    category: "MEDITATION", title: "Let Go of Overthinking",
    intro: "A short mindfulness practice. Move through these moments at your own pace.",
    finish: "You took a mindful pause. Notice one thing around you before continuing your day.",
    source: "https://www.nhs.uk/mental-health/self-help/tips-and-support/mindfulness/",
    steps: [
      {symbol: "◌", title: "Settle where you are", text: "Sit or stand comfortably. Notice the support of the chair or floor beneath you."},
      {symbol: "♪", title: "Notice a sound", text: "Listen to one sound nearby, then one farther away. Let each sound come and go."},
      {symbol: "☁", title: "Name a thought", text: "When a thought appears, silently call it a thought. You do not need to solve it now."},
      {symbol: "✦", title: "Return to the room", text: "Notice your feet, hands, and surroundings again. Choose one small thing to do next."}
    ]
  },
  selfcare: {
    category: "SELF CARE", title: "Build Self-Confidence",
    intro: "Reflect on something real you handled, then write a kind sentence to yourself.",
    finish: "You named a strength. Copy any note you want to keep before closing this practice.",
    source: "https://www.nhs.uk/mental-health/self-help/tips-and-support/raise-low-self-esteem/",
    steps: [
      {symbol: "✿", title: "Recall a small win", text: "Think of something you handled today, even if it felt ordinary.", note: "What did you handle?"},
      {symbol: "✦", title: "Name the strength", text: "What helped you: patience, persistence, kindness, curiosity, or something else?", note: "Which strength did you use?"},
      {symbol: "♥", title: "Speak kindly to yourself", text: "Write one honest, kind sentence you could say to a friend in the same situation.", note: "Your kind sentence"}
    ]
  },
  anxiety: {
    category: "ANXIETY", title: "Ground Yourself Gently",
    intro: "A five-senses check-in. Take your time; it is okay to skip anything you cannot notice.",
    finish: "You checked in with your surroundings. Notice how you feel now, without needing it to change.",
    source: "https://www.kentcht.nhs.uk/leaflet/panic-attacks/",
    steps: [
      {symbol: "5", title: "Look around", text: "Name five things you can see, from a nearby object to a color across the room."},
      {symbol: "4", title: "Notice touch", text: "Name four things you can feel or touch, such as the chair, your clothes, or the floor."},
      {symbol: "3", title: "Listen", text: "Name three sounds you can hear, close by or farther away."},
      {symbol: "2", title: "Notice smell", text: "Name two scents you can notice. If none are nearby, think of two familiar scents."},
      {symbol: "1", title: "Notice taste", text: "Name one taste you notice, or imagine the taste of a familiar food or drink."}
    ]
  },
  sleep: {
    category: "SLEEP", title: "Wind Down for Sleep",
    intro: "Make a small plan for a calmer bedtime routine tonight.",
    finish: "Your wind-down plan is ready. Copy any note you want to keep, then put the screen aside when you are ready.",
    source: "https://www.nhs.uk/every-mind-matters/mental-wellbeing-tips/how-to-fall-asleep-faster-and-sleep-better/",
    steps: [
      {symbol: "☾", title: "Set the phone aside", text: "When you are ready for bed, silence your phone and put it out of easy reach."},
      {symbol: "▤", title: "Clear your mind", text: "Write down one task or worry for tomorrow so you do not have to keep it in mind tonight.", note: "One thing for tomorrow"},
      {symbol: "✧", title: "Make the room comfortable", text: "If you can, adjust the light, noise, and temperature to feel more restful."},
      {symbol: "☁", title: "Choose a quiet activity", text: "Try reading a little or listening to soft music. Give yourself time to wind down without forcing sleep."}
    ]
  }
};

const practiceModal = document.querySelector("#practice-modal");
const practiceNote = document.querySelector("#practice-note");
let activePractice = null;
let practiceStepIndex = 0;
let practiceNotes = {};
let practiceTrigger = null;

function renderPractice() {
  const practice = practices[activePractice];
  if (!practice) return;
  practiceModal.querySelector(".practice-card").dataset.practice = activePractice;
  const complete = practiceStepIndex === practice.steps.length;
  const step = complete ? {
    symbol: "✓", title: "Practice complete", text: practice.finish
  } : practice.steps[practiceStepIndex];
  document.querySelector("#practice-category").textContent = practice.category;
  document.querySelector("#practice-title").textContent = practice.title;
  document.querySelector("#practice-intro").textContent = practice.intro;
  document.querySelector("#practice-progress-label").textContent = complete
    ? "Complete" : `Step ${practiceStepIndex + 1} of ${practice.steps.length}`;
  document.querySelector("#practice-progress-bar").style.width =
    `${(complete ? 1 : (practiceStepIndex + 1) / practice.steps.length) * 100}%`;
  document.querySelector("#practice-step-symbol").textContent = step.symbol;
  document.querySelector("#practice-step-title").textContent = step.title;
  document.querySelector("#practice-step-text").textContent = step.text;
  const noteLabel = document.querySelector("#practice-note-label");
  noteLabel.hidden = !step.note;
  practiceNote.hidden = !step.note;
  document.querySelector("#practice-note-hint").hidden = !step.note;
  if (step.note) {
    noteLabel.textContent = step.note;
    practiceNote.value = practiceNotes[practiceStepIndex] || "";
  }
  document.querySelector("#practice-back").hidden = practiceStepIndex === 0;
  document.querySelector("#practice-next").textContent = complete
    ? "Close practice" : practiceStepIndex === practice.steps.length - 1 ? "Finish practice" : "Next step";
  document.querySelector("#practice-source").href = practice.source;
  practiceModal.querySelector(".practice-card").scrollTop = 0;
}

function closePractice() {
  practiceModal.hidden = true;
  activePractice = null;
  practiceNotes = {};
  practiceNote.value = "";
  practiceTrigger?.focus();
  practiceTrigger = null;
}

document.querySelectorAll("[data-practice]").forEach(button => button.addEventListener("click", () => {
  if (!practices[button.dataset.practice]) return;
  practiceTrigger = button;
  activePractice = button.dataset.practice;
  practiceStepIndex = 0;
  practiceNotes = {};
  practiceModal.hidden = false;
  renderPractice();
  document.querySelector("#close-practice").focus();
}));
practiceNote.addEventListener("input", () => {
  if (activePractice) practiceNotes[practiceStepIndex] = practiceNote.value;
});
document.querySelector("#practice-back").addEventListener("click", () => {
  if (practiceStepIndex > 0) practiceStepIndex--;
  renderPractice();
});
document.querySelector("#practice-next").addEventListener("click", () => {
  if (practiceStepIndex === practices[activePractice].steps.length) {
    closePractice();
    return;
  }
  practiceStepIndex++;
  renderPractice();
});
document.querySelector("#close-practice").addEventListener("click", closePractice);
practiceModal.addEventListener("click", event => {
  if (event.target === practiceModal) closePractice();
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && !practiceModal.hidden) closePractice();
});

document.querySelector("#journal-entry").addEventListener("input",event => {
  const words=event.target.value.trim().split(/\s+/).filter(Boolean).length;
  document.querySelector("#journal-count").textContent=`${words} word${words===1?"":"s"} · not saved`;
});
document.querySelector("#clear-journal").addEventListener("click",() => {
  document.querySelector("#journal-entry").value="";
  document.querySelector("#journal-count").textContent="0 words · not saved";
});
document.querySelector("#reduce-motion").addEventListener("change",event => document.documentElement.classList.toggle("reduce-motion",event.target.checked));
document.querySelector("#high-contrast").addEventListener("change",event => document.documentElement.classList.toggle("high-contrast",event.target.checked));
document.querySelector("#clear-session").addEventListener("click",() => {
  lastPrediction=null;form.reset();showStep(1);
  showResultState("empty");
  document.querySelector("#journal-entry").value="";
  document.querySelector("#journal-count").textContent="0 words · not saved";
  document.querySelectorAll("[data-mood]").forEach(item => item.classList.remove("selected"));
  document.querySelector("#mood-selected").textContent="Choose the feeling that fits this moment.";
  document.querySelector("#chat-clear").click();
  navigate("home");
});

// AI conversation stays in this tab. The server owns the provider key.
const chatPanel = document.querySelector("#chat-panel");
const chatInput = document.querySelector("#chat-input");
const chatSend = document.querySelector("#chat-send");
const chatMessages = document.querySelector("#chat-messages");
const chatStatus = document.querySelector("#chat-status");
const chatVoiceToggle = document.querySelector("#chat-voice-toggle");
const chatVoiceStop = document.querySelector("#chat-voice-stop");
const chatVoiceStatus = document.querySelector("#chat-voice-status");
const chatAvatarStage = document.querySelector("#chat-avatar-stage");
const chatAvatarState = document.querySelector("#chat-avatar-state");
const chatAvatarPlay = document.querySelector("#chat-avatar-play");
const chatMic = document.querySelector("#chat-mic");
const chatTranscriptionStatus = document.querySelector("#chat-transcription-status");
const speechSupported = "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
const speechEngine = speechSupported ? window.speechSynthesis : null;
const recordingSupported = Boolean(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);
let voiceEnabled = false;
let activeUtterance = null;
let chatHistory = [];
let chatAvailable = false;
let chatBusy = false;
let dictationActive = false;
let dictationBase = "";

function addReadButton(bubble, text) {
  if (!speechSupported) return;
  bubble.dataset.speechText = text;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "chat-read-button";
  button.textContent = "🔊 Listen";
  button.setAttribute("aria-label", "Read Ava's message aloud");
  bubble.append(button);
}

function stopChatSpeech() {
  if (!speechSupported) return;
  activeUtterance = null;
  speechEngine.cancel();
  chatAvatarStage.classList.remove("is-speaking");
  chatAvatarState.textContent = "Tap Ava to hear her";
  chatVoiceStop.hidden = true;
  chatVoiceStatus.textContent = "";
}

function speakChatText(text) {
  if (!speechSupported || !text) return;
  stopChatSpeech();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = "en-US";
  utterance.rate = 0.95;
  const englishVoice = speechEngine.getVoices().find(voice => /^en[-_]/i.test(voice.lang));
  if (englishVoice) {
    utterance.voice = englishVoice;
    utterance.lang = englishVoice.lang;
  }
  utterance.onstart = () => {
    if (activeUtterance !== utterance) return;
    chatAvatarStage.classList.remove("is-thinking");
    chatAvatarStage.classList.add("is-speaking");
    chatAvatarState.textContent = "Ava is speaking";
    chatVoiceStop.hidden = false;
    chatVoiceStatus.textContent = "Ava is speaking";
  };
  utterance.onend = () => {
    if (activeUtterance !== utterance) return;
    activeUtterance = null;
    chatAvatarStage.classList.remove("is-speaking");
    chatAvatarState.textContent = "Tap Ava to hear her";
    chatVoiceStop.hidden = true;
    chatVoiceStatus.textContent = "";
  };
  utterance.onerror = event => {
    if (activeUtterance !== utterance) return;
    activeUtterance = null;
    chatAvatarStage.classList.remove("is-speaking");
    chatAvatarState.textContent = "Tap Ava to hear her";
    chatVoiceStop.hidden = true;
    chatVoiceStatus.textContent = event.error === "not-allowed"
      ? "Allow audio in your browser to hear Ava."
      : "Voice playback is unavailable right now.";
  };
  activeUtterance = utterance;
  chatVoiceStop.hidden = false;
  chatAvatarState.textContent = "Starting voice…";
  chatVoiceStatus.textContent = "Starting voice…";
  try {
    speechEngine.speak(utterance);
  } catch {
    activeUtterance = null;
    chatVoiceStop.hidden = true;
    chatAvatarState.textContent = "Tap Ava to hear her";
    chatVoiceStatus.textContent = "Voice playback is unavailable right now.";
  }
}

const welcomeBubble = chatMessages.firstElementChild;
addReadButton(welcomeBubble, welcomeBubble.textContent);
const chatWelcome = welcomeBubble.cloneNode(true);
if (!speechSupported) {
  chatVoiceToggle.disabled = true;
  chatVoiceToggle.textContent = "Voice unavailable";
  chatVoiceStatus.textContent = "Try a browser with speech support.";
  chatAvatarPlay.disabled = true;
  chatAvatarState.textContent = "Voice unavailable here";
}
chatAvatarPlay.addEventListener("click", () => {
  const replies = chatMessages.querySelectorAll(".chat-message.assistant:not(.typing)");
  const latest = replies[replies.length - 1];
  if (latest) speakChatText(latest.dataset.speechText);
});
chatVoiceToggle.addEventListener("click", () => {
  if (!speechSupported) return;
  voiceEnabled = !voiceEnabled;
  chatVoiceToggle.setAttribute("aria-pressed", String(voiceEnabled));
  chatVoiceToggle.textContent = voiceEnabled ? "🔊 Voice on" : "🔇 Voice off";
  if (!voiceEnabled) {
    stopChatSpeech();
  } else {
    const replies = chatMessages.querySelectorAll(".chat-message.assistant:not(.typing)");
    const latest = replies[replies.length - 1];
    if (latest) speakChatText(latest.dataset.speechText);
  }
});
chatVoiceStop.addEventListener("click", stopChatSpeech);
chatMessages.addEventListener("click", event => {
  const button = event.target.closest(".chat-read-button");
  if (button) speakChatText(button.closest(".chat-message").dataset.speechText);
});

function addChatMessage(role, content, extraClass = "") {
  const bubble = document.createElement("div");
  bubble.className = `chat-message ${role} ${extraClass}`.trim();
  bubble.textContent = content;
  if (role === "assistant" && extraClass !== "typing") addReadButton(bubble, content);
  chatMessages.append(bubble);
  chatMessages.scrollTop = chatMessages.scrollHeight;
  return bubble;
}

function showTranscriptionStatus(message) {
  chatTranscriptionStatus.textContent = message;
  chatTranscriptionStatus.hidden = !message;
}

let recorder = null;
let microphoneStream = null;
let recordedChunks = [];
let recordingTimer = null;
let transcriptionController = null;
let dictationSession = 0;

function updateMicButton() {
  chatMic.disabled = !recordingSupported || !chatAvailable || chatBusy || dictationStopping || Boolean(transcriptionController);
  chatMic.setAttribute("aria-pressed", String(dictationActive));
  chatMic.setAttribute("aria-label", dictationActive ? "Stop voice input" : "Start voice input");
  chatMic.title = dictationActive ? "Stop listening" : "Speak a message";
}

function releaseMicrophone() {
  if (recordingTimer) clearTimeout(recordingTimer);
  recordingTimer = null;
  microphoneStream?.getTracks().forEach(track => track.stop());
  microphoneStream = null;
}

function stopDictation(discard = false) {
  if (discard) {
    dictationSession++;
    transcriptionController?.abort();
    transcriptionController = null;
  }
  if (recorder?.state === "recording") {
    dictationStopping = true;
    if (discard) recordedChunks = [];
    recorder.stop();
    if (!discard) showTranscriptionStatus("Transcribing your recording…");
  } else if (discard) {
    releaseMicrophone();
    dictationActive = false;
    dictationStopping = false;
    showTranscriptionStatus("");
  }
  updateMicButton();
}

if (!recordingSupported) {
  showTranscriptionStatus("Voice input needs a browser with microphone recording support.");
}

chatMic.addEventListener("click", async () => {
  if (!recordingSupported || !chatAvailable || chatBusy || dictationStopping || transcriptionController) return;
  if (dictationActive) {
    stopDictation();
    return;
  }
  stopChatSpeech();
  const session = ++dictationSession;
  dictationBase = chatInput.value.trim();
  showTranscriptionStatus("Requesting microphone access…");
  try {
    const stream = await navigator.mediaDevices.getUserMedia({audio: true});
    if (session !== dictationSession || chatPanel.hidden) {
      stream.getTracks().forEach(track => track.stop());
      return;
    }
    microphoneStream = stream;
    const mimeType = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"]
      .find(type => MediaRecorder.isTypeSupported(type));
    recorder = new MediaRecorder(stream, mimeType ? {mimeType} : undefined);
    recordedChunks = [];
    recorder.ondataavailable = event => {
      if (event.data.size) recordedChunks.push(event.data);
    };
    recorder.onerror = () => {
      stopDictation(true);
      showTranscriptionStatus("Recording failed. Check your microphone and try again.");
    };
    recorder.onstop = async () => {
      const audio = new Blob(recordedChunks, {type: recorder.mimeType || "audio/webm"});
      recordedChunks = [];
      releaseMicrophone();
      recorder = null;
      dictationActive = false;
      dictationStopping = false;
      if (session !== dictationSession) {
        updateMicButton();
        return;
      }
      if (!audio.size) {
        showTranscriptionStatus("No audio was recorded. Try again.");
        updateMicButton();
        return;
      }
      const controller = new AbortController();
      transcriptionController = controller;
      updateMicButton();
      try {
        const form = new FormData();
        form.append("audio", audio, "voice-message");
        const response = await fetch("/transcribe", {
          method: "POST", body: form, signal: controller.signal
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.detail || "Transcription failed. Try again.");
        if (session !== dictationSession) return;
        chatInput.value = [dictationBase, result.text].filter(Boolean).join(" ").slice(0, chatInput.maxLength);
        showTranscriptionStatus("Speech added. Review and press Send.");
        chatInput.focus();
      } catch (error) {
        if (error.name !== "AbortError" && session === dictationSession) {
          showTranscriptionStatus(error.message || "Could not transcribe this recording. Try again.");
        }
      } finally {
        if (transcriptionController === controller) transcriptionController = null;
        updateMicButton();
      }
    };
    recorder.start();
    dictationActive = true;
    updateMicButton();
    showTranscriptionStatus("Listening… Tap the mic to stop. Audio is transcribed on this server.");
    recordingTimer = setTimeout(() => stopDictation(), 20000);
  } catch (error) {
    releaseMicrophone();
    dictationActive = false;
    updateMicButton();
    showTranscriptionStatus(error.name === "NotAllowedError"
      ? "Microphone access was denied. Allow it in your browser settings."
      : "Could not start the microphone. Check your audio input and try again.");
  }
});
updateMicButton();

async function checkChatStatus() {
  try {
    const response = await fetch("/chat/status");
    const data = await response.json();
    chatAvailable = response.ok && data.available === true;
    chatStatus.textContent = chatAvailable ? "Ready to chat" : "AI service not configured";
    chatInput.disabled = !chatAvailable;
    chatSend.disabled = !chatAvailable;
    chatInput.placeholder = chatAvailable ? "Write or speak a message…" : "AI chat needs a server API key";
    updateMicButton();
  } catch {
    chatAvailable = false;
    chatStatus.textContent = "Chat connection unavailable";
    chatInput.disabled = true;
    chatSend.disabled = true;
    updateMicButton();
  }
}

document.querySelector("#chat-launcher").addEventListener("click", () => {
  const opening = chatPanel.hidden;
  chatPanel.hidden = !opening;
  document.querySelector("#chat-launcher").setAttribute("aria-expanded", String(opening));
  if (opening) {
    checkChatStatus();
    if (chatAvailable) chatInput.focus();
  } else {
    stopDictation(true);
    stopChatSpeech();
  }
});
document.querySelector("#chat-close").addEventListener("click", () => {
  stopDictation(true);
  stopChatSpeech();
  chatPanel.hidden = true;
  document.querySelector("#chat-launcher").setAttribute("aria-expanded", "false");
  document.querySelector("#chat-launcher").focus();
});
document.querySelector("#chat-clear").addEventListener("click", () => {
  stopDictation(true);
  stopChatSpeech();
  chatHistory = [];
  chatMessages.replaceChildren(chatWelcome.cloneNode(true));
  chatInput.value = "";
  showTranscriptionStatus("");
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && !chatPanel.hidden) {
    stopDictation(true);
    stopChatSpeech();
    chatPanel.hidden = true;
    document.querySelector("#chat-launcher").setAttribute("aria-expanded", "false");
  }
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) stopDictation(true);
});

async function sendChatMessage(content) {
  const message = content.trim();
  if (!message || chatBusy) return;
  if (!chatAvailable) {
    addChatMessage("system", "AI chat is unavailable until the server is configured.");
    return;
  }
  chatBusy = true;
  stopDictation(true);
  stopChatSpeech();
  chatAvatarStage.classList.add("is-thinking");
  chatAvatarState.textContent = "Ava is thinking…";
  chatInput.disabled = true;
  chatSend.disabled = true;
  updateMicButton();
  chatInput.value = "";
  showTranscriptionStatus("");
  addChatMessage("user", message);
  const typing = addChatMessage("assistant", "Ava is thinking…", "typing");
  const nextHistory = [...chatHistory, {role: "user", content: message}].slice(-11);
  try {
    const response = await fetch("/chat", {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({messages: nextHistory})
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(typeof data.detail === "string" ? data.detail : "Ava couldn't respond right now. Please try again.");
    typing.remove();
    addChatMessage("assistant", data.reply);
    if (voiceEnabled) speakChatText(data.reply);
    chatHistory = [...nextHistory, {role: "assistant", content: data.reply}].slice(-10);
  } catch (error) {
    typing.remove();
    addChatMessage("system", error.message || "Chat is unavailable. Please try again.");
  } finally {
    chatBusy = false;
    chatAvatarStage.classList.remove("is-thinking");
    if (!activeUtterance && speechSupported) chatAvatarState.textContent = "Tap Ava to hear her";
    chatInput.disabled = !chatAvailable;
    chatSend.disabled = !chatAvailable;
    updateMicButton();
    if (!chatPanel.hidden && chatAvailable) chatInput.focus();
  }
}

document.querySelector("#chat-form").addEventListener("submit", event => {
  event.preventDefault();
  sendChatMessage(chatInput.value);
});
chatInput.addEventListener("keydown", event => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    sendChatMessage(chatInput.value);
  }
});
document.querySelectorAll("[data-chat-prompt]").forEach(button => button.addEventListener("click", () => sendChatMessage(button.dataset.chatPrompt)));
checkChatStatus();
