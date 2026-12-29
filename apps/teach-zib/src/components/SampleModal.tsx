import { useEffect, useRef } from 'react';
import { SAMPLE_LESSON } from '../data/sampleLesson';
import { stampFor } from '../engine/lesson';

interface SampleModalProps {
  onClose: () => void;
}

/** A pre-written lesson so anyone can see the whole loop without spending a reply. Makes no network calls. */
export default function SampleModal({ onClose }: SampleModalProps) {
  const modalRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    modalRef.current?.querySelector<HTMLElement>('.modal-close')?.focus({ preventScroll: true });
    return () => {
      window.removeEventListener('keydown', onKey);
      previous?.focus?.({ preventScroll: true });
    };
  }, [onClose]);

  const sample = SAMPLE_LESSON;
  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <div
        ref={modalRef}
        className="postcard-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sample-title"
        data-testid="sample-lesson"
        onClick={(event) => event.stopPropagation()}
      >
        <button type="button" className="modal-close" onClick={onClose} aria-label="Close the sample lesson">
          &times;
        </button>
        <p className="eyebrow">Pre-written example &middot; no AI call, no sign-in</p>
        <h2 id="sample-title">A sample lesson: {sample.title}</h2>
        <p className="sample-lead">
          This is what one whole lesson looks like, written by hand so you can see the loop before you teach Zib
          something real.
        </p>

        <section className="sample-part">
          <h3>1. Your explanation</h3>
          <p className="sample-notes">{sample.notes}</p>
        </section>

        <section className="sample-part">
          <h3>2. Zib asks two curious questions</h3>
          {sample.exchanges.map((exchange, index) => (
            <div className="sample-exchange" key={index}>
              <p className="sample-zib">&ldquo;{exchange.reaction}&rdquo;</p>
              <p className="sample-question">{exchange.question}</p>
              <p className="sample-answer">
                <span className="bubble-who you">You</span>
                {exchange.answer}
              </p>
            </div>
          ))}
        </section>

        <section className="sample-part">
          <h3>3. Zib tries</h3>
          <div className="sample-attempt">
            <p>{sample.attempts[0].text}</p>
            <p className="sample-remember">Zib will remember: {sample.attempts[0].remember}</p>
            <p className="sample-verdict">
              You marked it: <strong>Nearly</strong>
            </p>
            <p className="sample-tip">
              <strong>Your tip:</strong> {sample.attempts[0].correction}
            </p>
          </div>
        </section>

        <section className="sample-part">
          <h3>4. Zib tries again with your tip</h3>
          <div className="sample-attempt second">
            <p>{sample.attempts[1].text}</p>
            <p className="sample-remember">Zib will remember: {sample.attempts[1].remember}</p>
            <p className="sample-stamp">{stampFor(sample.attempts)}</p>
          </div>
        </section>

        <div className="sample-actions">
          <button type="button" className="btn primary" onClick={onClose} data-testid="sample-close">
            Close and teach Zib something real
          </button>
        </div>
      </div>
    </div>
  );
}
