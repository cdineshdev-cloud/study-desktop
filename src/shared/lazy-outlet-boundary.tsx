import React from 'react'

/** A deferred feature can fail to load after cache eviction, an interrupted
 * deployment, or another render failure. Keep the surrounding window/shell
 * alive so unrelated editors and pending local saves are not removed. Never
 * reload automatically or intercept independent asynchronous write errors. */
export default class LazyOutletBoundary extends React.Component<{label:string;children:React.ReactNode},{failed:boolean}>{
 state={failed:false}
 static getDerivedStateFromError(){return {failed:true}}
 render(){
  if(!this.state.failed)return this.props.children
  return <section className="lazy-outlet-error" role="alert" aria-label={this.props.label+' unavailable'}>
   <strong>{this.props.label} couldn’t open.</strong>
   <p>Your saved files have not been cleared. Keep any other editing windows open until they show Saved locally.</p>
   <p>Reconnect to the internet, save your open edits, then close and reopen Study Desktop. If backup tools are available, export a copy first. Do not clear browser data.</p>
  </section>
 }
}
