{
  const scene = sceneTimeline('appearance');
  scene.from('.look-copy h2', {y:20, opacity:0, duration:.46}, .16)
    .from('.look-images', {x:32, opacity:0, duration:.52}, .38)
    .from('.look-zh', {y:16, opacity:0, duration:.4}, .62)
    .from('.look-foot', {opacity:0, duration:.45}, 1.36)
    .from('.look-night', {clipPath:'inset(0 100% 0 0)', duration:.76, ease:'power2.inOut'}, 5.55)
    .to('.look-zh', {opacity:0, duration:.18}, 5.60)
    .from('.look-en', {y:13, opacity:0, duration:.4}, 5.81);
}
{
  const scene = sceneTimeline('cadence');
  scene.from('#cadence h2', {x:-20, opacity:0, duration:.45}, .16)
    .from('.cad-dial>div', {y:20, opacity:0, stagger:.11, duration:.38}, .44)
    .from('.cad-mark', {scaleX:0, duration:.32}, 1.32)
    .from('.cad-message p:first-child, .cad-state', {opacity:0, duration:.42}, 1.50)
    .to('.cad-mark', {xPercent:-100, duration:.45, ease:'power2.inOut'}, 4.05)
    .to('.cad-message p:first-child', {opacity:0, duration:.18}, 4.10)
    .from('.cad-message p:last-child', {opacity:0, y:10, duration:.38}, 4.34)
    .to('.cad-state strong:first-of-type', {opacity:0, duration:.18}, 6.17)
    .from('.cad-state strong:last-of-type', {opacity:0, duration:.30}, 6.37)
    .from('#cadence .control-foot', {opacity:0, duration:.4}, 6.60);
}
{
  const scene = sceneTimeline('backup');
  scene.from('#backup h2', {y:20, opacity:0, duration:.44}, .16)
    .from('.bk-place:first-child', {x:-22, opacity:0, duration:.38}, .52)
    .from('.bk-place:first-child i', {scaleY:0, stagger:.17, duration:.28}, .96)
    .from('.bk-caption p:first-child', {opacity:0, duration:.36}, 1.62)
    .from('.bk-place:last-child', {x:-22, opacity:0, duration:.38}, 3.85)
    .from('.bk-place:last-child i', {scaleY:0, stagger:.095, duration:.28}, 4.36)
    .from('.bk-caption p:last-child', {opacity:0, y:12, duration:.4}, 5.71);
}
{
  const scene = sceneTimeline('restore');
  scene.from('#restore h2', {y:20, opacity:0, duration:.44}, .16)
    .from('.rs-route article:first-child', {opacity:0, y:16, duration:.44}, .58)
    .from('.rs-link', {opacity:0, duration:.24}, 3.10)
    .from('.rs-link i', {scaleX:0, duration:.5}, 3.18)
    .from('.rs-target', {x:24, opacity:0, duration:.48}, 3.82)
    .from('.rs-result', {clipPath:'inset(0 100% 0 0)', duration:.52, ease:'power2.inOut'}, 7.32)
    .from('.rs-result p', {opacity:0, duration:.32}, 7.89);
}
