import { bookFileName } from './download';

describe('bookFileName', () => {
  it('keeps the title and adds the format’s extension', () => {
    expect(bookFileName({ title: 'Die Wolke (Probe)' }, 'epub')).toBe('Die Wolke (Probe).epub');
    expect(bookFileName({ title: 'Notes' }, 'reflow')).toBe('Notes.zip');
  });

  it('drops characters a file name can’t have, and leading dots', () => {
    expect(bookFileName({ title: 'A/B: C? "D" <e>*|' }, 'pdf')).toBe('AB C D e.pdf');
    expect(bookFileName({ title: '..hidden' }, 'pdf')).toBe('hidden.pdf');
  });

  it('names an empty title “book”', () => {
    expect(bookFileName({ title: '???' }, 'pdf')).toBe('book.pdf');
  });
});
