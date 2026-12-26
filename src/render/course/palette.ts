/** The draw order and colours shared by the course's HUD, marks and debug overlay. Game objects get their look from sprites. */

export const HUD_DEPTH = 1_000_000;
export const OVERLAY_DEPTH = 900_000;
// Colours for debug and HUD only. Game objects get their look from sprites.
export const UI_TEXT = 0xf0f0f0;
export const UI_DIM = 0xa0a8c0;
export const UI_BG = 0x101020;
export const GRID_LINE = 0xffffff;
export const GUIDE = 0xffffff;
export const GUIDE_AIR = 0xf8e048;
export const METER_BG = 0x202038;
export const METER_FILL = 0xf8b048;
export const METER_FULL = 0xff6040;
export const METER_PLAN = 0xffffff;
export const STAR_FILL = 0xf8d030;
export const HEALTH_LOST = 0x403040;
export const GOOD = 0x80f080;
/** Milestone 7 display colours: success wheel slices, the boss bar and the slam ring. */
export const WHEEL_FILLED = 0x40c060;
export const WHEEL_EMPTY = 0x404058;
export const BOSS_BAR = 0xe04040;
export const SLAM_RING = 0xff4030;
// Milestone 8 marks on the ground.
export const PUFF_RING = 0x90d040;
export const SOLDIER_RING = 0xc060f0;
export const FUSE_RING = 0xff9020;
export const FROZEN = 0xd8f0ff;
export const STATIC_FIELD = 0xfff060;
export const BAD = 0xff8080;
export const GUIDE_WARN = 0xf89038;
export const DEBUG_OUTER = 0xf8e048;
export const DEBUG_INNER = 0xff6040;
export const DEBUG_PATH = 0x80c8ff;
export const DEBUG_ZONE = 0xf8f040;
