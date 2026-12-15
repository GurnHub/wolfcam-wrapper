// Catalog of WolfcamQL settings exposed in the Config view. Names and
// defaults were checked against the WolfcamQL source; anything not listed
// here can still be set through a profile's "extra commands".

export type CvarKind =
  | { type: "bool" }
  | { type: "range"; min: number; max: number; step: number }
  | { type: "select"; options: [string, string][] }
  | { type: "color" }
  | { type: "text" };

export interface CvarDef {
  name: string;
  label: string;
  help?: string;
  def: string;
  kind: CvarKind;
}

export interface CvarGroup {
  id: string;
  title: string;
  items: CvarDef[];
  /** Short reference shown under the group title: [term, meaning]. */
  legend?: [string, string][];
}

/**
 * Cvars the engine latches: a changed value only takes effect after
 * `vid_restart`. Taken from the WolfcamQL source; the backend keeps the same
 * list in `session.rs`.
 */
const LATCHED = new Set([
  "cl_renderer", "r_mode", "r_customwidth", "r_customheight", "r_noborder", "r_picmip", "r_overbrightbits", "r_mapoverbrightbits",
  "r_intensity", "r_fullbright", "r_vertexlight", "r_greyscale", "r_mapgreyscale", "r_ext_multisample", "r_ext_max_anisotropy",
  "r_usefbo", "r_fboantialias", "r_enablepostprocess", "r_enablecolorcorrect", "r_swapinterval", "s_useopenal",
]);

/**
 * Settings Wolfcam Wrapper always sends, with these values unless the profile sets them, so behaviour
 * does not depend on what WolfcamQL happens to have saved. cg_useDemoFov 2 makes the free
 * camera zoom along with the demo taker (issue #7).
 */
export const WRAPPER_DEFAULTS: Record<string, string> = { cg_useDemoFov: "0" };

export function needsRestart(name: string): boolean {
  return LATCHED.has(name.toLowerCase());
}

/**
 * Where the name of the player being watched is drawn ("Your Name" in Wolf
 * Whisperer). Coordinates are on the engine's 640x480 virtual screen;
 * align 0 = left, 1 = centre, 2 = right.
 */
export const NAME_POSITIONS: { id: string; label: string; x: number; y: number; align: number }[] = [
  { id: "top", label: "Top centre", x: 320, y: 50, align: 1 },
  { id: "top-left", label: "Top left", x: 8, y: 50, align: 0 },
  { id: "top-right", label: "Top right", x: 632, y: 50, align: 2 },
  { id: "bottom-left", label: "Bottom left", x: 8, y: 440, align: 0 },
  { id: "bottom", label: "Bottom centre", x: 320, y: 440, align: 1 },
  { id: "bottom-right", label: "Bottom right", x: 632, y: 440, align: 2 },
];

/** cvar values for a name position; `null` hides the name. */
export function namePositionValues(id: string | null): Record<string, string> {
  // WolfcamQL's default: top centre, only while following someone other than the demo taker.
  if (id === "wolfcam") return { cg_drawFollowing: "1", cg_drawFollowingX: "320", cg_drawFollowingY: "50", cg_drawFollowingAlign: "1" };
  const p = NAME_POSITIONS.find((n) => n.id === id);
  if (!p) return { cg_drawFollowing: "0" };
  // 2 draws the name for the demo taker's own view as well.
  return { cg_drawFollowing: "2", cg_drawFollowingX: String(p.x), cg_drawFollowingY: String(p.y), cg_drawFollowingAlign: String(p.align) };
}

/**
 * What the watched player's name reads. Clips follow a player with `follow`,
 * and WolfcamQL then draws "Following <name>"; wolfcam_drawFollowingOnlyName 1
 * leaves out "Following". The demo taker's own view only ever shows the name.
 */
export const NAME_TEXT_CVAR = "wolfcam_drawFollowingOnlyName";

export const FRAG_TOKENS: [string, string][] = [
  ["%v", "victim name"], ["%V", "victim name without colours"], ["%k", "killer name"], ["%K", "killer name without colours"],
  ["%q", "old Q3 frag message (\"player ate player2's rocket\")"], ["%w", "weapon name"], ["%i", "weapon icon"],
  ["%A", "killer's accuracy, all weapons"], ["%a", "killer's accuracy with the kill weapon"],
  ["%D", "victim's accuracy, all weapons"], ["%d", "victim's accuracy with the last held weapon"],
  ["%c", "colour, e.g. %c0xff00ff"], ["%t", "victim's team colour"], ["%T", "killer's team colour"],
  ["%f", "victim's flag in team games"], ["%F", "killer's flag in team games"], ["%n", "victim's country flag"], ["%N", "killer's country flag"],
  ["%l", "victim's clan tag"], ["%L", "victim's clan tag without colours"], ["%x", "killer's clan tag"], ["%X", "killer's clan tag without colours"],
];

const bool = (name: string, label: string, def: string, help?: string): CvarDef => ({ name, label, def, help, kind: { type: "bool" } });
const range = (name: string, label: string, def: string, min: number, max: number, step: number, help?: string): CvarDef => ({
  name, label, def, help, kind: { type: "range", min, max, step },
});
const select = (name: string, label: string, def: string, options: [string, string][], help?: string): CvarDef => ({
  name, label, def, help, kind: { type: "select", options },
});
const color = (name: string, label: string, def: string, help?: string): CvarDef => ({ name, label, def, help, kind: { type: "color" } });
const text = (name: string, label: string, def: string, help?: string): CvarDef => ({ name, label, def, help, kind: { type: "text" } });

export const CVAR_GROUPS: CvarGroup[] = [
  {
    id: "view",
    title: "View",
    items: [
      range("cg_fov", "Field of view", "90", 60, 140, 1),
      range("cg_zoomFov", "Zoom field of view", "60", 10, 100, 1),
      select("cg_useDemoFov", "Demo taker's field of view", "0", [["0", "Ignore (use the field of view above)"], ["1", "Use their field of view"], ["2", "Follow their zoom"]],
        "Quake Live (.dm_91) demos only. \"Follow their zoom\" also zooms the free camera whenever the demo taker zooms. Wolfcam Wrapper sets this to Ignore unless a profile chooses otherwise."),
      bool("cg_thirdPerson", "Third person camera", "0"),
      range("cg_thirdPersonRange", "Third person distance", "80", 20, 400, 5),
      range("cg_thirdPersonAngle", "Third person angle", "0", 0, 359, 1),
      range("cg_drawGun", "Weapon model", "1", 0, 3, 1, "0 hides the weapon; 1-3 are the Quake Live display styles."),
      range("cg_kickScale", "Damage view kick", "0", 0, 1, 0.1),
      select("cg_fovStyle", "Widescreen field of view", "1", [["0", "Quake 3: horizontal FOV fixed (zooms in on wide screens)"], ["1", "Keep the 4:3 vertical FOV, show more at the sides"], ["2", "Quake Live: fixed aspect ratio steps"]]),
      range("cg_fovIntermission", "Field of view at the end of a match", "90", 60, 140, 1),
      range("cg_zoomTime", "Zoom speed (ms)", "150", 0, 1000, 10, "How long zooming in and out takes."),
      range("cg_gunSize", "Weapon size (first person)", "1.0", 0.2, 2, 0.05),
      range("cg_gunSizeThirdPerson", "Weapon size (third person)", "1.0", 0.2, 2, 0.05),
      select("cg_deathStyle", "View when the player dies", "1", [["0", "Leave the view as it is"], ["1", "Turn towards the killer"], ["2", "Keep tracking the killer"], ["3", "Face north (old behaviour)"], ["4", "Tilt like Quake 1"]]),
      select("cg_fallKick", "Landing view dip", "1", [["0", "Off"], ["1", "View and weapon"], ["2", "Weapon sway only"]]),
      bool("cg_waterWarp", "Underwater view warp", "1"),
      bool("cg_thirdPersonAvoidSolid", "Third person camera avoids walls", "1", "Moves the camera closer when a wall is between it and the player."),
      range("cg_freecam_speed", "Free camera speed", "400", 50, 2000, 50),
    ],
  },
  {
    id: "playback",
    title: "Demo playback",
    items: [
      bool("cg_demoSmoothing", "Smooth player movement", "1", "Looks ahead in the demo to remove the stutter of dropped snapshots."),
      bool("cg_demoSmoothingAngles", "Smooth view angles too", "1"),
      bool("cg_demoStepSmoothing", "Smooth stepping up stairs", "1"),
      bool("cg_useOriginalInterpolation", "Plain Quake 3 interpolation", "0", "Off matches the demo taker's screen, including ping correction."),
      bool("s_useTimescale", "Sound follows the playback speed", "0", "Pitches sound up and down with timescale, e.g. deep sound in slow motion."),
      bool("cg_animationsIgnoreTimescale", "Player animations in real time", "0", "Animations keep their normal speed when playback is slowed down or sped up."),
      range("cg_animationsRate", "Animation speed", "1", 0.1, 3, 0.05),
      bool("cg_zoomIgnoreTimescale", "Zoom in real time", "1"),
      bool("cl_keepDemoFileInMemory", "Keep the demo in memory", "1", "Faster seeking; turn off when working on a demo file while it plays."),
      range("cl_maxRewindBackups", "Seek points", "12", 1, 100, 1, "More makes seeking and rewinding faster and uses more memory."),
      bool("cl_freezeDemoPauseMusic", "Pause the music with the demo", "1"),
      text("cg_firstPersonSwitchSound", "Sound when the view switches player", "sound/wc/beep05", "Spectator demos. Empty turns it off."),
    ],
  },
  {
    id: "hud",
    title: "HUD",
    items: [
      bool("cg_draw2D", "Show HUD", "1", "Turn off for clean footage without any 2D elements."),
      text("cg_hudFiles", "HUD file", "ui/hud.txt", "HUD definition to load, relative to wolfcam-ql."),
      bool("cg_qlhud", "Quake Live style HUD", "1"),
      select("wolfcam_drawFollowing", "Name while following a player", "2", [["0", "Hidden"], ["1", "Shown"], ["2", "Shown, coloured for killer / victim"]], "For clips, which follow a player. 2 colours the word Following green for the next killer and yellow for the next victim; with Name text set to Player Name there is no word to colour."),
      range("cg_drawCrosshair", "Crosshair", "5", 0, 20, 1, "0 hides the crosshair."),
      range("cg_crosshairSize", "Crosshair size", "32", 8, 96, 2),
      color("cg_crosshairColor", "Crosshair colour", "0xffffff"),
      range("cg_crosshairAlpha", "Crosshair opacity", "255", 0, 255, 5),
      select("cg_drawCrosshairNames", "Names under crosshair", "1", [["0", "Off"], ["1", "Everyone"], ["2", "Teammates only"]]),
      range("cg_crosshairBrightness", "Crosshair brightness", "1.0", 0, 1, 0.05),
      range("cg_crosshairHitStyle", "Hit crosshair style", "0", 0, 8, 1, "Changes the crosshair when the player hits someone; 0 is off, 1-8 are the Quake Live styles."),
      color("cg_crosshairHitColor", "Hit crosshair colour", "0xff0000"),
      bool("cg_drawFPS", "FPS counter", "1"),
      bool("cg_drawSpeed", "Speed meter", "1"),
      bool("cg_lagometer", "Lagometer", "1"),
      bool("cg_drawTimer", "Level timer", "1"),
      select("cg_levelTimerDirection", "Timer direction", "0", [["0", "Counts up"], ["1", "Counts down"]]),
      bool("cg_drawStatus", "Health / armour / ammo", "1"),
      bool("cg_drawScores", "Scores", "1"),
      bool("cg_drawAttacker", "Attacker portrait", "1"),
      select("cg_drawRewards", "Medals", "1", [["0", "Off"], ["1", "Count beside the icon"], ["2", "Count below the icon (Quake 3)"], ["3", "One medal per reward (CPMA)"]]),
      bool("cg_drawTeamOverlay", "Team overlay", "1"),
      bool("cg_drawAmmoWarning", "Low ammo warning", "1"),
      bool("cg_drawCenterPrint", "Centre messages", "1"),
      bool("cg_drawClientItemTimer", "Item timers", "1"),
      bool("cg_drawPowerupRespawn", "Powerup respawn countdown", "1"),
      bool("cg_drawPowerupAvailable", "Powerup available marker", "1"),
      bool("cg_quadKillCounter", "Quad kill counter", "1"),
      bool("cg_battleSuitKillCounter", "Battle suit kill counter", "1"),
      range("cg_weaponBar", "Weapon bar", "1", 0, 5, 1, "0 hides it; 1-4 are the Quake Live styles, 5 is 4 without fading out."),
      range("cg_drawItemPickups", "Item pickup messages", "3", 0, 3, 1, "0 hides them; 1-3 are the Quake Live styles."),
      bool("cg_drawFightMessage", "\"Fight!\" message", "1"),
      select("cg_warmupTime", "Clock in warmup", "1", [["0", "Show 0"], ["1", "Time and \"(warmup)\""], ["2", "0 and \"(warmup)\""], ["3", "Time only"]]),
      select("cg_localTime", "Clock shows", "0", [["0", "Match time"], ["1", "Your computer's time"]]),
      bool("cg_drawSpeedNoText", "Speed meter without \"UPS\"", "0"),
      bool("cg_scoreBoardWhenDead", "Scoreboard when the player dies", "1"),
      bool("cg_scoreBoardAtIntermission", "Scoreboard at the end of the match", "1"),
      select("cg_damagePlumTarget", "Damage numbers", "1", [["0", "Off"], ["1", "For the watched player"], ["2", "For all players"]]),
      range("cg_chatTime", "Chat display time (ms)", "5000", 0, 20000, 500),
      range("cg_chatLines", "Chat lines", "10", 0, 30, 1),
      range("cg_obituaryTime", "Kill feed time (ms)", "3000", 0, 20000, 500),
      range("cg_obituaryFadeTime", "Kill feed fade (ms)", "1000", 0, 5000, 100),
      range("cg_obituaryStack", "Kill feed lines", "5", 0, 20, 1),
      range("cg_obituaryIconScale", "Kill feed icon size", "1.5", 0.5, 3, 0.1),
    ],
  },
  {
    id: "kills",
    title: "Frag messages",
    legend: FRAG_TOKENS,
    items: [
      text("cg_drawFragMessageTokens", "Frag message", "You fragged %v", "Shown in the centre when the followed player gets a kill."),
      text("cg_obituaryTokens", "Kill feed line", "%k %i %v"),
      text("cg_drawFragMessageTeamTokens", "Team kill message", "You fragged %v, your teammate"),
      text("cg_drawFragMessageFreezeTokens", "Freeze message", "You froze %v"),
      text("cg_drawFragMessageFreezeTeamTokens", "Team freeze message", "You froze %v, your teammate"),
      text("cg_drawFragMessageThawTokens", "Thaw message", "You thawed %v"),
      range("cg_drawFragMessageAlpha", "Opacity", "255", 0, 255, 5),
      range("cg_drawFragMessageScale", "Scale", "0.25", 0.05, 1, 0.01),
      range("cg_drawFragMessageX", "X position", "320", 0, 640, 1, "On the 640x480 virtual screen."),
      range("cg_drawFragMessageY", "Y position", "120", 0, 480, 1),
      range("cg_drawFragMessageTime", "Display time (ms)", "3000", 0, 20000, 250),
      color("cg_drawFragMessageColor", "Colour", "0xffffff"),
    ],
  },
  {
    id: "players",
    title: "Players",
    items: [
      text("cg_enemyModel", "Enemy model", "keel/bright", "model/skin; empty keeps each player's own model."),
      color("cg_enemyHeadColor", "Enemy head colour", "0x2a8000"),
      color("cg_enemyTorsoColor", "Enemy torso colour", "0x2a8000"),
      color("cg_enemyLegsColor", "Enemy legs colour", "0x2a8000"),
      text("cg_teamModel", "Team model", "", "model/skin; empty keeps each player's own model."),
      color("cg_teamHeadColor", "Team head colour", "0xffffff"),
      color("cg_teamTorsoColor", "Team torso colour", "0xffffff"),
      color("cg_teamLegsColor", "Team legs colour", "0xffffff"),
      select("cg_forceModel", "Force models", "0", [["0", "Off"], ["1", "Everyone uses your model"], ["2", "Everyone uses your model, without team skins"]]),
      bool("cg_useDefaultTeamSkins", "Red and blue team skins", "1", "Off shows teammates' own skins when no team model is set."),
      color("cg_deadBodyColor", "Dead body colour", "0x101010"),
      range("cg_playerLeanScale", "Player lean", "1.0", 0, 3, 0.1),
      select("cg_drawPlayerNames", "Name tags above players", "0", [["0", "Off"], ["1", "On"], ["2", "On, through walls"]]),
      select("cg_drawFriend", "Teammate markers", "3", [["0", "Off"], ["1", "Through walls"], ["2", "Not through walls"], ["3", "Through walls in Freeze Tag only"]]),
      select("cg_drawFoe", "Enemy markers", "0", [["0", "Off"], ["1", "On"], ["2", "On, through walls"]]),
      range("cg_drawSelf", "Marker over the watched player", "2", 0, 2, 1, "Handy after following another player."),
      bool("cg_drawSprites", "Sprites above players", "1"),
      select("cg_wh", "See players through walls", "0", [["0", "Off"], ["1", "Everyone"], ["2", "Enemies"], ["3", "Teammates"]], "Handy for free camera work."),
      bool("cg_whIncludeProjectile", "Through walls: projectiles too", "1"),
      bool("cg_whIncludeDeadBody", "Through walls: dead bodies too", "1"),
      bool("cg_itemsWh", "See items through walls", "0"),
      bool("cg_drawBBox", "Bounding boxes", "0"),
      bool("cg_noTaunt", "Mute taunts", "0"),
    ],
  },
  {
    id: "effects",
    title: "Effects",
    items: [
      range("cg_gibs", "Gibs", "15", 0, 50, 1),
      bool("cg_marks", "Wall marks", "1"),
      range("cg_brassTime", "Shell casing lifetime (ms)", "2500", 0, 10000, 250),
      range("cg_railTrailTime", "Rail trail time (ms)", "400", 100, 3000, 50),
      bool("cg_simpleItems", "Simple (2D) items", "0"),
      bool("cg_muzzleFlash", "Muzzle flash", "1"),
      bool("cg_impactSparks", "Impact sparks", "1"),
      range("cg_smokeRadius_RL", "Rocket smoke size", "64", 0, 128, 4),
      range("cg_smokeRadius_GL", "Grenade smoke size", "32", 0, 128, 4),
      bool("cg_lightningImpact", "Lightning impact", "1"),
      range("cg_trueLightning", "True lightning", "1.0", 0, 1, 0.05),
      range("cg_shadows", "Player shadows", "1", 0, 3, 1),
      range("cg_screenDamageAlpha", "Damage flash opacity", "200", 0, 255, 5),
      bool("cg_enableBreath", "Cold breath", "1"),
      select("cg_enableDust", "Footstep dust", "1", [["0", "Never"], ["1", "When the server had it"], ["2", "When the map has it"], ["3", "Always on dusty surfaces"], ["4", "Always"]]),
      range("cg_markTime", "Wall mark lifetime (ms)", "10000", 0, 60000, 500),
      range("cg_markFadeTime", "Wall mark fade (ms)", "1000", 0, 10000, 100),
      bool("cg_railRings", "Rail spiral", "0"),
      bool("cg_railQL", "Quake Live rail core", "1"),
      bool("cg_railFromMuzzle", "Rails start at the muzzle", "1"),
      select("cg_railUseOwnColors", "Rail colours", "0", [["0", "From the demo"], ["1", "Your rail colours"], ["2", "Team settings, else the demo's"], ["3", "Team settings, else yours"]]),
      color("cg_enemyRailColor1", "Enemy rail core colour", "", "Empty uses the player's own."),
      color("cg_enemyRailColor2", "Enemy rail spiral colour", "", "Empty uses the player's own."),
      select("cg_lightningRenderStyle", "Lightning beam", "1", [["0", "Goes into walls and players (Quake 3/Live)"], ["1", "Drawn over them"]]),
      range("cg_lightningSize", "Lightning beam width", "8", 1, 32, 1),
      range("cg_lightningImpactSize", "Lightning impact size", "1.0", 0, 3, 0.1),
      select("cg_shotgunStyle", "Shotgun pattern", "1", [["0", "Quake 3"], ["1", "Quake Live"], ["2", "Quake Live with randomness"], ["3", "CPMA"], ["4", "CPMA with randomness"]]),
      select("cg_plasmaStyle", "Plasma style", "1", [["1", "Normal"], ["2", "Purple bubble trails (Quake Live)"]]),
      bool("cg_hasteTrail", "Haste smoke trail", "1"),
      bool("cg_flightTrail", "Flight smoke trail", "1"),
      bool("cg_powerupLight", "Powerup glow", "1"),
      select("cg_flagStyle", "Flags", "1", [["1", "Regular"], ["2", "Holographic"], ["3", "Holographic, coloured"]]),
      range("cg_itemFx", "Item effects", "7", 0, 7, 1, "Quake Live's item bob, rotation and scale effects; 0 turns them off."),
      range("cg_itemSize", "Item size", "1.0", 0.2, 3, 0.1),
    ],
  },
  {
    id: "debug",
    title: "Entities and overlays",
    items: [
      range("cg_drawEntNumbers", "Show entity numbers", "0", 0, 3, 1, "1 labels rockets, grenades, items and players so they can be followed; 2 and 3 also show them through walls."),
      bool("cg_drawCameraPath", "Draw the camera path", "1"),
      range("cg_drawCameraPointInfo", "Camera point info", "1", 0, 3, 1),
      bool("cg_freecam_noclip", "Free camera passes through walls", "0"),
      range("cg_freecam_sensitivity", "Free camera mouse sensitivity", "0.1", 0.01, 1, 0.01),
    ],
  },
  {
    id: "graphics",
    title: "Graphics",
    items: [
      select("cl_renderer", "Renderer", "opengl1", [["opengl1", "OpenGL 1 (classic)"], ["opengl2", "OpenGL 2"]]),
      range("r_picmip", "Texture detail (picmip)", "0", 0, 16, 1, "0 is full detail; higher values blur textures."),
      range("r_gamma", "Gamma", "1", 0.5, 3, 0.05),
      range("r_overBrightBits", "Overbright bits", "1", 0, 2, 1),
      range("r_mapOverBrightBits", "Map overbright bits", "2", 0, 4, 1),
      range("r_intensity", "Texture intensity", "1", 1, 3, 0.1),
      range("r_contrast", "Contrast", "1.0", 0.5, 2, 0.05),
      range("r_greyscale", "Greyscale", "0", 0, 1, 0.05),
      range("r_mapGreyScale", "Greyscale map only", "0", 0, 1, 0.05),
      bool("r_fullbright", "Fullbright", "0"),
      bool("r_vertexLight", "Vertex lighting", "0"),
      bool("r_fastsky", "Flat sky", "0"),
      color("r_fastSkyColor", "Flat sky colour", "", "Used with the flat sky; empty is black."),
      bool("r_drawSkyFloor", "Sky floor", "1"),
      bool("r_weather", "Rain and snow", "1"),
      bool("r_fog", "Fog", "1"),
      range("r_darknessThreshold", "Brighten dark areas", "0", 0, 1, 0.05, "Lifts map shadows without changing the lit parts much."),
      range("r_mapOverBrightBitsCap", "Map overbright cap", "255", 0, 255, 5),
      select("r_teleporterFlash", "Teleporter flash", "1", [["0", "Black"], ["1", "White"], ["2", "None (wait for the new view)"]]),
      bool("r_portalBobbing", "Portal view bobbing", "1"),
      select("com_qlColors", "Colour codes", "1", [["1", "Quake Live (pastel, light blue)"], ["2", "Quake 3"]]),
      range("r_jpegCompressionQuality", "JPEG quality", "90", 10, 100, 5, "For JPEG screenshots, JPEG image sequences and MJPEG video."),
      bool("r_dynamiclight", "Dynamic lights", "1"),
      bool("r_flares", "Light flares", "0"),
      select("r_ext_multisample", "Anti-aliasing (MSAA)", "0", [["0", "Off"], ["2", "2x"], ["4", "4x"], ["8", "8x"]]),
      select("r_ext_max_anisotropy", "Anisotropic filtering", "2", [["2", "2x"], ["4", "4x"], ["8", "8x"], ["16", "16x"]]),
      bool("r_useFbo", "Render to framebuffer object", "0", "Needed for bloom, colour correction and off-screen anti-aliasing."),
      select("r_fboAntiAlias", "Framebuffer anti-aliasing", "0", [["0", "Off"], ["2", "2x"], ["4", "4x"], ["8", "8x"]]),
      bool("r_enableBloom", "Bloom", "0"),
      range("r_BloomIntensity", "Bloom intensity", "0.750", 0, 3, 0.05),
      bool("r_enableColorCorrect", "Colour correction", "1"),
      bool("r_enablePostProcess", "Post-processing", "1"),
    ],
  },
  {
    id: "audio",
    title: "Audio",
    items: [
      range("s_volume", "Volume", "0.8", 0, 1, 0.05),
      range("s_musicvolume", "Music volume", "0", 0, 1, 0.05),
      range("s_announcerVolume", "Announcer volume", "1.0", 0, 1, 0.05),
      range("s_killBeepVolume", "Kill beep volume", "1.0", 0, 1, 0.05),
      range("cg_killBeep", "Kill beep sound", "7", 0, 8, 1, "0 turns the beep off."),
      range("cg_hitBeep", "Hit beep style", "2", 0, 3, 1),
      select("cg_ambientSounds", "Ambient sounds", "2", [["0", "None"], ["1", "All map sounds"], ["2", "Important sounds only (doors, respawns)"], ["3", "Map-triggered sounds only"]]),
      select("cg_audioAnnouncer", "Announcer", "1", [["0", "Off"], ["1", "Vadrigar (classic)"], ["2", "Daemia"], ["3", "Quake Live"]]),
      bool("cg_audioAnnouncerRewards", "Announce medals", "1"),
      bool("cg_audioAnnouncerRound", "Announce rounds", "1"),
      bool("cg_audioAnnouncerLead", "Announce the lead", "1"),
      bool("cg_audioAnnouncerTimeLimit", "Time limit warnings", "1"),
      bool("cg_audioAnnouncerFragLimit", "Frag limit warnings", "1"),
      bool("cg_buzzerSound", "End of match buzzer", "1"),
      bool("cg_quadFireSound", "Quad fire sound", "1"),
      bool("cg_chatBeep", "Chat beep", "1"),
      bool("cg_teamChatBeep", "Team chat beep", "1"),
    ],
  },
];

/**
 * WolfcamQL's own default for every setting in the editor (and the watched
 * player's name, which the editor sets as a group), as on a fresh install.
 */
export function wolfcamDefaultValues(): Record<string, string> {
  const values: Record<string, string> = Object.fromEntries(CVAR_GROUPS.flatMap((g) => g.items.map((i) => [i.name, i.def])));
  return { ...values, ...namePositionValues("wolfcam"), [NAME_TEXT_CVAR]: "0" };
}

export const CVAR_INDEX: Record<string, CvarDef> = Object.fromEntries(CVAR_GROUPS.flatMap((g) => g.items.map((i) => [i.name, i])));

/** "0xrrggbb" (engine) <-> "#rrggbb" (colour input). */
export function toCss(hex: string): string {
  const m = /^(?:0x|#)?([0-9a-f]{6})$/i.exec(hex.trim());
  return m ? `#${m[1].toLowerCase()}` : "#ffffff";
}

export function toEngine(css: string): string {
  return "0x" + css.replace("#", "").toLowerCase();
}
