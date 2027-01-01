/** The "copy all the formulas" button on the Excel pages. */
export function mountCopyFormulas(): void {
  const button = document.querySelector<HTMLButtonElement>('[data-copy-formulas]');
  const label = button?.querySelector('[data-copy-label]');
  if (!button || !label) return;
  const idle = label.textContent;
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(button.dataset.text ?? '');
      label.textContent = 'Copied. Now paste it in cell A1';
    } catch {
      label.textContent = 'Could not copy. Type them from the table below';
    }
    window.setTimeout(() => (label.textContent = idle), 4000);
  });
}
