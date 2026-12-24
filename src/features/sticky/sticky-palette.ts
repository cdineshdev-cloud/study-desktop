/** Persisted colour keys remain ordinary Entry.color strings. Existing keys and
 * original paper shades are preserved; unknown older/custom keys display yellow. */
export const stickyColours=['yellow','pink','mint','blue','lavender','peach','coral','rose','lilac','periwinkle','sky','aqua','sage','lime','cream'] as const
export type StickyColour=typeof stickyColours[number]
export const isStickyColour=(value:unknown):value is StickyColour=>typeof value==='string'&&stickyColours.some(c=>c===value)
export const stickyColour=(value?:string):StickyColour=>isStickyColour(value)?value:'yellow'
