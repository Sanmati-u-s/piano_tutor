/*
  SynthTutor - Interactive IoT Companion Core Engine
  Implements Web Audio Analyser, Autocorrelation Pitch Detection,
  Web Serial bi-directional communication, and game engines.
*/

// --- SONG PLAYLIST DATABASE ---
const SONGS = [
  {
    name: "Ode to Joy (Beethoven)",
    difficulty: "easy",
    bpm: 90,
    notes: ["E4", "E4", "F4", "G4", "G4", "F4", "E4", "D4", "C4", "C4", "D4", "E4", "E4", "D4", "D4",
            "E4", "E4", "F4", "G4", "G4", "F4", "E4", "D4", "C4", "C4", "D4", "E4", "D4", "C4", "C4"]
  },
  {
    name: "Twinkle Twinkle Little Star",
    difficulty: "easy",
    bpm: 80,
    notes: ["C4", "C4", "G4", "G4", "A4", "A4", "G4", "F4", "F4", "E4", "E4", "D4", "D4", "C4",
            "G4", "G4", "F4", "F4", "E4", "E4", "D4", "G4", "G4", "F4", "F4", "E4", "E4", "D4",
            "C4", "C4", "G4", "G4", "A4", "A4", "G4", "F4", "F4", "E4", "E4", "D4", "D4", "C4"]
  },
  {
    name: "Happy Birthday",
    difficulty: "medium",
    bpm: 100,
    notes: ["C4", "C4", "D4", "C4", "F4", "E4", "C4", "C4", "D4", "C4", "G4", "F4",
            "C4", "C4", "C5", "A4", "F4", "E4", "D4", "A#4", "A#4", "A4", "F4", "G4", "F4"]
  },
  {
    name: "Mary Had a Little Lamb",
    difficulty: "easy",
    bpm: 85,
    notes: ["E4", "D4", "C4", "D4", "E4", "E4", "E4", "D4", "D4", "D4", "E4", "G4", "G4",
            "E4", "D4", "C4", "D4", "E4", "E4", "E4", "E4", "D4", "D4", "E4", "D4", "C4"]
  },
  {
    name: "Axel F (Synth Classic)",
    difficulty: "hard",
    bpm: 116,
    notes: ["D4", "F4", "D4", "D4", "G4", "D4", "C4", 
            "D4", "A4", "D4", "D4", "A#4", "A4", "F4", 
            "D4", "A4", "D5", "D4", "C4", "C4", "A4", "E4", "D4"]
  }
];

// --- PIANO FREQUENCY MAPPING (F3 to C6 - Casio SA-5 full 32-key range) ---
const NOTE_FREQS = {
  "F3": 174.61, "F#3": 185.00, "G3": 196.00, "G#3": 207.65, "A3": 220.00, "A#3": 233.08, "B3": 246.94,
  "C4": 261.63, "C#4": 277.18, "D4": 293.66, "D#4": 311.13, "E4": 329.63, "F4": 349.23, "F#4": 369.99, "G4": 392.00, "G#4": 415.30, "A4": 440.00, "A#4": 466.16, "B4": 493.88,
  "C5": 523.25, "C#5": 554.37, "D5": 587.33, "D#5": 622.25, "E5": 659.25, "F5": 698.46, "F#5": 739.99, "G5": 783.99, "G#5": 830.61, "A5": 880.00, "A#5": 932.33, "B5": 987.77,
  "C6": 1046.50
};

// --- APPLICATION STATE VARIABLES ---
let audioCtx = null;
let analyser = null;
let micSource = null;
let audioStream = null;          // Holds the active microphone stream
let selectedMicDeviceId = "default"; // Current selected microphone device ID
let lastSynthEndTime = 0;        // Timestamp to lock out microphone during playbacks
let isAudioRunning = false;
let serialPort = null;
let serialWriter = null;
let serialReader = null;         // Holds the active serial reader for incoming messages
let isSerialConnected = false;
let inputSource = "browser";     // "browser" or "hardware"


// Game State variables
let currentMode = "song"; // "song" or "ear"
let gameActive = false;
let activeSong = null;
let songNoteIndex = 0;
let targetNote = "";
let currentScore = 0;
let currentStreak = 0;
let lastDetectedNote = "";
let stableNoteCounter = 0;
let lastMatchTime = 0;
let lastWrongTime = 0;


// Mic input variables
let micVolumeGate = 25; // 0 to 100 threshold

// Visualizer animation
let animationFrameId = null;

// --- DOM ELEMENTS ---
const elBtnConnect = document.getElementById("btnConnect");
const elStatusDot = document.getElementById("statusDot");
const elStatusText = document.getElementById("statusText");
const elTabSong = document.getElementById("tabSong");
const elTabEar = document.getElementById("tabEar");
const elSongControlPanel = document.getElementById("songControlPanel");
const elEarControlPanel = document.getElementById("earControlPanel");
const elSongSelect = document.getElementById("songSelect");
const elSongDifficulty = document.getElementById("songDifficulty");
const elSongBpm = document.getElementById("songBpm");
const elBtnStartSong = document.getElementById("btnStartSong");
const elBtnStopSong = document.getElementById("btnStopSong");
const elBtnStartEar = document.getElementById("btnStartEar");
const elBtnStopEar = document.getElementById("btnStopEar");
const elBtnPlayAgain = document.getElementById("btnPlayAgain");
const elPitchIndicator = document.getElementById("pitchIndicator");
const elFreqIndicator = document.getElementById("freqIndicator");
const elGainSlider = document.getElementById("gainSlider");
const elGainValue = document.getElementById("gainValue");
const elMicSelect = document.getElementById("micSelect"); // Mic selection dropdown
const elInputSourceSelect = document.getElementById("inputSourceSelect");
const elMicSelectGroup = document.getElementById("micSelectGroup");
const elGainSliderGroup = document.getElementById("gainSliderGroup");
const elScoreVal = document.getElementById("scoreVal");
const elTargetNoteVal = document.getElementById("targetNoteVal");
const elStreakVal = document.getElementById("streakVal");
const elListeningOverlay = document.getElementById("listeningOverlay");
const elListeningText = document.getElementById("listeningText");
const canvas = document.getElementById("visualizerCanvas");
const ctx = canvas.getContext("2d");
const pianoKeys = document.querySelectorAll(".piano .key");


// Setup canvas size
function resizeCanvas() {
  canvas.width = canvas.parentElement.clientWidth;
  canvas.height = canvas.parentElement.clientHeight;
}
window.addEventListener("resize", resizeCanvas);
resizeCanvas();

// --- INITIALIZE UI ---
// Load song options into dropdown
SONGS.forEach((song, idx) => {
  const opt = document.createElement("option");
  opt.value = idx;
  opt.textContent = song.name;
  elSongSelect.appendChild(opt);
});

// Update song details on select change
function updateSongDetails() {
  const song = SONGS[elSongSelect.value];
  elSongDifficulty.textContent = song.difficulty.toUpperCase();
  elSongDifficulty.className = `badge-diff ${song.difficulty}`;
  elSongBpm.textContent = song.bpm;
}
elSongSelect.addEventListener("change", updateSongDetails);
updateSongDetails();

// Slider adjustment
elGainSlider.addEventListener("input", (e) => {
  micVolumeGate = parseInt(e.target.value);
  elGainValue.textContent = micVolumeGate + "%";
});

// --- NAVIGATION TABS ---
elTabSong.addEventListener("click", () => {
  if (gameActive) stopGame();
  currentMode = "song";
  elTabSong.classList.add("active");
  elTabEar.classList.remove("active");
  elSongControlPanel.classList.remove("hide");
  elEarControlPanel.classList.add("hide");
  elTargetNoteVal.textContent = "---";
  sendToArduino("STATE:MENU\n");
});

elTabEar.addEventListener("click", () => {
  if (gameActive) stopGame();
  currentMode = "ear";
  elTabEar.classList.add("active");
  elTabSong.classList.remove("active");
  elEarControlPanel.classList.remove("hide");
  elSongControlPanel.classList.add("hide");
  elTargetNoteVal.textContent = "---";
  sendToArduino("STATE:MENU\n");
});

// --- INPUT SOURCE TOGGLE ---
elInputSourceSelect.addEventListener("change", async (e) => {
  inputSource = e.target.value;
  if (inputSource === "hardware") {
    // Hide browser audio settings
    elMicSelectGroup.classList.add("hide");
    elGainSliderGroup.classList.add("hide");
    stopAudioStream();
    
    elPitchIndicator.textContent = "ESP32 ACTIVE";
    elPitchIndicator.className = "glow-on";
    elFreqIndicator.textContent = "Via Hardware Mic";
  } else {
    // Show browser audio settings
    elMicSelectGroup.classList.remove("hide");
    elGainSliderGroup.classList.remove("hide");
    
    elPitchIndicator.textContent = "NO SIGNAL";
    elPitchIndicator.className = "glow-off";
    elFreqIndicator.textContent = "0.0 Hz";
    
    if (gameActive) {
      await initAudio();
    }
  }
});


// --- KEYBOARD CLICK INTERACTIVE AUDIO ---
// Enable clicking keys on the virtual keyboard to play synthesizers
pianoKeys.forEach(key => {
  key.addEventListener("mousedown", () => {
    const note = key.dataset.note;
    playSynthesizedNote(note, 300);
    key.classList.add("active-click");
    
    // Simulate playing this note for debugging without mic
    if (gameActive && isAudioRunning) {
      handlePlayedNote(note);
    }
  });
  key.addEventListener("mouseup", () => {
    key.classList.remove("active-click");
  });
  key.addEventListener("mouseleave", () => {
    key.classList.remove("active-click");
  });
});

// --- WEB AUDIO ENGINE & PITCH TRACKER ---
async function initAudio() {
  if (inputSource === "hardware") {
    isAudioRunning = true;
    elListeningOverlay.classList.add("hide");
    return true;
  }
  
  if (isAudioRunning) return true;

  
  try {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    
    const constraints = { 
      audio: {
        echoCancellation: true,  // Hardware acoustic echo cancellation to ignore speaker output
        noiseSuppression: true,   // Block surrounding ambient room noise
        autoGainControl: false
      }, 
      video: false 
    };
    
    // If a custom device is selected, target it specifically
    if (selectedMicDeviceId && selectedMicDeviceId !== "default") {
      constraints.audio.deviceId = { exact: selectedMicDeviceId };
    }
    
    audioStream = await navigator.mediaDevices.getUserMedia(constraints);
    
    micSource = audioCtx.createMediaStreamSource(audioStream);
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 2048; // Crisp resolution window for autocorrelation
    
    micSource.connect(analyser);
    isAudioRunning = true;
    
    // Hide startup visual overlay inside canvas
    elListeningOverlay.classList.add("hide");
    
    // Begin visual and pitch track loops
    drawVisualizer();
    trackPitch();
    
    return true;
  } catch (err) {
    console.error("Microphone access denied or error starting stream:", err);
    alert("Microphone access is required for pitch detection! Please enable mic permissions in Google Chrome.");
    return false;
  }
}

// Stops active audio tracks and releases microphone resource
function stopAudioStream() {
  if (audioStream) {
    audioStream.getTracks().forEach(track => track.stop());
    audioStream = null;
  }
  if (micSource) {
    micSource.disconnect();
    micSource = null;
  }
  isAudioRunning = false;
}

// --- CORE PITCH DETECTION: AUTOCORRELATION ALGORITHM ---
function trackPitch() {
  if (inputSource === "hardware") return;
  if (!isAudioRunning) return;

  
  requestAnimationFrame(trackPitch);
  
  // Skip pitch detection if the computer itself is playing synthetic notes or sound effects
  if (Date.now() < lastSynthEndTime) {
    elPitchIndicator.textContent = "SYNTH PLAYING";
    elPitchIndicator.className = "glow-off";
    elFreqIndicator.textContent = "0.0 Hz";
    clearKeysHeardState();
    return;
  }
  
  const bufferLength = analyser.fftSize;
  const dataArray = new Float32Array(bufferLength);
  analyser.getFloatTimeDomainData(dataArray);
  
  // Calculate RMS Volume
  let rms = 0;
  for (let i = 0; i < bufferLength; i++) {
    rms += dataArray[i] * dataArray[i];
  }
  rms = Math.sqrt(rms / bufferLength);
  
  // Volume gate threshold check (calibrated using slider)
  const volumeThreshold = micVolumeGate / 400; // Map slider 0-100 to appropriate RMS values
  if (rms < volumeThreshold) {
    elPitchIndicator.textContent = "SILENT";
    elPitchIndicator.className = "glow-off";
    elFreqIndicator.textContent = "0.0 Hz";
    clearKeysHeardState();
    return;
  }
  
  // Run Autocorrelation
  const sampleRate = audioCtx.sampleRate;
  const pitch = autoCorrelate(dataArray, sampleRate);
  
  if (pitch !== -1 && pitch >= 150 && pitch <= 1150) { // Limit to Casio keyboard active 32-key frequency range
    elFreqIndicator.textContent = pitch.toFixed(1) + " Hz";
    
    // Map frequency to nearest note
    const note = getNearestNote(pitch);
    
    if (note) {
      elPitchIndicator.textContent = note;
      elPitchIndicator.className = "glow-on";
      
      // Update screen visualizer key highlight
      highlightHeardKey(note);
      
      // Pitch stabilization logic (ensure note is sustained briefly to prevent transients)
      if (note === lastDetectedNote) {
        stableNoteCounter++;
        if (stableNoteCounter >= 2) { // Held for ~40ms (more responsive!)
          handlePlayedNote(note);
        }
      } else {
        lastDetectedNote = note;
        stableNoteCounter = 0;
      }
    }
  } else {
    elPitchIndicator.textContent = "NOISY";
    elPitchIndicator.className = "glow-off";
    clearKeysHeardState();
  }
}

// Optimized Autocorrelation Algorithm for fundamental pitch detection
function autoCorrelate(buffer, sampleRate) {
  const size = buffer.length;
  
  // Find RMS to ensure we actually have signal
  let totalSum = 0;
  for (let i = 0; i < size; i++) {
    totalSum += buffer[i] * buffer[i];
  }
  const rms = Math.sqrt(totalSum / size);
  if (rms < 0.005) return -1; // Quiet threshold

  // Truncate signal boundaries (find start/end clipping offsets to optimize calculation)
  let r1 = 0;
  let r2 = size - 1;
  const thres = 0.2;
  for (let i = 0; i < size / 2; i++) {
    if (Math.abs(buffer[i]) < thres) { r1 = i; break; }
  }
  for (let i = size - 1; i >= size / 2; i--) {
    if (Math.abs(buffer[i]) < thres) { r2 = i; break; }
  }
  
  const clippedBuffer = buffer.subarray(r1, r2);
  const len = clippedBuffer.length;
  
  // Compute correlation
  const c = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    for (let j = 0; j < len - i; j++) {
      c[i] += clippedBuffer[j] * clippedBuffer[j + i];
    }
  }
  
  // Find the first major correlation peak
  let d = 0;
  while (d < len - 1 && c[d] > c[d + 1]) d++;
  
  let maxval = -1;
  let maxpos = -1;
  for (let i = d; i < len; i++) {
    if (c[i] > maxval) {
      maxval = c[i];
      maxpos = i;
    }
  }
  
  let T0 = maxpos;
  
  // Sub-sample interpolation via parabolic fit
  const x1 = c[T0 - 1] || 0;
  const x2 = c[T0];
  const x3 = c[T0 + 1] || 0;
  
  const a = (x1 + x3 - 2 * x2) / 2;
  const b = (x3 - x1) / 2;
  if (a) T0 = T0 - b / (2 * a);
  
  return sampleRate / T0;
}

// Maps frequency in Hz to nearest piano note name
function getNearestNote(frequency) {
  let minDiff = Infinity;
  let nearestNote = null;
  
  for (const [note, freq] of Object.entries(NOTE_FREQS)) {
    const diff = Math.abs(frequency - freq);
    if (diff < minDiff) {
      minDiff = diff;
      nearestNote = note;
    }
  }
  return nearestNote; // Return the absolute closest note in our 32-key map for maximum robustness!
}

// Highlight keyboard keys that are currently "heard" by the microphone
function highlightHeardKey(heardNote) {
  pianoKeys.forEach(key => {
    if (key.dataset.note === heardNote) {
      key.classList.add("heard");
    } else {
      key.classList.remove("heard");
    }
  });
}

function clearKeysHeardState() {
  pianoKeys.forEach(key => key.classList.remove("heard"));
}

// --- DYNAMIC AUDIO SYNTHESIS FEEDBACK ---
function playSynthesizedNote(note, durationMs = 400) {
  if (!audioCtx) return;
  
  // Set the lockout time (duration + 250ms buffer) so the mic doesn't listen to this note
  lastSynthEndTime = Date.now() + durationMs + 250;
  
  const freq = NOTE_FREQS[note];
  if (!freq) return;
  
  const osc = audioCtx.createOscillator();
  const gainNode = audioCtx.createGain();
  
  osc.connect(gainNode);
  gainNode.connect(audioCtx.destination);
  
  // Retro 8-bit retro sound: use triangle or low sawtooth waves
  osc.type = "triangle";
  osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
  
  // Soft envelope to prevent clicking
  gainNode.gain.setValueAtTime(0.3, audioCtx.currentTime);
  gainNode.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + (durationMs / 1000));
  
  osc.start();
  osc.stop(audioCtx.currentTime + (durationMs / 1000));
}

// Retro Game SFX Synthesizer
function playSfx(type) {
  if (!audioCtx) return;
  
  let duration = 500;
  if (type === "success") duration = 600;
  else if (type === "victory") duration = 1300;
  else if (type === "fail") duration = 750;
  
  // Lock out pitch detection during game sound effects
  lastSynthEndTime = Date.now() + duration + 200;
  
  const osc = audioCtx.createOscillator();
  const gainNode = audioCtx.createGain();
  osc.connect(gainNode);
  gainNode.connect(audioCtx.destination);
  
  if (type === "success") {
    // Elegant arpeggio chime: short C-Major chord burst
    osc.type = "sine";
    const now = audioCtx.currentTime;
    osc.frequency.setValueAtTime(523.25, now); // C5
    osc.frequency.setValueAtTime(659.25, now + 0.08); // E5
    osc.frequency.setValueAtTime(783.99, now + 0.16); // G5
    osc.frequency.setValueAtTime(1046.50, now + 0.24); // C6
    
    gainNode.gain.setValueAtTime(0.2, now);
    gainNode.gain.exponentialRampToValueAtTime(0.01, now + 0.55);
    
    osc.start();
    osc.stop(now + 0.6);
  } else if (type === "victory") {
    // Fanfare celebratory chime
    const now = audioCtx.currentTime;
    osc.type = "triangle";
    osc.frequency.setValueAtTime(523.25, now); // C5
    osc.frequency.setValueAtTime(659.25, now + 0.15); // E5
    osc.frequency.setValueAtTime(783.99, now + 0.3); // G5
    osc.frequency.setValueAtTime(1046.50, now + 0.45); // C6
    osc.frequency.setValueAtTime(1318.51, now + 0.7); // E6
    
    gainNode.gain.setValueAtTime(0.3, now);
    gainNode.gain.setValueAtTime(0.3, now + 0.7);
    gainNode.gain.exponentialRampToValueAtTime(0.01, now + 1.2);
    
    osc.start();
    osc.stop(now + 1.3);
  } else if (type === "fail") {
    // Sad game-over tone
    osc.type = "sawtooth";
    const now = audioCtx.currentTime;
    osc.frequency.setValueAtTime(196.00, now); // G3
    osc.frequency.setValueAtTime(146.83, now + 0.2); // D3
    
    gainNode.gain.setValueAtTime(0.2, now);
    gainNode.gain.exponentialRampToValueAtTime(0.01, now + 0.6);
    
    osc.start();
    osc.stop(now + 0.75);
  }
}

// --- GAME LOGICS ---
async function startGame() {
  const audioOk = await initAudio();
  if (!audioOk) return;
  
  gameActive = true;
  currentScore = 0;
  currentStreak = 0;
  elScoreVal.textContent = "0";
  elStreakVal.textContent = "0🔥";
  
  if (currentMode === "song") {
    activeSong = SONGS[elSongSelect.value];
    songNoteIndex = 0;
    
    elBtnStartSong.classList.add("hide");
    elBtnStopSong.classList.remove("hide");
    elSongSelect.disabled = true;
    
    setupNextSongNote();
  } else {
    elBtnStartEar.classList.add("hide");
    elBtnStopEar.classList.remove("hide");
    elBtnPlayAgain.classList.remove("hide");
    
    setupNextEarNote();
  }
}

function stopGame() {
  gameActive = false;
  activeSong = null;
  targetNote = "";
  
  elTargetNoteVal.textContent = "---";
  elTargetNoteVal.classList.remove("correct-play");
  
  // Reset buttons
  elBtnStartSong.classList.remove("hide");
  elBtnStopSong.classList.add("hide");
  elBtnStartEar.classList.remove("hide");
  elBtnStopEar.classList.add("hide");
  elBtnPlayAgain.classList.add("hide");
  
  elSongSelect.disabled = false;
  
  clearTargetKeyHighlights();
  sendToArduino("STATE:MENU\n");
}

// SONG LEARNER ENGINE
function setupNextSongNote() {
  if (!gameActive || !activeSong) return;
  
  if (songNoteIndex >= activeSong.notes.length) {
    // Stage completed successfully!
    playSfx("victory");
    sendToArduino(`STATE:WIN\n`);
    sendToArduino(`SCORE:${currentScore}\n`);
    alert(`🎉 Congratulations! You completed "${activeSong.name}" with a score of ${currentScore}!`);
    stopGame();
    return;
  }
  
  targetNote = activeSong.notes[songNoteIndex];
  elTargetNoteVal.textContent = targetNote;
  elTargetNoteVal.className = "value pulse";
  
  // Highlight piano key
  highlightTargetKey(targetNote);
  
  // Send state and note names to Arduino display
  sendToArduino(`STATE:PLAYING\n`);
  sendToArduino(`NOTE:${targetNote}\n`);
  sendToArduino(`SCORE:${currentScore}\n`);
  
  // Play target note out loud to guide the student
  playSynthesizedNote(targetNote, 400);
}

// EAR TRAINING ENGINE
function setupNextEarNote() {
  if (!gameActive) return;
  
  // Select a random note from C4 to E5
  const noteList = Object.keys(NOTE_FREQS);
  const randomIdx = Math.floor(Math.random() * noteList.length);
  targetNote = noteList[randomIdx];
  
  // Hide actual note on screen (ear trainer!)
  elTargetNoteVal.textContent = "👂 ?";
  elTargetNoteVal.className = "value pulse";
  
  clearTargetKeyHighlights();
  
  // Send hidden indicator to Arduino
  sendToArduino(`STATE:PLAYING\n`);
  sendToArduino(`NOTE:??\n`);
  sendToArduino(`SCORE:${currentScore}\n`);
  
  // Play note out loud so they can hear it
  playSynthesizedNote(targetNote, 800);
}

// Handles matching note events
function handlePlayedNote(note) {
  if (!gameActive) return;

  // Make note matching octave-agnostic (strips the octave number: e.g. "E4" -> "E")
  const heardBase = note.replace(/[0-9]/g, '');
  const targetBase = targetNote.replace(/[0-9]/g, '');

  if (heardBase !== targetBase) {
    if (targetNote && targetNote !== "??" && targetNote !== "??") {
      handleWrongNote(note);
    }
    return;
  }
  
  // Prevent double matching (debounce triggers within 600ms)
  const now = Date.now();
  if (now - lastMatchTime < 600) return;
  lastMatchTime = now;
  
  // SUCCESS CHIME
  playSfx("success");
  currentScore++;
  currentStreak++;
  
  elScoreVal.textContent = currentScore;
  elStreakVal.textContent = currentStreak + "🔥";
  
  // Trigger screen flash animation on matching key
  triggerCorrectFlashOnKey(note);
  
  // Send HIT commands to Arduino Uno over Serial
  sendToArduino(`STATE:HIT\n`);
  sendToArduino(`SCORE:${currentScore}\n`);
  
  if (currentMode === "song") {
    songNoteIndex++;
    setTimeout(setupNextSongNote, 600); // Small pause to celebrate before next note
  } else {
    // Show note value on web just as feedback
    elTargetNoteVal.textContent = `HIT! ${targetNote}`;
    setTimeout(setupNextEarNote, 1200);
  }
}

// Handles wrong note events
function handleWrongNote(note) {
  const now = Date.now();
  if (now - lastWrongTime < 1500) return; // Debounce wrong notes for 1.5 seconds
  lastWrongTime = now;
  
  currentStreak = 0;
  elStreakVal.textContent = "0🔥";
  
  // Play sad fail chime in the browser
  playSfx("fail");
  
  // Send MISS commands to Arduino Uno over Serial (lights up Red LED)
  sendToArduino("STATE:MISS\n");
}

// Highlight the target key in neon blue on virtual keyboard
function highlightTargetKey(note) {
  clearTargetKeyHighlights();
  pianoKeys.forEach(key => {
    if (key.dataset.note === note) {
      key.classList.add("target-key");
    }
  });
}

function clearTargetKeyHighlights() {
  pianoKeys.forEach(key => {
    key.classList.remove("target-key", "correct-play");
  });
}

// Flash key green on correct play
function triggerCorrectFlashOnKey(note) {
  pianoKeys.forEach(key => {
    if (key.dataset.note === note) {
      key.classList.remove("target-key", "heard");
      key.classList.add("correct-play");
    }
  });
}

// --- BUTTON LISTENERS ---
elBtnStartSong.addEventListener("click", startGame);
elBtnStopSong.addEventListener("click", stopGame);
elBtnStartEar.addEventListener("click", startGame);
elBtnStopEar.addEventListener("click", stopGame);
elBtnPlayAgain.addEventListener("click", () => {
  if (gameActive && targetNote) {
    playSynthesizedNote(targetNote, 800);
  }
});

// --- CHROME WEB SERIAL BI-DIRECTIONAL CLIENT ---
async function connectSerial() {
  if (!("serial" in navigator)) {
    alert("Web Serial API is not supported in this browser! Please open this app in Google Chrome or Microsoft Edge.");
    return;
  }
  
  try {
    serialPort = await navigator.serial.requestPort();
    await serialPort.open({ baudRate: 115200 });
    
    isSerialConnected = true;
    elStatusDot.className = "status-indicator online";
    elStatusText.textContent = "Hardware Online";
    elBtnConnect.textContent = "Disconnect";
    elBtnConnect.className = "btn btn-danger";
    
    // Create text encoder writer for simple serial line writing
    const textEncoder = new TextEncoderStream();
    textEncoder.readable.pipeTo(serialPort.writable);
    serialWriter = textEncoder.writable.getWriter();
    
    // Launch incoming message reader loop (Async, non-blocking)
    readSerialLoop();
    
    // Send welcome command
    sendToArduino("STATE:MENU\n");
    
    // Monitor port disconnection
    navigator.serial.addEventListener("disconnect", () => {
      handleSerialDisconnect();
    });
    
  } catch (err) {
    console.error("Serial connection failed:", err);
    isSerialConnected = false;
  }
}


function handleSerialDisconnect() {
  isSerialConnected = false;
  serialPort = null;
  serialWriter = null;
  elStatusDot.className = "status-indicator offline";
  elStatusText.textContent = "Arduino Offline";
  elBtnConnect.textContent = "Connect Arduino";
  elBtnConnect.className = "btn btn-primary btn-glow";
}

async function disconnectSerial() {
  if (serialReader) {
    try {
      await serialReader.cancel();
    } catch (err) {}
    serialReader = null;
  }
  if (serialWriter) {
    await serialWriter.close();
  }
  if (serialPort) {
    await serialPort.close();
  }
  handleSerialDisconnect();
}

// Background Serial Reading Loop to process incoming "HEARD:<note>" lines
async function readSerialLoop() {
  const decoder = new TextDecoder();
  let buffer = "";
  
  while (serialPort && serialPort.readable && isSerialConnected) {
    try {
      const reader = serialPort.readable.getReader();
      serialReader = reader;
      
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          
          // Decode chunk and append to buffer
          buffer += decoder.decode(value, { stream: true });
          
          let lines = buffer.split("\n");
          buffer = lines.pop(); // Keep remaining incomplete line
          
          for (const line of lines) {
            const trimmed = line.trim();
            if (trimmed.startsWith("HEARD:")) {
              const heardNote = trimmed.substring(6).trim();
              console.log("ESP32 Hardware Heard Note:", heardNote);
              
              if (gameActive) {
                // Update UI indicators
                elPitchIndicator.textContent = heardNote;
                elPitchIndicator.className = "glow-on";
                elFreqIndicator.textContent = "Via Hardware Mic";
                
                // Trigger keyboard visualizers
                highlightHeardKey(heardNote);
                
                // Pass note directly into the game engine matching logic
                handlePlayedNote(heardNote);
              }
            }
          }
        }
      } catch (readErr) {
        console.warn("Serial read stream terminated:", readErr);
      } finally {
        reader.releaseLock();
      }
    } catch (portErr) {
      console.error("Failed to establish serial reader lock:", portErr);
      break;
    }
  }
}


async function sendToArduino(message) {
  if (isSerialConnected && serialWriter) {
    try {
      await serialWriter.write(message);
    } catch (err) {
      console.error("Serial write error:", err);
    }
  }
}

elBtnConnect.addEventListener("click", () => {
  if (isSerialConnected) {
    disconnectSerial();
  } else {
    connectSerial();
  }
});

// --- GLOWING REAL-TIME AUDIO VISUALIZER GRAPHICS ---
function drawVisualizer() {
  if (!isAudioRunning) return;
  
  animationFrameId = requestAnimationFrame(drawVisualizer);
  
  // Safety check: If using ESP32 hardware, or analyser is not initialized, clear canvas with a sleek idle state and exit
  if (inputSource === "hardware" || !analyser) {
    ctx.fillStyle = "rgba(7, 11, 19, 0.25)";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    
    // Draw a neat idle glowing horizontal pulse line in the center
    ctx.beginPath();
    ctx.strokeStyle = "rgba(168, 85, 247, 0.35)";
    ctx.lineWidth = 2;
    ctx.moveTo(0, canvas.height / 2);
    ctx.lineTo(canvas.width, canvas.height / 2);
    ctx.stroke();
    return;
  }
  
  const bufferLength = analyser.frequencyBinCount;
  const dataArray = new Uint8Array(bufferLength);
  analyser.getByteFrequencyData(dataArray);
  
  ctx.fillStyle = "rgba(7, 11, 19, 0.25)"; // Beautiful persistent tracer blur
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  
  // Render neat neon dual-gradient audio frequency spectrum waves
  const barWidth = (canvas.width / (bufferLength / 8));
  let x = 0;
  
  const gradient = ctx.createLinearGradient(0, canvas.height, 0, 0);
  gradient.addColorStop(0, "rgba(168, 85, 247, 0.2)"); // Deep purple base
  gradient.addColorStop(0.5, "rgba(236, 72, 153, 0.6)"); // Magenta heart
  gradient.addColorStop(1, "rgba(6, 182, 212, 1)"); // Bright glowing cyan tips
  
  ctx.fillStyle = gradient;
  
  for (let i = 0; i < bufferLength; i += 8) { // Skip samples to widen bars
    const percent = dataArray[i] / 255;
    const barHeight = percent * canvas.height * 0.9;
    
    // Draw rounded-corner futuristic bars
    ctx.beginPath();
    ctx.roundRect(x, canvas.height - barHeight, barWidth - 2, barHeight, [4, 4, 0, 0]);
    ctx.fill();
    
    x += barWidth;
  }
  
  // Render central glowing frequency line
  ctx.beginPath();
  ctx.strokeStyle = "rgba(6, 182, 212, 0.4)";
  ctx.lineWidth = 1;
  ctx.moveTo(0, canvas.height * 0.7);
  ctx.lineTo(canvas.width, canvas.height * 0.7);
  ctx.stroke();
}

// --- AUDIO DEVICE POPULATOR & DYNAMIC INPUT SELECTOR ---
async function populateMicDevices() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) {
    console.warn("enumerateDevices not supported.");
    return;
  }
  
  try {
    // Request permission once to list device labels
    const tempStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    
    // Once permission is granted, enumerate all devices
    const devices = await navigator.mediaDevices.enumerateDevices();
    const audioInputs = devices.filter(device => device.kind === 'audioinput');
    
    // Clear selector
    elMicSelect.innerHTML = "";
    
    // Add default device option
    const defOpt = document.createElement("option");
    defOpt.value = "default";
    defOpt.textContent = "Default Microphone";
    elMicSelect.appendChild(defOpt);
    
    audioInputs.forEach(device => {
      // Don't duplicate default
      if (device.deviceId !== "default" && device.deviceId !== "") {
        const opt = document.createElement("option");
        opt.value = device.deviceId;
        opt.textContent = device.label || `Microphone ${elMicSelect.length}`;
        elMicSelect.appendChild(opt);
      }
    });
    
    // Release temp stream tracks
    tempStream.getTracks().forEach(track => track.stop());
    
    // Bind selection change event listener
    elMicSelect.addEventListener("change", async () => {
      selectedMicDeviceId = elMicSelect.value;
      if (isAudioRunning) {
        // Hot-swap stream: stop current stream and start the new device immediately!
        stopAudioStream();
        await initAudio();
      }
    });
    
  } catch (err) {
    console.error("Error populating mic devices:", err);
  }
}

// Call on load to discover devices
window.addEventListener("DOMContentLoaded", () => {
  populateMicDevices();
});
