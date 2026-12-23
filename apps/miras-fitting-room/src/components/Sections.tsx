import { ScissorsMark } from './Marks';

const REPO = 'https://github.com/GekkeTovie/miras-fitting-room';
const QUEST = 'https://github.com/pollinations/pollinations/issues/23943';

export default function Sections() {
  return (
    <>
      <section className="band how" aria-labelledby="how-title">
        <div className="wrap">
          <p className="eyebrow">Behind the curtain</p>
          <h2 id="how-title">How Mira fits you</h2>
          <div className="how-grid">
            <article className="how-card">
              <span className="how-num">1</span>
              <h3>Bring the garment and you</h3>
              <p>
                Pick a product photo and a photo of yourself. Both are resized in your browser and kept there. Nothing is
                uploaded until you press the button.
              </p>
            </article>
            <article className="how-card">
              <span className="how-num">2</span>
              <h3>Mira drapes it onto your photo</h3>
              <p>
                Pollinations edits the pair with the quest-credit model <code>microsoft/mai-image-2.7-flash</code>, keeping
                your face, pose and background. No other server sits in between.
              </p>
            </article>
            <article className="how-card">
              <span className="how-num">3</span>
              <h3>An honest note, kindly put</h3>
              <p>
                Mira reads the try-on and writes two sentences, a fit score out of ten and one practical tip. She would
                rather save you a return than sell you a dress.
              </p>
            </article>
          </div>
          <ScissorsMark className="scissors-line" />
        </div>
      </section>

      <section className="band shop" aria-labelledby="shop-title">
        <div className="wrap shop-inner">
          <div className="shop-copy">
            <p className="eyebrow">Take Mira shopping</p>
            <h2 id="shop-title">A fitting room in your toolbar</h2>
            <p>
              The Chrome extension puts a <em>&ldquo;Try it on with Mira&rdquo;</em> button under product photos. Click it on
              a shop page and Mira&rsquo;s fitting room slides open in the browser side panel, with the product already on
              the hanger.
            </p>
            <ol className="steps">
              <li>
                <strong>Download the folder.</strong> Grab <code>extension/</code> from the repository.
              </li>
              <li>
                <strong>Open <code>chrome://extensions</code>.</strong> Turn on Developer mode, then choose &ldquo;Load
                unpacked&rdquo; and pick the folder.
              </li>
              <li>
                <strong>Visit any product page.</strong> Click the button under the main photo, add your own photo, and sign
                in from the panel.
              </li>
            </ol>
            <p className="small-print">
              The extension lives beside the web demo in the same repository and uses the same Pollinations models. It is
              not listed in the Chrome Web Store yet.
            </p>
            <div className="btn-row">
              <a className="btn btn-ghost" href={`${REPO}/blob/main/extension/README.md`} target="_blank" rel="noreferrer">
                Extension setup guide
              </a>
              <a className="btn btn-ghost" href={REPO} target="_blank" rel="noreferrer">
                Source on GitHub
              </a>
            </div>
          </div>
          <div className="shop-visual" aria-hidden="true">
            <div className="mock-browser">
              <div className="mock-bar">
                <span />
                <span />
                <span />
                <small>shop.example / linen-jacket</small>
              </div>
              <div className="mock-body">
                <div className="mock-photo">
                  <span>Jacket</span>
                </div>
                <div className="mock-btn">
                  <span className="mock-btn-dot" /> Try it on with Mira
                </div>
              </div>
            </div>
            <div className="mock-panel">
              <span className="mock-panel-tag">Mira&rsquo;s panel</span>
              <div className="mock-panel-photo" />
              <div className="mock-panel-line" />
              <div className="mock-panel-line short" />
            </div>
          </div>
        </div>
      </section>

      <section className="band open" aria-labelledby="open-title">
        <div className="wrap open-inner">
          <div>
            <p className="eyebrow">Open for the community</p>
            <h2 id="open-title">Steal Mira&rsquo;s prompt, add your garments</h2>
            <p>
              The try-on prompt is a plain text template, the fit words are three short phrases, and the whole set is in
              one markdown file with an MIT licence. Use it in your own shop tool, translate it, add a garment we missed,
              or sharpen the wording for a fabric that keeps coming out wrong.
            </p>
            <ul className="open-list">
              <li>
                <a href={`${REPO}/blob/main/community/tryon-prompts.md`} target="_blank" rel="noreferrer">
                  community/tryon-prompts.md
                </a>{' '}
                — the image prompt, the three fits, the garment phrases and Mira&rsquo;s system prompt.
              </li>
              <li>
                <a href={`${REPO}/tree/main/extension`} target="_blank" rel="noreferrer">
                  extension/
                </a>{' '}
                — the Manifest V3 extension, with its own step-by-step README.
              </li>
              <li>
                <a href={`${REPO}/tree/main/src/engine`} target="_blank" rel="noreferrer">
                  src/engine/
                </a>{' '}
                — the Pollinations client, sign-in and prompt code, with tests.
              </li>
            </ul>
          </div>
          <div className="open-card">
            <p className="open-card-title">Fitting-room rules</p>
            <ul>
              <li>Your photos are never stored on a server of ours. There is no server of ours.</li>
              <li>Sign-in uses Pollinations Pay; your key lives in this tab only.</li>
              <li>Trial notes come from Mira&rsquo;s local shop notebook: no AI call, no picture, no sign-in.</li>
              <li>The rail keeps six fittings in this browser. Empty it any time.</li>
              <li>One small local screen stops hateful or explicit notes before they reach a model.</li>
            </ul>
          </div>
        </div>
      </section>
    </>
  );
}

export { REPO, QUEST };
