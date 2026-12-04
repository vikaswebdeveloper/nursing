// Markdown helpers that return strings (the React renderer is components/Markdown.tsx).

/** Markdown flattened to one line: headings, list and quote markers, code fences and line breaks removed,
 *  inline styling kept. For short previews (line-clamped descriptions, list rows). */
export function flatten(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/^\s*(```|~~~).*$/gm, '')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+/gm, '• ')
    .replace(/\s*\n\s*/g, ' ')
    .trim()
}

/** Markdown as plain text, for places that can't hold styling (confirm boxes, the tab title). */
export function plainText(text: string): string {
  return flatten(text)
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(^|[^*\w])\*(?=\S)([^*]+?)\*/g, '$1$2')
    .replace(/`+([^`]+)`+/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
}
