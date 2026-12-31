/** The full and final settlement calculator: recomputes on every change. */

import { parseRupees } from '../lib/format';
import { renderSettlement, type DayBasis } from '../lib/settlement';
import type { EmploymentType } from '../lib/tax/gratuity';
import type { PfMode } from '../lib/tax/provident-fund';

export function mountSettlement(): void {
  const form = document.getElementById('settlement') as HTMLFormElement | null;
  const output = document.getElementById('s-result');
  if (!form || !output) return;

  const raw = (name: string) => (form.elements.namedItem(name) as { value: string } | null)?.value;
  const money = (name: string) => parseRupees(raw(name) ?? '');
  /** An optional amount: empty is none, and anything unreadable is caught by the renderer. */
  const extra = (name: string) => (raw(name)?.trim() ? (money(name) ?? NaN) : 0);
  /** An empty box means none; anything that is not a number is caught by the renderer. */
  const count = (name: string) => Number((raw(name) ?? '').trim() || 0);

  const render = () => {
    output.innerHTML = renderSettlement({
      gross: money('s-gross'),
      basic: money('s-basic'),
      daysWorked: count('s-days'),
      daysInMonth: count('s-month'),
      leaveDays: count('s-leave'),
      leaveBasis: raw('s-leave-basis') as DayBasis,
      years: count('s-years'),
      months: count('s-months'),
      employment: raw('s-type') as EmploymentType,
      noticeDays: count('s-notice'),
      noticeBasis: raw('s-notice-basis') as DayBasis,
      pfMode: raw('s-pf') as PfMode,
      otherDues: extra('s-dues'),
      otherDeductions: extra('s-less'),
    });
  };

  form.addEventListener('input', render);
  form.addEventListener('change', render);
  form.addEventListener('submit', (event) => event.preventDefault());
  // Money is regrouped in lakh and crore once you leave the field, never while you type.
  form.addEventListener('focusout', ({ target }) => {
    if (!(target instanceof HTMLInputElement) || target.dataset.money === undefined) return;
    const n = parseRupees(target.value);
    if (n !== null) target.value = n.toLocaleString('en-IN', { maximumFractionDigits: 0 });
  });
  render();
}
