// Temas visuais. O gestor escolhe um (pub/settings/theme) e toda a gente o vê.
// As cores e os motivos de cada tema estão em src/themes.css; os símbolos em
// src/theme-mark.jsx.

const STORAGE_KEY = 'poll-position.theme';

export const THEMES = [
  { id: 'racing', name: 'Corrida', rank: (n) => `P${n}`, voteIcon: 'up', votedIcon: 'check' },
  { id: 'bullseye', name: 'Alvo', rank: (n) => `${n}`, voteIcon: 'target', votedIcon: 'check' },
  { id: 'crowd', name: 'Multidão', rank: (n) => `#${n}`, voteIcon: 'person', votedIcon: 'check' },
  { id: 'podium', name: 'Pódio', rank: (n) => `${n}.º`, voteIcon: 'star', votedIcon: 'check' },
  { id: 'ballot', name: 'Urna', rank: (n) => `${n}.`, voteIcon: 'box', votedIcon: 'boxChecked' },
  {
    id: 'neon',
    name: 'Néon',
    rank: (n) => String(n).padStart(2, '0'),
    voteIcon: 'bolt',
    votedIcon: 'check',
  },
];

export const DEFAULT_THEME = THEMES[0].id;

/** Devolve o tema com este id, ou o tema por omissão se não existir. */
export function getTheme(id) {
  return THEMES.find((theme) => theme.id === id) ?? THEMES[0];
}

/** Último tema visto neste browser, para não piscar ao abrir a página. */
export function cachedThemeId() {
  try {
    return getTheme(localStorage.getItem(STORAGE_KEY)).id;
  } catch {
    return DEFAULT_THEME;
  }
}

export function applyTheme(id) {
  const root = document.documentElement;
  root.dataset.theme = getTheme(id).id;
  const header = getComputedStyle(root).getPropertyValue('--header').trim();
  if (header) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', header);
  try {
    localStorage.setItem(STORAGE_KEY, root.dataset.theme);
  } catch {
    // Sem localStorage o tema é simplesmente aplicado depois de carregar.
  }
}
