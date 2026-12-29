// This file is the same in every monitor bot repository that uses it (GeneralCurveSwapMonitor, scrvUSDbot,
// crvUSD_Monitor, ResupplyMonitor, yieldbasis_monitor, CurveProposalNotify, VoteMonitorCustom).
// Each repository keeps its own copy and depends on none of the others; when you fix something here,
// apply the same fix to the other copies.

import path from 'path';

export type BotEnv = 'prod' | 'test';

/**
 * Which Telegram environment the bot posts to. Anything but an explicit BOT_ENV=prod means the test groups,
 * so a forgotten setting can never post into the public channels.
 */
export function botEnv(): BotEnv {
  return process.env.BOT_ENV === 'prod' ? 'prod' : 'test';
}

/**
 * Whether the bot also reads incoming Telegram messages (long polling). Telegram allows one reader per bot
 * token. In test the bot only sends, unless TELEGRAM_POLLING=true.
 */
export function telegramPolling(): boolean {
  const setting = process.env.TELEGRAM_POLLING;
  if (setting === 'true') return true;
  if (setting === 'false') return false;
  return botEnv() === 'prod';
}

/** Folder for the small files a bot keeps across its restarts (cursors, caches). Bots run with cwd = <bot>/dist. */
export function stateFile(name: string): string {
  return path.resolve(process.env.STATE_DIR ?? '../state', name);
}
