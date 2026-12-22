/** User-facing filename only. Existing v1 archive signature, checksums and
 * private OPFS UUID filenames are deliberately unchanged.
 */
export const PORTABLE_EXTENSION='.dc'
export const PORTABLE_IMPORT_ACCEPT='.dc,.sdesk,application/octet-stream'
export const portableNameForExport=()=> 'StudyDesktop-'+new Date().toISOString().replace(/[:.]/g,'-')+PORTABLE_EXTENSION
export function isPortableBackupName(s:unknown):s is string{
 return typeof s==='string'&&s.length>0&&s.length<=200&&!/[\\/\x00-\x1f\x7f]/.test(s)&&/\.(?:dc|sdesk)$/i.test(s)
}
export function isNewPortableBackupName(s:unknown):s is string{return isPortableBackupName(s)&&/\.dc$/i.test(s)}
