import type { ReactNode } from 'react';
import { useRef } from 'react';
import { createPortal } from 'react-dom';

// "ⓘ" button that opens a modal <dialog> with a full explanation.
// Closes with the × button, Esc (native) or a click / tap on the backdrop.
// The dialog is portalled to <body> so it does not inherit the heading / label styles around the button.

const DOC_FILES: Record<string, string> = {
  'ТЗ-02': 'tz-02-sim.md',
  'ТЗ-03': 'tz-03-core-fsrs.md',
  'ТЗ-04': 'tz-04-sim-memory.md',
  'ТЗ-05': 'tz-05-core-deck.md',
};
const DOC_BASE = 'https://github.com/Airteg/lexjab-sim/blob/main/doc/';

const FSRS_SPEC_URL = 'https://docs.google.com/document/d/1dTWnDm_Eex4G_Z6kN2a1HoHZGqwfrDVid0zgX0y8i70/edit';

/** Link for a reference like "ТЗ-02 §3.2" (file on GitHub) or "Специфікація FSRS §4"; null if unknown. */
export function specUrl(spec: string): string | null {
  if (spec.startsWith('Специфікація FSRS')) return FSRS_SPEC_URL;
  const file = DOC_FILES[spec.slice(0, 5)];
  return file ? DOC_BASE + file : null;
}

/** Text with paragraphs separated by a blank line. */
export function Paragraphs({ text }: { text: string }) {
  return (
    <>
      {text.split('\n\n').map((p) => (
        <p key={p}>{p}</p>
      ))}
    </>
  );
}

export function InfoButton({ title, children }: { title: string; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button
        type="button"
        className="info-btn"
        aria-label={`Пояснення: ${title}`}
        title="Пояснення"
        onClick={() => dialog.current?.showModal()}
      >
        ⓘ
      </button>
      {createPortal(
        // A click on the backdrop reaches the dialog itself; clicks inside reach .info-body.
        <dialog
        ref={dialog}
        className="info-dialog"
        onClick={(e) => {
          if (e.target === e.currentTarget) e.currentTarget.close();
        }}
      >
        <div className="info-body">
          <div className="info-head">
            <h3>{title}</h3>
            <button type="button" className="info-close" aria-label="Закрити" onClick={() => dialog.current?.close()}>
              ×
            </button>
          </div>
          {children}
        </div>
        </dialog>,
        document.body,
      )}
    </>
  );
}
