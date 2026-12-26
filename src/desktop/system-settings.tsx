import type {ComponentType,SVGProps} from 'react'
import {Clock3,Info,Keyboard,Monitor,Palette,Image as ImageIcon,RotateCcw,Wifi,RefreshCw,ChevronRight,FileCode2} from 'lucide-react'

export interface SystemSettingsProps {
  onThemes:()=>void
  onWallpapers:()=>void
  onBackup:()=>void
  onDisplay:()=>void
  onInfo:()=>void
  onShortcuts:()=>void
  onSoftwareUpdate:()=>void
  onExportHtml:()=>void
}
type SettingKey='themes'|'wallpapers'|'backup'|'info'|'shortcuts'|'display'|'html'
type SettingDefinition={key:SettingKey;label:string;action:keyof SystemSettingsProps;Icon:ComponentType<SVGProps<SVGSVGElement>>}
const settings:readonly SettingDefinition[]=[
  {key:'themes',label:'Themes',action:'onThemes',Icon:Palette},
  {key:'wallpapers',label:'Wallpapers',action:'onWallpapers',Icon:ImageIcon},
  {key:'backup',label:'Backup & Restore',action:'onBackup',Icon:Clock3},
  {key:'info',label:'Info',action:'onInfo',Icon:Info},
  {key:'shortcuts',label:'Shortcuts',action:'onShortcuts',Icon:Keyboard},
  {key:'display',label:'Display & Offline',action:'onDisplay',Icon:Monitor},
  {key:'html',label:'Export study content',action:'onExportHtml',Icon:FileCode2}
]

/** A real system window's content, not a file record or a context menu. */
export function SystemSettings(props:SystemSettingsProps){
  return <section className="system-settings" aria-label="Settings controls">
    <div className="system-settings-grid">
      {settings.map(({key,label,action,Icon})=><button type="button" className="system-settings-tile" key={key} onClick={props[action]}>
        <span className={'system-settings-art setting-art-'+key} aria-hidden="true">
          <Icon className="system-settings-icon" focusable="false" strokeWidth={1.75}/>
          {key==='backup'&&<RotateCcw className="system-settings-accent" focusable="false" strokeWidth={2.25}/>}
          {key==='display'&&<Wifi className="system-settings-accent" focusable="false" strokeWidth={2.25}/>}
        </span>
        <span className="system-settings-label">{label}</span>
      </button>)}
    </div>
    <button type="button" className="system-settings-update" onClick={props.onSoftwareUpdate}><span className="system-settings-art setting-art-update" aria-hidden="true"><RefreshCw focusable="false" strokeWidth={1.9}/></span><span>Software Update</span><ChevronRight aria-hidden="true"/></button>
  </section>
}
export default SystemSettings
