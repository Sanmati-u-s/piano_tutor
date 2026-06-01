/*
  SynthTutor - Interactive IoT Piano & Ear Trainer
  Arduino Uno Firmware
  
  Controls an SSD1306 I2C OLED display (128x64) to show notes, piano key 
  visualizers, retro pixel art animations, and score boards in real-time 
  driven by the Chrome Web App via Web Serial.
  
  Wiring:
    OLED VCC -> Arduino 5V
    OLED GND -> Arduino GND
    OLED SDA -> Arduino A4 (or dedicated SDA pin)
    OLED SCL -> Arduino A5 (or dedicated SCL pin)
    Pin 13   -> Onboard LED (flashes on note hits)
    
  Dependencies (Install via Arduino Library Manager):
    - Adafruit SSD1306
    - Adafruit GFX Library
*/

#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>

#define SCREEN_WIDTH 128
#define SCREEN_HEIGHT 64
#define OLED_RESET    -1 // Shared with Arduino Reset pin
#define SCREEN_ADDRESS 0x3C // Standard I2C address for SSD1306

Adafruit_SSD1306 display(SCREEN_WIDTH, SCREEN_HEIGHT, &Wire, OLED_RESET);

// System states
enum GameState {
  STATE_DISCONNECTED,
  STATE_MENU,
  STATE_PLAYING,
  STATE_HIT,
  STATE_MISS,
  STATE_WIN
};

GameState currentState = STATE_DISCONNECTED;
char currentNote[8] = "C4";
int currentScore = 0;
int lastScore = 0;
unsigned long stateTimer = 0;
const int ledPin = 13;
const int greenLedPin = 8;
const int redLedPin = 9;


// Animated variables
int animFrame = 0;
unsigned long lastAnimUpdate = 0;

bool oledConnected = false;

void setup() {
  Serial.begin(115200); // High-speed Serial for smooth interactive response
  pinMode(ledPin, OUTPUT);
  pinMode(greenLedPin, OUTPUT);
  pinMode(redLedPin, OUTPUT);
  digitalWrite(ledPin, LOW);
  digitalWrite(greenLedPin, LOW);
  digitalWrite(redLedPin, LOW);

  // Initialize SSD1306 display
  if (display.begin(SSD1306_SWITCHCAPVCC, SCREEN_ADDRESS)) {
    oledConnected = true;
    display.clearDisplay();
    display.setTextColor(SSD1306_WHITE);
    // Render initial boot screen
    renderBootScreen();
    delay(1500);
  }
  
  currentState = STATE_DISCONNECTED;
}

void loop() {
  // Check for incoming serial commands
  checkSerial();

  // If in a MISS state, blink the onboard LED rapidly (every 100ms)
  if (currentState == STATE_MISS) {
    int blinkState = (millis() / 100) % 2;
    digitalWrite(ledPin, blinkState);
  }

  // Run animations and screen refreshes
  updateAnimations();
  
  // Draw the current state screen
  drawScreen();
}

// ---------------------------------------------------------
// Serial Command Parser
// ---------------------------------------------------------
void checkSerial() {
  if (Serial.available() > 0) {
    String input = Serial.readStringUntil('\n');
    input.trim();
    
    if (input.startsWith("STATE:")) {
      String stateVal = input.substring(6);
      if (stateVal == "DISCONNECTED") currentState = STATE_DISCONNECTED;
      else if (stateVal == "MENU") currentState = STATE_MENU;
      else if (stateVal == "PLAYING") currentState = STATE_PLAYING;
      else if (stateVal == "HIT") {
        currentState = STATE_HIT;
        stateTimer = millis();
        digitalWrite(ledPin, HIGH); // Flash onboard LED
        digitalWrite(greenLedPin, HIGH);
        digitalWrite(redLedPin, LOW);
      }
      else if (stateVal == "MISS") {
        currentState = STATE_MISS;
        stateTimer = millis();
        digitalWrite(redLedPin, HIGH);
        digitalWrite(greenLedPin, LOW);
      }
      else if (stateVal == "WIN") {
        currentState = STATE_WIN;
        stateTimer = millis();
        digitalWrite(greenLedPin, HIGH);
        digitalWrite(redLedPin, HIGH);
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

  // Handle temporary visual feedback states (like HIT/MISS) timing out
  if ((currentState == STATE_HIT || currentState == STATE_MISS) && (millis() - stateTimer > 800)) {
    currentState = STATE_PLAYING;
    digitalWrite(ledPin, LOW); // Turn off LED
    digitalWrite(greenLedPin, LOW);
    digitalWrite(redLedPin, LOW);
  }
}

// ---------------------------------------------------------
// Graphical Display Renders
// ---------------------------------------------------------
void drawScreen() {
  if (!oledConnected) return; // Skip drawing to screen if not connected/failed
  
  display.clearDisplay();
  
  switch (currentState) {
    case STATE_DISCONNECTED:
      drawDisconnectedScreen();
      break;
    case STATE_MENU:
      drawMenuScreen();
      break;
    case STATE_PLAYING:
      drawPlayingScreen();
      break;
    case STATE_HIT:
      drawHitScreen();
      break;
    case STATE_MISS:
      drawMissScreen();
      break;
    case STATE_WIN:
      drawWinScreen();
      break;
  }
  
  display.display();
}

void updateAnimations() {
  if (millis() - lastAnimUpdate > 150) {
    animFrame = (animFrame + 1) % 4;
    lastAnimUpdate = millis();
  }
}

void renderBootScreen() {
  display.clearDisplay();
  display.setTextSize(2);
  display.setCursor(10, 10);
  display.print("SynthTutor");
  display.setTextSize(1);
  display.setCursor(10, 35);
  display.print("IoT Music HUD v1.0");
  
  // Custom synth sine wave drawing
  for (int x = 0; x < SCREEN_WIDTH; x++) {
    int y = 50 + sin((x + animFrame * 10) * 0.1) * 6;
    display.drawPixel(x, y, SSD1306_WHITE);
  }
  display.display();
}

void drawDisconnectedScreen() {
  display.setTextSize(1);
  display.setCursor(0, 0);
  display.print("[ SYSTEM OFFLINE ]");
  
  // Draw an offline plug icon
  display.drawRect(54, 18, 20, 12, SSD1306_WHITE);
  display.drawLine(60, 30, 60, 42, SSD1306_WHITE);
  display.drawLine(68, 30, 68, 42, SSD1306_WHITE);
  
  display.setTextSize(1);
  display.setCursor(10, 48);
  display.print("Connect Web Serial");
  display.setCursor(12, 56);
  display.print("in Chrome browser!");
}

void drawMenuScreen() {
  display.setTextSize(1);
  display.setCursor(16, 4);
  display.print("=== SynthTutor ===");
  
  display.setTextSize(1);
  display.setCursor(20, 24);
  display.print("System Connected!");
  display.setCursor(14, 40);
  display.print("Choose mode/song");
  display.setCursor(18, 48);
  display.print("on the website...");

  // Draw dancing notes at the corners
  drawDancingNote(4, 38, animFrame);
  drawDancingNote(112, 38, (animFrame + 2) % 4);
}

void drawPlayingScreen() {
  // 1. Header showing Score and Streak
  display.setTextSize(1);
  display.setCursor(2, 2);
  display.print("Score:");
  display.print(currentScore);
  
  // Renders a mini battery-style or level score progress bar
  display.drawRect(64, 3, 60, 6, SSD1306_WHITE);
  int fillWidth = map(constrain(currentScore % 10, 0, 10), 0, 10, 0, 58);
  display.fillRect(65, 4, fillWidth, 4, SSD1306_WHITE);
  
  display.drawLine(0, 12, SCREEN_WIDTH, 12, SSD1306_WHITE);

  // 2. Target Note Display (Upper Left)
  display.setTextSize(1);
  display.setCursor(4, 18);
  display.print("PLAY NOTE:");
  
  display.setTextSize(2);
  display.setCursor(4, 28);
  display.print(currentNote);
  
  // 3. Expanded Mini Keyboard Visualizer (Full 32 keys, F3 to C6)
  // Drawn at the bottom, centered
  int kbX = 7;
  int kbY = 40;
  int keyW = 6;
  int keyH = 22;
  
  // Draw 19 White Keys
  for (int i = 0; i < 19; i++) {
    int xPos = kbX + i * keyW;
    display.drawRect(xPos, kbY, keyW, keyH, SSD1306_WHITE);
  }
  
  // Draw 13 Black Keys centered between white keys
  // Black key width = 4, height = 12
  int blackKeys[] = {0, 1, 2, 4, 5, 7, 8, 9, 11, 12, 14, 15, 16};
  for (int i = 0; i < 13; i++) {
    int bx = kbX + blackKeys[i] * keyW + 4;
    display.fillRect(bx, kbY, 4, 12, SSD1306_WHITE);
  }

  // 4. Highlight the target key on the display
  highlightPianoKey(currentNote, kbX, kbY, keyW, keyH);
}

void drawHitScreen() {
  display.setTextSize(2);
  display.setCursor(20, 12);
  display.print("CORRECT!");
  
  display.setTextSize(1);
  display.setCursor(30, 36);
  display.print("Awesome Play!");
  
  // Draw standard progress score increments
  display.setCursor(45, 48);
  display.print("Score: ");
  display.print(currentScore);

  // Success Sparkles/Stars
  int starOffset = (animFrame % 2 == 0) ? 2 : 0;
  display.drawPixel(10, 20 + starOffset, SSD1306_WHITE);
  display.drawPixel(14, 18 - starOffset, SSD1306_WHITE);
  display.drawPixel(112, 22 - starOffset, SSD1306_WHITE);
  display.drawPixel(116, 20 + starOffset, SSD1306_WHITE);
}

void drawMissScreen() {
  display.setTextSize(2);
  display.setCursor(14, 12);
  display.print("TRY AGAIN!");
  
  // Shake effect using animFrame
  int shake = (animFrame % 2 == 0) ? 2 : -2;
  display.setTextSize(1);
  display.setCursor(32 + shake, 36);
  display.print("Listening...");
  
  // Display target note as a reminder
  display.setCursor(42, 50);
  display.print("Play: ");
  display.print(currentNote);
}

void drawWinScreen() {
  display.setTextSize(2);
  display.setCursor(16, 10);
  display.print("STAGE WIN!");
  
  display.setTextSize(1);
  display.setCursor(28, 32);
  display.print("Perfect Practice!");
  display.setCursor(36, 48);
  display.print("Final: ");
  display.print(currentScore);
  
  // Double dancing notes celebrating victory
  drawDancingNote(4, 20, animFrame);
  drawDancingNote(112, 20, (animFrame + 2) % 4);
}

// ---------------------------------------------------------
// Helper Utilities for Graphics
// ---------------------------------------------------------

// Helper to draw a retro 8x8 pixel dancing music note
void drawDancingNote(int x, int y, int frame) {
  int bounce = (frame % 2 == 0) ? -2 : 0;
  y += bounce;
  
  // Render note flag and stem
  display.fillRect(x + 5, y + 0, 3, 2, SSD1306_WHITE); // Flag
  display.fillRect(x + 5, y + 2, 1, 5, SSD1306_WHITE); // Stem
  display.fillCircle(x + 3, y + 6, 2, SSD1306_WHITE); // Oval base
}

// Function to map a note name to its keyboard coordinates and highlight it
void highlightPianoKey(const char* note, int kbX, int kbY, int keyW, int keyH) {
  char baseNote = note[0];
  if (baseNote == '?') return; // Silent / secret target in ear trainer
  
  bool isSharp = (note[1] == '#');
  int octave = 4;
  if (isSharp) {
    octave = note[2] - '0';
  } else {
    octave = note[1] - '0';
  }
  
  int noteIndex = -1; // White key index from 0 (F3) to 18 (C6)
  
  if (octave == 3) {
    if (baseNote == 'F') noteIndex = 0;
    else if (baseNote == 'G') noteIndex = 1;
    else if (baseNote == 'A') noteIndex = 2;
    else if (baseNote == 'B') noteIndex = 3;
  }
  else if (octave == 4) {
    if (baseNote == 'C') noteIndex = 4;
    else if (baseNote == 'D') noteIndex = 5;
    else if (baseNote == 'E') noteIndex = 6;
    else if (baseNote == 'F') noteIndex = 7;
    else if (baseNote == 'G') noteIndex = 8;
    else if (baseNote == 'A') noteIndex = 9;
    else if (baseNote == 'B') noteIndex = 10;
  }
  else if (octave == 5) {
    if (baseNote == 'C') noteIndex = 11;
    else if (baseNote == 'D') noteIndex = 12;
    else if (baseNote == 'E') noteIndex = 13;
    else if (baseNote == 'F') noteIndex = 14;
    else if (baseNote == 'G') noteIndex = 15;
    else if (baseNote == 'A') noteIndex = 16;
    else if (baseNote == 'B') noteIndex = 17;
  }
  else if (octave == 6) {
    if (baseNote == 'C') noteIndex = 18;
  }
  
  if (noteIndex == -1) return;

  if (isSharp) {
    // Overlapping black key at this white index
    int bx = kbX + noteIndex * keyW + 4;
    
    // Invert the black key to black with white border
    display.fillRect(bx, kbY, 4, 12, SSD1306_BLACK);
    display.drawRect(bx, kbY, 4, 12, SSD1306_WHITE);
    
    // Draw indicator triangle pointing down to it
    display.fillTriangle(bx - 1, kbY - 5, bx + 5, kbY - 5, bx + 2, kbY - 2, SSD1306_WHITE);
  } else {
    // Highlight white key (fill with white)
    int wx = kbX + noteIndex * keyW;
    display.fillRect(wx + 1, kbY + 1, keyW - 2, keyH - 2, SSD1306_WHITE);
    
    // Small dot inside the highlighted white key
    display.fillCircle(wx + (keyW / 2), kbY + keyH - 4, 1, SSD1306_BLACK);
    
    // Triangle marker pointing down to this key
    display.fillTriangle(wx, kbY - 5, wx + keyW - 1, kbY - 5, wx + (keyW / 2), kbY - 2, SSD1306_WHITE);
  }
}
