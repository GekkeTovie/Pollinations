// The browser's explicit return button only raises the app. Authentication still
// comes from the device-code poll; the link never accepts credentials or a target.
function createSignInLinkHandler(surface) {
  let ready = false
  let pending = false
  const flush = () => {
    if (!ready || !pending) return
    pending = false
    surface()
  }
  return {
    handle(value) {
      if (value !== 'freebuff://auth/complete') return false
      pending = true
      flush()
      return true
    },
    // macOS delivers open-url before the first window exists on a cold launch.
    ready() {
      ready = true
      flush()
    },
  }
}

module.exports = { createSignInLinkHandler }
