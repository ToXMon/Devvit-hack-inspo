import { requestExpandedMode } from '@devvit/web/client';
import type { InitResponse } from '../shared/api';

const startButton = document.getElementById('start-button') as HTMLButtonElement;
const day = document.getElementById('day') as HTMLParagraphElement;
const recap = document.getElementById('recap') as HTMLParagraphElement;
const meta = document.getElementById('meta') as HTMLParagraphElement;

startButton.addEventListener('click', (e) => {
  requestExpandedMode(e, 'game');
});

const load = async () => {
  try {
    const res = await fetch('/api/init');
    if (!res.ok) return;
    const d = (await res.json()) as InitResponse;
    day.textContent = `Day #${d.dayNumber}`;
    if (d.recap) recap.textContent = `Overnight, the hunter studied you. ${d.recap}`;
    const streak = d.me.streak > 0 ? ` · your streak ${d.me.streak}` : '';
    meta.textContent = `${d.community.players} played today · ${Math.round(d.community.avgPct)}% claimed on average${streak}`;
  } catch {
    // The splash still works without data.
  }
};

void load();
