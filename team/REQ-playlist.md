# REQ: playlist (owner, 09 Dec 13:50). His words: "po tym wydaniu przygotuj w panelu admina tworzenie playlisty na kolędowanie."

Start AFTER 0.17.5 is live. Design round first (neon, opus, fable; fable decides in team/PLAYLIST.md). Send questions to the owner before building.

Minimum scope (what the request needs):
- In /admin, an ordered list of carols for the kolędowanie. Carols are added through the existing search. Each can be removed and reordered: drag on a laptop, up/down on a phone. The list survives restarts.
- The conductor's songbook shows the playlist first, in order, with the next carol marked. One tap starts it.

Anything beyond that is an OWNER QUESTION (yes/no, with a recommendation). Do not build it. Examples: choosing verses per item, auto-advance, tempo per item, several saved playlists, showing the playlist to singers.

Each proposal is at most 25 lines, in team/PLAYLIST-<name>.md. Cover:
- the data shape and persistence
- what happens when a carol is deleted from the pack
- how a first-time admin understands it
- glove targets
- the test plan, including a UX walkthrough
