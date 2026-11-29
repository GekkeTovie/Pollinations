// The native quit dialog's detail, used only when the renderer cannot host the app's own dialog.
//
// Ordinary turns checkpoint provider state as they work and resume from their latest saved step on
// the next launch. A SPONSORED run does not: its compute grant lives only in the process that
// accepted it, and the shutdown handler reports it failed. Before 2026-10-23 this dialog promised
// every interrupted turn would "continue automatically", which was false for those runs.

const RESUMES =
  'The next time you open Freebuff, interrupted turns continue automatically from their latest ' +
  'saved step. Completed steps, conversation context, and changes already written to your files are kept.'

/** @param {readonly string[]} sponsoredRuns the advertiser of each unsettled sponsored run */
function quitDialogDetail(sponsoredRuns = []) {
  if (sponsoredRuns.length === 0) return `Quitting stops the agents now. ${RESUMES}`
  const ends =
    sponsoredRuns.length === 1
      ? `Quitting ends ${sponsoredRuns[0]}’s sponsored task, and it won’t resume.`
      : `Quitting ends ${sponsoredRuns.length} sponsored tasks, and they won’t resume.`
  return (
    `${ends} Any other agents stop too; their interrupted turns continue the next time you open ` +
    'Freebuff. Changes already written to your files are kept.'
  )
}

module.exports = { quitDialogDetail }
