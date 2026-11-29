// URLs carry only immutable identifiers, never code, paths, hosts, or credentials.
function parseLabLink(value) {
  try {
    const url = new URL(value)
    if (
      url.protocol !== 'freebuff:' ||
      url.hostname !== 'agentic-lab' ||
      !['', '/'].includes(url.pathname) ||
      url.username ||
      url.password ||
      url.port ||
      url.hash ||
      [...url.searchParams.keys()].length !== 3
    )
      return null
    const ref = Object.fromEntries(url.searchParams)
    return Object.keys(ref).length === 3 &&
      /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(ref.skillId ?? '') &&
      ref.skillId.length <= 120 &&
      /^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(ref.version ?? '') &&
      ref.version.length <= 80 &&
      /^sha256:[a-f0-9]{64}$/.test(ref.sha256 ?? '')
      ? ref
      : null
  } catch {
    return null
  }
}
module.exports = { parseLabLink }
