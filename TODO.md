# To do

Last updated 16 December 2026. Tick things off or delete them as they're done.

## Speed

- [ ] **Draw less while the hole is still.** The hole keeps redrawing even when nothing but the flag and wind is moving. Keep a picture of the parts that don't move and redraw only the rest. Saves battery and helps slower phones. Do this before the city holes go live. Start with `drawStill` and `render3D` in `index.html`.
- [ ] **Draw city buildings once and reuse the picture** while the view is still, with less detail on distant buildings during a flight. The new faceted buildings take 3 to 4 times longer to draw than the old boxes.
- [ ] **Load the city code only when someone opens a city hole** (about 10 KB compressed).
- [ ] **Host the fonts and database code on dailypin.uk**, so nothing waits on another site:
  - Archivo and Archivo Black, now from Google Fonts
  - `supabase-js` 2.45.4, now from jsDelivr
  - Update the links in `index.html`, `how-to-play.html`, `privacy.html` and `404.html`

## Urban doglegs (pull request #5, testers only)

- [ ] Push the faceted buildings to `feature/urban-doglegs`. They aren't on GitHub yet.
- [ ] Bring the branch up to date with main: solid trees, spin, roll and the faster start.
- [ ] Try it on a real phone and check the ball flight stays smooth.
- [ ] Show proper roofs on the map view. They're plain flat shapes now.
- [ ] Add trees along the pavements, as the ground round the buildings is bare.

## Check on a real phone

- [ ] Signed in: name, score and leaderboard all appear after the faster start (#11, #12).
- [ ] Dogleg holes, from the 17 December pin (#8).
- [ ] Hitting a tree with a low shot (#9).

## Done

- [x] Page shows before the server answers, and the server checks run together (#11, #12)
- [x] Fonts no longer hold up the page (#11)
- [x] Tree pictures kept for a week (#11)
