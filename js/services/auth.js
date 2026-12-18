// Clockus — account: Google sign-in, sign-out, auth state
// Loaded as a classic script (shared global scope). Load order is set in app.html.

function updateAccountUi() {
    accountOut.hidden = !!user;
    accountIn.hidden = !user;
    // The round badge shows the first letter; the full address is its label
    const email = user ? (user.email || 'Signed in') : '';
    accountEmail.textContent = email ? email[0].toUpperCase() : '';
    accountEmail.title = email;
    accountEmail.setAttribute('aria-label', email ? `Signed in as ${email}` : '');
    accountNote.textContent = user
        ? 'Signed in. Your timer, tasks and focus time sync across devices.'
        : 'Sign in to keep your timer, tasks and focus time synced across devices.';
    if (!user) setSync('Not signed in');
    if (typeof renderSettingsSummary === 'function') renderSettingsSummary();
    if (typeof renderAccountMenu === 'function') renderAccountMenu();
    if (typeof renderDangerZone === 'function') renderDangerZone();   // delete-account.js
    if (typeof friendsUserChanged === 'function') friendsUserChanged();   // friends.js
    if (typeof roomsUserChanged === 'function') roomsUserChanged();   // rooms.js: invites to focus together
    if (typeof plusUserChanged === 'function') plusUserChanged();   // plus.js: Clockus Plus on this account
}

googleBtn.addEventListener('click', async () => {
    if (!(await loadSupabase())) {
        accountNote.textContent = 'Could not load the sign-in service. Check your connection.';
        return;
    }
    authListen();
    try { sessionStorage.setItem('clockusSignIn', '1'); } catch {}   // Supabase is loaded again when Google sends you back
    // Only the name, the email address and the picture
    const { error } = await sb.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: window.location.origin + window.location.pathname, scopes: 'openid email profile' }
    });
    if (error) accountNote.textContent = 'Could not start sign-in. Please try again.';
});

signoutBtn.addEventListener('click', async () => {
    if (!sb) return;
    await flushSettings();   // send the last changes first, so nothing is lost
    await sb.auth.signOut();
    // Clear this device's copy of the account so the next person who signs in doesn't inherit it
    // (and it doesn't get merged into their account). What was set aside at sign-in comes back.
    clearLocalData();
    store.set('acct', null);
    if (restoreGuestData()) { location.reload(); return; }
    if (typeof resetProfileData === 'function') resetProfileData();   // profile.js: display name and all-time counters
    renderTasks();
    refreshGoals();
    updateStats();
});

// ---------- Top bar: the avatar and the profile pop-up live in profile.js ----------

let authListening = false;
function authListen() {
    if (!sb || authListening) return;
    authListening = true;
    sb.auth.onAuthStateChange((event, session) => {
        const next = session ? session.user : null;
        const changed = (next && next.id) !== (user && user.id);
        user = next;
        if (session) try { sessionStorage.removeItem('clockusSignIn'); } catch {}
        updateAccountUi();
        if (user && changed) setTimeout(loadCloud, 0);
    });
}
if (sbHint()) loadSupabase().then(authListen);

// Refresh from the cloud when coming back to the tab (e.g. after using another device)
document.addEventListener('visibilitychange', () => {
    if (!document.hidden && user) loadCloud();
});

updateAccountUi();
