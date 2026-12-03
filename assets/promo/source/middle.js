{
  const tl = sceneTimeline('organize');
  // The task hierarchy builds before the search identifies a matching checklist item.
  tl.from('#organize h2', {y: 24, opacity: 0, duration: .4, ease: 'power2.out'}, 0.12);
  tl.from('#organize .org-tags, #organize .org-intro .org-heading, #organize .org-task', {x: -18, opacity: 0, duration: .32, stagger: .12, ease: 'sine.out'}, 0.45);
  tl.from('#organize .org-step', {x: -20, opacity: 0, duration: .32, stagger: .22, ease: 'power1.out'}, 1.1);
  tl.from('#organize .org-search > .org-heading, #organize .org-input', {y: 18, opacity: 0, duration: .35, stagger: .12, ease: 'power2.out'}, 2.7);
  tl.from('#organize .org-typed b', {opacity: 0, duration: .07, stagger: .35, ease: 'none'}, 3.75);
  tl.from('#organize .org-result', {y: 20, opacity: 0, duration: .4, ease: 'power2.out'}, 4.4);
  tl.to('#organize .org-step:last-child i', {borderColor: '#d71921', duration: .35, ease: 'power1.out'}, 4.4);
}

{
  const tl = sceneTimeline('repeat');
  // The two arrows explain what determines the following date for each recurrence.
  tl.from('#repeat h2', {y: 22, opacity: 0, duration: .42, ease: 'power2.out'}, 0.12);
  for (const [row, at] of [[1, .7], [2, 3.25]]) {
    const selector = '#repeat .rep-row:nth-child(' + row + ')';
    tl.from(selector + ' .rep-rule', {x: -18, opacity: 0, duration: .35, ease: 'sine.out'}, at);
    tl.from(selector + ' .rep-date:nth-child(2)', {y: 14, opacity: 0, duration: .3, ease: 'power1.out'}, at + .25);
    tl.from(selector + ' .rep-line', {scaleX: 0, duration: .42, ease: 'power2.inOut'}, at + .65);
    tl.from(selector + ' .rep-next', {x: -24, opacity: 0, duration: .4, ease: 'power2.out'}, at + 1.1);
  }
  tl.from('#repeat .rep-foot p', {opacity: 0, y: 10, duration: .3, stagger: .18, ease: 'sine.out'}, 5.9);
}

{
  const tl = sceneTimeline('remind');
  // Read the running desktop modes first, then see the lock-screen actions.
  tl.from('#remind h2', {y: 22, opacity: 0, duration: .42, ease: 'power2.out'}, 0.12);
  tl.from('#remind .rem-web', {x: -20, opacity: 0, duration: .36, ease: 'sine.out'}, 0.65);
  tl.from('#remind .rem-windows', {y: 18, opacity: 0, duration: .45, ease: 'power2.out'}, 1.4);
  tl.from('#remind .rem-tray', {y: 10, opacity: 0, duration: .35, ease: 'power1.out'}, 1.9);
  tl.from('#remind .rem-phone', {opacity: 0, duration: .3, ease: 'sine.out'}, 2.8);
  tl.from('#remind .rem-notice', {y: 32, opacity: 0, duration: .5, ease: 'power2.out'}, 3.3);
  tl.from('#remind .rem-foot', {y: 12, opacity: 0, duration: .38, ease: 'power1.out'}, 5.7);
}
