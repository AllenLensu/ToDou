{
  const overview = sceneTimeline('overview');
  overview.from('#overview .pl-title', {y:18, opacity:0, duration:.46, ease:'power2.out'}, .16);
  overview.from('#overview .ov-stats, #overview .ov-tabs', {opacity:0, duration:.46, stagger:.14, ease:'sine.out'}, .45);
  overview.from('#overview .ov-today .ov-row', {x:26, opacity:0, duration:.44, stagger:.24, ease:'power3.out'}, .84);
  overview.from('#overview .ov-captions p:first-child', {opacity:0, duration:.32}, 1.48);
  overview.to('#overview .ov-tabs i', {x:150, duration:.42, ease:'power2.inOut'}, 5.15);
  overview.to('#overview .ov-today, #overview .ov-captions p:first-child', {autoAlpha:0, duration:.24, ease:'sine.in'}, 5.23);
  overview.from('#overview .ov-upcoming .ov-row', {x:22, autoAlpha:0, duration:.42, stagger:.18, ease:'power1.out'}, 5.48);
  overview.from('#overview .ov-captions p:last-child', {autoAlpha:0, duration:.34}, 5.73);
}

{
  const library = sceneTimeline('library');
  library.from('#library .pl-title', {y:18, opacity:0, duration:.45, ease:'power3.out'}, .17);
  library.from('#library .lib-key span, #library .lib-key strong', {x:-22, opacity:0, duration:.46, stagger:.14, ease:'power2.out'}, .45);
  library.from('#library .lib-key i', {scaleY:0, duration:.45, ease:'power2.inOut'}, .57);
  library.from('#library .lib-line>span, #library .lib-change strong:first-child, #library .lib-tags strong', {opacity:0, duration:.36, stagger:.06, ease:'sine.out'}, .85);
  library.from('#library .lib-captions p:first-child', {opacity:0, duration:.38}, 1.10);
  library.from('#library .lib-change b, #library .lib-new-name', {x:-15, opacity:0, duration:.4, stagger:.20, ease:'power1.out'}, 2.05);
  library.to('#library .lib-captions p:first-child', {autoAlpha:0, duration:.24}, 4.95);
  library.from('#library .lib-captions p:last-child', {autoAlpha:0, duration:.35}, 5.2);
  library.from('#library .lib-old-tag i', {scaleX:0, duration:.38, ease:'power2.inOut'}, 5.63);
  library.to('#library .lib-old-tag', {autoAlpha:0, y:-8, duration:.4}, 6.52);
  library.from('#library .lib-record', {autoAlpha:0, y:12, duration:.45, ease:'sine.out'}, 6.92);
}

{
  const template = sceneTimeline('template');
  template.from('#template .pl-title', {y:18, opacity:0, duration:.47, ease:'power2.out'}, .16);
  template.from('#template .tpl-steps, #template .tpl-original', {autoAlpha:0, duration:.45, stagger:.19, ease:'sine.out'}, .47);
  template.from('#template .tpl-original .tpl-date', {x:-20, opacity:0, duration:.38, stagger:.18, ease:'power1.out'}, 1.10);
  template.from('#template .tpl-captions p:first-child', {autoAlpha:0, duration:.35}, 1.36);
  template.from('#template .tpl-result', {clipPath:'inset(0 100% 0 0)', duration:.5, ease:'power2.inOut'}, 4.70);
  template.to('#template .tpl-captions p:first-child', {autoAlpha:0, duration:.24}, 4.85);
  template.from('#template .tpl-captions p:last-child', {autoAlpha:0, duration:.38}, 5.12);
  template.from('#template .tpl-result .tpl-date', {y:14, opacity:0, duration:.4, stagger:.57, ease:'power3.out'}, 5.54);
}

{
  const calendar = sceneTimeline('calendar');
  calendar.from('#calendar .pl-title', {y:18, opacity:0, duration:.44, ease:'power3.out'}, .16);
  calendar.from('#calendar .cal-day span, #calendar .cal-day strong', {opacity:0, duration:.34, stagger:.035, ease:'sine.out'}, .53);
  calendar.from('#calendar .cal-captions p:first-child', {autoAlpha:0, duration:.36}, 1.00);
  calendar.from('#calendar .cal-day i', {scaleX:0, duration:.3, stagger:.13, ease:'power1.out'}, 1.64);
  calendar.to('#calendar .cal-extra i', {scaleX:0, transformOrigin:'right', duration:.36, ease:'power2.inOut'}, 4.56);
  calendar.to('#calendar .cal-captions p:first-child', {autoAlpha:0, duration:.23}, 4.65);
  calendar.from('#calendar .cal-captions p:last-child', {autoAlpha:0, duration:.34}, 4.90);
  calendar.from('#calendar .cal-limits div', {y:14, opacity:0, duration:.42, stagger:.38, ease:'power2.out'}, 5.43);
}
