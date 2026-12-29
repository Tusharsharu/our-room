# Our Room

A private online room for the people you are close to. Talk on video, watch a film in sync, listen to music, play games and celebrate together, all in one browser tab.

Every room has one link that never changes, so you come back to the same place every day.

**Live:** https://our-room-ykp9.onrender.com

![Home page with your rooms](docs/screenshots/home.jpg)

## Contents

- [How it works](#how-it-works)
- [Inside a room](#inside-a-room)
- [Games](#games)
- [World engine](#world-engine)
- [How it is built](#how-it-is-built)
- [Run it on your computer](#run-it-on-your-computer)
- [Project structure](#project-structure)
- [Copyright](#copyright)

## How it works

1. **Sign in.** Make an account with a username and password, or continue with Google where it is turned on. Your rooms, name and picture follow you to any device.
2. **Create a room.** Give it a name. Pin it to keep its queue, unfinished game, chat, notes and photos for next time.
3. **Bring people in.** Send your private link to open the room directly, or a guest link that lets friends knock first. Every room also has a 10-character code that can be typed on the home page.
4. **Do things together.** Share, Watch, Games and Chat are on the main bar. Everything else is under More.

| Sign in | Light mode |
|---|---|
| ![Sign in](docs/screenshots/sign-in.jpg) | ![A room in light mode](docs/screenshots/light-mode.jpg) |

## Inside a room

### Video calls and chat

Up to 8 people can join a room. Voice and video normally travel straight between browsers. On a weak network the picture quality drops first, so the voices stay clear.

![Video call with chat open](docs/screenshots/chat.jpg)

### Watch and listen together

- **Share a browser tab**, a window or the whole screen.
- **Paste a YouTube link** and it plays at the same second for everyone.
- **Play a film or song** from your own laptop.
- **Connect Spotify** and listen along, each person through their own account.
- **Voices come first.** Sound can lower itself while someone is talking.

A small companion Chrome extension adds play, pause, seek, speed, subtitles and volume for a shared tab, right inside the room.

![Watch together panel](docs/screenshots/watch.jpg)

### Camera looks and gestures

Pick from 10 filters, even out the light, blur your background or replace it with a picture. Turn on gestures and a thumbs up, a heart made with both hands or a kiss becomes an effect on screen. Gestures are recognised on your own device.

| Camera looks | Gestures |
|---|---|
| ![Camera looks](docs/screenshots/camera-looks.jpg) | ![Gestures](docs/screenshots/gestures.jpg) |

### Parties, notes and your own style

Turn the whole room into a birthday, an anniversary, an appreciation night or a dance floor. Keep shared notes and photos. Change the background, colours and layout just for yourself.

| Party | Notes | Settings |
|---|---|---|
| ![Party themes](docs/screenshots/party.jpg) | ![Shared notes](docs/screenshots/notes.jpg) | ![Room settings](docs/screenshots/settings.jpg) |

## Games

Fourteen games open right inside the room while the call keeps going.

![Games panel](docs/screenshots/games.jpg)

| Game | What you do |
|---|---|
| **The Last Light** | Explore an open world on foot or by jeep and light five beacons |
| **The Long Way Home** | Walk an old valley together and find its letters |
| **Coast Run** | Race three laps by the sea |
| **Detective** | Search the room, question people and solve the case |
| **Courtroom** | One side defends, the other prosecutes |
| **Tennis, Badminton** | Play a match on a 3D court |
| **Carrom, Chess, Ludo** | Classic board games in 3D |
| **Four in a row, Draw and guess, Fastest tap, Truth or dare** | Quick party games |

In the 3D and board games, the computer takes the empty seat when you are alone. With more people in the room, everyone chooses whether to play or watch.

| | |
|---|---|
| ![The Last Light](docs/screenshots/the-last-light.jpg) **The Last Light** | ![The Long Way Home](docs/screenshots/the-long-way-home.jpg) **The Long Way Home** |
| ![Coast Run](docs/screenshots/coast-run.jpg) **Coast Run** | ![Detective](docs/screenshots/detective.jpg) **Detective** |
| ![Courtroom](docs/screenshots/courtroom.jpg) **Courtroom** | ![Tennis](docs/screenshots/tennis.jpg) **Tennis** |
| ![Chess](docs/screenshots/chess.jpg) **Chess** | ![Carrom](docs/screenshots/carrom.jpg) **Carrom** |
| ![Ludo](docs/screenshots/ludo.jpg) **Ludo** | |

## World engine

The outdoor 3D games run on a custom world engine built on three.js, in `public/games/world/`.

- **Land:** Perlin-noise terrain, streamed in chunks from a web worker, with spline roads and race tracks
- **Ground:** grass, soil, rock, sand and snow blended by splat maps
- **Nature:** Poisson-disc scattering of trees, rocks and grass, all moving in the wind
- **Water and sky:** shoreline foam, depth colour, sun glints, clouds and a day and night cycle
- **Movement:** inverse kinematics keep feet and wheels on slopes
- **Speed:** quality adjusts itself on slower devices

## How it is built

| Part | Technology |
|---|---|
| Server | Node.js, WebSockets (`ws`) |
| Calls and sharing | WebRTC |
| Front end | Plain JavaScript modules, HTML and CSS, with no build step |
| Storage | Postgres, or a local file while developing |
| 3D | three.js |
| Camera effects and gestures | MediaPipe |
| Chess rules | chess.js |
| Hosting | Render |

The server introduces people to each other and keeps shared state such as the queue, chat and games in step.

## Run it on your computer

You need [Node.js](https://nodejs.org) 20.12 or newer.

```bash
git clone https://github.com/Tusharsharu/our-room.git
cd our-room
npm install
npm start
```

Open http://localhost:3000 in Chrome and create an account. The email code is printed in the terminal while you run it locally. To try a call, open the room link in a second browser window.

Hosting and optional services are covered in [SETUP.md](SETUP.md), written in Hinglish.

## Project structure

```
server.js       Web server, rooms and live sync
accounts.js     Accounts and the rooms that belong to them
games.js        Server-side rules for the games
public/         The web app
public/games/   3D and board games, and the world engine
public/vendor/  Third-party libraries with their licenses
tab-remote/     Chrome extension for shared tab controls
docs/           Screenshots
```

## Copyright

Our Room was designed and built by Tushar Sharu.

© 2026 Tushar Sharu. All rights reserved. Unauthorised copying, reuse or redistribution of this app or its code is prohibited. Third-party libraries and fonts keep their own licenses.
