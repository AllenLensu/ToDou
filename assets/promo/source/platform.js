{
  const scene = sceneTimeline('native');
  scene.from('#native .plat-title', {y: 20, opacity: 0, duration: .4}, .14);
  scene.from('#native .nat-win .plat-label', {opacity: 0, y: 12, duration: .32}, .48);
  scene.from('#native .nat-keys > *', {y: 20, opacity: 0, stagger: .1, duration: .28}, .8);
  scene.from('#native .nat-win .nat-note > *', {opacity: 0, y: 12, duration: .35, stagger: .35}, 1.62);
  scene.from('#native .nat-phone .plat-label', {opacity: 0, y: 12, duration: .32}, 4.2);
  scene.from('#native .nat-share > *', {x: -15, opacity: 0, duration: .36, stagger: .16}, 4.55);
  scene.from('#native .nat-phone .nat-note > *', {opacity: 0, y: 12, duration: .35, stagger: .32}, 5.48);
  scene.from('#native .nat-notify', {opacity: 0, y: 14, duration: .42, stagger: 1.15}, 9.05);
}

{
  const scene = sceneTimeline('follow');
  scene.from('#follow .plat-title', {y: 20, opacity: 0, duration: .4}, .14);
  scene.from('#follow .fol-example', {opacity: 0, y: 15, duration: .37}, .48);
  scene.from('#follow .fol-time:first-child', {opacity: 0, y: 14, duration: .4}, .86);
  scene.from('#follow .fol-legend', {opacity: 0, duration: .35}, 1.24);
  scene.from('#follow .fol-arrow', {scaleX: 0, duration: .55, ease: 'power1.inOut'}, 1.64);
  scene.from('#follow .fol-next', {opacity: 0, x: -14, duration: .42}, 2.18);
  scene.from('#follow .fol-rules > div', {opacity: 0, x: -14, duration: .36, stagger: 1.42}, 2.78);
}

{
  const scene = sceneTimeline('access');
  scene.from('#access .plat-title', {y: 20, opacity: 0, duration: .4}, .14);
  scene.from('#access .acc-app', {opacity: 0, duration: .4}, .45);
  scene.from('#access .acc-icon', {scale: .92, opacity: 0, duration: .45}, .68);
  scene.from('#access .acc-shortcuts p', {x: -16, opacity: 0, duration: .36, stagger: .38}, 1.16);
  scene.from('#access .acc-app .acc-note', {opacity: 0, duration: .38}, 2.18);
  scene.from('#access .acc-host > *', {x: -16, opacity: 0, duration: .38, stagger: .55}, 4.28);
}

{
  const scene = sceneTimeline('editing');
  scene.from('#editing .edt-first .plat-title', {y: 17, opacity: 0, duration: .36}, .12);
  scene.from('#editing .edt-record', {y: 10, opacity: 0, duration: .32}, .4);
  scene.from('#editing .edt-keys', {x: -12, opacity: 0, duration: .32}, .56);
  scene.from('#editing .edt-keys > div', {x: -12, opacity: 0, duration: .32, stagger: .15}, .74);
  scene.to('#editing .edt-pending', {opacity: 0, duration: .18}, 1.7);
  scene.from('#editing .edt-saved', {opacity: 0, duration: .23}, 1.9);
  scene.to('#editing .edt-first', {y: -14, opacity: 0, duration: .23}, 5.65);
  scene.fromTo('#editing .edt-second', {autoAlpha: 0, y: 14}, {autoAlpha: 1, y: 0, duration: .3}, 5.9);
  scene.from('#editing .edt-options > div', {x: -15, opacity: 0, duration: .31, stagger: .1}, 6.12);
  scene.from('#editing .edt-decision', {x: -12, opacity: 0, duration: .36}, 6.78);
}
