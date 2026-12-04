// Shared GSAP setup. Imported only by public (marketing) pages so it stays out of the app bundle.
// Self-hosted via npm (no CDN), so it respects the site's `script-src 'self'` CSP.
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'

gsap.registerPlugin(ScrollTrigger)

export const EASE = 'power3.out'

export const reducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

export { gsap, ScrollTrigger }
