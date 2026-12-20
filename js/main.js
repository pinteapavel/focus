// Clockus — start-up: runs last, after every other script has loaded
// Loaded as a classic script (shared global scope). Load order is set in app.html.

// ---------- Init ----------
pruneFocus();
restoreTimer();
// ?timer=pomodoro | study | flow (the buttons on the landing pages): this visit only, nothing is saved, so a reload
// brings back the person's own timer. Unknown values are ignored; a session that is running or paused is left alone.
(() => {
    const q = new URLSearchParams(location.search);
    const t = q.get('timer');
    if (t === null) return;
    q.delete('timer');
    history.replaceState(null, '', location.pathname + (q.toString() ? `?${q}` : '') + location.hash);
    if (running || paused || mode === 'break') return;
    if (t === 'flow') flow = true;
    else if ((t === 'pomodoro' || t === 'study') && settings.profiles.some((p) => p.id === t)) { flow = false; settings.active = t; tpFix(); }
    else return;
    remaining = duration();
    renderProfiles();
    updateCurrentLine();
})();
render();
renderTasks();
updateStats();
showTab('clock'); // the app opens on the Home tab (still called 'clock' inside the code)
