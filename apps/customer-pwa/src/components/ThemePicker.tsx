import { useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';

const STORAGE_KEY = 'restora_theme';
const DEFAULT_THEME = 'dark';

const THEMES = [
  'light', 'dark', 'cupcake', 'bumblebee', 'emerald', 'corporate', 'synthwave',
  'retro', 'cyberpunk', 'valentine', 'halloween', 'garden', 'forest', 'aqua',
  'lofi', 'pastel', 'fantasy', 'wireframe', 'black', 'luxury', 'dracula', 'cmyk',
  'autumn', 'business', 'acid', 'lemonade', 'night', 'coffee', 'winter', 'dim',
  'nord', 'sunset', 'caramellatte', 'abyss', 'silk',
];

function Swatch({ theme }: { theme?: string }) {
  return (
    <span
      data-theme={theme}
      aria-hidden="true"
      className="grid shrink-0 grid-cols-2 gap-0.5 rounded-md bg-base-100 p-1 shadow-sm"
    >
      <span className="size-1 rounded-full bg-base-content" />
      <span className="size-1 rounded-full bg-primary" />
      <span className="size-1 rounded-full bg-secondary" />
      <span className="size-1 rounded-full bg-accent" />
    </span>
  );
}

export function ThemePicker({ className = '' }: { className?: string }) {
  const [theme, setTheme] = useState(
    () => document.documentElement.dataset.theme ?? DEFAULT_THEME
  );

  const choose = (next: string) => {
    document.documentElement.dataset.theme = next;
    setTheme(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // The theme still applies for this visit when storage is unavailable.
    }
    // daisyUI's focus-based dropdown closes when focus leaves it.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  };

  return (
    <div className={`dropdown dropdown-end ${className}`}>
      <div
        tabIndex={0}
        role="button"
        aria-label={`Change colour theme, current: ${theme}`}
        className="btn btn-ghost gap-1.5 px-2"
      >
        <Swatch />
        <ChevronDown className="size-3 opacity-60" aria-hidden="true" />
      </div>
      <ul
        tabIndex={-1}
        className="menu dropdown-content z-50 mt-2 max-h-96 w-52 flex-nowrap overflow-y-auto rounded-box border border-base-300 bg-base-200 text-base-content shadow-2xl"
      >
        <li className="menu-title">Theme</li>
        {THEMES.map((name) => (
          <li key={name}>
            <button type="button" aria-pressed={theme === name} onClick={() => choose(name)}>
              <Swatch theme={name} />
              <span className="grow">{name}</span>
              {theme === name ? <Check className="size-4" aria-hidden="true" /> : null}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
