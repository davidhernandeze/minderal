/**
 * The search form of a text (dataset.md DS-20.28), with no language or locale. Full case folding is
 * upper case then lower case, which folds `ß` to `ss` and a final sigma to `σ` as case folding does.
 */

const LATIN_MARK = /(?<=\p{Script=Latin}\p{Mn}*)\p{Mn}/gu
const NOT_WORD = /[^\p{L}\p{M}\p{Nd}]/gu
const SPACES = / +/g
const MAX_SEARCH_CHARACTERS = 128

export function searchForm(text: string): string {
  let form = text.normalize('NFKD')
  form = form.replace(LATIN_MARK, '')
  form = form.toUpperCase().toLowerCase()
  form = form.replace(NOT_WORD, ' ')
  form = form.replace(SPACES, ' ').trim()
  form = form.normalize('NFC')
  return Array.from(form).slice(0, MAX_SEARCH_CHARACTERS).join('').trimEnd()
}
