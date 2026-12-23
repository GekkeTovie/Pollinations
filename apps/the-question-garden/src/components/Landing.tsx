import { useState, type FormEvent } from 'react';
import { SEED_TOPICS, type SeedTopic } from '../engine/seeds';
import type { Pressing } from '../engine/session';
import { AhaIcon, FlowerEmblem, QuillPortrait } from './Emblems';

interface LandingProps {
  pressings: Pressing[];
  onSowSeed: (seed: SeedTopic) => void;
  onSowCustom: (title: string) => void;
  onSowHomework: (title: string, text: string) => void;
}

const TOPIC_IDEAS = ['How do tides work?', 'Why do we dream?', 'What is a metaphor?'];

function scrollToSeeds(): void {
  const el = document.getElementById('seeds');
  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

export default function Landing({ pressings, onSowSeed, onSowCustom, onSowHomework }: LandingProps) {
  const [ownTitle, setOwnTitle] = useState('');
  const [ownError, setOwnError] = useState<string | null>(null);
  const [hwTitle, setHwTitle] = useState('');
  const [hwText, setHwText] = useState('');
  const [hwError, setHwError] = useState<string | null>(null);
  const [showHomework, setShowHomework] = useState(false);

  function submitOwn(event: FormEvent) {
    event.preventDefault();
    if (ownTitle.trim().length < 3) {
      setOwnError('Give your topic a few words so Quill knows what to ask about.');
      return;
    }
    setOwnError(null);
    onSowCustom(ownTitle);
  }

  function submitHomework(event: FormEvent) {
    event.preventDefault();
    if (hwText.trim().length < 20) {
      setHwError('Paste at least a sentence or two of the homework text (20 characters or more).');
      return;
    }
    setHwError(null);
    onSowHomework(hwTitle, hwText);
  }

  return (
    <div className="landing">
      <section className="hero" aria-labelledby="hero-title">
        <div className="hero-copy">
          <p className="kicker">
            <span className="kicker-line" aria-hidden="true" />
            A Socratic greenhouse &middot; built for Pollinations quest #23941
          </p>
          <h1 id="hero-title" className="hero-title">
            Bring a question.
            <br />
            Leave with a <em>better</em> one.
          </h1>
          <p className="hero-lede">
            Quill is an old gardener who teaches in a walled greenhouse at dusk. He never hands you an
            answer. He asks one careful question at a time, and your own thinking does the rest.
          </p>
          <div className="hero-actions">
            <button type="button" className="btn btn-primary btn-large" onClick={scrollToSeeds}>
              Choose a seed packet
            </button>
            <span className="hero-note">No sign-in to start &middot; two free trial turns</span>
          </div>
          <ol className="hero-steps" aria-label="How a lesson grows">
            <li>
              <span className="step-no">1</span>
              <span>
                <strong>Sow.</strong> Pick a topic or bring your homework.
              </span>
            </li>
            <li>
              <span className="step-no">2</span>
              <span>
                <strong>Answer.</strong> Write on a slip. Quill replies with one question.
              </span>
            </li>
            <li>
              <span className="step-no">3</span>
              <span>
                <strong>Harvest.</strong> After four questions, say what you worked out in your own words.
              </span>
            </li>
          </ol>
        </div>

        <aside className="quill-card" aria-label="Meet Quill">
          <div className="quill-frame">
            <QuillPortrait />
            <span className="pressed-corner pressed-corner-tl" aria-hidden="true" />
            <span className="pressed-corner pressed-corner-br" aria-hidden="true" />
          </div>
          <div className="quill-caption">
            <p className="quill-name">Quill</p>
            <p className="quill-role">Gardener-tutor, keeper of the glasshouse</p>
            <p className="quill-quote">
              &ldquo;I have never given an answer in my life. I have asked ten thousand questions, and every
              one of them grew something.&rdquo;
            </p>
            <ul className="quill-facts">
              <li>Never explains</li>
              <li>Never marks you right or wrong</li>
              <li>One question per turn, checked by a strict guard</li>
            </ul>
          </div>
        </aside>
      </section>

      <section id="seeds" className="seeds" aria-labelledby="seeds-title">
        <div className="section-head">
          <h2 id="seeds-title" className="section-title">
            Pick a seed packet
          </h2>
          <p className="section-sub">
            Every packet opens with a hand-written first question from Quill. Pick one and start thinking.
          </p>
        </div>
        <div className="seed-grid">
          {SEED_TOPICS.map((seed, index) => (
            <button
              key={seed.id}
              type="button"
              className="seed-packet"
              onClick={() => onSowSeed(seed)}
              aria-label={`Sow the seed ${seed.title}`}
            >
              <span className="packet-strip" aria-hidden="true">
                <span>SEED No. {String(index + 1).padStart(2, '0')}</span>
                <span>{seed.flower === 'rose' ? 'Poetry' : seed.flower === 'poppy' ? 'Earth' : seed.flower === 'clover' ? 'Numbers' : seed.flower === 'fern' ? 'Living things' : seed.flower === 'cornflower' ? 'Physics' : 'Algebra'}</span>
              </span>
              <span className="packet-emblem">
                <FlowerEmblem kind={seed.flower} size={48} />
              </span>
              <span className="packet-title">{seed.title}</span>
              <span className="packet-blurb">{seed.blurb}</span>
              <span className="packet-promise">{seed.promise}</span>
              <span className="packet-go">
                Sow this seed <span aria-hidden="true">&rarr;</span>
              </span>
            </button>
          ))}
        </div>
      </section>

      <section className="plant-own" aria-labelledby="own-title">
        <h2 id="own-title" className="section-title">
          Or plant something of your own
        </h2>
        <div className="own-grid">
          <form className="own-card" onSubmit={submitOwn} noValidate>
            <h3>Plant your own topic</h3>
            <p className="own-hint">A curiosity, a muddle, a thing you have never quite understood.</p>
            <label className="field-label" htmlFor="own-topic">
              Your topic
            </label>
            <input
              id="own-topic"
              className="text-input"
              type="text"
              value={ownTitle}
              maxLength={120}
              placeholder="e.g. How do tides work?"
              onChange={(event) => setOwnTitle(event.target.value)}
            />
            <div className="chip-row" aria-label="Topic ideas">
              {TOPIC_IDEAS.map((idea) => (
                <button key={idea} type="button" className="chip" onClick={() => setOwnTitle(idea)}>
                  {idea}
                </button>
              ))}
            </div>
            {ownError ? (
              <p className="field-error" role="alert">
                {ownError}
              </p>
            ) : null}
            <button type="submit" className="btn btn-secondary">
              Sow my topic
            </button>
          </form>

          <div className="own-card">
            <h3>Bring your homework</h3>
            <p className="own-hint">
              Paste the question or a short passage. Quill asks about it; he never writes it for you.
            </p>
            {showHomework ? (
              <form onSubmit={submitHomework} noValidate>
                <label className="field-label" htmlFor="hw-title">
                  Title (optional)
                </label>
                <input
                  id="hw-title"
                  className="text-input"
                  type="text"
                  value={hwTitle}
                  maxLength={100}
                  placeholder="e.g. The water cycle"
                  onChange={(event) => setHwTitle(event.target.value)}
                />
                <label className="field-label" htmlFor="hw-text">
                  Homework text
                </label>
                <textarea
                  id="hw-text"
                  className="text-input text-area"
                  rows={4}
                  value={hwText}
                  maxLength={2400}
                  placeholder="Paste your assignment or a passage here..."
                  onChange={(event) => setHwText(event.target.value)}
                />
                {hwError ? (
                  <p className="field-error" role="alert">
                    {hwError}
                  </p>
                ) : null}
                <button type="submit" className="btn btn-secondary">
                  Bring it to Quill
                </button>
              </form>
            ) : (
              <button type="button" className="btn btn-secondary" onClick={() => setShowHomework(true)}>
                Open the homework tray
              </button>
            )}
          </div>
        </div>
      </section>

      {pressings.length > 0 ? (
        <section className="pressings" aria-labelledby="pressings-title">
          <h2 id="pressings-title" className="section-title">
            Your pressing book
          </h2>
          <p className="section-sub">Takeaways you wrote in your own words. They stay in this browser.</p>
          <ul className="pressing-list">
            {pressings.slice(0, 4).map((pressing) => (
              <li key={pressing.id} className="pressing-card">
                <span className="pressing-flower" aria-hidden="true">
                  <FlowerEmblem kind="clover" size={28} />
                </span>
                <div>
                  <p className="pressing-topic">{pressing.topicTitle}</p>
                  <p className="pressing-text">&ldquo;{pressing.takeaway}&rdquo;</p>
                  <p className="pressing-meta">
                    {new Date(pressing.plantedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}{' '}
                    &middot; {pressing.questionsAsked} questions &middot; {pressing.ahas} aha{pressing.ahas === 1 ? '' : 's'}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="promise" aria-label="A promise from the greenhouse">
        <div className="promise-inner">
          <p className="promise-mark" aria-hidden="true">
            <AhaIcon size={28} />
          </p>
          <blockquote>
            <p>
              &ldquo;An answer closes a door. A question opens a window. I am only here to keep the windows
              open and the kettle warm.&rdquo;
            </p>
            <footer>&mdash; Quill, in the glasshouse at dusk</footer>
          </blockquote>
        </div>
      </section>
    </div>
  );
}
