// Símbolo de cada tema, usado no cabeçalho e no seletor de temas do gestor.

const MARKS = {
  racing: (
    <>
      <rect width="24" height="24" fill="#fff" />
      <path
        d="M0 0h6v6H0zM12 0h6v6h-6zM6 6h6v6H6zM18 6h6v6h-6zM0 12h6v6H0zM12 12h6v6h-6zM6 18h6v6H6zM18 18h6v6h-6z"
        fill="#e0271b"
      />
    </>
  ),
  bullseye: (
    <>
      <circle cx="12" cy="12" r="12" fill="#d62839" />
      <circle cx="12" cy="12" r="8.6" fill="#fff" />
      <circle cx="12" cy="12" r="5.2" fill="#d62839" />
      <circle cx="12" cy="12" r="2.1" fill="#ffc233" />
    </>
  ),
  crowd: (
    <>
      <circle cx="6" cy="7.5" r="3.2" fill="#ffb020" />
      <path d="M0 20a6 6 0 0112 0v1H0z" fill="#ffb020" />
      <circle cx="18" cy="7.5" r="3.2" fill="#2ec4b6" />
      <path d="M12 20a6 6 0 0112 0v1H12z" fill="#2ec4b6" />
      <circle cx="12" cy="11" r="3.8" fill="#ff7a59" stroke="var(--header)" stroke-width="1.6" />
      <path d="M5 24a7 7 0 0114 0z" fill="#ff7a59" stroke="var(--header)" stroke-width="1.6" />
    </>
  ),
  podium: (
    <>
      <rect x="1" y="10" width="6.6" height="13" rx="1.2" fill="#c3c9d1" />
      <rect x="8.7" y="3" width="6.6" height="20" rx="1.2" fill="#e9b824" />
      <rect x="16.4" y="14.5" width="6.6" height="8.5" rx="1.2" fill="#cf8a4a" />
    </>
  ),
  ballot: (
    <>
      <path d="M7.5 1.5h9V11h-9z" fill="#fff" stroke="currentColor" stroke-width="1.5" />
      <path
        d="M9.8 5.8l1.7 1.7 2.9-3.2"
        fill="none"
        stroke="var(--accent)"
        stroke-width="1.8"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
      <rect x="1.5" y="10" width="21" height="12.5" rx="1.5" fill="currentColor" />
      <rect x="6.5" y="12.6" width="11" height="1.8" rx="0.9" fill="var(--header)" />
    </>
  ),
  neon: <path d="M14 1L3.5 14h6.8L9 23l11.5-13.5h-7z" fill="#00e0ff" />,
};

export function ThemeMark({ theme }) {
  const id = theme in MARKS ? theme : 'racing';
  return (
    <svg class={`mark mark-${id}`} viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      {MARKS[id]}
    </svg>
  );
}
