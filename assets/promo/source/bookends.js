{
  const tl = sceneTimeline('intro');
  tl.from('.intro-copy .eyebrow', {x:-24, opacity:0, duration:.4}, .12)
    .from('.intro-copy h1 span', {y:42, opacity:0, duration:.55, stagger:.16, ease:'power3.out'}, .20)
    .from('.ticket', {y:96, rotation:-3, duration:.8, opacity:0, ease:'power3.out'}, .34)
    .from('.ticket-due strong', {y:16, opacity:0, duration:.4}, 1.1)
    .from('.intro-copy .deck', {y:18, opacity:0, ease:'sine.out', duration:.45}, 1.35);
  document.querySelectorAll('.foodprint path').forEach((path, index) => {
    const length = path.getTotalLength();
    tl.fromTo(path, {strokeDasharray:length, strokeDashoffset:length},
      {strokeDashoffset:0, duration:.84, ease:'power2.out'}, .68 + index * .10);
  });
}

{
  const tl = sceneTimeline('capture');
  tl.from('#capture h2', {y:30, opacity:0, duration:.48}, 0.15)
    .from('.capture-panel', {y:38, opacity:0, duration:.50}, 0.32)
    .from('#typing', {y:18, opacity:0, duration:.35}, 0.60)
    .from('.pointer', {x:100, y:80, opacity:0, duration:.48}, 1.72)
    .to('.pointer', {scale:.78, duration:.1, yoyo:true, repeat:1}, 2.68)
    .set('#recognized', {opacity:1}, 2.84)
    .set('#typing', {opacity:0}, 2.84)
    .fromTo('#apply', {y:12, opacity:0}, {y:0, opacity:1, duration:.3}, 2.84)
    .to('.pointer', {
      // Distance between the recognition and Add buttons in this 1920 px composition.
      x:741, y:-63,
      duration:.52, ease:'power2.inOut'
    }, 4.83)
    .to('.pointer', {scale:.78,duration:.1,yoyo:true,repeat:1}, 5.45)
    .set('#saved', {opacity:1}, 5.65)
    .set('#apply, .pointer', {opacity:0}, 5.65)
    .fromTo('#save', {y:12,opacity:0}, {y:0,opacity:1,duration:.3}, 5.65);
}

{
  const tl = sceneTimeline('end');
  tl.from('.done-line', {y:22, opacity:0, duration:.35}, 0.13)
    .from('.check svg path', {strokeDasharray:62, strokeDashoffset:62, duration:.38}, 0.45)
    .from('.done-line strong', {opacity:0, duration:.26}, 0.72)
    .from('.brand-symbol i', {scale:.45, duration:.38, stagger:.019, ease:'power2.out'}, 0.6)
    .from('.brand-lock h2', {x:46,opacity:0,duration:.54,ease:'power3.out'}, 0.72)
    .from('.end-foot', {y:18,opacity:0,duration:.48}, 1.25);
}
