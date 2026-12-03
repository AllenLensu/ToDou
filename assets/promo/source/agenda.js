{
  const tl = sceneTimeline('agenda');
  tl.from('#agenda .ag-timing .ag-heading', {y: 17, opacity: 0, duration: .32, ease: 'power2.out'}, 0.15);
  tl.from('#agenda .ag-first', {y: 24, opacity: 0, duration: .4, ease: 'sine.out'}, 0.62);
  tl.from('#agenda .ag-axis', {scaleX: 0, duration: .4, ease: 'power2.inOut'}, 1.23);
  tl.from('#agenda .ag-second', {x: -20, opacity: 0, duration: .36, ease: 'power1.out'}, 1.72);
  tl.from('#agenda .ag-related', {opacity: 0, duration: .35, ease: 'sine.out'}, 2.6);
  tl.from('#agenda .ag-list', {xPercent: 100, duration: .45, ease: 'power2.inOut'}, 5.25);
  tl.from('#agenda .ag-list .ag-heading', {y: 16, opacity: 0, duration: .4, ease: 'sine.out'}, 5.52);
  tl.from('#agenda .ag-view .ag-tab', {opacity: 0, duration: .3, stagger: .12, ease: 'power1.out'}, 5.92);
  tl.from('#agenda .ag-view .ag-example', {x: -18, opacity: 0, duration: .4, stagger: .55, ease: 'power2.out'}, 6.5);
  tl.from('#agenda .ag-parent', {y: 12, opacity: 0, duration: .35, ease: 'sine.out'}, 8.42);
}
