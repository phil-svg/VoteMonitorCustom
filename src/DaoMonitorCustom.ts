import { EventEmitter } from 'events';
import { botEnv, exitOnFatalError } from './shared/index.js';
import { formatPassedVoteData, formatProposalData, telegramBotMain } from './utils/telegram/TelegramBot.js';
import { fetchLast25Proposal } from './utils/subgraph/Proposal.js';
import {
  getNotifiedIds,
  getNotifiedIdsPassedVotes,
  isFirstRunForNewVotes,
  isFirstRunForPassedVotes,
  startNotifiedIdsPassedVotesWith,
  startNotifiedIdsWith,
  storeNotifiedId,
  storeNotifiedIdPassedVotes,
} from './utils/memory/storage.js';
import { checkIfVoteGotDenied, checkIfVotePassed, sleep } from './utils/helper.js';

console.clear();

// A failed startup or an unhandled error ends the process (see src/shared/FatalErrors.ts).
exitOnFatalError('DaoMonitorCustom');

// Telegram environment: the test groups unless BOT_ENV=prod is set (see src/shared/BotEnv.ts).
const ENV = botEnv();

const eventEmitter = new EventEmitter();

async function fetchAndNotify_New_Votes() {
  const reversedProposals = await fetchLast25Proposal();
  if (!reversedProposals) return;
  const lastProposals = [...reversedProposals.proposals].reverse();

  if (isFirstRunForNewVotes()) {
    // No record of what was announced before: votes older than two hours count as announced, newer ones are posted.
    const twoHoursAgo = Math.floor(Date.now() / 1000) - 2 * 60 * 60;
    const known = lastProposals.filter((proposal) => proposal.start_date < twoHoursAgo).map((p) => Number(p.vote_id));
    startNotifiedIdsWith(known);
    console.log(`no list of announced votes found: starting quietly, ${known.length} existing votes are not announced again`);
  }

  const notifiedIds = getNotifiedIds();

  for (const proposal of lastProposals) {
    if (notifiedIds.includes(Number(proposal.vote_id))) continue;

    if (typeof proposal.metadata !== 'string' || proposal.metadata.length < 5) continue;

    // if (proposal.metadata.includes('Add a gauge')) continue; // Don't print Gauge Votes

    const formattedProposal = await formatProposalData(proposal, proposal.metadata);
    eventEmitter.emit('newMessage', formattedProposal);

    storeNotifiedId(Number(proposal.vote_id));
    await sleep(1000); // Wait for 1 seconds
  }
}

async function fetchAndNotify_Passed_Votes() {
  const reversedProposals = await fetchLast25Proposal();
  if (!reversedProposals) return;
  const lastProposals = [...reversedProposals.proposals].reverse();

  if (isFirstRunForPassedVotes()) {
    // No record of what was announced before: votes that are already decided count as announced.
    const decided: number[] = [];
    for (const proposal of lastProposals) {
      if ((await checkIfVotePassed(proposal)) || (await checkIfVoteGotDenied(proposal))) decided.push(Number(proposal.vote_id));
    }
    startNotifiedIdsPassedVotesWith(decided);
    console.log(`no list of announced results found: starting quietly, ${decided.length} decided votes are not announced again`);
  }

  const notifiedIds = getNotifiedIdsPassedVotes();

  for (const proposal of lastProposals) {
    if (notifiedIds.includes(Number(proposal.vote_id))) continue;

    if (typeof proposal.metadata !== 'string' || proposal.metadata.length < 5) continue;

    // if (proposal.metadata.includes('Add a gauge')) continue; // Don't print Gauge Votes

    const formattedPassedVote = await formatPassedVoteData(proposal, proposal.metadata);
    if (formattedPassedVote === 'denied') {
      storeNotifiedIdPassedVotes(Number(proposal.vote_id));
      continue;
    }
    if (formattedPassedVote) {
      storeNotifiedIdPassedVotes(Number(proposal.vote_id));
      eventEmitter.emit('newMessage', formattedPassedVote);
    }
    await sleep(1000); // Wait for 1 seconds
  }
}

async function main() {
  await telegramBotMain(ENV, eventEmitter);

  await fetchAndNotify_New_Votes();
  await fetchAndNotify_Passed_Votes();

  setInterval(async () => {
    await fetchAndNotify_New_Votes();
    await fetchAndNotify_Passed_Votes();
  }, 60000);

  console.log('iteration complete, waiting for next cycle');
}

await main();
