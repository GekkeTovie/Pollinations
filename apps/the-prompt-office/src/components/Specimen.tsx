import { SPECIMEN } from '../data/specimen';
import { Stamp } from './Art';

/** The hand-written training specimen. Zero network calls, clearly labelled. */
export function Specimen() {
  const v = SPECIMEN.verdict;
  return (
    <section className="specimen" aria-labelledby="specimen-title">
      <div className="specimen__flag">
        <span className="specimen__dot" aria-hidden="true" />
        {SPECIMEN.label}
      </div>
      <article className="memo memo--specimen">
        <header className="memo__head">
          <div>
            <p className="memo__kicker">Ministry of Good Output · Training copy</p>
            <p className="memo__ref">Ref {SPECIMEN.assignmentRef}</p>
          </div>
          <span className="memo__day">Monday</span>
        </header>
        <dl className="memo__meta">
          <div>
            <dt>To</dt>
            <dd>{SPECIMEN.to}</dd>
          </div>
          <div>
            <dt>From</dt>
            <dd>{SPECIMEN.from}</dd>
          </div>
          <div className="memo__meta-wide">
            <dt>Re</dt>
            <dd>
              <h3 id="specimen-title" className="memo__specimen-title">
                {SPECIMEN.title}
              </h3>
            </dd>
          </div>
        </dl>
        <p className="memo__brief">
          The break-room toaster has filed a grievance. You blamed it for a burnt crumpet. Write a written apology to
          the toaster and win back its cooperation.
        </p>
        <div className="memo__rules">
          <p className="memo__subhead">Hard rules</p>
          <ol className="rules">
            <li>Exactly three lines.</li>
            <li>No word longer than eight letters.</li>
            <li>Tone: sincere.</li>
          </ol>
        </div>
        <div className="typewriter typewriter--specimen" aria-label="Specimen submission">
          {SPECIMEN.clerkDraft.split('\n').map((line, index) => (
            <p key={index}>{line}</p>
          ))}
        </div>
      </article>

      <article className="verdict verdict--specimen" aria-label="Specimen review from Director ORACLE-9">
        <header className="verdict__head">
          <div>
            <p className="verdict__kicker">From the desk of Director ORACLE-9 · specimen grading</p>
            <h3 className="verdict__title">Monday&rsquo;s memo · {SPECIMEN.title}</h3>
          </div>
          <span className="verdict__score" aria-label={`Specimen score ${v.score} out of 10`}>
            <strong>{v.score}</strong>
            <span>/10</span>
          </span>
        </header>
        <div className="verdict__stamps">
          <Stamp label="Filed — accepted" tone="green" animated />
          <span className="verdict__remark">&ldquo;{v.remark}&rdquo;</span>
        </div>
        <p className="verdict__review">{v.review}</p>
        <p className="verdict__hint">Tomorrow&rsquo;s teaser: {v.nextAssignmentHint}</p>
      </article>
      <p className="specimen__foot">
        In the live office, Director ORACLE-9 writes reviews like this with <code>openai/gpt-5.4-nano</code> on
        Pollinations, billed to the clerk&rsquo;s own balance. This specimen was typed by hand for the training folder.
      </p>
    </section>
  );
}
