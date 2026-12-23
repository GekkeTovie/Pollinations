import { useState } from 'react';
import type { AuthSession } from '../engine/oauth';
import { OraclePortrait } from './Art';
import { Specimen } from './Specimen';

export function Landing({
  auth,
  onClockIn,
  onSignIn,
}: {
  auth: AuthSession | null;
  onClockIn: () => void;
  onSignIn: () => void;
}) {
  const [specimenOpen, setSpecimenOpen] = useState(false);

  return (
    <main id="main" className="landing">
      <section className="hero" aria-labelledby="hero-title">
        <div className="hero__copy">
          <p className="eyebrow">Quest #23938 · Role reversal</p>
          <h2 id="hero-title" className="hero__title">
            The computers got promoted.
            <span className="hero__title-em"> You got the desk.</span>
          </h2>
          <p className="hero__lede">
            It is 1974. The third floor of the Ministry of Good Output runs on a mainframe called{' '}
            <strong>Director ORACLE-9</strong>, and you are its junior prompt clerk. Each morning a memo lands in your
            tray: an absurd task, a hard rule, a KPI. You write. The Director marks it in red pen.
          </p>
          <ul className="hero__points">
            <li>Five memos make a week, Monday to Friday.</li>
            <li>Meet every rule or the Director sends it back. You get one revision.</li>
            <li>Friday earns you a quarterly performance review that quotes your own words.</li>
          </ul>
          <div className="hero__actions">
            <button type="button" className="btn btn--primary btn--big" onClick={onClockIn}>
              Clock in
            </button>
            <button
              type="button"
              className="btn btn--ghost btn--big"
              aria-expanded={specimenOpen}
              aria-controls="specimen-panel"
              onClick={() => setSpecimenOpen((open) => !open)}
            >
              {specimenOpen ? 'Put the specimen away' : 'Read the specimen memo'}
            </button>
          </div>
          <p className="hero__fine">
            {auth
              ? 'You are on the payroll. Clock in and the Director will read your first memo.'
              : 'Live marking is paid from your own Pollinations balance; Quest credit works. You sign in when you submit. The hand-written specimen needs no account.'}
          </p>
          {!auth && (
            <p className="hero__fine hero__fine--signin">
              Already have a Pollinations account?{' '}
              <button type="button" className="link-btn" onClick={onSignIn}>
                Sign in with Pollinations
              </button>
              .
            </p>
          )}
        </div>

        <figure className="hero__portrait-card">
          <div className="hero__frame">
            <OraclePortrait />
          </div>
          <figcaption className="hero__caption">
            <span className="hero__caption-name">Director ORACLE-9</span>
            <span className="hero__caption-role">Line manager · Promoted 1974</span>
          </figcaption>
          <p className="hero__pinned">
            &ldquo;A machine never sleeps, clerk. Neither does your in-tray.&rdquo;
          </p>
        </figure>
      </section>

      {specimenOpen && (
        <div id="specimen-panel" className="landing__specimen">
          <Specimen />
        </div>
      )}

      <section className="cast" aria-labelledby="cast-title">
        <h2 id="cast-title" className="section-title">
          The third floor
        </h2>
        <div className="cast__grid">
          <article className="cast-card">
            <span className="cast-card__badge cast-card__badge--orange" aria-hidden="true">
              O9
            </span>
            <h3>Director ORACLE-9</h3>
            <p className="cast-card__role">Mainframe · Management</p>
            <p>Marks your work out of ten, quotes your own lines back at you, and never forgets a broken rule.</p>
          </article>
          <article className="cast-card">
            <span className="cast-card__badge cast-card__badge--green" aria-hidden="true">
              D
            </span>
            <h3>Doris from HR</h3>
            <p className="cast-card__role">Tea trolley · Memos</p>
            <p>Knows what is in the soup, who owns the pigeon, and why step 4 of Brenda&rsquo;s card is non-negotiable.</p>
          </article>
          <article className="cast-card">
            <span className="cast-card__badge cast-card__badge--mustard" aria-hidden="true">
              BC
            </span>
            <h3>The building computer</h3>
            <p className="cast-card__role">Notice board · All terminals</p>
            <p>Posts on the notice board, monitors the lift, and reports that all terminals remain calm.</p>
          </article>
        </div>
      </section>

      <section className="shift" aria-labelledby="shift-title">
        <h2 id="shift-title" className="section-title">
          How a shift works
        </h2>
        <ol className="shift__steps">
          <li className="shift-step">
            <span className="shift-step__no">1</span>
            <div>
              <h3>Read the memo</h3>
              <p>Task, hard rules and KPI. You may send one memo back for clarification.</p>
            </div>
          </li>
          <li className="shift-step">
            <span className="shift-step__no">2</span>
            <div>
              <h3>Type your deliverable</h3>
              <p>On form 3B/12. Your draft stays in this browser, even across a sign-in.</p>
            </div>
          </li>
          <li className="shift-step">
            <span className="shift-step__no">3</span>
            <div>
              <h3>Submit to Director ORACLE-9</h3>
              <p>Accepted memos are filed and earn Brownie Points. Returned memos get one revision.</p>
            </div>
          </li>
          <li className="shift-step">
            <span className="shift-step__no">4</span>
            <div>
              <h3>Face the quarterly review</h3>
              <p>After Friday, the Director looks back at all five days and decides if you are promoted.</p>
            </div>
          </li>
        </ol>
      </section>
    </main>
  );
}
