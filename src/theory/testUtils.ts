import { type SpelledNote, noteName } from './notes';

export const noteNames = (notes: SpelledNote[]): string[] => notes.map(noteName);
