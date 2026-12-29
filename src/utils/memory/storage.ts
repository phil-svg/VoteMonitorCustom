import fs from 'fs';
import { stateFile } from '../../shared/index.js';

// Which votes were already announced. These files change while the bot runs, so they live in state/ (outside
// the repository) and survive updates and restarts.
const FILE_PATH = stateFile('notified_ids.json');
const FILE_PATH_PASSED_VOTES = stateFile('notified_ids_passed_votes.json');

function read(file: string): number[] {
  if (!fs.existsSync(file)) return [];
  return JSON.parse(fs.readFileSync(file, 'utf-8'));
}

// written via a temp file, so a restart in the middle of a write cannot leave a broken list
function write(file: string, ids: number[]): void {
  fs.mkdirSync(stateFile('.'), { recursive: true });
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(ids));
  fs.renameSync(`${file}.tmp`, file);
}

export function getNotifiedIds(): number[] {
  return read(FILE_PATH);
}

export function storeNotifiedId(id: number): void {
  const ids = getNotifiedIds();
  ids.push(id);
  write(FILE_PATH, ids);
}

export function getNotifiedIdsPassedVotes(): number[] {
  return read(FILE_PATH_PASSED_VOTES);
}

export function storeNotifiedIdPassedVotes(id: number): void {
  const ids = getNotifiedIdsPassedVotes();
  ids.push(id);
  write(FILE_PATH_PASSED_VOTES, ids);
}

/**
 * A bot that starts without these lists (new machine, lost state folder) knows nothing about what was already
 * announced, and would post every vote of the last weeks again. Instead it starts quietly: the caller hands in
 * what must count as "already announced", and only what happens from then on is posted.
 */
export function isFirstRunForNewVotes(): boolean {
  return !fs.existsSync(FILE_PATH);
}

export function isFirstRunForPassedVotes(): boolean {
  return !fs.existsSync(FILE_PATH_PASSED_VOTES);
}

export function startNotifiedIdsWith(ids: number[]): void {
  write(FILE_PATH, ids);
}

export function startNotifiedIdsPassedVotesWith(ids: number[]): void {
  write(FILE_PATH_PASSED_VOTES, ids);
}
