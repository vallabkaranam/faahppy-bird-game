# FAAH Runner

Small browser game for a voice-controlled Flappy Bird-style runner.

## What it does

- Auto-runs a character through obstacle pillars
- Uses live microphone volume to trigger Flappy Bird-style flap impulses
- Louder voice bursts create stronger upward movement
- Includes tap and keyboard fallback controls so the core game remains playable without mic access
- Works as a static site with no build step

## Run locally

From this folder:

```bash
python3 -m http.server 4173
```

Then open:

- `http://localhost:4173`

## Controls

- Click `Enable Microphone`
- Allow microphone access
- Say `FAAH` in short bursts to flap
- Use louder FAAH bursts for stronger lift
- Tap the canvas or press Space / ArrowUp as always-on backup flap controls

## Test mode

Open `http://localhost:4173/index.html?voiceTest=1` to run the hidden synthetic voice test mode. It feeds soft FAAH-like volume bursts through the same voice-flap path used by the microphone.

## Notes

- The game uses microphone volume, not browser speech recognition, so saying `FAAH` works as a loud voice burst rather than as a parsed command.
- The character is intentionally original and "mass-hero-inspired" rather than based on a real celebrity likeness.
