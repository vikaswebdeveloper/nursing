// Navigation structure shared by the navbar (desktop + mobile) and the footer.
import type { MenuItem } from './components/Dropdown'

export const SCANNING: MenuItem[] = [
  { to: '/maintenance', label: 'Monitoring', description: 'Watch your sites and auto-fix them on error' },
  { to: '/scans', label: 'Scans', description: 'Every scan and what the agents did' },
  { to: '/dashboard', label: 'Dashboard', description: 'Your sites and their health at a glance' },
]

export const RESOURCES: MenuItem[] = [
  { to: '/docs', label: 'Documentation', description: 'How Nursing works' },
  { to: '/docs/getting-started', label: 'Getting started', description: 'Add your first site in 5 minutes' },
  { to: '/faq', label: 'FAQ', description: 'Common questions' },
]

export const LEGAL: MenuItem[] = [
  { to: '/legal/privacy', label: 'Privacy Policy' },
  { to: '/legal/terms', label: 'Terms of Use' },
  { to: '/legal/disclosure', label: 'Responsible Disclosure' },
]

export const COMPANY: MenuItem[] = [
  { to: '/about', label: 'About' },
  { to: '/contact', label: 'Contact' },
]

// Admin-only settings for the account menu. Monitoring / Users / AI usage live in the top nav
// (see appLinks), so they are deliberately NOT repeated here.
export const ADMIN: MenuItem[] = [
  { to: '/profile/github', label: 'GitHub token', description: 'The token used to push fixes and open pull requests' },
]

export const ACCOUNT: MenuItem[] = [{ to: '/profile', label: 'Profile' }]

// Only for normal users (the admin reviews fixes instead of submitting them).
export const MY_FIXES: MenuItem = { to: '/reviews', label: 'My submitted fixes', description: 'Fixes sent to the admin' }

/** The signed-in navbar's main links (every page but the home page). */
export function appLinks(isAdmin: boolean): MenuItem[] {
  if (isAdmin)
    return [
      { to: '/dashboard', label: 'Dashboard' },
      { to: '/maintenance', label: 'Monitoring' },
      { to: '/scans', label: 'Scans' },
      { to: '/users', label: 'Users' },
      { to: '/usage', label: 'AI usage' },
      { to: '/activity', label: 'Activity' },
    ]
  return [
    { to: '/dashboard', label: 'Dashboard' },
    { to: '/scans', label: 'Scans' },
    { to: '/reviews', label: 'My fixes' },
    { to: '/docs', label: 'How it works' },
  ]
}

/** The home page navbar (and every page for visitors). Docs and FAQ are in the Help menu. */
export const PUBLIC_LINKS: MenuItem[] = [
  { to: '/pricing', label: 'Pricing' },
  { to: '/about', label: 'About' },
  { to: '/contact', label: 'Contact' },
]
