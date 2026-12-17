import { describe, expect, it } from 'vitest';
import { briefFor, doneFor, ending, intro, objectiveFor, tierLines } from '../../core/story';
import { generateLevel } from '../../core/level';
import { chapterSeed, createGame } from '../../core/state';
import { content } from '../../core/content';
import { CHAPTERS } from '../../core/config';
import type { Task } from '../../core/types';

describe('story', () => {
  it('every step in the content turns up in some night, with an objective and a completion line', () => {
    const all = [...content().groups.flat(), content().map, ...content().optional].map((d) => d.id);
    const seen = new Map<string, Task>();
    for (let night = 1; night < 120; night++) {
      for (let c = 0; c < CHAPTERS; c++) {
        for (const t of createGame(chapterSeed(night, c), undefined, { night, chapter: c }).tasks) seen.set(t.id, t);
      }
      // the woods and the dust town deal their own jobs (Redwater's and Dustwater's first chapters)
      for (const t of createGame(chapterSeed(night, 0), undefined, { night, chapter: 0, city: 'redwater' }).tasks) seen.set(t.id, t);
      for (const t of createGame(chapterSeed(night, 1), undefined, { night, chapter: 1, city: 'redwater' }).tasks) seen.set(t.id, t); // the lakeside
      for (const t of createGame(chapterSeed(night, 2), undefined, { night, chapter: 2, city: 'redwater' }).tasks) seen.set(t.id, t); // Pinecrest
      for (const t of createGame(chapterSeed(night, 3), undefined, { night, chapter: 3, city: 'redwater' }).tasks) seen.set(t.id, t); // Redwater Research
      for (const t of createGame(chapterSeed(night, 0), undefined, { night, chapter: 0, city: 'dustwater' }).tasks) seen.set(t.id, t);
      for (const t of createGame(chapterSeed(night, 1), undefined, { night, chapter: 1, city: 'dustwater' }).tasks) seen.set(t.id, t); // the oil field
      for (const t of createGame(chapterSeed(night, 2), undefined, { night, chapter: 2, city: 'dustwater' }).tasks) seen.set(t.id, t); // the salt flats
      for (const t of createGame(chapterSeed(night, 0), undefined, { night, chapter: 0, city: 'ashmoor' }).tasks) seen.set(t.id, t); // the drowned quarter
      for (const t of createGame(chapterSeed(night, 1), undefined, { night, chapter: 1, city: 'ashmoor' }).tasks) seen.set(t.id, t); // the burnt mile
      for (const t of createGame(chapterSeed(night, 2), undefined, { night, chapter: 2, city: 'ashmoor' }).tasks) seen.set(t.id, t); // ground zero
      for (const t of createGame(chapterSeed(night, 0), undefined, { night, chapter: 0, city: 'kessington' }).tasks) seen.set(t.id, t); // the red zone
      for (const t of createGame(chapterSeed(night, 1), undefined, { night, chapter: 1, city: 'kessington' }).tasks) seen.set(t.id, t); // the freight yards
    }
    expect([...seen.keys()].sort()).toEqual([...all].sort());
    for (const t of seen.values()) {
      expect(objectiveFor(t).length).toBeGreaterThan(5);
      expect(objectiveFor(t)).not.toMatch(/\{\w+\}/); // every {value} filled in
      expect(doneFor(t).length).toBeGreaterThan(0);
      for (const l of [...briefFor(t), ...doneFor(t), ...briefFor(t, false), ...doneFor(t, false)]) {
        expect(l.who.length).toBeGreaterThan(0);
        expect(l.text.length).toBeGreaterThan(0);
        expect(l.text).not.toContain('|');
        expect(l.text).not.toMatch(/\{\w+\}/);
      }
    }
    void generateLevel;
  }, 180000); // a night in every district, six times over: slow when the whole suite runs at once

  it('the intro and radio calls have a speaker and text', () => {
    for (const l of [...intro().lines, ...tierLines(1), ...tierLines(2)]) {
      expect(l.who.length).toBeGreaterThan(0);
      expect(l.text).not.toContain('|');
    }
  });

  it('has an ending for each outcome', () => {
    for (const o of ['won', 'caught', 'time'] as const) {
      expect(ending(o).title.length).toBeGreaterThan(0);
      expect(ending(o).text.length).toBeGreaterThan(20);
    }
  });
});
