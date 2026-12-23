# DFT camera scorer protocol (version 1)

This is what a camera scorer (a program next to the board, such as cameras on a Raspberry Pi or PC) has to do so that
DFT records its darts. DFT does the scoring itself. The scorer only reports **where each dart sits**.

## Connection

- The scorer runs a **WebSocket server**. DFT connects as a client (Camera page → "Scorer on your network").
- Messages are single JSON objects in text frames, one message per frame.
- **Address:** DFT on GitHub Pages is served over https. A browser there can only open `wss://` (WebSocket with TLS)
  to another machine, so the scorer needs a certificate, for example a Let's Encrypt certificate for a name that
  points to the Pi on your local network. `ws://` works when DFT itself is opened over plain http (from the Pi, or
  `npm run dev` on a computer).

- **Reconnecting:** when the connection drops, DFT connects again by itself (after 1, 2, 4, 8, then every 15 seconds, and
  at once when the app comes back to the front). After a reconnect the scorer may send the darts of the current visit
  again if they have an `id`; that fills in the ones DFT missed. Without that, DFT asks the player to check the visit.
- DFT has no heartbeat. A scorer that loses power without closing the connection may look connected until the browser notices.

## Coordinates

Board millimetres, as on a regulation board:

- `(0, 0)` is the centre of the bull;
- `x` points right and `y` points up, as you face the board, with 20 at the top;
- for example, the treble 20 centre is about `(0, 103)`, the double 20 about `(0, 166)` and the double 6 about `(166, 0)`.

| Ring | Radius (mm) |
|---|---|
| Bull | 0 – 6.35 |
| Outer bull (25) | 6.35 – 15.9 |
| Treble | 99 – 107 |
| Double | 162 – 170 |
| Off the board | > 170 |

Report the position of the **tip**, where the dart enters the board. DFT works out the segment from it.

## Scorer → DFT

| Message | When |
|---|---|
| `{"type":"hello","name":"Pi scorer","protocol":1}` | Right after a client connects. |
| `{"type":"dart","x":-4.2,"y":101.7,"confidence":0.93,"id":"1766480400-v12-d2"}` | A new dart is in the board. `confidence` (0–1) and `id` are optional. Below 0.6, DFT asks the player to check the dart. A repeated `id` is ignored, so the scorer may resend a dart safely. Never use an `id` again for another dart, not even after a restart: DFT would ignore that dart. Starting ids with the start time is enough. |
| `{"type":"takeout"}` | The darts were pulled out: the visit is over. If fewer than 3 darts were reported, DFT asks whether the others missed. |
| `{"type":"error","message":"Camera 2 lost"}` | Something is wrong; DFT shows the message. |

Send only new darts. Darts already in the board must not be reported again.
A dart that bounces out, or lands off the board where the cameras can't see it, is simply not sent. DFT asks about it at the takeout.

## DFT → scorer (optional)

| Message | Meaning |
|---|---|
| `{"type":"aim","target":"T20"}` | Where the player aims next. The scorer can ignore it, or use it, for example to expect a dart near there. |

## Trying it without cameras

```bash
npm run scorer-sim
```

This runs a stand-in scorer at `ws://localhost:8765`. Every few seconds it throws a visit with a club player's scatter, at the aim DFT sends. Options: `--port 9000`, `--sigma 11` (scatter in mm), `--manual`. In manual mode it only throws when it gets
`{"type":"throw"}` and only takes out on `{"type":"takeout"}` (these two commands exist only in the simulator).
The code is in `scripts/scorer-sim/server.ts`.
