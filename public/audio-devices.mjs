// Device IDs are scoped to this browser and origin. Keep names in memory and
// never attach local audio preferences to room profiles or linked identities.
export function audioDevices({audio,read,save,paint,toast,lostInput}) {
  const media=navigator.mediaDevices
  function preference(key) {
    const id=read(key,'')
    return typeof id==='string' ? id : ''
  }
  const state={
    input:preference('micDevice'), output:preference('speakerDevice'),
    inputs:[], outputs:[], scanned:false, permission:false,
    canList:typeof media?.enumerateDevices==='function',
    canOutput:audio.canSetOutput,
    canPick:audio.canSetOutput && typeof media?.selectAudioOutput==='function',
    checking:false, switching:false, fallback:false
  }
  let closed=false, scanId=0
  function remember(key,id) {
    if (!save(key,id)) toast('deviceUnsaved')
  }
  function selectInput(id) {
    state.input=id
    remember('micDevice',id)
    paint()
  }
  async function scan(changed=false) {
    if (!state.canList || closed) return
    const generation=++scanId
    try {
      const all=await media.enumerateDevices()
      if (closed || generation!==scanId) return
      const list=kind=>all.filter(d=>d.kind===kind && d.deviceId && d.deviceId!=='default')
      state.inputs=list('audioinput')
      state.outputs=list('audiooutput')
      state.permission=all.some(d=>d.kind==='audioinput' && d.label)
      state.scanned=true
      if (changed && state.input && !state.inputs.some(d=>d.deviceId===state.input)) lostInput()
      if (state.canOutput && state.output && !state.switching) {
        const present=state.outputs.some(d=>d.deviceId===state.output)
        if (changed && !present && !state.fallback && state.permission) setOutput('',true)
        else if (present && state.fallback) setOutput(state.output,true)
      }
      paint()
    } catch {
      if (!closed && generation===scanId) {state.scanned=true;paint()}
    }
  }
  // Discovery is an explicit gesture. Never send this temporary stream into
  // the room, even if a permission prompt outlives the view or the call.
  async function reveal() {
    if (state.checking || closed) return
    state.checking=true
    paint()
    try {
      const stream=await media.getUserMedia({audio:true,video:false})
      for (const track of stream.getTracks()) track.stop()
      if (!closed) await scan()
    } catch {
      if (!closed) toast('micUnavailable')
    } finally {
      state.checking=false
      if (!closed) paint()
    }
  }
  async function setOutput(id,automatic=false) {
    if (!state.canOutput || state.switching || closed) return
    state.switching=true
    paint()
    try {
      if (id===undefined) {
        const device=await media.selectAudioOutput()
        if (closed) return
        id=device.deviceId
      }
      await audio.setOutput(id)
      if (closed) return
      state.fallback=automatic && !id
      if (!automatic) {
        state.output=id
        remember('speakerDevice',id)
        scan()
      } else if (!id) toast('speakerMissing')
    } catch (error) {
      if (closed) return
      if (automatic && id) {
        if (!state.fallback) toast('speakerMissing')
        state.fallback=true
      } else if (error.name!=='AbortError') toast('speakerFailed')
    } finally {
      state.switching=false
      if (!closed) paint()
    }
  }
  const changed=()=>scan(true)
  return {state,selectInput,setOutput,scan,reveal,
    start() {
      media?.addEventListener?.('devicechange',changed)
      if (state.output && state.canOutput) setOutput(state.output,true)
    },
    close() {
      closed=true
      media?.removeEventListener?.('devicechange',changed)
    }
  }
}
