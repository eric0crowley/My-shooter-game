/**
 * Lobby menu, crate, operator cosmetic, HUD layout editor, and post-match bindings.
 * Extracted from src/main.js to keep bootstrap orchestration focused and maintainable.
 */
export function createLobbyMenuBinding({
  document,
  startScreen,
  pauseScreen,
  preferenceStorage,
  debugFlags,
  wallet,
  gunsmithStore,
  weapon,
  soundEffects,
  playerCard,
  preferences,
  numberFa,
  getMenuStage,
  getPlayerBodyCtl,
  getGraphicsTier,
  invalidateMovePadRect,
  applyLayout,
  setTouchScale,
  HudLayouts,
  HudEditor,
  MainMenu,
  CrateMenu,
  OperatorMenu,
  PostMatchScreen,
  lobbySquad,
  levelFromXp,
  getItem,
  getOperatorSkin,
  getProgression,
  armTint,
  itemSwatch,
  SKIN_SWATCH,
  assetUrl,
  isTouchDevice,
}) {
  const cosmeticSwatch = (s) => (s?.kind ? itemSwatch(s, SKIN_SWATCH, assetUrl) : SKIN_SWATCH(s));

  let crateMenu = null;
  let operatorMenu = null;
  let operatorPreview = null;

  const mainMenu = new MainMenu(startScreen, {
    storage: preferenceStorage,
    isOwned: (id) => debugFlags.has('allskins') || wallet.owns(id),
    mythic: {
      level: (id) => wallet.mythicLevel(id),
      cards: () => wallet.cards,
      upgrade: (id) => {
        const l = wallet.upgradeMythic(id);
        if (l) {
          weapon.setFxLevels(wallet.levels);
          soundEffects.crateWin?.('mythic');
          crateMenu?.updateCoins?.();
        }
        return l;
      },
    },
    gunsmith: { store: gunsmithStore, onChange: () => { weapon.setBuilds(gunsmithStore.builds); weapon.onConfigSync?.(); } },
    onLoadoutChange: (loadout, slot) => {
      weapon.setFxLevels(wallet.levels);
      weapon.setLoadout(loadout);
      weapon.onConfigSync?.();
      getMenuStage()?.setWeapon(slot, loadout[slot].model, loadout[slot].skin, loadout[slot]);
    },
  });

  weapon.setFxLevels(wallet.levels);
  weapon.setLoadout(mainMenu.loadout);
  weapon.onConfigSync?.();
  for (const entry of Object.values(mainMenu.loadout)) if (entry?.skin) wallet.owned.add(entry.skin);
  wallet.save();
  mainMenu.renderLoadout();

  crateMenu = new CrateMenu(startScreen, {
    wallet,
    swatch: cosmeticSwatch,
    sound: {
      open: () => soundEffects.crateOpen(),
      tick: () => soundEffects.crateTick(),
      reveal: (r) => soundEffects.crateWin(r),
    },
    onWin: () => { mainMenu.renderLoadout(); operatorMenu.render(); },
    onEquip: (skin) => {
      if (getItem(skin.id)) {
        operatorMenu.equip(skin.id);
        mainMenu.showTab('operator');
      } else {
        mainMenu.equipSkin(skin.id);
      }
    },
  });

  function applyOperatorLook(id = operatorMenu.skinId, fromMenu = false) {
    const skin = getOperatorSkin(id);
    if (fromMenu) soundEffects.ui('choose');
    getMenuStage()?.setOperator(skin.id, { silent: !fromMenu });
    const glow = Object.values(skin.glow || {})[0]?.[0] ?? 0xffa640;
    weapon.setOperatorLook(armTint(skin.id), skin.killCounter ? glow : null);
    const tier = getGraphicsTier();
    getPlayerBodyCtl()?.actor?.setOperatorSkin(skin.id, { team: 'ally', quality: tier, gear: tier !== 'low' });
  }

  operatorMenu = new OperatorMenu(startScreen, {
    storage: preferenceStorage,
    swatch: SKIN_SWATCH,
    url: assetUrl,
    isOwned: (id) => debugFlags.has('allskins') || wallet.owns(id),
    level: () => levelFromXp(playerCard.profile.stats.xp).level,
    rules: () => getProgression().unlocks,
    onChange: (id) => { operatorPreview = null; applyOperatorLook(id, true); },
    onPreview: (id) => { operatorPreview = id; soundEffects.ui('choose'); getMenuStage()?.setOperator(id); },
    onLocked: () => mainMenu.showTab('crates'),
    onEmote: (e) => { soundEffects.ui('choose'); getMenuStage()?.playEmote(e.clip, e.loop); },
  });

  if (debugFlags.get('operator')) operatorMenu.equip(debugFlags.get('operator'));
  else applyOperatorLook();

  const hudLayouts = new HudLayouts(preferenceStorage);
  const applyHudLayout = () => {
    setTouchScale(preferences.touchScale);
    applyLayout(hudLayouts.current, document, { touchScale: preferences.touchScale });
    invalidateMovePadRect?.();
  };
  applyHudLayout();

  document.getElementById('hud-edit-btn')?.addEventListener('click', () => {
    startScreen.style.visibility = 'hidden';
    new HudEditor({ layouts: hudLayouts, isTouch: isTouchDevice, onClose: () => { startScreen.style.visibility = ''; } }).open();
  });
  document.getElementById('pause-hud-btn')?.addEventListener('click', () => {
    pauseScreen.style.display = 'none';
    new HudEditor({ layouts: hudLayouts, isTouch: isTouchDevice, onClose: () => { applyHudLayout(); pauseScreen.style.display = 'flex'; } }).open();
  });

  mainMenu.onTab = (id) => {
    const menuStage = getMenuStage();
    if (id !== 'operator' && operatorPreview) {
      operatorPreview = null;
      menuStage?.setOperator(operatorMenu.skinId, { silent: true });
      operatorMenu.focus = operatorMenu.skinId;
      operatorMenu.render();
    }
    menuStage?.setShowcase(id === 'loadout');
    menuStage?.setSquadVisible(id !== 'operator' && id !== 'loadout');
  };

  function lobbyMembers() {
    const level = levelFromXp(playerCard.profile.stats.xp).level;
    return lobbySquad({ count: 2, playerLevel: level, playerSkin: operatorMenu.skinId })
      .map(m => ({ ...m, levelText: preferences.lang === 'en' ? `Lv ${m.level}` : `سطح ${numberFa.format(m.level)}` }));
  }

  const menuStage = getMenuStage();
  if (menuStage) {
    menuStage.setTagLayer(document.getElementById('squad-tags'));
    menuStage.setSquadVisible(true);
    void menuStage.setSquad(lobbyMembers(), 'lobby');
  }

  const postMatch = new PostMatchScreen(document.getElementById('post-match'), menuStage, {
    lang: () => preferences.lang,
    sound: () => soundEffects.ui('choose'),
    seconds: debugFlags.has('pmhold') ? 1e9 : undefined,
  });
  menuStage?.setWeapon('rifle', mainMenu.loadout.rifle.model, mainMenu.loadout.rifle.skin, mainMenu.loadout.rifle);

  return { mainMenu, crateMenu, operatorMenu, postMatch, applyHudLayout, applyOperatorLook, lobbyMembers };
}
