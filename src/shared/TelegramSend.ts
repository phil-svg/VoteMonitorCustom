// This file is the same in every monitor bot repository that uses it (GeneralCurveSwapMonitor, scrvUSDbot,
// crvUSD_Monitor, ResupplyMonitor, yieldbasis_monitor, CurveProposalNotify, VoteMonitorCustom).
// Each repository keeps its own copy and depends on none of the others; when you fix something here,
// apply the same fix to the other copies.

import http from 'http';
import https from 'https';

/**
 * What happened to a message that could not be confirmed as sent:
 *   not_sent  Telegram never received it (no connection came up, or Telegram refused to take it for now)
 *   rejected  Telegram answered that it will not post it (bad text, missing rights, ...)
 *   unknown   the message went out, but no usable answer came back
 */
export type SendOutcome = 'not_sent' | 'rejected' | 'unknown';

export class TelegramSendError extends Error {
  /** ETELEGRAM for an answer from Telegram, EFATAL for a network problem (the names node-telegram-bot-api uses). */
  readonly code: string;
  constructor(
    message: string,
    readonly outcome: SendOutcome,
    readonly statusCode?: number,
    readonly retryAfterSeconds?: number
  ) {
    super(message);
    this.name = 'TelegramSendError';
    this.code = statusCode ? 'ETELEGRAM' : 'EFATAL';
  }
}

const API_BASE = () => process.env.TELEGRAM_API_BASE || 'https://api.telegram.org';
// A connection that is not up after this long is dropped and tried afresh; waiting longer rarely helps.
const CONNECT_TIMEOUT_MS = 5000;
const ANSWER_TIMEOUT_MS = 30000;
const MAX_ATTEMPTS = 6;
const PAUSE_BEFORE_ATTEMPT_MS = [0, 500, 1000, 2000, 4000, 8000];
const LONGEST_WAIT_TELEGRAM_MAY_ASK_FOR_S = 60;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// Same encoding node-telegram-bot-api sends: a form, with objects (reply_markup, ...) as JSON text.
function encodeForm(fields: Record<string, unknown>): string {
  const form = new URLSearchParams();
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined || value === null) continue;
    form.append(key, typeof value === 'object' ? JSON.stringify(value) : String(value));
  }
  return form.toString();
}

function post(url: URL, body: string): Promise<{ statusCode: number; text: string }> {
  return new Promise((resolve, reject) => {
    const client = url.protocol === 'http:' ? http : https;
    // Until the connection is up nothing of the message has left this machine. Once it is, the request is written
    // and may have reached Telegram, whatever happens next.
    let connected = false;
    let settled = false;
    const fail = (reason: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(connectTimer);
      reject(new TelegramSendError(reason, connected ? 'unknown' : 'not_sent'));
    };

    const request = client.request(
      url,
      {
        method: 'POST',
        agent: false, // a fresh connection for every message: an idle one may have been closed by the other side
        headers: { 'content-type': 'application/x-www-form-urlencoded', 'content-length': Buffer.byteLength(body) },
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('error', (err) => fail(`connection lost while reading the answer (${err.message})`));
        response.on('end', () => {
          if (settled) return;
          settled = true;
          clearTimeout(connectTimer);
          resolve({ statusCode: response.statusCode ?? 0, text: Buffer.concat(chunks).toString('utf8') });
        });
      }
    );
    const connectTimer = setTimeout(() => {
      if (!connected) request.destroy(new Error(`no connection within ${CONNECT_TIMEOUT_MS / 1000} s`));
    }, CONNECT_TIMEOUT_MS);
    request.on('socket', (socket) => {
      socket.once(url.protocol === 'http:' ? 'connect' : 'secureConnect', () => {
        connected = true;
        clearTimeout(connectTimer);
      });
    });
    request.setTimeout(CONNECT_TIMEOUT_MS + ANSWER_TIMEOUT_MS, () =>
      request.destroy(new Error(`no answer within ${ANSWER_TIMEOUT_MS / 1000} s`))
    );
    request.on('error', (err: NodeJS.ErrnoException) => fail(err.code ? `${err.code}: ${err.message}` : err.message));
    request.end(body);
  });
}

async function attempt(url: URL, body: string): Promise<unknown> {
  const { statusCode, text } = await post(url, body);
  let answer: any = null;
  try {
    answer = JSON.parse(text);
  } catch {
    // not JSON: handled below by status code
  }
  if (statusCode === 200 && answer?.ok) return answer.result;

  const description = answer?.description ?? text.replace(/\s+/g, ' ').slice(0, 120);
  if (statusCode === 429) {
    const wait = Number(answer?.parameters?.retry_after) || 1;
    throw new TelegramSendError(`${statusCode} ${description}`, 'not_sent', statusCode, wait);
  }
  // 502 and 503 come from Telegram's front door when it could not pass the request on.
  if (statusCode === 502 || statusCode === 503) {
    throw new TelegramSendError(`${statusCode} ${description}`, 'not_sent', statusCode);
  }
  if (statusCode >= 400 && statusCode < 500) {
    throw new TelegramSendError(`${statusCode} ${description}`, 'rejected', statusCode);
  }
  throw new TelegramSendError(`${statusCode} ${description}`, 'unknown', statusCode);
}

/**
 * Sends one message and resolves with Telegram's message object, like bot.sendMessage.
 *
 * A message is sent again only when it is certain that Telegram did not take the previous try: the connection never
 * came up, or Telegram answered "not now" (429, 502, 503). After an unclear failure (the message went out and no
 * answer came back) it is NOT sent again, because Telegram may have posted it; the error says so.
 *
 * `bot` is the node-telegram-bot-api instance (its token is used) or the token itself.
 */
export async function sendTelegramMessage(
  bot: object | string,
  chatId: number | string,
  text: string,
  options: Record<string, unknown> = {}
): Promise<any> {
  const token = typeof bot === 'string' ? bot : (bot as { token?: unknown } | null)?.token;
  if (typeof token !== 'string' || !token) throw new TelegramSendError('no bot token to send with', 'not_sent');
  const url = new URL(`${API_BASE()}/bot${token}/sendMessage`);
  const body = encodeForm({ ...options, chat_id: chatId, text });

  let lastError: TelegramSendError | null = null;
  for (let attemptNumber = 1; attemptNumber <= MAX_ATTEMPTS; attemptNumber++) {
    const pause =
      lastError?.retryAfterSeconds !== undefined
        ? Math.min(lastError.retryAfterSeconds, LONGEST_WAIT_TELEGRAM_MAY_ASK_FOR_S) * 1000
        : PAUSE_BEFORE_ATTEMPT_MS[attemptNumber - 1];
    if (pause > 0) await sleep(pause);
    try {
      const result = await attempt(url, body);
      if (attemptNumber > 1) console.log(`[telegram] message delivered on try ${attemptNumber}.`);
      return result;
    } catch (err) {
      const error = err instanceof TelegramSendError ? err : new TelegramSendError(String((err as Error)?.message ?? err), 'unknown');
      if (error.outcome !== 'not_sent') {
        if (error.outcome === 'unknown') {
          error.message = `${error.message}; the message went out without an answer and is not sent again, it may have been posted`;
        }
        throw error;
      }
      lastError = error;
      if (attemptNumber < MAX_ATTEMPTS) {
        console.log(`[telegram] message not delivered (${error.message}), trying again (${attemptNumber} of ${MAX_ATTEMPTS} tries used).`);
      }
    }
  }
  throw new TelegramSendError(`message not delivered after ${MAX_ATTEMPTS} tries: ${lastError?.message}`, 'not_sent', lastError?.statusCode);
}
