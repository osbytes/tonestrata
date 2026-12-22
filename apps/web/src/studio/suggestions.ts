const CLOSE = 'tonestrata:close-suggestions';

/** For a dialog: the first Escape drops a half-typed value or closes the suggestions, the next one closes the dialog. */
export function escapeInsideFirst(event: KeyboardEvent): void {
  if (event.target instanceof Element && event.target.matches('[data-unsaved]')) {
    event.preventDefault();
    return;
  }
  if (!document.querySelector('.cm-tooltip-autocomplete')) return;
  event.preventDefault();
  document.dispatchEvent(new Event(CLOSE));
}

export function onCloseSuggestions(close: () => void): () => void {
  document.addEventListener(CLOSE, close);
  return () => document.removeEventListener(CLOSE, close);
}
