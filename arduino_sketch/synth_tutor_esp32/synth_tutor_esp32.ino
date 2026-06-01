#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SH110X.h>
#include <driver/i2s.h>
#include <math.h>

#define SCREEN_WIDTH 128
#define SCREEN_HEIGHT 64

Adafruit_SH1106G display(SCREEN_WIDTH, SCREEN_HEIGHT, &Wire, -1);

// ESP32 Pins
const int ledPin     = 2;   // Onboard LED on ESP32
const int greenLedPin = 25; // Green LED
const int redLedPin   = 26; // Red LED

unsigned long stateTimer = 0;
unsigned long lastOledUpdate = 0;

char currentNote[8] = "--";
int  currentScore   = 0;

// --- I2S CONFIGURATION (INMP441) ---
#define I2S_WS 15
#define I2S_SD 32
#define I2S_SCK 14
#define I2S_PORT I2S_NUM_0
#define SAMPLE_RATE 16000
#define BUFFER_SIZE 512       // 32ms window at 16kHz (excellent resolution for F3-C6 autocorrelation)

int32_t i2sRawBuffer[BUFFER_SIZE];
float audioBuffer[BUFFER_SIZE];


enum GameState {
  STATE_DISCONNECTED,
  STATE_MENU,
  STATE_PLAYING,
  STATE_HIT,
  STATE_MISS,
  STATE_WIN
};

GameState currentState = STATE_DISCONNECTED;
bool oledConnected = false;

// --- PITCH TRACKING VARIABLES & FUNCTIONS ---
struct NoteFreq {
  const char* name;
  float freq;
};

// Target Casio SA-5 full 32-key note map frequencies
const NoteFreq noteFreqs[] = {
  {"F3", 174.61}, {"F#3", 185.00}, {"G3", 196.00}, {"G#3", 207.65}, {"A3", 220.00}, {"A#3", 233.08}, {"B3", 246.94},
  {"C4", 261.63}, {"C#4", 277.18}, {"D4", 293.66}, {"D#4", 311.13}, {"E4", 329.63}, {"F4", 349.23}, {"F#4", 369.99}, {"G4", 392.00}, {"G#4", 415.30}, {"A4", 440.00}, {"A#4", 466.16}, {"B4", 493.88},
  {"C5", 523.25}, {"C#5", 554.37}, {"D5", 587.33}, {"D#5", 622.25}, {"E5", 659.25}, {"F5", 698.46}, {"F#5", 739.99}, {"G5", 783.99}, {"G#5", 830.61}, {"A5", 880.00}, {"A#5", 932.33}, {"B5", 987.77},
  {"C6", 1046.50}
};
const int NUM_NOTES = sizeof(noteFreqs) / sizeof(noteFreqs[0]);

String lastDetectedNote = "";
int stableNoteCounter = 0;
String currentHeardNote = "";

// Initialize I2S peripheral
void setupI2S() {
  i2s_config_t i2s_config = {
    .mode = (i2s_mode_t)(I2S_MODE_MASTER | I2S_MODE_RX),
    .sample_rate = SAMPLE_RATE,
    .bits_per_sample = I2S_BITS_PER_SAMPLE_32BIT, // Standard INMP441 alignment protocol
    .channel_format = I2S_CHANNEL_FMT_ONLY_LEFT,
    .communication_format = (i2s_comm_format_t)(I2S_COMM_FORMAT_STAND_I2S),
    .intr_alloc_flags = ESP_INTR_FLAG_LEVEL1,
    .dma_buf_count = 4,
    .dma_buf_len = BUFFER_SIZE,
    .use_apll = false,
    .tx_desc_auto_clear = false,
    .fixed_mclk = 0
  };

  i2s_pin_config_t pin_config = {
    .bck_io_num = I2S_SCK,
    .ws_io_num = I2S_WS,
    .data_out_num = I2S_PIN_NO_CHANGE,
    .data_in_num = I2S_SD
  };

  i2s_driver_install(I2S_PORT, &i2s_config, 0, NULL);
  i2s_set_pin(I2S_PORT, &pin_config);
}

// Read raw buffer from DMA and convert to float
void readI2S() {
  size_t bytesRead = 0;
  i2s_read(I2S_PORT, &i2sRawBuffer, sizeof(i2sRawBuffer), &bytesRead, portMAX_DELAY);
  int samplesRead = bytesRead / 4;
  
  for (int i = 0; i < samplesRead; i++) {
    audioBuffer[i] = (float)i2sRawBuffer[i] / 2147483648.0f;
  }
}

// time-domain autocorrelation pitch finder
float autoCorrelate(float* buffer, int size, float sampleRate) {
  float totalSum = 0;
  for (int i = 0; i < size; i++) {
    totalSum += buffer[i] * buffer[i];
  }
  float rms = sqrt(totalSum / size);
  
  // Cutoff volume gate
  if (rms < 0.008f) return -1.0f;

  int minPeriod = 14; 
  int maxPeriod = 100;
  
  float maxCorrelation = -99999.0f;
  int bestPeriod = -1;
  float r[105];
  
  for (int lag = minPeriod; lag <= maxPeriod; lag++) {
    float sum = 0;
    for (int i = 0; i < size - lag; i++) {
      sum += buffer[i] * buffer[i + lag];
    }
    r[lag] = sum;
    
    if (sum > maxCorrelation) {
      maxCorrelation = sum;
      bestPeriod = lag;
    }
  }
  
  if (bestPeriod == -1) return -1.0f;
  
  float alpha = r[bestPeriod - 1];
  float beta = r[bestPeriod];
  float gamma = r[bestPeriod + 1];
  
  float peakOffset = 0.0f;
  float denominator = (alpha - 2.0f * beta + gamma);
  if (abs(denominator) > 0.0001f) {
    peakOffset = (alpha - gamma) / (2.0f * denominator);
  }
  
  float correctedPeriod = (float)bestPeriod + peakOffset;
  return sampleRate / correctedPeriod;
}

const char* getNearestNote(float frequency) {
  float minDiff = 99999.0f;
  int nearestIdx = -1;
  
  for (int i = 0; i < NUM_NOTES; i++) {
    float diff = abs(frequency - noteFreqs[i].freq);
    if (diff < minDiff) {
      minDiff = diff;
      nearestIdx = i;
    }
  }
  
  if (nearestIdx != -1) {
    return noteFreqs[nearestIdx].name;
  }
  return "";
}

unsigned long lastDebugPrint = 0;

void processPitchDetection() {
  readI2S();
  
  // Calculate raw RMS volume inside the buffer for diagnostic monitoring
  float totalSum = 0;
  for (int i = 0; i < BUFFER_SIZE; i++) {
    totalSum += audioBuffer[i] * audioBuffer[i];
  }
  float rms = sqrt(totalSum / BUFFER_SIZE);
  
  // Output diagnostic info to Serial Monitor every 500ms
  if (millis() - lastDebugPrint > 500) {
    lastDebugPrint = millis();
    Serial.print("[DIAGNOSTIC] Mic RMS: ");
    Serial.print(rms, 6);
    
    // Check if I2S data is all zeros (indicates hardware/wiring disconnection)
    bool allZeros = true;
    for (int i = 0; i < 20; i++) {
      if (audioBuffer[i] != 0.0f) {
        allZeros = false;
        break;
      }
    }
    
    if (allZeros) {
      Serial.println(" -> ❌ WARNING: Mic data is all ZEROS! Check SCK, WS, SD, and L/R pins.");
    } else {
      Serial.println(" ->  ACTIVE (Mic is successfully streaming data!)");
    }
  }

  float pitch = autoCorrelate(audioBuffer, BUFFER_SIZE, SAMPLE_RATE);
  
  if (pitch > 150.0f && pitch < 1150.0f) {
    const char* noteName = getNearestNote(pitch);
    if (noteName && strlen(noteName) > 0) {
      String note = String(noteName);
      
      if (note == lastDetectedNote) {
        stableNoteCounter++;
        if (stableNoteCounter >= 2) { 
          if (note != currentHeardNote) {
            currentHeardNote = note;
            Serial.print("HEARD:");
            Serial.println(currentHeardNote);
          }
        }
      } else {
        lastDetectedNote = note;
        stableNoteCounter = 0;
      }
    }
  } else {
    stableNoteCounter = 0;
    if (currentHeardNote != "") {
      currentHeardNote = "";
    }
  }
}

// -------------------------------------------------------
void setup() {
  Serial.begin(115200);

  pinMode(ledPin,      OUTPUT);
  pinMode(greenLedPin, OUTPUT);
  pinMode(redLedPin,   OUTPUT);

  digitalWrite(ledPin,      LOW);
  digitalWrite(greenLedPin, LOW);
  digitalWrite(redLedPin,   LOW);

  // Power-on LED test — blink 3 times
  for (int i = 0; i < 3; i++) {
    digitalWrite(ledPin,      HIGH);
    digitalWrite(greenLedPin, HIGH);
    digitalWrite(redLedPin,   HIGH);
    delay(200);
    digitalWrite(ledPin,      LOW);
    digitalWrite(greenLedPin, LOW);
    digitalWrite(redLedPin,   LOW);
    delay(200);
  }

  // I2C for OLED (ESP32 default SDA=21, SCL=22)
  Wire.begin(21, 22);

  // OLED init
  if (display.begin(0x3C, true)) {
    oledConnected = true;
    display.clearDisplay();
    display.setTextColor(SH110X_WHITE);
    renderBootScreen();
    delay(1500);
  } else {
    Serial.println("OLED not found!");
  }

  // Initialize the I2S microphone
  setupI2S();

  Serial.println("[BOOT] SynthTutor ESP32 Ready!");
}

// -------------------------------------------------------
void loop() {

  // 1. Read Serial commands from website
  checkSerial();

  // 2. Onboard LED logic
  if (currentState == STATE_HIT) {
    digitalWrite(ledPin, HIGH);
  } else if (currentState == STATE_MISS) {
    digitalWrite(ledPin, (millis() / 80) % 2);
  } else if (currentState != STATE_WIN) {
    digitalWrite(ledPin, LOW);
  }

  // 3. Active pitch parsing only triggered inside active practice modules
  if (currentState == STATE_PLAYING) {
    processPitchDetection();
  }

  // 4. Auto reset HIT/MISS after 800ms
  if ((currentState == STATE_HIT || currentState == STATE_MISS) &&
      (millis() - stateTimer > 800)) {
    currentState = STATE_PLAYING;
    digitalWrite(ledPin,      LOW);
    digitalWrite(greenLedPin, LOW);
    digitalWrite(redLedPin,   LOW);
  }

  // 5. Auto transition WIN -> MENU after 2 seconds (returns OLED to choose-a-song screen)
  if (currentState == STATE_WIN && (millis() - stateTimer > 2000)) {
    currentState = STATE_MENU;
    digitalWrite(ledPin,      LOW);
    digitalWrite(greenLedPin, LOW);
    digitalWrite(redLedPin,   LOW);
  }

  // 6. Update OLED every 100ms (prevents I2C freeze)
  if (oledConnected && millis() - lastOledUpdate > 100) {
    lastOledUpdate = millis();
    drawScreen();
  }
}

// -------------------------------------------------------
void checkSerial() {
  if (Serial.available() > 0) {
    String input = Serial.readStringUntil('\n');
    input.trim();

    if (input.startsWith("STATE:")) {
      String val = input.substring(6);

      if (val == "DISCONNECTED") {
        currentState = STATE_DISCONNECTED;
      }
      else if (val == "MENU") {
        currentState = STATE_MENU;
      }
      else if (val == "PLAYING") {
        currentState = STATE_PLAYING;
      }
      else if (val == "HIT") {
        currentState = STATE_HIT;
        stateTimer   = millis();
        digitalWrite(greenLedPin, HIGH);
        digitalWrite(redLedPin,   LOW);
      }
      else if (val == "MISS") {
        currentState = STATE_MISS;
        stateTimer   = millis();
        digitalWrite(greenLedPin, LOW);
        digitalWrite(redLedPin,   HIGH);
      }
      else if (val == "WIN") {
        currentState = STATE_WIN;
        stateTimer   = millis();
        digitalWrite(greenLedPin, HIGH);
        digitalWrite(redLedPin,   HIGH);
      }
    }
    else if (input.startsWith("NOTE:")) {
      String noteVal = input.substring(5);
      noteVal.toCharArray(currentNote, sizeof(currentNote));
    }
    else if (input.startsWith("SCORE:")) {
      currentScore = input.substring(6).toInt();
    }
  }
}

// -------------------------------------------------------
// OLED SCREENS
// -------------------------------------------------------
void drawScreen() {
  display.clearDisplay();

  switch (currentState) {
    case STATE_DISCONNECTED: drawDisconnected(); break;
    case STATE_MENU:         drawMenu();         break;
    case STATE_PLAYING:      drawPlaying();      break;
    case STATE_HIT:          drawHit();          break;
    case STATE_MISS:         drawMiss();         break;
    case STATE_WIN:          drawWin();          break;
  }

  display.display();
}

// ---- Boot Screen ----
void renderBootScreen() {
  display.clearDisplay();
  display.setTextSize(2);
  display.setCursor(10, 8);
  display.println("SynthTutor");
  display.setTextSize(1);
  display.setCursor(18, 32);
  display.println("IoT Music Tutor");
  display.setCursor(22, 46);
  display.println("ESP32  v2.0");
  // Draw sine wave
  for (int x = 0; x < SCREEN_WIDTH; x++) {
    int y = 58 + (int)(sin(x * 0.2) * 4);
    display.drawPixel(x, y, SH110X_WHITE);
  }
  display.display();
}

// ---- Disconnected ----
void drawDisconnected() {
  display.setTextSize(1);
  display.setCursor(10, 0);
  display.println("[ SYSTEM OFFLINE ]");
  display.drawRect(54, 16, 20, 12, SH110X_WHITE);
  display.drawLine(60, 28, 60, 40, SH110X_WHITE);
  display.drawLine(68, 28, 68, 40, SH110X_WHITE);
  display.setCursor(8, 48);
  display.println("Connect Web Serial");
  display.setCursor(12, 57);
  display.println("in Chrome browser!");
}

// ---- Menu ----
void drawMenu() {
  display.setTextSize(1);
  display.setCursor(16, 2);
  display.println("=== SynthTutor ===");
  display.setCursor(20, 20);
  display.println("ESP32 Connected!");
  display.setCursor(14, 36);
  display.println("Choose mode/song");
  display.setCursor(18, 48);
  display.println("on the website...");
}

// ---- Playing ----
void drawPlaying() {
  // Header: Score + progress bar
  display.setTextSize(1);
  display.setCursor(2, 2);
  display.print("Score:");
  display.print(currentScore);
  display.drawRect(64, 2, 60, 6, SH110X_WHITE);
  int fill = map(constrain(currentScore % 10, 0, 10), 0, 10, 0, 58);
  display.fillRect(65, 3, fill, 4, SH110X_WHITE);
  display.drawLine(0, 12, SCREEN_WIDTH, 12, SH110X_WHITE);

  // Note to play
  display.setTextSize(1);
  display.setCursor(4, 16);
  display.print("PLAY NOTE:");

  display.setTextSize(3);
  display.setCursor(8, 26);
  display.print(currentNote);

  // Mini piano keyboard at bottom
  drawMiniKeyboard();
}

// ---- Hit ----
void drawHit() {
  display.setTextSize(2);
  display.setCursor(16, 10);
  display.println("CORRECT!");
  display.setTextSize(1);
  display.setCursor(28, 36);
  display.println("Awesome Play!");
  display.setCursor(38, 50);
  display.print("Score: ");
  display.print(currentScore);
}

// ---- Miss ----
void drawMiss() {
  display.setTextSize(2);
  display.setCursor(10, 10);
  display.println("TRY AGAIN!");
  display.setTextSize(1);
  display.setCursor(30, 36);
  display.println("Listening...");
  display.setCursor(30, 50);
  display.print("Play: ");
  display.print(currentNote);
}

// ---- Win ----
void drawWin() {
  display.setTextSize(1);
  display.setCursor(10, 8);
  display.println("CONGRATULATIONS!");
  display.setTextSize(2);
  display.setCursor(22, 28);
  display.println("YOU WIN!");
  display.setTextSize(1);
  display.setCursor(36, 52);
  display.print("Score: ");
  display.print(currentScore);
}

// -------------------------------------------------------
// MINI PIANO KEYBOARD + KEY HIGHLIGHT
// -------------------------------------------------------
void drawMiniKeyboard() {
  int kbX  = 4;
  int kbY  = 46;
  int keyW = 6;
  int keyH = 16;

  // Draw 19 white keys
  for (int i = 0; i < 19; i++) {
    display.drawRect(kbX + i * keyW, kbY, keyW, keyH, SH110X_WHITE);
  }

  // Draw 13 black keys
  int blackKeys[] = {0,1,2,4,5,7,8,9,11,12,14,15,16};
  for (int i = 0; i < 13; i++) {
    int bx = kbX + blackKeys[i] * keyW + 4;
    display.fillRect(bx, kbY, 4, 9, SH110X_WHITE);
  }

  // Highlight current note
  highlightKey(currentNote, kbX, kbY, keyW, keyH);
}

void highlightKey(const char* note, int kbX, int kbY, int keyW, int keyH) {
  if (note[0] == '-' || note[0] == '?') return;

  char baseNote = note[0];
  bool isSharp  = (note[1] == '#');
  int  octave   = isSharp ? (note[2] - '0') : (note[1] - '0');
  int  idx      = -1;

  if      (octave == 3) {
    if      (baseNote == 'F') idx = 0;
    else if (baseNote == 'G') idx = 1;
    else if (baseNote == 'A') idx = 2;
    else if (baseNote == 'B') idx = 3;
  }
  else if (octave == 4) {
    if      (baseNote == 'C') idx = 4;
    else if (baseNote == 'D') idx = 5;
    else if (baseNote == 'E') idx = 6;
    else if (baseNote == 'F') idx = 7;
    else if (baseNote == 'G') idx = 8;
    else if (baseNote == 'A') idx = 9;
    else if (baseNote == 'B') idx = 10;
  }
  else if (octave == 5) {
    if      (baseNote == 'C') idx = 11;
    else if (baseNote == 'D') idx = 12;
    else if (baseNote == 'E') idx = 13;
    else if (baseNote == 'F') idx = 14;
    else if (baseNote == 'G') idx = 15;
    else if (baseNote == 'A') idx = 16;
    else if (baseNote == 'B') idx = 17;
  }
  else if (octave == 6) {
    if (baseNote == 'C') idx = 18;
  }

  if (idx == -1) return;

  if (isSharp) {
    int bx = kbX + idx * keyW + 4;
    display.fillRect(bx, kbY, 4, 9, SH110X_BLACK);
    display.drawRect(bx, kbY, 4, 9, SH110X_WHITE);
    display.fillTriangle(bx, kbY - 4, bx + 4, kbY - 4, bx + 2, kbY - 1, SH110X_WHITE);
  } else {
    int wx = kbX + idx * keyW;
    display.fillRect(wx + 1, kbY + 1, keyW - 2, keyH - 2, SH110X_WHITE);
    display.fillCircle(wx + keyW / 2, kbY + keyH - 3, 1, SH110X_BLACK);
    display.fillTriangle(wx, kbY - 4, wx + keyW, kbY - 4, wx + keyW / 2, kbY - 1, SH110X_WHITE);
  }
}