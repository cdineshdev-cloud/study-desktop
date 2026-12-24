import {captureReadingNoteTheme,type ReadingNoteTheme} from '../notes/note-export-theme'
import type {DiagramPalette} from './mermaid-policy'
/** Only fixed, validated app theme colors cross the renderer boundary. */
export function diagramPalette(theme:ReadingNoteTheme=captureReadingNoteTheme()):DiagramPalette{return {paper:theme.paper,ink:theme.ink,soft:theme.soft,accent:theme.accent}}
export const paletteKey=(palette:DiagramPalette)=>[palette.paper,palette.ink,palette.soft,palette.accent].join('|')
