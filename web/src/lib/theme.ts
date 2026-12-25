/**
 * A theme is data, so adding one (#4) means adding an entry here, not changing the page. `base` is the side Glisse and
 * shadcn style it as, through data-theme on <html>; `vars` overrides index.css's CSS variables, such as --brand-text,
 * on top of that base.
 */
export type Theme = { id: string; name: string; base: 'light' | 'dark'; vars: Record<string, string> }

// Light and Dark are index.css's own colours, so they override nothing.
export const themes: Theme[] = [
  { id: 'light', name: 'Light', base: 'light', vars: {} },
  { id: 'dark', name: 'Dark', base: 'dark', vars: {} },
]

/** The theme a saved choice shows. 'system', or a theme no longer listed, is Light or Dark as the OS is now. */
export const themeOf = (choice: string, dark: boolean) =>
  themes.find((t) => t.id === choice) ?? themes.find((t) => t.id === (dark ? 'dark' : 'light'))!
