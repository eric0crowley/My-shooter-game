// v1.3 interface language. Persian is the source language of index.html; the
// English table translates the static menu / pause / game-over texts once at
// boot (Settings → Language reloads the page). In-game live texts stay Persian
// for now — the table is keyed by CSS selector so it is easy to extend.

// [selector, text] — text replaces the element's own leading text node (child
// elements such as <b>01</b>, <output> or <input> are kept).
export const EN = [
  ['[data-menu-tab="play"]', 'Play'], ['[data-menu-tab="loadout"]', 'Loadout'], ['[data-menu-tab="operator"]', 'Operator'],
  ['[data-menu-tab="crates"]', 'Crates'], ['[data-menu-tab="lan"]', 'LAN'], ['[data-menu-tab="settings"]', 'Settings'],
  ['[data-menu-tab="credits"]', 'Credits'],
  ['[data-menu-page="play"] .menu-heading', 'Play', 'Choose a mode'],
  ['[data-menu-page="loadout"] .menu-heading', 'Loadout', 'Weapons & skins'],
  ['[data-menu-page="operator"] .menu-heading', 'Operator', 'Outfit, camo & gear'],
  ['[data-menu-page="crates"] .menu-heading', 'Crates', 'Unlock skins with in-game coins'],
  ['[data-menu-page="lan"] .menu-heading', 'Local network', 'No internet needed'],
  ['[data-menu-page="settings"] .menu-heading', 'Settings', 'Controls & display'],
  ['[data-menu-page="credits"] .menu-heading', 'Credits', 'Open-source assets'],
  ['#start-training-btn strong', 'Bot training'], ['#start-training-btn small', 'Armed soldiers: aim, cover and fast reactions.'], ['#start-training-btn .mode-action', 'Start training '],
  ['#start-zombie-btn strong', 'Zombie survival'], ['#start-zombie-btn small', 'Wave after wave: walkers, runners and brutes.'], ['#start-zombie-btn .mode-action', 'Start survival '],
  ['#start-gungame-btn strong', 'Gun Game'], ['#start-gungame-btn small', 'Every kill = next weapon; eight guns, reach the last one first.'], ['#start-gungame-btn .mode-action', 'Start Gun Game '],
  ['#start-snd-btn strong', 'Search & Destroy'], ['#start-snd-btn small', '4v4, one life per round; plant or defuse the bomb at site A or B. Maps: Tehran Bazaar, Persepolis.'], ['#start-snd-btn .mode-action', 'Start match '],
  ['#start-tdm-btn strong', 'Team Deathmatch'], ['#start-tdm-btn small', '4v4 with bot teammates; everyone respawns. First team to 40 kills.'], ['#start-tdm-btn .mode-action', 'Start match '],
  ['#start-dom-btn strong', 'Domination'], ['#start-dom-btn small', 'Three flags A, B and C: capture and hold. Every flag scores; first team to 150.'], ['#start-dom-btn .mode-action', 'Start match '],
  ['#start-hp-btn strong', 'Hardpoint'], ['#start-hp-btn small', '4v4: one zone that moves every minute. Hold it alone to score a point per second; first team to 150.'], ['#start-hp-btn .mode-action', 'Start Hardpoint '],
  ['#start-ffa-btn strong', 'Free-for-all'], ['#start-ffa-btn small', 'Seven bots and you, every fighter for themselves. First to 30 kills wins; everyone respawns.'], ['#start-ffa-btn .mode-action', 'Start match '],
  ['#start-br-btn strong', 'Battle Royale'], ['#start-br-btn small', 'Drop unarmed, scavenge weapons and armor, outrun the storm ring and be the last survivor.'], ['#start-br-btn .mode-action', 'Start survival '],
  ['#map-label-row', 'Maps — choose your area of operations '],
  ['#menu-play-btn strong', 'PLAY'],
  ['.season-text small', 'Season 0'], ['.season-text strong', 'Beta'], ['.coins-label', 'coins'],
  ['label[for="look-sensitivity"] > span', 'Look sensitivity '], ['label[for="ads-sensitivity"] > span', 'ADS sensitivity '],
  ['label[for="fov-setting"] > span', 'Field of view (FOV) '], ['label[for="colorblind-mode"] > span', 'Colour-blind mode'],
  ['label[for="graphics-quality"] > span', 'Graphics quality '], ['label[for="fps-cap"] > span', 'FPS limit'],
  ['label[for="gore-level"] > span', 'Blood & impacts'], ['label[for="bot-difficulty"] > span', 'Bot difficulty'],
  ['#colorblind-mode option[value="off"]', 'Off — red enemies, blue allies'], ['#colorblind-mode option[value="deutan"]', 'Red-green — orange enemies, blue allies'],
  ['#colorblind-mode option[value="tritan"]', 'Blue-yellow — magenta enemies, teal allies'],
  ['#hud-edit-btn', '✥ Edit HUD & button layout'],
  ['#stylized-zombies + span strong', 'Stylized zombies'], ['#stylized-zombies + span small', 'Off = rigged 3D zombie models'],
  ['#lightweight-bots + span strong', 'Lightweight bots'], ['#lightweight-bots + span small', 'Faster rendering on weaker phones'],
  ['#br-squad + span strong', '4-player squad (Battle Royale)'], ['#br-squad + span small', 'Off = solo (8 fighters)'],
  ['#mut-low-gravity + span strong', 'Low gravity'], ['#mut-low-gravity + span small', 'High moon jumps and soft landings (mutator)'],
  ['#mut-one-shot + span strong', 'One-shot lethal'], ['#mut-one-shot + span small', 'Every hit drops enemies or players in one shot'],
  ['#mut-headshot-only + span strong', 'Headshots only'], ['#mut-headshot-only + span small', 'Body hits deal zero damage (explosions still hit)'],
  ['#mut-infinite-ammo + span strong', 'Infinite ammo'], ['#mut-infinite-ammo + span small', 'Magazines and grenades stay topped up'],
  ['label[for="fire-mode"] > span', 'Fire mode'], ['#fire-mode option[value="manual"]', 'Advanced — fire button'], ['#fire-mode option[value="auto"]', 'Simple — auto fire on enemies'],
  ['label[for="gyro-mode"] > span', 'Gyroscope'], ['#gyro-mode option[value="off"]', 'Off'], ['#gyro-mode option[value="ads"]', 'Only while aiming'], ['#gyro-mode option[value="always"]', 'Always'],
  ['label[for="gyro-sensitivity"] > span', 'Gyro sensitivity '],
  ['label[for="hud-scale"] > span', 'HUD text scale '],
  ['#lan-host-btn', 'Host a game (QR)'], ['#lan-join-btn', 'Join (Scan QR / IP)'],
  ['#relay-host-btn', 'Create online room'], ['#relay-join-btn', 'Join with room code'],
  ['label[for="relay-url-input"] > span', 'Relay server URL (WebSocket)'],
  ['label[for="relay-room-input"] > span', 'Room code (to join)'],
  ['#lan-menu-refresh-btn', 'Re-check network'], ['#lan-host-refresh-btn', 'Refresh IP & QR'],
  ['#lan-scan-qr-btn', 'Scan Host QR code'], ['#lan-join-refresh-btn', 'Check Wi-Fi'],
  ['#lan-scan-stop-btn', 'Close camera'],
  ['#pause-screen .panel-kicker', 'Paused'], ['#pause-screen h2', 'Game paused'], ['#pause-copy', 'Press resume to continue.'],
  ['#resume-btn', 'Resume'], ['#pause-restart-btn', 'Restart match'], ['#pause-menu-btn', 'Back to menu'],
  ['#game-over .panel-kicker', 'Round over'], ['#over-title', 'Game over'], ['#restart-btn', 'Play again'], ['#game-over-menu-btn', 'Back to menu'],
  ['#replay-current', 'Replay same match'],
  ['.vote-title', 'Vote for the next match '],
  ['#fire-mode-badge', 'Auto'],
  ['#touch-altfire small', 'Mode'],
  ['.weapon-hint', 'R Reload · H Fire Mode · G Grenade · Shift Sprint · C Crouch · V Inspect · T Third-Person · 1–4 Weapons'],
];
// checkbox labels: the text after the <input>
export const EN_CHECKS = {
  'reduce-motion': 'Reduce weapon view motion', 'high-contrast': 'High-contrast markers & HUD',
  'show-stats': 'Show FPS', 'music-toggle': 'Menu & game-over music',
  'announcer-toggle': 'Announcer (double kill, headshot…)', 'show-radar': 'Radar', 'aim-assist': 'Aim assist (touch)',
  'dynamic-resolution': 'Dynamic resolution (drops a little in heavy scenes to hold FPS)',
};

function setLeadText(el, text) {
  const node = [...el.childNodes].find(n => n.nodeType === 3 && n.textContent.trim());
  if (node) node.textContent = text;
  else if (!el.children.length) el.textContent = text;
  else el.insertBefore(el.ownerDocument.createTextNode(text), el.firstChild);
}

/** Translates the static page; returns how many texts were replaced. */
export function translatePage(doc, lang) {
  if (lang !== 'en' || !doc) return 0;
  doc.documentElement.lang = 'en';
  doc.body?.classList.add('lang-en');
  let n = 0;
  for (const [sel, text, kicker] of EN) {
    for (const el of doc.querySelectorAll(sel)) {
      if (kicker !== undefined) { // menu headings: <h2><span>kicker</span>Title</h2>
        const span = el.querySelector('span'); if (span) span.textContent = kicker;
      }
      if (el.tagName === 'OPTION') el.textContent = text; else setLeadText(el, text);
      n++;
    }
  }
  for (const [id, text] of Object.entries(EN_CHECKS)) {
    const input = doc.getElementById(id), label = input?.closest('label');
    if (!label) continue;
    const node = [...label.childNodes].find(c => c.nodeType === 3 && c.textContent.trim());
    if (node) { node.textContent = ' ' + text; n++; }
  }
  return n;
}
