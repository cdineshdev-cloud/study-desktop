/** Device UI preferences use the existing v2 preference-row shape. A portable
 * archive has one required row, so nonportable UI choices are represented by
 * fixed defaults, never by their source-device values. */
export const DEFAULT_WORKSPACE_PREFERENCES={id:'prefs',theme:'System',wall:'Lake',custom:'',size:74,gap:12,opacity:94,reduce:false,view:'grid',sort:'Manual',migrated:true}
export type WorkspacePreferences=typeof DEFAULT_WORKSPACE_PREFERENCES
export function portablePreferences(value:unknown):WorkspacePreferences{
 const p=value as Partial<WorkspacePreferences>|undefined
 if(!p||p.id!=='prefs'||typeof p.theme!=='string'||typeof p.wall!=='string'||typeof p.custom!=='string')throw Error('Stored theme or wallpaper preferences are unavailable.')
 // Selected theme/wallpaper are explicitly portable. The custom asset ID is
 // kept even while a built-in wallpaper is selected; its bytes are in assets.
 return {...DEFAULT_WORKSPACE_PREFERENCES,theme:p.theme,wall:p.wall,custom:p.custom}
}
/** A verified import restores the archive's selected appearance and its
 * custom asset; device-specific controls keep the current destination values.
 * Validate at the archive/store boundary before committing the staged row. */
export function withDestinationUi(appearance:WorkspacePreferences,device:WorkspacePreferences):WorkspacePreferences{
 return {...appearance,size:device.size,gap:device.gap,opacity:device.opacity,reduce:device.reduce,view:device.view,sort:device.sort,migrated:true}
}
