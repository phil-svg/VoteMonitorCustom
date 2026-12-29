// This file is the same in every monitor bot repository that uses it (GeneralCurveSwapMonitor, scrvUSDbot,
// crvUSD_Monitor, ResupplyMonitor, yieldbasis_monitor, CurveProposalNotify, VoteMonitorCustom).
// Each repository keeps its own copy and depends on none of the others; when you fix something here,
// apply the same fix to the other copies.

/**
 * Makes the bot exit when something fails that nobody handles: a failed startup, an error thrown in a timer,
 * a rejected promise without a catch. Whatever runs the bot can then start a fresh process, which continues
 * where the old one stopped.
 *
 * It is explicit because it is not guaranteed otherwise: depending on how a script is loaded, such an error
 * may only be printed while the process stays up, half-started.
 */
export function exitOnFatalError(name: string): void {
  let exiting = false;
  const fatal = (kind: string) => (err: unknown) => {
    if (exiting) return;
    exiting = true;
    console.error(`[${name}] ${kind}; exiting so that a fresh process is started:`, err);
    // a moment for the log lines to be written
    setTimeout(() => process.exit(1), 300);
  };
  process.on('uncaughtException', fatal('uncaught exception'));
  process.on('unhandledRejection', fatal('unhandled promise rejection'));
}
