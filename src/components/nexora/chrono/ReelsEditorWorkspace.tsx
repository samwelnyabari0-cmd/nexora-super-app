        <div className="flex w-full max-w-2xl shrink-0 items-center justify-center gap-1.5">
          <button
            onClick={() => void togglePlay()}
            disabled={!duration || exporting}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#ff2e93] text-white disabled:opacity-30"
            aria-label={playing ? "Pause video" : "Play video"}
          >
            {playing ? <Pause size={18} /> : <Play size={18} />}
          </button>
          <span className="min-w-24 text-center text-xs tabular-nums text-white/65">
            {formatTime(playhead)} / {formatTime(duration)}
          </span>
          <button
            onClick={() => setMuted((value) => !value)}
            disabled={!duration}
            className="rounded-lg border border-white/10 p-2 disabled:opacity-30"
            aria-label={muted ? "Unmute video" : "Mute video"}
          >
            {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>
          <button onClick={() => setSafeZone((value) => !value)} disabled={!duration} className={"rounded-lg border px-2.5 py-2 text-[10px] font-bold " + (safeZone ? "border-[#ff2e93]/50 bg-[#ff2e93]/15 text-pink-200" : "border-white/10 text-white/60")}>Safe Zone</button>
          <input
            aria-label="Video volume"
            type="range"
            min="0"
            max="1"
            step=".01"
            value={volume}
            onChange={(event) => setVolume(Number(event.target.value))}
            className="w-14 shrink-0 accent-[#ff2e93]"
          />
        </div>
      </section>

      <section className={"flex " + (activeTab === "trim" ? "h-[92px]" : "h-[116px]") + " min-h-0 shrink-0 flex-col overflow-hidden border-t border-white/10 bg-[#101522] px-2 py-1.5"}>
        <div hidden={activeTab !== "trim"} className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-hidden">
          <div className="flex h-6 shrink-0 items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {ratios.map((value) => (
              <button
                key={value}
                onClick={() => { setRatio(value); setReadyExport(null); }}
                className={"h-6 shrink-0 rounded-full border px-2.5 text-[10px] font-bold " + (ratio === value ? "border-cyan-300 bg-cyan-300 text-slate-950" : "border-white/10 bg-white/5 text-white/60")}
                aria-pressed={ratio === value}
              >
                {value === "source" ? "Orig" : value}
              </button>
            ))}
          </div>
          <div className="grid min-h-0 flex-1 grid-cols-[42px_minmax(0,1fr)_48px] grid-rows-2 items-center gap-x-2 gap-y-0 text-[9px] font-bold text-white/55">
            <span>START</span>
            <input aria-label="Trim start" type="range" min="0" max={Math.max(0, duration)} step=".05" value={start} disabled={!duration || exporting} onChange={(event) => onStartChange(Number(event.target.value))} className="w-full accent-cyan-300" />
            <span className="text-right tabular-nums">{formatTime(start)}</span>
            <span>END</span>
            <input aria-label="Trim end" type="range" min="0" max={duration || 1} step=".05" value={end} disabled={!duration || exporting} onChange={(event) => onEndChange(Number(event.target.value))} className="w-full accent-cyan-300" />
            <button onClick={() => seek(start)} disabled={!duration || exporting} className="rounded-md bg-white/5 px-1.5 py-1 text-[9px] text-white/75 disabled:opacity-30">Reset</button>
          </div>
        </div>
        <div hidden={activeTab !== "adjust"} className="flex min-h-0 flex-1 snap-x snap-mandatory items-stretch gap-2 overflow-x-auto overflow-y-hidden">
        <div className="mt-1 flex w-[min(86vw,340px)] shrink-0 snap-start flex-col gap-1 rounded-lg border border-white/10 bg-black/20 p-2">
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1 text-[10px] font-bold tracking-wide text-cyan-100">
              <AudioLines size={14} /> AUDIO LAYERS · {audioTracks.length}/4
            </div>
            <button
              onClick={() => audioFilesRef.current?.click()}
              disabled={!duration || audioLoading || exporting || audioTracks.length >= 4}
              className="flex shrink-0 items-center gap-1 rounded-md border border-cyan-300/20 bg-cyan-300/10 px-2 py-1.5 text-[10px] font-bold text-cyan-100 disabled:opacity-40"
            >
              {audioLoading ? <span className="animate-pulse">Loading…</span> : <><Plus size={12} /> Add audio</>}
            </button>
            <input
              ref={audioFilesRef}
              hidden
              type="file"
              accept="audio/*"
              multiple
              onChange={(event) => {
                void addAudioFiles(event.target.files);
                event.currentTarget.value = "";
              }}
            />
          </div>
          {audioTracks.length === 0 ? (
            <div className="text-[10px] text-white/40">Add up to four music, voice or sound-effect layers.</div>
          ) : (
            <div className="flex min-h-0 gap-2 overflow-x-auto overflow-y-hidden overscroll-x-contain">
              {audioTracks.map((track, index) => (
                <div key={track.id} className="w-[min(74vw,280px)] shrink-0 rounded-md border border-white/10 bg-white/[0.035] p-1.5">
                  <div className="grid grid-cols-[minmax(0,1fr)_76px_66px_auto_auto] items-center gap-1.5">
                    <div className="min-w-0">
                      <div className="truncate text-[10px] font-semibold text-white/80">
                        {index + 1}. {track.name}
                      </div>
                      <div className="text-[9px] text-white/35">
                        {formatTime(track.offset)} · {formatTime(track.trimEnd - track.trimStart)}
                      </div>
                    </div>
                    <label className="grid min-w-0 gap-0.5 text-[8px] text-white/45">
                      Offset
                      <input
                        aria-label={track.name + " offset"}
                        type="range"
                        min="0"
                        max={Math.max(0, duration)}
                        step=".1"
                        value={track.offset}
                        onChange={(event) => updateAudioTrack(track.id, { offset: Number(event.target.value) })}
                        className="w-full accent-cyan-300"
                      />
                    </label>
                    <label className="grid min-w-0 gap-0.5 text-[8px] text-white/45">
                      Gain
                      <input
                        aria-label={track.name + " volume"}
                        type="range"
                        min="0"
                        max="2"
                        step=".01"
                        value={track.gain}
                        onChange={(event) => updateAudioTrack(track.id, { gain: Number(event.target.value) })}
                        className="w-full accent-cyan-300"
                      />
                    </label>
                    <button
                      onClick={() => updateAudioTrack(track.id, { muted: !track.muted })}
                      className={"rounded p-1 " + (track.muted ? "text-amber-300" : "text-white/60")}
                      aria-label={track.muted ? "Unmute " + track.name : "Mute " + track.name}
                    >
                      {track.muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
                    </button>
                    <button
                      onClick={() => {
                        const nextTracks = audioTracksRef.current.filter((item) => item.id !== track.id);
                        audioTracksRef.current = nextTracks;
                        setAudioTracks(nextTracks);
                        setReadyExport(null);
                        if (videoRef.current && !videoRef.current.paused) {
                          void startTrackAudio(videoRef.current.currentTime, end).catch(() => undefined);
                        }
                      }}
                      className="rounded p-1 text-rose-300"
                      aria-label={"Remove " + track.name}
                    >
                      <X size={13} />
                    </button>
                  </div>
                  <details className="mt-1">
                    <summary className="cursor-pointer select-none text-[9px] text-cyan-100/60">Trim and fades</summary>
                    <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-2">
                      <label className="grid gap-1 text-[9px] text-white/50">
                        Clip in · {formatTime(track.trimStart)}
                        <input
                          aria-label={track.name + " trim in"}
                          type="range"
                          min="0"
                          max={Math.max(0, track.trimEnd - 0.05)}
                          step=".05"
                          value={track.trimStart}
                          onChange={(event) => updateAudioTrack(track.id, {
                            trimStart: Math.min(Number(event.target.value), track.trimEnd - 0.05),
                          })}
                          className="w-full accent-cyan-300"
                        />
                      </label>
                      <label className="grid gap-1 text-[9px] text-white/50">
                        Clip out · {formatTime(track.trimEnd)}
                        <input
                          aria-label={track.name + " trim out"}
                          type="range"
                          min={Math.min(track.trimStart + 0.05, track.buffer.duration)}
                          max={track.buffer.duration}
                          step=".05"
                          value={track.trimEnd}
                          onChange={(event) => updateAudioTrack(track.id, {
                            trimEnd: Math.max(track.trimStart + 0.05, Number(event.target.value)),
                          })}
                          className="w-full accent-cyan-300"
                        />
                      </label>
                      <label className="grid gap-1 text-[9px] text-white/50">
                        Fade in · {track.fadeIn.toFixed(1)}s
                        <input
                          aria-label={track.name + " fade in"}
                          type="range"
                          min="0"
                          max="5"
                          step=".1"
                          value={track.fadeIn}
                          onChange={(event) => updateAudioTrack(track.id, { fadeIn: Number(event.target.value) })}
                          className="w-full accent-cyan-300"
                        />
                      </label>
                      <label className="grid gap-1 text-[9px] text-white/50">
                        Fade out · {track.fadeOut.toFixed(1)}s
                        <input
                          aria-label={track.name + " fade out"}
                          type="range"
                          min="0"
                          max="5"
                          step=".1"
                          value={track.fadeOut}
                          onChange={(event) => updateAudioTrack(track.id, { fadeOut: Number(event.target.value) })}
                          className="w-full accent-cyan-300"
                        />
                      </label>
                    </div>
                  </details>
                </div>
              ))}
            </div>
          )}
        </div>

        <details className="mt-1 flex w-[min(86vw,340px)] shrink-0 snap-start flex-col justify-center rounded-lg border border-white/10 bg-black/20 p-2">
          <summary className="flex cursor-pointer list-none items-center gap-2 text-[10px] font-bold text-cyan-100">
            <SlidersHorizontal size={14} /> EFFECTS & TRANSITIONS
          </summary>
          <div className="mt-2 space-y-2">
            <div className="flex gap-1 overflow-x-auto">
              {effectPresets.map((preset) => (
                <button
                  key={preset.id}
                  onClick={() => { setEffectPreset(preset.id); setReadyExport(null); }}
                  className={
                    "shrink-0 rounded-md px-2 py-1.5 text-[9px] font-bold " +
                    (effectPreset === preset.id ? "bg-violet-400 text-slate-950" : "bg-white/5 text-white/60")
                  }
                  aria-pressed={effectPreset === preset.id}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-x-3 gap-y-2">
              <label className="grid gap-1 text-[9px] text-white/50">
                Brightness · {brightness}%
                <input type="range" min="50" max="150" value={brightness} onChange={(event) => { setBrightness(Number(event.target.value)); setReadyExport(null); }} className="w-full accent-violet-300" />
              </label>
              <label className="grid gap-1 text-[9px] text-white/50">
                Contrast · {contrast}%
                <input type="range" min="50" max="150" value={contrast} onChange={(event) => { setContrast(Number(event.target.value)); setReadyExport(null); }} className="w-full accent-violet-300" />
              </label>
              <label className="grid gap-1 text-[9px] text-white/50">
                Saturation · {saturation}%
                <input type="range" min="0" max="200" value={saturation} onChange={(event) => { setSaturation(Number(event.target.value)); setReadyExport(null); }} className="w-full accent-violet-300" />
              </label>
              <label className="grid gap-1 text-[9px] text-white/50">
                Soft blur · {blur.toFixed(1)}px
                <input type="range" min="0" max="8" step=".5" value={blur} onChange={(event) => { setBlur(Number(event.target.value)); setReadyExport(null); }} className="w-full accent-violet-300" />
              </label>
            </div>
            <div className="grid grid-cols-[100px_1fr_48px] items-center gap-2">
              <label htmlFor="reels-transition" className="text-[9px] font-bold text-white/55">Transition</label>
              <select
                id="reels-transition"
                value={transition}
                onChange={(event) => { setTransition(event.target.value as ReelsTransition); setReadyExport(null); }}
                className="min-w-0 rounded-md border border-white/10 bg-[#080a12] px-2 py-1.5 text-[10px] text-white"
              >
                {transitions.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
              </select>
              <span className="text-right text-[9px] tabular-nums text-white/45">{transitionDuration.toFixed(1)}s</span>
            </div>
            <input
              aria-label="Transition duration"
              type="range"
              min=".1"
              max="2.5"
              step=".1"
              value={transitionDuration}
              onChange={(event) => { setTransitionDuration(Number(event.target.value)); setReadyExport(null); }}
              className="w-full accent-violet-300"
              disabled={transition === "none"}
            />
          </div>
        </details>

        </div>
        <div hidden={activeTab !== "caption"} className="flex min-h-0 flex-1 snap-x snap-mandatory items-stretch gap-2 overflow-x-auto overflow-y-hidden">
        <div className="flex w-[min(82vw,320px)] shrink-0 snap-start flex-col justify-center gap-2 rounded-lg border border-white/10 bg-black/20 p-2">
          <input
            value={caption}
            onChange={(event) => { setCaption(event.target.value); setReadyExport(null); }}
            placeholder="Add caption overlay…"
            className="min-w-0 rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-xs outline-none focus:border-cyan-300/50"
          />
          <input
            aria-label="Caption color"
            type="color"
            value={captionColor}
            onChange={(event) => { setCaptionColor(event.target.value); setReadyExport(null); }}
            className="h-9 w-10 rounded border-0 bg-transparent"
          />
          <button
            onClick={() => { setBold((value) => !value); setReadyExport(null); }}
            className={"rounded-lg border px-3 text-xs font-black " + (bold ? "border-cyan-300/40 text-cyan-200" : "border-white/10 text-white/60")}
            aria-label="Toggle bold caption"
          >
            B
          </button>
        </div>
        <div className="flex w-[min(72vw,260px)] shrink-0 snap-start items-center gap-2 rounded-lg border border-white/10 bg-black/20 p-2">
          <span className="w-16 text-[10px] text-white/50">Text size</span>
          <input
            type="range"
            min="14"
            max="48"
            value={fontSize}
            onChange={(event) => { setFontSize(Number(event.target.value)); setReadyExport(null); }}
            className="flex-1 accent-cyan-300"
          />
          <span className="w-7 text-right text-[10px]">{fontSize}</span>
        </div>

        </div>
        <div hidden={activeTab !== "speed"} className="mt-1 flex min-h-0 flex-1 shrink-0 snap-start flex-col justify-center rounded-lg border border-white/10 bg-black/20 p-2">
          <div className="mb-2 text-[10px] font-bold tracking-wider text-white/55">PLAYBACK SPEED</div>
          <div className="flex flex-wrap gap-2">{[0.5, 0.75, 1, 1.25, 1.5, 2].map((value) => <button key={value} onClick={() => { setSpeed(value); if (videoRef.current) videoRef.current.playbackRate = value; setReadyExport(null); }} className={"rounded-lg border px-3 py-2 text-xs font-bold " + (speed === value ? "border-[#ff2e93] bg-[#ff2e93] text-white" : "border-white/10 bg-white/5 text-white/65")}>{value}x</button>)}</div>
          <p className="mt-2 text-[9px] text-white/40">Speed follows through to the preview, audio layers and export.</p>
        </div>
        <div hidden={activeTab !== "kit"} className="mt-1 flex min-h-0 flex-1 shrink-0 snap-start flex-col justify-center rounded-lg border border-white/10 bg-black/20 p-2">
          <div className="mb-2 text-[10px] font-bold tracking-wider text-white/55">QUICK LOOKS</div>
          <div className="flex flex-wrap gap-2">{(["clean", "editorial", "punchy"] as const).map((kit) => <button key={kit} onClick={() => applyKit(kit)} className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-[10px] font-bold uppercase tracking-wide text-white/75">{kit}</button>)}</div>
        </div>
        <div className="sr-only" aria-live="polite">{exporting ? "Rendering " + Math.round(exportPct) + "%" : notice || (readyExport ? "Export ready: " + readyExport.fileName : "")}</div>
        <canvas ref={canvasRef} className="hidden" aria-hidden="true" />
      </section>
      <nav aria-label="Reels editing tools" className="grid h-[52px] shrink-0 grid-cols-5 border-t border-white/10 bg-[#0b0b0f] pb-[env(safe-area-inset-bottom)]">
        {([
          ["trim", "✂️", "Trim"], ["adjust", "🎛️", "Adjust"], ["caption", "🔤", "Caption"], ["speed", "⚡", "Speed"], ["kit", "📦", "Kit"],
        ] as const).map(([id, icon, label]) => <button key={id} onClick={() => setActiveTab(id)} aria-pressed={activeTab === id} className={"flex flex-col items-center justify-center gap-1 text-[10px] font-extrabold " + (activeTab === id ? "text-[#ff2e93]" : "text-white/45")}><span className="text-base leading-none">{icon}</span>{label}</button>)}
      </nav>
    </main>
  );
}
        <div className="flex h-9 w-full shrink-0 items-center gap-1.5 px-1">
          <button
            onClick={() => void togglePlay()}
            disabled={!duration || exporting}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#ff2e93] text-white disabled:opacity-30"
            aria-label={playing ? "Pause video" : "Play video"}
          >
            {playing ? <Pause size={16} /> : <Play size={16} />}
          </button>
          <span className="shrink-0 text-[10px] tabular-nums text-white/65">
            {formatTime(playhead)} / {formatTime(duration)}
          </span>
          <button
            onClick={() => setMuted((value) => !value)}
            disabled={!duration}
            className="grid h-7 w-7 shrink-0 place-items-center rounded-md border border-white/10 disabled:opacity-30"
            aria-label={muted ? "Unmute video" : "Mute video"}
          >
            {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
          </button>
          <button onClick={() => setSafeZone((value) => !value)} disabled={!duration} className={"h-7 shrink-0 rounded-md border px-2 text-[9px] font-bold " + (safeZone ? "border-[#ff2e93]/50 bg-[#ff2e93]/15 text-pink-200" : "border-white/10 text-white/60")}>Safe</button>
          <input
            aria-label="Scrub video"
            type="range"
            min={start}
            max={Math.max(start + 0.01, end)}
            step=".03"
            value={Math.max(start, Math.min(end, playhead))}
            disabled={!duration || exporting}
            onChange={(event) => seek(Number(event.target.value))}
            className="min-w-0 flex-1 accent-[#ff2e93]"
          />
        </div>
      </section>

      <section className="flex h-[25dvh] min-h-[112px] max-h-[208px] shrink-0 flex-col overflow-hidden border-t border-white/10 bg-[#101522] p-2 pb-[max(6px,env(safe-area-inset-bottom))]">
        <div hidden={activeTab !== "trim"} className="flex min-h-0 flex-1 snap-x snap-mandatory items-stretch gap-2 overflow-x-auto overflow-y-hidden">
        <div className="flex w-[min(82vw,320px)] shrink-0 snap-start flex-col justify-center gap-2 rounded-lg border border-white/10 bg-black/20 p-2">
          <div className="flex items-center gap-1 text-xs font-bold text-white/70">
            <Scissors size={14} /> TRIM · {formatTime(start)} — {formatTime(end)}
          </div>
          <div className="flex max-w-full gap-1 overflow-x-auto">
            {ratios.map((value) => (
              <button
                key={value}
                onClick={() => { setRatio(value); setReadyExport(null); }}
                className={
                  "shrink-0 rounded-md px-2 py-1 text-[10px] font-bold " +
                  (ratio === value ? "bg-cyan-300 text-slate-950" : "bg-white/5 text-white/60")
                }
                aria-pressed={ratio === value}
              >
                {ratioLabel(value)}
              </button>
            ))}
          </div>
        </div>

        <div className="grid w-[min(72vw,260px)] shrink-0 snap-start grid-cols-[42px_1fr_42px] items-center gap-2 rounded-lg border border-white/10 bg-black/20 p-2 text-[10px] text-white/55">
          <span>START</span>
          <input
            aria-label="Trim start"
            type="range"
            min="0"
            max={Math.max(0, duration)}
            step=".05"
            value={start}
            disabled={!duration || exporting}
            onChange={(event) => onStartChange(Number(event.target.value))}
            className="w-full accent-cyan-300"
          />
          <span className="text-right tabular-nums">{formatTime(start)}</span>
        </div>
        <div className="grid w-[min(72vw,260px)] shrink-0 snap-start grid-cols-[42px_1fr_42px] items-center gap-2 rounded-lg border border-white/10 bg-black/20 p-2 text-[10px] text-white/55">
          <span>END</span>
          <input
            aria-label="Trim end"
            type="range"
            min="0"
            max={duration || 1}
            step=".05"
            value={end}
            disabled={!duration || exporting}
            onChange={(event) => onEndChange(Number(event.target.value))}
            className="w-full accent-cyan-300"
          />
          <span className="text-right tabular-nums">{formatTime(end)}</span>
        </div>
        <div className="flex w-[min(72vw,260px)] shrink-0 snap-start items-center gap-2 rounded-lg border border-white/10 bg-black/20 p-2">
          <input
            aria-label="Scrub timeline"
            type="range"
            min={start}
            max={Math.max(start + 0.01, end)}
            step=".03"
            value={Math.max(start, Math.min(end, playhead))}
            disabled={!duration || exporting}
            onChange={(event) => seek(Number(event.target.value))}
            className="w-full accent-cyan-300"
          />
          <button
            onClick={() => seek(start)}
            disabled={!duration || exporting}
            className="rounded-md bg-white/5 px-2 py-1 text-[10px]"
          >
            Reset
          </button>
        </div>

        </div>
        <div hidden={activeTab !== "adjust"} className="flex min-h-0 flex-1 snap-x snap-mandatory items-stretch gap-2 overflow-x-auto overflow-y-hidden">
        <div className="mt-1 flex w-[min(86vw,340px)] shrink-0 snap-start flex-col gap-1 rounded-lg border border-white/10 bg-black/20 p-2">
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1 text-[10px] font-bold tracking-wide text-cyan-100">
              <AudioLines size={14} /> AUDIO LAYERS · {audioTracks.length}/4
            </div>
            <button
              onClick={() => audioFilesRef.current?.click()}
              disabled={!duration || audioLoading || exporting || audioTracks.length >= 4}
              className="flex shrink-0 items-center gap-1 rounded-md border border-cyan-300/20 bg-cyan-300/10 px-2 py-1.5 text-[10px] font-bold text-cyan-100 disabled:opacity-40"
            >
              {audioLoading ? <span className="animate-pulse">Loading…</span> : <><Plus size={12} /> Add audio</>}
            </button>
            <input
              ref={audioFilesRef}
              hidden
              type="file"
              accept="audio/*"
              multiple
              onChange={(event) => {
                void addAudioFiles(event.target.files);
                event.currentTarget.value = "";
              }}
            />
          </div>
          {audioTracks.length === 0 ? (
            <div className="text-[10px] text-white/40">Add up to four music, voice or sound-effect layers.</div>
          ) : (
            <div className="flex min-h-0 gap-2 overflow-x-auto overflow-y-hidden overscroll-x-contain">
              {audioTracks.map((track, index) => (
                <div key={track.id} className="w-[min(74vw,280px)] shrink-0 rounded-md border border-white/10 bg-white/[0.035] p-1.5">
                  <div className="grid grid-cols-[minmax(0,1fr)_76px_66px_auto_auto] items-center gap-1.5">
                    <div className="min-w-0">
                      <div className="truncate text-[10px] font-semibold text-white/80">
                        {index + 1}. {track.name}
                      </div>
                      <div className="text-[9px] text-white/35">
                        {formatTime(track.offset)} · {formatTime(track.trimEnd - track.trimStart)}
                      </div>
                    </div>
                    <label className="grid min-w-0 gap-0.5 text-[8px] text-white/45">
                      Offset
                      <input
                        aria-label={track.name + " offset"}
                        type="range"
                        min="0"
                        max={Math.max(0, duration)}
                        step=".1"
                        value={track.offset}
                        onChange={(event) => updateAudioTrack(track.id, { offset: Number(event.target.value) })}
                        className="w-full accent-cyan-300"
                      />
                    </label>
                    <label className="grid min-w-0 gap-0.5 text-[8px] text-white/45">
                      Gain
                      <input
                        aria-label={track.name + " volume"}
                        type="range"
                        min="0"
                        max="2"
                        step=".01"
                        value={track.gain}
                        onChange={(event) => updateAudioTrack(track.id, { gain: Number(event.target.value) })}
                        className="w-full accent-cyan-300"
                      />
                    </label>
                    <button
                      onClick={() => updateAudioTrack(track.id, { muted: !track.muted })}
                      className={"rounded p-1 " + (track.muted ? "text-amber-300" : "text-white/60")}
                      aria-label={track.muted ? "Unmute " + track.name : "Mute " + track.name}
                    >
                      {track.muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
                    </button>
                    <button
                      onClick={() => {
                        const nextTracks = audioTracksRef.current.filter((item) => item.id !== track.id);
                        audioTracksRef.current = nextTracks;
                        setAudioTracks(nextTracks);
                        setReadyExport(null);
                        if (videoRef.current && !videoRef.current.paused) {
                          void startTrackAudio(videoRef.current.currentTime, end).catch(() => undefined);
                        }
                      }}
                      className="rounded p-1 text-rose-300"
                      aria-label={"Remove " + track.name}
                    >
                      <X size={13} />
                    </button>
                  </div>
                  <details className="mt-1">
                    <summary className="cursor-pointer select-none text-[9px] text-cyan-100/60">Trim and fades</summary>
                    <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-2">
                      <label className="grid gap-1 text-[9px] text-white/50">
                        Clip in · {formatTime(track.trimStart)}
                        <input
                          aria-label={track.name + " trim in"}
                          type="range"
                          min="0"
                          max={Math.max(0, track.trimEnd - 0.05)}
                          step=".05"
                          value={track.trimStart}
                          onChange={(event) => updateAudioTrack(track.id, {
                            trimStart: Math.min(Number(event.target.value), track.trimEnd - 0.05),
                          })}
                          className="w-full accent-cyan-300"
                        />
                      </label>
                      <label className="grid gap-1 text-[9px] text-white/50">
                        Clip out · {formatTime(track.trimEnd)}
                        <input
                          aria-label={track.name + " trim out"}
                          type="range"
                          min={Math.min(track.trimStart + 0.05, track.buffer.duration)}
                          max={track.buffer.duration}
                          step=".05"
                          value={track.trimEnd}
                          onChange={(event) => updateAudioTrack(track.id, {
                            trimEnd: Math.max(track.trimStart + 0.05, Number(event.target.value)),
                          })}
                          className="w-full accent-cyan-300"
                        />
                      </label>
                      <label className="grid gap-1 text-[9px] text-white/50">
                        Fade in · {track.fadeIn.toFixed(1)}s
                        <input
                          aria-label={track.name + " fade in"}
                          type="range"
                          min="0"
                          max="5"
                          step=".1"
                          value={track.fadeIn}
                          onChange={(event) => updateAudioTrack(track.id, { fadeIn: Number(event.target.value) })}
                          className="w-full accent-cyan-300"
                        />
                      </label>
                      <label className="grid gap-1 text-[9px] text-white/50">
                        Fade out · {track.fadeOut.toFixed(1)}s
                        <input
                          aria-label={track.name + " fade out"}
                          type="range"
                          min="0"
                          max="5"
                          step=".1"
                          value={track.fadeOut}
                          onChange={(event) => updateAudioTrack(track.id, { fadeOut: Number(event.target.value) })}
                          className="w-full accent-cyan-300"
                        />
                      </label>
                    </div>
                  </details>
                </div>
              ))}
            </div>
          )}
        </div>

        <details className="mt-1 flex w-[min(86vw,340px)] shrink-0 snap-start flex-col justify-center rounded-lg border border-white/10 bg-black/20 p-2">
          <summary className="flex cursor-pointer list-none items-center gap-2 text-[10px] font-bold text-cyan-100">
            <SlidersHorizontal size={14} /> EFFECTS & TRANSITIONS
          </summary>
          <div className="mt-2 space-y-2">
            <div className="flex gap-1 overflow-x-auto">
              {effectPresets.map((preset) => (
                <button
                  key={preset.id}
                  onClick={() => { setEffectPreset(preset.id); setReadyExport(null); }}
                  className={
                    "shrink-0 rounded-md px-2 py-1.5 text-[9px] font-bold " +
                    (effectPreset === preset.id ? "bg-violet-400 text-slate-950" : "bg-white/5 text-white/60")
                  }
                  aria-pressed={effectPreset === preset.id}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-x-3 gap-y-2">
              <label className="grid gap-1 text-[9px] text-white/50">
                Brightness · {brightness}%
                <input type="range" min="50" max="150" value={brightness} onChange={(event) => { setBrightness(Number(event.target.value)); setReadyExport(null); }} className="w-full accent-violet-300" />
              </label>
              <label className="grid gap-1 text-[9px] text-white/50">
                Contrast · {contrast}%
                <input type="range" min="50" max="150" value={contrast} onChange={(event) => { setContrast(Number(event.target.value)); setReadyExport(null); }} className="w-full accent-violet-300" />
              </label>
              <label className="grid gap-1 text-[9px] text-white/50">
                Saturation · {saturation}%
                <input type="range" min="0" max="200" value={saturation} onChange={(event) => { setSaturation(Number(event.target.value)); setReadyExport(null); }} className="w-full accent-violet-300" />
              </label>
              <label className="grid gap-1 text-[9px] text-white/50">
                Soft blur · {blur.toFixed(1)}px
                <input type="range" min="0" max="8" step=".5" value={blur} onChange={(event) => { setBlur(Number(event.target.value)); setReadyExport(null); }} className="w-full accent-violet-300" />
              </label>
            </div>
            <div className="grid grid-cols-[100px_1fr_48px] items-center gap-2">
              <label htmlFor="reels-transition" className="text-[9px] font-bold text-white/55">Transition</label>
              <select
                id="reels-transition"
                value={transition}
                onChange={(event) => { setTransition(event.target.value as ReelsTransition); setReadyExport(null); }}
                className="min-w-0 rounded-md border border-white/10 bg-[#080a12] px-2 py-1.5 text-[10px] text-white"
              >
                {transitions.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
              </select>
              <span className="text-right text-[9px] tabular-nums text-white/45">{transitionDuration.toFixed(1)}s</span>
            </div>
            <input
              aria-label="Transition duration"
              type="range"
              min=".1"
              max="2.5"
              step=".1"
              value={transitionDuration}
              onChange={(event) => { setTransitionDuration(Number(event.target.value)); setReadyExport(null); }}
              className="w-full accent-violet-300"
              disabled={transition === "none"}
            />
          </div>
        </details>

        </div>
        <div hidden={activeTab !== "caption"} className="flex min-h-0 flex-1 snap-x snap-mandatory items-stretch gap-2 overflow-x-auto overflow-y-hidden">
        <div className="flex w-[min(82vw,320px)] shrink-0 snap-start flex-col justify-center gap-2 rounded-lg border border-white/10 bg-black/20 p-2">
          <input
            value={caption}
            onChange={(event) => { setCaption(event.target.value); setReadyExport(null); }}
            placeholder="Add caption overlay…"
            className="min-w-0 rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-xs outline-none focus:border-cyan-300/50"
          />
          <input
            aria-label="Caption color"
            type="color"
            value={captionColor}
            onChange={(event) => { setCaptionColor(event.target.value); setReadyExport(null); }}
            className="h-9 w-10 rounded border-0 bg-transparent"
          />
          <button
            onClick={() => { setBold((value) => !value); setReadyExport(null); }}
            className={"rounded-lg border px-3 text-xs font-black " + (bold ? "border-cyan-300/40 text-cyan-200" : "border-white/10 text-white/60")}
            aria-label="Toggle bold caption"
          >
            B
          </button>
        </div>
        <div className="flex w-[min(72vw,260px)] shrink-0 snap-start items-center gap-2 rounded-lg border border-white/10 bg-black/20 p-2">
          <span className="w-16 text-[10px] text-white/50">Text size</span>
          <input
            type="range"
            min="14"
            max="48"
            value={fontSize}
            onChange={(event) => { setFontSize(Number(event.target.value)); setReadyExport(null); }}
            className="flex-1 accent-cyan-300"
          />
          <span className="w-7 text-right text-[10px]">{fontSize}</span>
        </div>

        </div>
        <div hidden={activeTab !== "speed"} className="mt-1 flex min-h-0 flex-1 shrink-0 snap-start flex-col justify-center rounded-lg border border-white/10 bg-black/20 p-2">
          <div className="mb-2 text-[10px] font-bold tracking-wider text-white/55">PLAYBACK SPEED</div>
          <div className="flex flex-wrap gap-2">{[0.5, 0.75, 1, 1.25, 1.5, 2].map((value) => <button key={value} onClick={() => { setSpeed(value); if (videoRef.current) videoRef.current.playbackRate = value; setReadyExport(null); }} className={"rounded-lg border px-3 py-2 text-xs font-bold " + (speed === value ? "border-[#ff2e93] bg-[#ff2e93] text-white" : "border-white/10 bg-white/5 text-white/65")}>{value}x</button>)}</div>
          <p className="mt-2 text-[9px] text-white/40">Speed follows through to the preview, audio layers and export.</p>
        </div>
        <div hidden={activeTab !== "kit"} className="mt-1 flex min-h-0 flex-1 shrink-0 snap-start flex-col justify-center rounded-lg border border-white/10 bg-black/20 p-2">
          <div className="mb-2 text-[10px] font-bold tracking-wider text-white/55">QUICK LOOKS</div>
          <div className="flex flex-wrap gap-2">{(["clean", "editorial", "punchy"] as const).map((kit) => <button key={kit} onClick={() => applyKit(kit)} className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-[10px] font-bold uppercase tracking-wide text-white/75">{kit}</button>)}</div>
        </div>
        <div className="mt-3 flex items-center justify-between gap-2">
          <span className="min-w-0 truncate text-[10px] text-white/40" aria-live="polite">
            {exporting ? "Rendering " + Math.round(exportPct) + "%" : notice}
          </span>
          <div className="flex shrink-0 items-center gap-2">
            {exporting ? (
              <button
                onClick={cancelExport}
                className="flex items-center gap-1 rounded-lg border border-rose-300/30 px-3 py-2.5 text-xs font-bold text-rose-200"
              >
                <X size={14} /> Cancel
              </button>
            ) : readyExport ? (
              <button
                onClick={() => void saveExport()}
                className="flex items-center gap-1.5 rounded-lg bg-emerald-300 px-4 py-2.5 text-xs font-black text-slate-950"
              >
                <Check size={15} /> Save file
              </button>
            ) : (
              <button
                onClick={() => void beginExport()}
                disabled={!duration}
                className="flex items-center gap-2 rounded-lg bg-cyan-300 px-4 py-2.5 text-xs font-black text-slate-950 disabled:opacity-40"
              >
                <Download size={15} /> Export Reel
              </button>
            )}
          </div>
        </div>
        {exporting && (
          <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/10">
            <div className="h-full bg-cyan-300 transition-all" style={{ width: exportPct + "%" }} />
          </div>
        )}
        {readyExport && !exporting && (
          <div className="mt-2 flex items-center justify-between gap-2 text-[9px] text-emerald-200/70">
            <span className="truncate">{readyExport.fileName}</span>
            <span className="shrink-0 uppercase">{readyExport.extension} · {Math.max(1, Math.round(readyExport.blob.size / 1024 / 1024))} MB</span>
          </div>
        )}
        <canvas ref={canvasRef} className="hidden" aria-hidden="true" />
      </section>
      <nav aria-label="Reels editing tools" className="grid h-[58px] shrink-0 grid-cols-5 border-t border-white/10 bg-[#0b0b0f] pb-[env(safe-area-inset-bottom)]">
        {([
          ["trim", "✂️", "Trim"], ["adjust", "🎛️", "Adjust"], ["caption", "🔤", "Caption"], ["speed", "⚡", "Speed"], ["kit", "📦", "Kit"],
        ] as const).map(([id, icon, label]) => <button key={id} onClick={() => setActiveTab(id)} aria-pressed={activeTab === id} className={"flex flex-col items-center justify-center gap-1 text-[10px] font-extrabold " + (activeTab === id ? "text-[#ff2e93]" : "text-white/45")}><span className="text-base leading-none">{icon}</span>{label}</button>)}
      </nav>
    </main>
  );
}
