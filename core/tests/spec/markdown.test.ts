import { describe, expect, it } from 'vitest'
import { markdown } from '@minderal/core'

const { backspace, codeRoles, deleteLines, duplicate, enter, foldEnd, homeEnd, indent, inlinePieces, joinSections, listItem, markdownLines, matchSections, move, moveInto, piecesText, splitSections, tab, typed } = markdown
type Edit = markdown.Edit

/** A text with `|` for the caret, or `[` and `]` around a selection, as a text and where it selects. */
function at(written: string): { text: string; start: number; end: number } {
  const caret = written.indexOf('|')
  if (caret !== -1) return { text: written.replace('|', ''), start: caret, end: caret }
  const start = written.indexOf('[')
  const end = written.indexOf(']') - 1
  return { text: written.replace('[', '').replace(']', ''), start, end }
}

/** An edit made, written back with `|` for the caret, or `[` and `]` around what it selects. */
function applied(text: string, change: Edit | null): string | null {
  if (change === null) return null
  const next = text.slice(0, change.from) + change.insert + text.slice(change.to)
  const [start, end] = change.selection
  return start === end ? `${next.slice(0, start)}|${next.slice(start)}` : `${next.slice(0, start)}[${next.slice(start, end)}]${next.slice(end)}`
}

/** What each piece of a line is, with its text: `bold:**` and the like, nested pieces in brackets. */
function shape(pieces: readonly markdown.Piece[]): string[] {
  return pieces.map((piece) => {
    if (piece.kind === 'bold' || piece.kind === 'italic') return `${piece.kind}[${shape(piece.pieces).join(' ')}]`
    if (piece.kind === 'token') return `${piece.token}:${piece.text}`
    if (piece.kind === 'link') return `link:${piece.text}>${piece.href}`
    return `${piece.kind}:${piece.text}`
  })
}

describe('dataset.md DS-30.1, DS-30.2: the lines of a markdown text', () => {
  it('a heading is one to three # and a space; a list item an indent, a marker and a space; the rest text or blank', () => {
    const lines = markdownLines(['# Trip', '### Day 1', '#### not a heading', '#no space', '- passport', '    2) second', '*', 'plain', ''])
    expect(lines.map((line) => [line.kind, line.level])).toEqual([
      ['heading', 1],
      ['heading', 3],
      ['text', 0],
      ['text', 0],
      ['item', 0],
      ['item', 2],
      ['item', 0],
      ['text', 0],
      ['blank', 0],
    ])
    expect(shape(lines[1]!.pieces)).toEqual(['marker:### ', 'text:Day 1'])
    expect(shape(lines[5]!.pieces)).toEqual(['text:    ', 'bullet:2)', 'text: second'])
    // the example of DS-30.5
    expect(markdownLines(['- see **this** at localhost:5173'])[0]!.pieces).toEqual([
      { kind: 'bullet', text: '-' },
      { kind: 'text', text: ' see ' },
      { kind: 'marker', text: '**' },
      { kind: 'bold', text: 'this', pieces: [{ kind: 'text', text: 'this' }] },
      { kind: 'marker', text: '**' },
      { kind: 'text', text: ' at ' },
      { kind: 'link', text: 'localhost:5173', href: 'http://localhost:5173' },
    ])
    expect(listItem('  12. twelve')).toMatchObject({ level: 1, marker: '12.', head: 6, body: 'twelve' })
    expect(listItem('12345. too long')).toBeNull()
  })
})

describe('dataset.md DS-30.3: code blocks', () => {
  it('a fence opens a block and the next one closes it; what is inside is taken as written, a heading in it none', () => {
    const lines = ['before', '```py', '# a comment', '**not bold**', '```', '# Heading']
    expect(codeRoles(lines)).toEqual([null, 'open', 'in', 'in', 'close', null])
    expect(markdownLines(lines).map((line) => line.kind)).toEqual(['text', 'fence', 'code', 'code', 'fence', 'heading'])
    expect(markdownLines(lines)[1]).toMatchObject({ language: 'py', pieces: [{ kind: 'marker', text: '```py' }] })
    expect(shape(markdownLines(lines)[3]!.pieces)).toEqual(['text:**not bold**'])
  })
})

describe('dataset.md DS-30.4, DS-30.5: inside a line', () => {
  it('bold, italic and code, their markers kept; links, with their address; marks as written', () => {
    // the markers kept around what they mark
    expect(shape(inlinePieces('a **b** __c__ *d* _e_ `f`'))).toEqual([
      'text:a ',
      'marker:**',
      'bold[text:b]',
      'marker:**',
      'text: ',
      'marker:__',
      'bold[text:c]',
      'marker:__',
      'text: ',
      'marker:*',
      'italic[text:d]',
      'marker:*',
      'text: ',
      'marker:_',
      'italic[text:e]',
      'marker:_',
      'text: ',
      'marker:`',
      'code:f',
      'marker:`',
    ])
    expect(shape(inlinePieces('**bold *and* italic**'))).toEqual(['marker:**', 'bold[text:bold  marker:* italic[text:and] marker:* text: italic]', 'marker:**'])
    // nothing is read inside code, `` `` `` takes a backtick in it
    expect(shape(inlinePieces('``a ` **b**``'))).toEqual(['marker:``', 'code:a ` **b**', 'marker:``'])
    // _ does not mark inside a word; a * after a letter is text
    expect(shape(inlinePieces('snake_case_name and 2*3*4'))).toEqual(['text:snake_case_name and 2', 'marker:*', 'italic[text:3]', 'marker:*', 'text:4'])
    expect(shape(inlinePieces('see https://x.org/a, or localhost:5173.'))).toEqual(['text:see ', 'link:https://x.org/a>https://x.org/a', 'text:, or ', 'link:localhost:5173>http://localhost:5173', 'text:.'])
    expect(shape(inlinePieces('db at 10.0.0.2:5984/x'))).toEqual(['text:db at ', 'link:10.0.0.2:5984/x>http://10.0.0.2:5984/x'])
    // a mark of a neuron string (DS-21.27), and {{{{, a {{ that is text
    expect(inlinePieces('with {{data:2b41.email}} {{{{x')).toEqual([
      { kind: 'text', text: 'with ' },
      { kind: 'mark', text: '{{data:2b41.email}}', id: 'data:2b41', field: 'email' },
      { kind: 'text', text: ' ' },
      { kind: 'marker', text: '{{' },
      { kind: 'text', text: '{{x' },
    ])
  })

  it('the pieces of every line, put together, are the line', () => {
    const text = [
      '# **Trip** to _Lima_',
      '- see https://x.org, then `npm i`',
      '  1) **a *b* c** and {{data:2b41}}',
      '```ts',
      'const a = `x ${1}` // done',
      '/* open',
      'still */ call(2)',
      '```',
      'a ``b`` c __d__ e',
      '',
    ]
    for (const line of markdownLines(text).map((view, index) => [piecesText(view.pieces), text[index]])) expect(line[0]).toBe(line[1])
  })

  it('bold and italic nest two deep; past that, what is inside is text', () => {
    expect(shape(inlinePieces('**a**', 2))).toEqual(['marker:**', 'bold[text:a]', 'marker:**'])
    expect(shape(inlinePieces('**a**', 3))).toEqual(['text:**a**'])
  })
})

describe('dataset.md DS-30.6: code colours', () => {
  it('in a script block, keywords, strings, comments, numbers, literals and calls; a comment or a template string goes on to the next line', () => {
    const lines = markdownLines(['```js', 'const n = 0x1F + 2 // two', 'if (ok) run("a", true)', 'x = `start', 'end` /* a', 'b */ y', '```', '```', 'const x = 1', '```'])
    expect(shape(lines[1]!.pieces)).toEqual(['keyword:const', 'text: n = ', 'number:0x1F', 'text: + ', 'number:2', 'text: ', 'comment:// two'])
    expect(shape(lines[2]!.pieces)).toEqual(['keyword:if', 'text: (ok) ', 'call:run', 'text:(', 'string:"a"', 'text:, ', 'literal:true', 'text:)'])
    expect(shape(lines[3]!.pieces)).toEqual(['text:x = ', 'string:`start'])
    expect(shape(lines[4]!.pieces)).toEqual(['string:end`', 'text: ', 'comment:/* a'])
    expect(shape(lines[5]!.pieces)).toEqual(['comment:b */', 'text: y'])
    // a block that names no script language is not coloured
    expect(shape(lines[8]!.pieces)).toEqual(['text:const x = 1'])
  })
})

describe('dataset.md DS-30.7: sections and folds', () => {
  it('a heading folds to the next heading of its level or a higher one; a code block to its closing fence', () => {
    const lines = ['# A', 'a', '## B', 'b', '### C', '## D', '# E', '```', '# no', '```', 'end']
    expect(foldEnd(lines, 0)).toBe(6)
    expect(foldEnd(lines, 2)).toBe(5)
    expect(foldEnd(lines, 4)).toBe(-1)
    expect(foldEnd(lines, 6)).toBe(11)
    expect(foldEnd(lines, 7)).toBe(10)
    expect(foldEnd(lines, 1)).toBe(-1)
  })
})

describe('dataset.md DS-30.8: a text in sections', () => {
  it('every heading starts a section, the lines before the first one their own; put back together, they are the text', () => {
    const text = 'Packing\n- passport\n# Day 1\nfly\n```\n# not a heading\n```\n## Morning\n\n# Day 2'
    expect(splitSections(text)).toEqual(['Packing\n- passport', '# Day 1\nfly\n```\n# not a heading\n```', '## Morning\n', '# Day 2'])
    expect(splitSections('# Only')).toEqual(['# Only'])
    expect(splitSections('')).toEqual([''])
    for (const one of [text, '# Only', '', '\n\n# A\n', 'a\n# B\n\n']) expect(joinSections(splitSections(one))).toBe(one)
  })

  it('each new section takes the place of the one it was: the same at the ends, then the same heading, then an edited one in place', () => {
    const before = ['intro', '# A\na', '# B\nb', '# C\nc']
    // B edited, C moved before A: kept by heading
    expect(matchSections(before, ['intro', '# C\nc', '# A\na', '# B\nb, more'])).toEqual([0, 3, 1, 2])
    // B's heading renamed in place, a new section after it
    expect(matchSections(before, ['intro', '# A\na', '# Bee\nb', '# New', '# C\nc'])).toEqual([0, 1, 2, null, 3])
    // A gone
    expect(matchSections(before, ['intro', '# B\nb', '# C\nc'])).toEqual([0, 2, 3])
  })
})

describe('dataset.md DS-30.9: editing', () => {
  const run = (written: string, action: (text: string, start: number, end: number) => Edit | null): string | null => {
    const { text, start, end } = at(written)
    return applied(text, action(text, start, end))
  }

  it('Enter goes on with a list, a number counting up; on an empty item the list ends; in code and elsewhere it is a line break', () => {
    expect(run('- a|', enter)).toBe('- a\n- |')
    expect(run('  9) nine|  ', enter)).toBe('  9) nine\n  10) |')
    expect(run('- a\n- |', enter)).toBe('- a\n|')
    expect(run('plain|', enter)).toBeNull()
    expect(run('```\n- a|\n```', enter)).toBeNull()
    expect(run('-| a', enter)).toBeNull()
  })

  it('Backspace takes an empty pair away; right after a marker it outdents, then takes the marker away', () => {
    expect(run('(|)', backspace)).toBe('|')
    expect(run('- a\n  - |b', backspace)).toBe('- a\n- |b')
    expect(run('- |b', backspace)).toBe('|b')
    expect(run('ab|', backspace)).toBeNull()
  })

  it('a pair opens, wraps a selection, is stepped over, nests, and stays shut beside words', () => {
    const type = (character: string) => (text: string, start: number, end: number) => typed(text, start, end, character)
    expect(run('a |', type('('))).toBe('a (|)')
    expect(run('[word]', type('*'))).toBe('*[word]*')
    expect(run('(a|)', type(')'))).toBe('(a)|')
    expect(run('*|*', type('*'))).toBe('**|**')
    expect(run("don|", type("'"))).toBeNull()
    expect(run('|word', type('('))).toBeNull()
    expect(run('2|', type('*'))).toBeNull()
    expect(run('``|``', type('`'))).toBe('```|\n```')
    expect(run('*|*', type(' '))).toBe('* |')
  })

  it('Tab and Shift+Tab indent and outdent the lines the selection touches one step, any line, a list item no deeper than the deepest level', () => {
    const shift = (outdent: boolean) => (text: string, start: number, end: number) => tab(text, start, end, outdent)
    expect(run('- a\n- b|', shift(false))).toBe('- a\n  - b|')
    expect(run('- a\n  - b|', shift(false))).toBe('- a\n    - b|')
    expect(run('- |a', shift(false))).toBe('  - |a')
    expect(run('- a\n  - b|', shift(true))).toBe('- a\n- b|')
    // any line: two spaces in front, or as many as it has up to two taken away
    expect(run('x|', shift(false))).toBe('  x|')
    expect(run('  x|', shift(true))).toBe('x|')
    expect(run(' x|', shift(true))).toBe('x|')
    expect(run('x|', shift(true))).toBeNull()
    // of several lines, an empty one stays empty
    expect(run('[a\n\nb]', shift(false))).toBe('  [a\n\n  b]')
    expect(run('[  a\n  b]', shift(true))).toBe('[a\nb]')
    expect(run(`${'  '.repeat(8)}- |a`, shift(false))).toBeNull()
    expect(run('- a\n[- b\n- c]', (text, start, end) => indent(text, start, end, 1))).toBe('- a\n  [- b\n  - c]')
  })

  it('a line moves past deeper lines; moved into a block, a list item takes its level', () => {
    expect(run('- a|\n- b\n  - c\n- d', (text, start) => move(text, start, 1))).toBe('- b\n  - c\n- a|\n- d')
    expect(run('- a\n- b\n  - c\n- d|', (text, start) => move(text, start, -1))).toBe('- a\n- d|\n- b\n  - c')
    expect(run('x\n|y', (text, start) => move(text, start, -1))).toBe('|y\nx')
    expect(run('- a|\n  - b\n  - c', (text, start) => moveInto(text, start, 1))).toBe('  - b\n  - a|\n  - c')
  })

  it('lines are copied below or above, or deleted, the caret on the line it lands on', () => {
    expect(run('a|b\nc', (text, start, end) => duplicate(text, start, end, 1))).toBe('ab\na|b\nc')
    expect(run('a|b\nc', (text, start, end) => duplicate(text, start, end, -1))).toBe('a|b\nab\nc')
    expect(run('ab|\ncd', deleteLines)).toBe('cd|')
    expect(run('ab\ncd|', deleteLines)).toBe('ab|')
    expect(run('only|', deleteLines)).toBe('|')
  })

  it('Home goes to the first character, then the start of the line; End to its end; whole to the ends of the text', () => {
    const text = '  - item\nnext'
    expect(homeEnd(text, { start: 6, end: 6 }, false, false, false)).toEqual({ start: 2, end: 2 })
    expect(homeEnd(text, { start: 2, end: 2 }, false, false, false)).toEqual({ start: 0, end: 0 })
    expect(homeEnd(text, { start: 2, end: 2 }, true, true, false)).toEqual({ start: 2, end: 8, backward: false })
    expect(homeEnd(text, { start: 3, end: 3 }, true, false, true)).toEqual({ start: 13, end: 13 })
  })
})

describe('dataset.md DS-30.11: folds', () => {
  const { fold, foldable, foldedLines, lineNumbers, refold, toggleFold, unfolded } = markdown
  const text = '# A\none\n## B\ntwo\n# C\n```js\nx\n```\nend'

  it('a heading folds its section and a fence its block, nested folds kept; the text is the same, every fold put back', () => {
    const view = fold(text, ['# A', '## B', '```js'])
    expect(view.lines).toEqual(['# A', '# C', '```js', 'end'])
    expect(unfolded(view)).toBe(text)
    expect(foldedLines(view)).toEqual(['# A', '## B', '```js'])
    expect(lineNumbers(view)).toEqual([1, 5, 6, 9])
    expect(foldable(view)).toEqual([true, true, true, false])
    // opening # A shows ## B still folded
    const opened = toggleFold(view, 0)!
    expect(opened.view.lines).toEqual(['# A', 'one', '## B', '# C', '```js', 'end'])
    expect(opened.shift(1, 2)).toEqual([3, 2])
    expect(unfolded(opened.view)).toBe(text)
  })

  it('folding takes a caret inside to the end of the line that folds; a line with nothing under it does not fold', () => {
    const folded = toggleFold(fold(text, []), 2)!
    expect(folded.view.lines).toEqual(['# A', 'one', '## B', '# C', '```js', 'x', '```', 'end'])
    expect(folded.shift(3, 1)).toEqual([2, 4])
    expect(folded.shift(5, 0)).toEqual([4, 0])
    expect(toggleFold(fold('# A\n# B', []), 0)).toBeNull()
  })

  it('an edit carries each fold to where its line went; a fold whose line is gone comes back as lines', () => {
    const view = fold(text, ['## B'])
    const moved = refold(view, ['new', '# A', 'one', '## B', '# C', '```js', 'x', '```', 'end'])
    expect(unfolded(moved.view)).toBe(`new\n${text}`)
    expect(moved.back).toBeNull()
    const renamed = refold(view, ['# A', 'one', '## Bee', '# C', '```js', 'x', '```', 'end'])
    expect(unfolded(renamed.view)).toBe(text.replace('## B', '## Bee'))
    const broken = refold(view, ['# A', 'one', '# C', '```js', 'x', '```', 'end'])
    expect(broken.back).toEqual({ at: 2, count: 1 })
    expect(unfolded(broken.view)).toBe('# A\none\ntwo\n# C\n```js\nx\n```\nend')
  })
})

describe('dataset.md DS-30.14: two edits of one text merged', () => {
  const { mergeText } = markdown
  const base = '# Day 1\nfly\nhotel\n# Day 2\nrest'
  it('what only one side changed takes its change, both kept; the same change is taken once', () => {
    expect(mergeText(base, '# Day 1\nfly at 9\nhotel\n# Day 2\nrest', '# Day 1\nfly\nhotel\n# Day 2\nrest\nmuseum')).toBe('# Day 1\nfly at 9\nhotel\n# Day 2\nrest\nmuseum')
    // within one section: different lines of it
    expect(mergeText(base, '# Day 1\nfly at 9\nhotel\n# Day 2\nrest', '# Day 1\nfly\nhotel by the sea\n# Day 2\nrest')).toBe('# Day 1\nfly at 9\nhotel by the sea\n# Day 2\nrest')
    expect(mergeText(base, base.replace('fly', 'train'), base.replace('fly', 'train'))).toBe(base.replace('fly', 'train'))
    expect(mergeText(base, base, '# Day 2\nrest')).toBe('# Day 2\nrest')
    expect(mergeText(base, '# Day 1\nfly\n# Day 2\nrest', base.replace('rest', 'sleep'))).toBe('# Day 1\nfly\n# Day 2\nsleep')
  })
  it('one line both changed differently keeps both, what is stored first', () => {
    expect(mergeText(base, base.replace('fly', 'fly at 9'), base.replace('fly', 'fly at 10'))).toBe('# Day 1\nfly at 10\nfly at 9\nhotel\n# Day 2\nrest')
    expect(mergeText('', 'mine', 'theirs')).toBe('theirs\nmine')
  })
})
