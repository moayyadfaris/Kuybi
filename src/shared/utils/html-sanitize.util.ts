import DOMPurify from 'isomorphic-dompurify'

/** Tags rich text may keep; everything else (script, iframe, style, svg...) is removed */
export const RICH_TEXT_TAGS = [
  'p',
  'br',
  'strong',
  'em',
  'u',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'ul',
  'ol',
  'li',
  'a',
  'blockquote',
  'code',
  'pre',
  'img'
]

/** Attributes rich text may keep (no event handlers, no style) */
export const RICH_TEXT_ATTRIBUTES = [
  'href',
  'title',
  'target',
  'rel',
  'src',
  'alt',
  'width',
  'height'
]

/** Attributes holding a URL */
const URL_ATTRIBUTES = new Set(['href', 'src'])

/** Links and images may point at http(s), mailto or a relative URL; never javascript: or data: */
const SAFE_URI = /^(?:https?:|mailto:|\/|#)/i

export interface RichTextOptions {
  allowedTags?: string[]
  allowedAttributes?: string[]
  /** URI schemes links and images may use, instead of http, https and mailto */
  allowedSchemes?: string[]
}

/**
 * HTML from a rich-text editor, reduced to safe markup: allowed tags and attributes only,
 * no event handlers, no script or javascript: URLs. Store this, never the raw input:
 * whoever renders the HTML trusts it.
 */
export function sanitizeRichText(html: string, options: RichTextOptions = {}): string {
  const allowedUri = options.allowedSchemes
    ? new RegExp(`^(${options.allowedSchemes.join('|')}):`, 'i')
    : SAFE_URI
  // DOMPurify keeps data: URLs on images whatever ALLOWED_URI_REGEXP says: drop every
  // URL attribute the policy does not allow. sanitize() is synchronous, so the hook only
  // ever sees this call.
  DOMPurify.addHook('uponSanitizeAttribute', (_node, data) => {
    if (URL_ATTRIBUTES.has(data.attrName) && !allowedUri.test(data.attrValue.trim())) {
      data.keepAttr = false
    }
  })
  try {
    return String(
      DOMPurify.sanitize(html, {
        ALLOWED_TAGS: options.allowedTags ?? RICH_TEXT_TAGS,
        ALLOWED_ATTR: options.allowedAttributes ?? RICH_TEXT_ATTRIBUTES,
        ALLOWED_URI_REGEXP: allowedUri
      })
    )
  } finally {
    DOMPurify.removeHook('uponSanitizeAttribute')
  }
}

/** Where a browser may start reading a tag, a comment or a declaration */
const MARKUP = /<[a-z/!?]/i

/**
 * Text that may be plain or HTML. Markup goes through sanitizeRichText; plain text comes
 * back as typed, because sanitizing would turn "Tom & Jerry" into "Tom &amp; Jerry" for
 * clients that show or edit it as text. Safe to use as the content of an HTML element,
 * not inside an attribute.
 */
export function sanitizeMarkup(text: string): string {
  return MARKUP.test(text) ? sanitizeRichText(text) : text
}

/** The text of HTML, every tag removed (content kept) */
export function stripHtml(html: string): string {
  // A regex like /<[^>]*>/ leaves unclosed tags ("<img src=x onerror=...") behind
  return String(DOMPurify.sanitize(html, { ALLOWED_TAGS: [], KEEP_CONTENT: true }))
}
