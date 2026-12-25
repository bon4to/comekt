// Run with `npm test`. The results below are trimmed from real iTunes answers (entity=musicArtist,album,song).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { match, normalize, rank, shown } from './rank.ts'

const artist = (name) => ({ name })
const song = (title, artist) => ({ title, artist })
const album = song

test('normalizes case, diacritics and punctuation', () => {
  assert.equal(normalize('  Beyoncé’s HITS!  '), 'beyonces hits')
  assert.equal(normalize('Que$E'), 'que e')
  assert.equal(normalize('AC/DC'), 'ac dc')
  assert.equal(normalize('Gdzie Jest Biały Węgorz'), 'gdzie jest bialy wegorz', 'ł has no mark to drop')
})

test('scores a name against the query', () => {
  assert.equal(match('Queen', 'queen'), 100)
  assert.ok(match('Queen', 'quee') > 90)
  assert.ok(match('Abbey Road (2019 Mix)', 'abbey ro') > match('Abbey Road Ensemble', 'abbey ro'), 'a version in brackets is left out')
  assert.equal(match('Abbey Road (Remastered)', 'abbey road'), 100)
  assert.equal(match('Dancing Queen', 'quee'), 75)
  assert.equal(match('Caress Your Soul (Abbey Road Remaster 2024)', 'abbey ro'), 75)
  assert.equal(match('Marquee Moon', 'quee'), 50)
  assert.equal(match('Billie Jean', 'bohe'), 0)
  assert.equal(match('Queen', '  '), 0)
  assert.ok(match('Marquee Moon', 'quee') < shown, 'a match inside a word is hidden')
})

test('quee: Queen and artists first, noise hidden', () => {
  const r = rank('quee', {
    artists: [artist('Queen'), artist('Que$E'), artist('Amanda Kong Quee'), artist('Lil Quee')],
    songs: [
      song('Bohemian Rhapsody', 'Queen'),
      song('Telephone (feat. Beyoncé)', 'Lady Gaga'),
      song('QUEEN(ing)', 'Johnta Austin'),
      song('One Kiss', 'Calvin Harris, Dua Lipa'),
      song('Marquee Moon', 'Television'),
      song('Dancing Queen', 'ABBA'),
    ],
    albums: [],
  })
  assert.deepEqual(r.order, ['artists', 'songs'])
  assert.deepEqual(r.artists.map((a) => a.name), ['Queen', 'Amanda Kong Quee', 'Lil Quee'])
  // Queen's own songs (0.8 × a prefix of "Queen") come above a title with the word further in
  assert.deepEqual(r.songs.map((s) => s.title), ['QUEEN(ing)', 'Bohemian Rhapsody', 'Dancing Queen'])
})

test('queen: the artist ties a song titled Queen, and Artists win the tie', () => {
  const r = rank('queen', {
    artists: [artist('Queen'), artist('Freddie Mercury')],
    songs: [song('Bohemian Rhapsody', 'Queen'), song('Queen', 'Loren Gray'), song('Killer Queen', 'Queen')],
    albums: [album('The Platinum Collection', 'Queen')],
  })
  assert.deepEqual(r.order, ['artists', 'songs', 'albums'])
  assert.deepEqual(r.artists.map((a) => a.name), ['Queen'])
  // equals keep iTunes' order
  assert.deepEqual(r.songs.map((s) => s.title), ['Queen', 'Bohemian Rhapsody', 'Killer Queen'])
})

test('bohe: songs first, Billie Jean and Panic! hidden', () => {
  const r = rank('bohe', {
    artists: [],
    songs: [
      song('Bohemian Rhapsody', 'Queen'),
      song('Billie Jean', 'Michael Jackson'),
      song('Victorious', 'Panic! At the Disco'),
      song('Bohemian Rhapsody (Live Aid)', 'Queen'),
    ],
    albums: [album('A Night At The Opera (Deluxe Edition)', 'Queen')],
  })
  assert.deepEqual(r.order, ['songs'])
  assert.deepEqual(r.songs.map((s) => s.title), ['Bohemian Rhapsody', 'Bohemian Rhapsody (Live Aid)'])
  assert.deepEqual(r.albums, [])
})

test('abbey ro: albums first, the Beatles songs hidden', () => {
  const r = rank('abbey ro', {
    artists: [artist('The Beatles'), artist('Abbey Road Ensemble')],
    songs: [song('Golden Slumbers', 'The Beatles'), song('Here Comes the Sun', 'The Beatles')],
    albums: [album('Abbey Road (2019 Mix)', 'The Beatles'), album('The Other Side of Abbey Road', 'George Benson')],
  })
  assert.deepEqual(r.order, ['albums', 'artists'])
  assert.deepEqual(r.albums.map((a) => a.title), ['Abbey Road (2019 Mix)', 'The Other Side of Abbey Road'])
  assert.deepEqual(r.artists.map((a) => a.name), ['Abbey Road Ensemble'])
  assert.deepEqual(r.songs, [])
})

// #1: iTunes' search misses Cypis' original, which the server adds from a lookup of Cypis, ahead of the search's songs
test('gdzie jest bialy wegorz: the original among the covers, first of equal titles', () => {
  const r = rank('gdzie jest bialy wegorz', {
    artists: [artist('maromaro1337'), artist('Cypis'), artist('Kulawy Wojak')],
    songs: [
      song('Gdzie Jest Biały Węgorz (Zejście)', 'Cypis'),
      song('Jeszcze Nie Idziemy Spać', 'Cypis'),
      song('Gdzie Jest Biały Węgorz? (Zejście)', 'maromaro1337'),
      song('Dancing Polish Cow', 'Julito Marana'),
      song('Gdzie jest Biały Węgorz ale jako Bridgertonowie', 'Miko Blascello'),
      song('Gdzie Jest Biały Węgorz', 'Kulawy Wojak'),
    ],
    albums: [],
  })
  assert.deepEqual(r.order, ['songs'])
  assert.deepEqual(
    r.songs.map((s) => s.artist),
    ['Cypis', 'maromaro1337', 'Kulawy Wojak', 'Miko Blascello'],
  )
})

test('cypis wegorz: the artist and a title word find the song between them', () => {
  const r = rank('cypis wegorz', {
    artists: [],
    songs: [song('Gdzie Jest Biały Węgorz (Zejście)', 'Cypis'), song('Jeszcze Nie Idziemy Spać', 'Cypis')],
    albums: [],
  })
  assert.deepEqual(r.order, ['songs'])
  assert.deepEqual(r.songs.map((s) => s.title), ['Gdzie Jest Biały Węgorz (Zejście)'])
})
