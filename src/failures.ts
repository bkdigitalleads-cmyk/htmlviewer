/**
 * The alerts for sharing, the PDF and saving in the editor, as pure rules
 * checked by `npm test`. Like the open-a-file path (src/incoming.ts): a
 * plain title and one plain sentence, never an error's own text, and in
 * test builds only the step that failed. The purchase and restore alerts
 * are the engine's and are not here.
 */
import { withStep } from './incoming.ts';

export type OutStep = 'share-file' | 'pdf-make' | 'pdf-share' | 'pdf-print' | 'pdf-files' | 'save-over' | 'save-new';

const ALERTS: Record<OutStep, { title: string; line: string }> = {
  'share-file': { title: 'The file did not go out', line: 'The share sheet did not open. Try once more.' },
  'pdf-make': { title: 'The PDF could not be made', line: 'Try once more. If it keeps happening, share the file instead.' },
  'pdf-share': { title: 'The PDF did not go out', line: 'The share sheet did not open. Try once more.' },
  'pdf-print': { title: 'The PDF did not print', line: 'The print sheet did not open. Try once more.' },
  'pdf-files': { title: 'The PDF was not saved', line: 'Files did not open. Try once more.' },
  'save-over': { title: 'The file was not saved', line: 'Your changes are still on screen. Try once more.' },
  'save-new': { title: 'The new file was not saved', line: 'Your changes are still on screen. Try once more.' },
};

/** The title and the one sentence for a failed step; the step is named in test builds only. */
export function failAlert(step: OutStep, testBuild: boolean): { title: string; message: string } {
  const a = ALERTS[step];
  return { title: a.title, message: withStep(a.line, step, testBuild) };
}
