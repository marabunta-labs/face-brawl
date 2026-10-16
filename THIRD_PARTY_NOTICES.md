# Third-party components

Face Brawl itself is MIT licensed (see `LICENSE`). It loads these components at run time from public CDNs; they are
**not** bundled in this repository and keep their own licenses.

| Component | Used for | License |
|---|---|---|
| [MediaPipe Tasks Vision](https://github.com/google-ai-edge/mediapipe) (Face Landmarker and Hair Segmenter models) | face detection and hair segmentation, in the browser | Apache-2.0 |
| [PeerJS](https://github.com/peers/peerjs) | direct phone ↔ game connection (WebRTC). Its free public broker is only used to pair the devices | MIT |
| [node-qrcode](https://github.com/soldair/node-qrcode) | QR codes for pairing | MIT |
| [Press Start 2P](https://fonts.google.com/specimen/Press+Start+2P) | pixel font (Google Fonts) | SIL OFL 1.1 |

## Artwork

The boxer sprites and the alley / gym stage backdrops were generated with AI image models and post-processed with
scripts. They are distributed together with the code under the same MIT terms. The cartoon faces on the title screen
are drawn by code (fallback). `test-faces/` and `assets/menu-faces/` contain sample photos of public figures used only to
demonstrate the game; they are not covered by the MIT license, no endorsement or affiliation is implied, and they will be
removed on request by the people pictured.
