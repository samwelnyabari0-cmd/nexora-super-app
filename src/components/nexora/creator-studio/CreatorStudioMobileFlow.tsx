[stdout cut: the last 4000 of 32264 bytes]
heckbox" checked={geoFence} disabled={!planCaps.geoFence} onChange={e=>setGeoFence(e.target.checked)}/></label></details>
            <details className="nx-card"><summary><span>◉ Audience</span><b className="text-cyan-300">{props.audience==="public"?"PUBLIC":"PRIVATE"}</b></summary><select value={props.audience} onChange={e=>props.onAudienceChange(e.target.value==="private"?"private":"public")} className="mt-2 w-full rounded-lg border border-white/10 bg-[#10152a] p-2 text-[10px]"><option value="public">Public</option><option value="private">Only me</option></select><p className="mt-1 text-[8px] text-slate-500">{props.uploadLimits}</p></details>
            <label className="nx-card flex min-w-0 items-center gap-2 p-2 text-[9px]"><input type="checkbox" checked={props.shareToAcademicHub} onChange={e=>props.onShareToAcademicHubChange(e.target.checked)}/><span className="min-w-0">Academic Hub</span></label>
            <details className="nx-card"><summary><span>Plan features</span><b className="text-cyan-300">{planCaps.label}</b></summary><div className="mt-2 grid gap-1.5"><div className="nx-limit-line"><span>Hotspots</span><b>{planCaps.hotspots===Infinity?"Unlimited":planCaps.hotspots}</b></div><div className="nx-limit-line"><span>Hashtags</span><b>{planCaps.hashtags}</b></div><div className="nx-limit-line"><span>Collaborators</span><b>{planCaps.collaborators===Infinity?"Unlimited":planCaps.collaborators}</b></div><div className="nx-limit-line"><span>Schedule / Geo-fence</span><b>{planCaps.schedule?"Included":"Pro"}</b></div><div className="nx-limit-line"><span>Multi-stem / Branching</span><b>{planCaps.multiStem?"Included":"Studio"}</b></div></div><p className="mt-2 text-[8px] text-slate-500">Storage and upload allowances follow your live account policy.</p></details>
          </div>
          <div className="nx-card shrink-0 p-2">
            <div className="flex items-center justify-between text-[9px]"><span className="font-bold">Pre-flight check</span><span className={props.caption.trim().length>=10&&!!props.media?"text-emerald-300":"text-amber-300"}>{props.caption.trim().length>=10&&props.media?"● READY":"● NEEDS REVIEW"}</span></div><div className="nx-compact-checklist mt-1 text-slate-400"><span>{props.caption.trim().length>=10?"✓":"○"} Caption</span><span>{props.media?"✓":"○"} Media</span><span>✓ Safe-zone</span><span>{hotspots.length} hotspot{hotspots.length===1?"":"s"}</span></div>
            {props.uploadProgress!==null&&<div className="mt-2"><div className="mb-1 flex justify-between text-[9px]"><span>{props.uploadStatus||"Uploading…"}</span><b>{props.uploadProgress}%</b></div><div className="h-1 overflow-hidden rounded-full bg-white/10"><div className="h-full bg-cyan-300" style={{width:`${props.uploadProgress}%`}}/></div></div>}
          </div>
        </section>}

        {(props.error||props.note)&&<p role={props.error?"alert":"status"} className="shrink-0 truncate text-[10px] text-rose-300">{props.error||props.note}</p>}
      </main>

      <footer className="nx-glass flex h-14 shrink-0 items-center justify-between gap-2 px-3 pb-[env(safe-area-inset-bottom)]">
        <div className="flex gap-2 text-[9px] text-slate-400"><span>{step==="launch"?"01 / 03":step==="lens"?"02 / 03":"03 / 03"}</span><span>·</span><span>{props.media?"Media ready":"No media selected"}</span></div>
        <div className="flex gap-2"><Button type="button" variant="ghost" size="sm" className="text-[10px]" onClick={props.onSaveDraft} disabled={props.saveDraftDisabled}>Save</Button><button type="button" aria-label={step==="launch"?"Open Lens Canvas":step==="lens"?"Open Publish Deck":"Publish creation"} className="nx-forward" disabled={!props.media || (step==="publish"&&props.publishDisabled)} onClick={goNext}><span>{step==="launch"?"Open Lens":step==="lens"?"Open Publish":"Publish"}</span>{step==="publish"?<Sparkles className="h-4 w-4"/>:<ArrowRight className="h-4 w-4"/>}</button></div>
      </footer>
    </div>
  );
}