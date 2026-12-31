/** The fresher offer calculator: picking an offer fills in its package, and typing changes it. */

import { parseRupees } from '../lib/format';
import { renderFresher } from '../lib/fresher';
import { bindCityToState } from './city-select';

export function mountFresher(): void {
  const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T | null;
  const form = $<HTMLFormElement>('fresher');
  const output = $('f-result');
  const offer = $<HTMLSelectElement>('f-offer');
  const ctc = $<HTMLInputElement>('f-ctc');
  const variable = $<HTMLInputElement>('f-var');
  const once = $<HTMLInputElement>('f-once');
  const state = $<HTMLSelectElement>('f-state');
  const city = $<HTMLSelectElement>('f-city');
  if (!form || !output || !offer || !ctc || !variable || !once || !state || !city) return;
  bindCityToState(state, city);

  const grouped = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 0 });
  const render = () => {
    output.innerHTML = renderFresher({
      ctc: parseRupees(ctc.value),
      oneTime: Math.max(0, parseRupees(once.value) ?? 0),
      variablePercent: Number(variable.value.trim().replace(/%$/, '')) || 0,
      stateCode: state.value,
      city: city.value,
    });
  };

  offer.addEventListener('change', () => {
    const { ctc: amount, once: bonus } = offer.selectedOptions[0].dataset;
    if (amount) {
      ctc.value = grouped(Number(amount));
      once.value = grouped(Number(bonus ?? 0));
    }
  });
  form.addEventListener('input', (event) => {
    if (event.target === ctc || event.target === once) offer.value = '';
    render();
  });
  form.addEventListener('change', render);
  form.addEventListener('submit', (event) => event.preventDefault());
  // Money is regrouped in lakh and crore once you leave the field, never while you type.
  for (const field of [ctc, once]) {
    field.addEventListener('focusout', () => {
      const n = parseRupees(field.value);
      if (n !== null) field.value = grouped(n);
    });
  }
  render();
}
