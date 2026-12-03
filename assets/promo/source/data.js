{
  const tl = sceneTimeline('offline');
  // Off-grid edits persist in this device's SQLite store.
  tl.from('#offline .data-title', {y:36, opacity:0, duration:.50, ease:'power2.out'},0.15)
    .from('#offline .local-record', {x:52, opacity:0, duration:.55, ease:'power3.out'},0.36)
    .from('#offline .storage-context, #offline .record-content', {y:17, opacity:0, duration:.4, stagger:.15, ease:'power2.out'},0.53)
    .from('#offline .data-copy', {y:16, opacity:0, duration:.46, ease:'sine.out'},1.12)
    .from('#offline .note-letters b', {opacity:0, duration:.10, stagger:.23},2.36)
    .to('#offline .memory-slots i:nth-child(-n+12)', {backgroundColor:'#f7f6f1', duration:.14, stagger:.065},3.55)
    .from('#offline .local-save', {y:10, opacity:0, duration:.37, ease:'power2.out'},4.45);
}

{
  const tl = sceneTimeline('sync');
  // Two source fields gain independent values, then join the result on the right.
  tl.from('#sync .data-title', {x:-35, opacity:0, duration:.5, ease:'power3.out'},0.15)
    .from('#sync .data-copy', {opacity:0, duration:.46, ease:'sine.out'},0.48)
    .from('#sync .source-row', {x:-32, opacity:0, duration:.46, stagger:.65, ease:'power2.out'},1)
    .from('#sync .field-lines path', {attr:{'stroke-dashoffset':1}, duration:.63, stagger:.18, ease:'power2.out'},2.8)
    .from('#sync .merge-node', {opacity:0, duration:.20},3.37)
    .from('#sync .merged-fields', {x:-17, opacity:0, duration:.43, ease:'power2.out'},3.62)
    .from('#sync .merged-fields h3, #sync .merged-note',{y:12,opacity:0,duration:.32,stagger:.26},3.86)
    .from('#sync .sync-choice', {y:16, opacity:0, duration:.43, ease:'sine.out'},5.95);
}

{
  const tl = sceneTimeline('recover');
  // Each recovery path enters on a new beat and remains readable.
  tl.from('#recover .data-title', {y:28, opacity:0, duration:.48, ease:'power3.out'},0.14)
    .from('#recover .recovery-row:nth-child(1)', {x:32, opacity:0, duration:.45, ease:'power2.out'},0.4)
    .from('#recover .recovery-row:nth-child(2)', {x:32, opacity:0, duration:.45, ease:'power2.out'},1.55)
    .from('#recover .history-shot', {clipPath:'inset(0 100% 0 0)', duration:.48, ease:'power2.inOut'},2.32)
    .from('#recover .recovery-row:nth-child(3)', {x:32, opacity:0, duration:.45, ease:'power2.out'},4.86);
}
