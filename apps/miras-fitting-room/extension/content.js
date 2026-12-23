/* Mira's Fitting Room — content script.
   Adds a small "Try it on with Mira" button under large product photos. */

(() => {
  const HOST_CLASS = 'mira-tryon-host';
  const MARK = 'data-mira-button';
  let scanTimer = null;

  function isBigPhoto(img) {
    const rect = img.getBoundingClientRect();
    if (rect.width < 200 || rect.height < 180) return false;
    const ratio = rect.width / Math.max(rect.height, 1);
    return ratio > 0.45 && ratio < 2.4;
  }

  function makeHost(img) {
    const host = document.createElement('div');
    host.className = HOST_CLASS;
    host.setAttribute(MARK, '1');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'mira-tryon-btn';
    button.innerHTML = '<span class="mira-tryon-dot" aria-hidden="true"></span>Try it on with Mira';
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const url = img.currentSrc || img.src;
      if (!url) return;
      button.disabled = true;
      button.textContent = 'Opening the fitting room…';
      try {
        chrome.runtime.sendMessage({ type: 'mira:open', imageUrl: url }, () => {
          // Re-enable after a moment; the panel opens on its own.
          window.setTimeout(() => {
            button.disabled = false;
            button.innerHTML = '<span class="mira-tryon-dot" aria-hidden="true"></span>Try it on with Mira';
          }, 2500);
        });
      } catch {
        button.disabled = false;
      }
    });
    host.appendChild(button);
    return host;
  }

  function scan() {
    scanTimer = null;
    if (!document.body) return;
    const candidates = Array.from(document.querySelectorAll('img'))
      .filter((img) => !img.closest(`.${HOST_CLASS}`) && !img.hasAttribute(MARK) && img.getAttribute('aria-hidden') !== 'true')
      .filter((img) => Boolean(img.currentSrc || img.src))
      .filter(isBigPhoto)
      .sort((a, b) => {
        const ra = a.getBoundingClientRect();
        const rb = b.getBoundingClientRect();
        return rb.width * rb.height - ra.width * ra.height;
      })
      .slice(0, 4);

    for (const img of candidates) {
      const anchor = img.closest('a');
      const target = anchor && anchor.parentElement ? anchor : img;
      if (!target.parentElement) continue;
      img.setAttribute(MARK, '1');
      target.insertAdjacentElement('afterend', makeHost(img));
    }
  }

  function schedule() {
    if (scanTimer !== null) return;
    scanTimer = window.setTimeout(scan, 400);
  }

  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      if (mutation.addedNodes.length > 0) {
        schedule();
        break;
      }
    }
  });

  schedule();
  observer.observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener('load', schedule, { once: true });
})();
