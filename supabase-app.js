(() => {
  const URL = 'https://ckwzxipiwsyrmsvlbuzr.supabase.co';
  const PUBLISHABLE_KEY = 'sb_publishable_D3DVfsbbsaZ62e--8nzbFQ_pFXP2IsP';
  const SITE_URL = 'https://5jdrvzmv5m-source.github.io/galaxy-rouge';
  const authQuery = new URLSearchParams(window.location.search);
  const authHash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const emailConfirmedLanding = authQuery.get('email_confirmed') === '1';
  let passwordResetLanding = authHash.get('type') === 'recovery';
  let inviteLanding = authQuery.get('club_invite') === '1' || authHash.get('type') === 'invite' || passwordResetLanding;
  if (emailConfirmedLanding) {
    window.history.replaceState({}, document.title, window.location.pathname);
  }
  const message = document.getElementById('authMessage');
  const accountCard = document.getElementById('accountCard');
  const authForm = document.getElementById('authForm');
  const clubSetup = document.getElementById('clubSetup');
  const appContent = document.getElementById('appContent');
  const clubSelect = document.getElementById('clubSelect');
  const tournamentScope = document.getElementById('tournamentScope');
  const rankingScope = document.getElementById('rankingScope');

  if (!window.supabase?.createClient) {
    message.textContent = 'Connexion au service indisponible. Recharge la page et réessaie.';
    return;
  }

  const client = window.supabase.createClient(URL, PUBLISHABLE_KEY, {
    auth: { detectSessionInUrl: !emailConfirmedLanding }
  });
  let user = null;
  let memberships = [];
  let allClubs = [];
  let activeClubId = null;
  let saveQueue = Promise.resolve();
  let platformRoles = [];
  let requestRows = [];

  const say = (text, isError = false) => {
    message.textContent = text || '';
    message.style.color = isError ? '#9a342e' : '';
  };
  const fail = (error) => {
    const text = error?.message || String(error || 'Erreur inconnue');
    say(`Erreur : ${text}`, true);
  };
  async function functionErrorMessage(error) {
    const fallback = String(error?.message || 'Erreur inconnue');
    const response = error?.context;
    if (response && typeof response.clone === 'function') {
      try {
        const payload = await response.clone().json();
        if (payload?.error) return String(payload.error);
      } catch {}
    }
    return fallback;
  }
  async function functionErrorPayload(error) {
    const response = error?.context;
    if (response && typeof response.clone === 'function') {
      try { return await response.clone().json(); } catch {}
    }
    return {};
  }
  async function invokeGalaxyAdmin(action, payload = {}) {
    return client.functions.invoke('galaxy-admin-actions', { body: { action, payload } });
  }
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const isUuid = (value) => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(value || ''));
  const activeMembership = () => memberships.find((item) => item.club_id === activeClubId) || null;

  function fillClubMenus() {
    const previousTournamentScope = tournamentScope.value;
    const previousRankingScope = rankingScope.value;
    tournamentScope.innerHTML = '<option value="mine">Mon club</option><option value="all">Tous les clubs de Corse</option>';
    rankingScope.innerHTML = '<option value="all">Toute la Corse</option><option value="mine">Mon club</option>';
    allClubs.forEach((club) => {
      const label = `${club.name} · ${club.city}`;
      tournamentScope.add(new Option(label, club.id));
      rankingScope.add(new Option(label, club.id));
    });
    if ([...tournamentScope.options].some((o) => o.value === previousTournamentScope)) tournamentScope.value = previousTournamentScope;
    if ([...rankingScope.options].some((o) => o.value === previousRankingScope)) rankingScope.value = previousRankingScope;
  }

  async function loadClubs() {
    const [membershipResult, clubResult] = await Promise.all([
      client.from('club_memberships').select('club_id, user_id, role').eq('user_id', user.id),
      client.from('clubs').select('id, name, city, region').order('name')
    ]);
    if (membershipResult.error) throw membershipResult.error;
    if (clubResult.error) throw clubResult.error;
    memberships = membershipResult.data || [];
    allClubs = clubResult.data || [];
    const remembered = localStorage.getItem('galaxy-rouge-active-club');
    activeClubId = memberships.some((m) => m.club_id === remembered) ? remembered : (memberships[0]?.club_id || null);
    clubSelect.innerHTML = '';
    if (!memberships.length) {
      clubSelect.add(new Option('Aucun club rattaché à ce compte', ''));
      clubSelect.disabled = true;
      activeClubId = null;
    } else {
      clubSelect.disabled = false;
      memberships.forEach((membership) => {
        const club = allClubs.find((item) => item.id === membership.club_id);
        if (club) clubSelect.add(new Option(`${club.name} · ${club.city}`, club.id));
      });
      clubSelect.value = activeClubId;
    }
    fillClubMenus();
    const noClubNotice = document.getElementById('noClubNotice');
    const platformAdmin = isPlatformAdmin();
    if (noClubNotice) {
      noClubNotice.hidden = memberships.length > 0;
      noClubNotice.textContent = platformAdmin
        ? 'Aucun club n’est rattaché à ce compte. Crée ton club directement ici ; tu en deviendras administrateur.'
        : 'Aucun club n’est rattaché à ce compte. Tu peux demander la création de ton club ci-dessous. Après validation, tu en deviendras administrateur.';
    }
    document.getElementById('adminClubCreate').hidden = !platformAdmin || memberships.length > 0;
    document.getElementById('requestClubDetails').hidden = platformAdmin || memberships.length > 0;
    clubSetup.classList.toggle('no-club', memberships.length === 0);
    updateClubControls();
  }

  function updateClubControls() {
    const club = allClubs.find((item) => item.id === activeClubId);
    const membership = activeMembership();
    const canOrganize = ['owner', 'admin'].includes(membership?.role);
    const startButton = document.getElementById('newTournament');
    startButton.disabled = !canOrganize;
    startButton.title = canOrganize ? '' : (membership ? 'La création et la saisie sont réservées aux administrateurs du club.' : 'Tu dois être rattaché à un club pour créer un tournoi.');
    document.getElementById('inviteClubDetails').hidden = !['owner', 'admin'].includes(membership?.role);
    if (club) {
      tournamentScope.value = club.id;
      rankingScope.value = club.id;
    }
  }

  async function loadTournaments() {
    const { data, error } = await client
      .from('tournaments')
      .select('*, clubs(name, city, region)')
      .order('created_at', { ascending: false });
    if (error) throw error;
    const items = (data || []).map((row) => ({
      ...(row.state_json || {}),
      id: row.id,
      club_id: row.club_id,
      club_name: row.clubs?.name || 'Club Corse',
      created_by: row.created_by,
      name: row.name,
      n: row.player_count,
      courts: row.court_count,
      format: row.formula,
      phase: row.phase,
      archived: row.archived
    }));
    const localDrafts = localStorage.getItem('galaxy-rouge-tournaments-v2');
    if (localDrafts && !localStorage.getItem('galaxy-rouge-local-backup-v1')) {
      localStorage.setItem('galaxy-rouge-local-backup-v1', localDrafts);
    }
    window.GalaxyApp?.setRemoteTournaments(items);
    say(items.length ? `${items.length} tournoi(s) synchronisé(s) en Corse.` : 'Compte connecté. Aucun tournoi partagé pour le moment.');
  }

  async function showSession(session) {
    user = session?.user || null;
    if (!user) {
      authForm.hidden = false;
      document.getElementById('invitePasswordSetup').hidden = true;
      clubSetup.hidden = true;
      appContent.hidden = true;
      accountCard.hidden = false;
      document.getElementById('platformDashboard').hidden = true;
      document.getElementById('accountTitle').textContent = 'Connexion Galaxy Rouge';
      document.getElementById('accountDescription').textContent = 'Connecte-toi pour retrouver les tournois partagés entre les clubs de Corse.';
      if (emailConfirmedLanding) say('Adresse e-mail confirmée. Tu peux maintenant te connecter.');
      else if (authQuery.get('error_code') === 'otp_expired') say('Ce lien a expiré ou a déjà été utilisé. Indique ton e-mail et demande un nouveau lien de première connexion.', true);
      return;
    }
    if (inviteLanding) {
      authForm.hidden = true;
      document.getElementById('invitePasswordSetup').hidden = false;
      clubSetup.hidden = true;
      appContent.hidden = true;
      accountCard.hidden = false;
      document.getElementById('accountTitle').textContent = passwordResetLanding ? 'Choisir mon mot de passe' : 'Terminer mon inscription';
      document.getElementById('accountDescription').textContent = user.email || 'Invitation au club';
      document.querySelector('#invitePasswordSetup .sub').textContent = passwordResetLanding
        ? 'Ton compte existe déjà. Choisis un mot de passe pour te connecter à Galaxy Rouge.'
        : 'Ton club t’a invité. Choisis un mot de passe pour terminer ton inscription et rejoindre le club.';
      document.getElementById('finishClubInvite').textContent = passwordResetLanding ? 'Enregistrer mon mot de passe' : 'Terminer mon inscription';
      return;
    }
    authForm.hidden = true;
    document.getElementById('invitePasswordSetup').hidden = true;
    clubSetup.hidden = false;
    appContent.hidden = false;
    accountCard.hidden = false;
    document.getElementById('accountTitle').textContent = 'Mon espace Galaxy Rouge';
    document.getElementById('accountDescription').textContent = 'Tes tournois, tes clubs et le classement Corse.';
    document.getElementById('accountLabel').textContent = user.email || 'Compte connecté';
    try {
      await loadPlatformAccess();
      await loadClubs();
      await loadTournaments();
      updateClubControls();
    } catch (error) {
      fail(error);
    }
  }


  const isPlatformAdmin = () => platformRoles.includes('creator') || platformRoles.includes('general_admin');
  const isPlatformCreator = () => platformRoles.includes('creator');

  async function loadPlatformAccess() {
    const { data, error } = await client.from('galaxy_platform_roles')
      .select('role').eq('user_id', user.id).is('revoked_at', null);
    if (error) throw error;
    platformRoles = (data || []).map((row) => row.role);
    const dashboard = document.getElementById('platformDashboard');
    dashboard.hidden = !isPlatformAdmin();
    document.getElementById('creatorAdminTools').hidden = !isPlatformCreator();
    await loadClubRequests();
    if (isPlatformCreator()) await loadGeneralAdmins();
  }

  async function loadClubRequests() {
    const { data, error } = await client.from('galaxy_club_requests')
      .select('id, requester_id, requester_name, contact_email, club_name, city, status, requested_at, decision_note')
      .order('requested_at', { ascending: false });
    if (error) throw error;
    requestRows = data || [];
    renderClubRequests();
    const mine = requestRows.filter((row) => row.requester_id === user.id);
    const mineBox = document.getElementById('myClubRequests');
    mineBox.innerHTML = mine.length ? `<div class="notice"><strong>Mes demandes</strong>${mine.map((row) => `<p>${esc(row.club_name)} · ${esc(row.city)} — ${row.status === 'pending' ? 'En attente' : row.status === 'approved' ? 'Acceptée' : 'Refusée'}${row.decision_note ? `<br>${esc(row.decision_note)}` : ''}</p>`).join('')}</div>` : '';
  }

  function renderClubRequests() {
    const target = document.getElementById('clubRequestList');
    if (!target || !isPlatformAdmin()) return;
    const pending = requestRows.filter((row) => row.status === 'pending');
    if (!pending.length) {
      target.innerHTML = '<p class="empty-state">Aucune demande en attente.</p>';
      return;
    }
    target.innerHTML = pending.map((row) => `<article class="tournament-item"><div class="tournament-main"><strong>${esc(row.club_name)} · ${esc(row.city)}</strong><small>Demandeur : ${esc(row.requester_name || 'Compte Galaxy Rouge')} · ${esc(row.contact_email)} · ${new Date(row.requested_at).toLocaleDateString('fr-FR')}</small></div><div class="tournament-actions"><button class="action primary" data-approve-request="${esc(row.id)}">Accepter et créer le club</button><button class="action danger" data-reject-request="${esc(row.id)}">Refuser</button></div></article>`).join('');
    target.querySelectorAll('[data-approve-request]').forEach((button) => button.addEventListener('click', () => decideClubRequest(button.dataset.approveRequest, true)));
    target.querySelectorAll('[data-reject-request]').forEach((button) => button.addEventListener('click', () => decideClubRequest(button.dataset.rejectRequest, false)));
  }

  async function decideClubRequest(id, approve) {
    if (!isPlatformAdmin()) return say('Accès réservé à l’administration de la plateforme.', true);
    const row = requestRows.find((item) => item.id === id);
    if (!row) return;
    if (approve) {
      if (!confirm(`Créer « ${row.club_name} · ${row.city} » et nommer ${row.requester_name || 'le demandeur'} administrateur du club ?`)) return;
      const { error } = await invokeGalaxyAdmin('approve_club_request', { request_id: id });
      if (error) return fail(new Error(await functionErrorMessage(error)));
      say('Club créé. Le demandeur est maintenant administrateur de ce club.');
    } else {
      const reason = prompt('Motif du refus (facultatif) :', '') || '';
      const { error } = await invokeGalaxyAdmin('reject_club_request', { request_id: id, reason });
      if (error) return fail(new Error(await functionErrorMessage(error)));
      say('Demande refusée.');
    }
    await loadClubRequests();
  }

  async function loadGeneralAdmins() {
    const { data, error } = await invokeGalaxyAdmin('list_general_admins');
    if (error) throw new Error(await functionErrorMessage(error));
    const target = document.getElementById('generalAdminList');
    const rows = data?.admins || [];
    target.innerHTML = rows.length ? `<div class="draw-wrap"><table class="standings"><thead><tr><th>Admin général</th><th>Depuis</th><th></th></tr></thead><tbody>${rows.map((row) => `<tr><td>${esc(row.email)}</td><td>${new Date(row.assigned_at).toLocaleDateString('fr-FR')}</td><td><button class="action danger" data-remove-admin="${esc(row.email)}">Retirer</button></td></tr>`).join('')}</tbody></table></div>` : '<p class="empty-state">Aucun admin général désigné pour le moment.</p>';
    target.querySelectorAll('[data-remove-admin]').forEach((button) => button.addEventListener('click', async () => {
      if (!confirm(`Retirer le rôle d’administrateur général à ${button.dataset.removeAdmin} ?`)) return;
      const { error: removeError } = await invokeGalaxyAdmin('remove_general_admin', { member_email: button.dataset.removeAdmin });
      if (removeError) return fail(new Error(await functionErrorMessage(removeError)));
      say('Rôle d’administrateur général retiré.');
      await loadGeneralAdmins();
    }));
  }

  async function submitClubRequest() {
    if (isPlatformAdmin()) return say('En tant qu’admin général, crée ton club directement depuis cette page.', true);
    const clubName = document.getElementById('requestClubName').value.trim();
    const city = document.getElementById('requestClubCity').value.trim();
    if (!clubName || !city) return say('Saisis le nom du club et sa ville.', true);
    const { error } = await invokeGalaxyAdmin('submit_club_request', { club_name: clubName, club_city: city });
    if (error) return fail(new Error(await functionErrorMessage(error)));
    document.getElementById('requestClubName').value = '';
    document.getElementById('requestClubCity').value = '';
    say('Demande envoyée. Elle apparaîtra dans tes demandes et sera examinée par l’administration générale.');
    await loadClubRequests();
  }

  async function createAdminClub() {
    if (!isPlatformAdmin()) return say('La création directe est réservée à l’administration générale.', true);
    const clubName = document.getElementById('adminClubName').value.trim();
    const city = document.getElementById('adminClubCity').value.trim();
    if (!clubName || !city) return say('Saisis le nom du club et sa ville.', true);
    const button = document.getElementById('createAdminClub');
    button.disabled = true;
    button.textContent = 'Création du club…';
    const { error } = await invokeGalaxyAdmin('create_admin_club', { club_name: clubName, club_city: city });
    button.disabled = false;
    button.textContent = 'Créer mon club';
    if (error) return fail(new Error(await functionErrorMessage(error)));
    document.getElementById('adminClubName').value = '';
    document.getElementById('adminClubCity').value = '';
    await loadClubs();
    say('Ton club est créé. Tu en es maintenant administrateur.');
  }

  async function addGeneralAdmin() {
    if (!isPlatformCreator()) return say('Seul le créateur de la plateforme peut désigner un admin général.', true);
    const email = document.getElementById('generalAdminEmail').value.trim();
    if (!email) return say('Saisis l’adresse e-mail du compte à autoriser.', true);
    const { error } = await invokeGalaxyAdmin('add_general_admin', { member_email: email });
    if (error) return fail(new Error(await functionErrorMessage(error)));
    document.getElementById('generalAdminEmail').value = '';
    say('Administrateur général autorisé.');
    await loadGeneralAdmins();
  }

  async function saveTournament(tournament) {
    const status = document.getElementById('tournamentCloudStatus');
    if (status) status.textContent = 'Enregistrement du tournoi…';
    saveQueue = saveQueue.catch(() => {}).then(async () => {
      if (!user) throw new Error('Connecte-toi avant d’enregistrer un tournoi.');
      const clubId = tournament.club_id || activeClubId;
      if (!clubId) throw new Error('Sélectionne un club organisateur.');
      if (!canEdit(tournament)) throw new Error('Seuls les administrateurs du club peuvent créer ou modifier ses tournois.');
      const payload = {
        club_id: clubId,
        created_by: tournament.created_by || user.id,
        name: tournament.name || 'Tournoi Galaxy Rouge',
        tournament_date: tournament.tournament_date || null,
        category: tournament.category || '',
        player_count: Number(tournament.n),
        court_count: Number(tournament.courts),
        formula: tournament.format || '',
        phase: tournament.phase || 'À démarrer',
        archived: Boolean(tournament.archived),
        state_json: { ...tournament, club_id: clubId }
      };
      let result;
      if (isUuid(tournament.id)) {
        result = await client.from('tournaments').update(payload).eq('id', tournament.id).select('id').single();
      } else {
        result = await client.from('tournaments').insert(payload).select('id').single();
      }
      if (result.error) throw result.error;
      tournament.id = result.data.id;
      tournament.club_id = clubId;
      const club = allClubs.find((item) => item.id === clubId);
      tournament.club_name = club?.name || 'Club Corse';
      window.GalaxyApp?.refresh();
      if (status) status.textContent = 'Tournoi enregistré et partagé avec le club.';
    });
    return saveQueue;
  }

  async function deleteTournament(id) {
    if (!isUuid(id)) return;
    const { error } = await client.from('tournaments').delete().eq('id', id);
    if (error) throw error;
  }


  async function addMember() {
    const membership = activeMembership();
    if (!membership || !['owner', 'admin'].includes(membership.role)) return say('Seul le propriétaire ou un administrateur du club peut ajouter un membre.', true);
    const firstName = document.getElementById('memberFirstName').value.trim();
    const lastName = document.getElementById('memberLastName').value.trim();
    const email = document.getElementById('memberEmail').value.trim();
    const role = document.getElementById('memberRole').value;
    if (!firstName || !lastName) return say('Le prénom et le nom du membre sont obligatoires.', true);
    if (!email) return say('Saisis l’adresse e-mail du compte Galaxy Rouge.', true);
    const { error } = await invokeGalaxyAdmin('add_club_member', {
      club_id: activeClubId, email, first_name: firstName, last_name: lastName, role
    });
    if (error) {
      const errorPayload = await functionErrorPayload(error);
      if (errorPayload.code !== 'account_not_found') return fail(new Error(await functionErrorMessage(error)));
      const { error: inviteError } = await client.functions.invoke('invite-club-member', {
        body: {
          club_id: activeClubId,
          email,
          first_name: firstName,
          last_name: lastName,
          role
        }
      });
      if (inviteError) {
        const message = await functionErrorMessage(inviteError);
        const detail = message.toLowerCase();
        if (detail.includes('failed to send a request') || detail.includes('not found')) {
          return say('L’invitation automatique doit d’abord être activée dans Supabase.', true);
        }
        return say(`Erreur : ${message}`, true);
      }
      document.getElementById('memberFirstName').value = '';
      document.getElementById('memberLastName').value = '';
      document.getElementById('memberEmail').value = '';
      say(`Invitation envoyée à ${email}. Le membre choisira son mot de passe depuis l’e-mail et rejoindra automatiquement le club.`);
      return;
    }
    document.getElementById('memberFirstName').value = '';
    document.getElementById('memberLastName').value = '';
    document.getElementById('memberEmail').value = '';
    say(role === 'admin' ? 'Administrateur ajouté au club.' : 'Membre ajouté en lecture seule. Il peut consulter les résultats et le classement Corse.');
  }

  function canEdit(tournament) {
    const clubId = tournament?.club_id || activeClubId;
    const role = memberships.find((m) => m.club_id === clubId)?.role;
    return role === 'owner' || role === 'admin';
  }

  window.GalaxyCloud = {
    get clubId() { return activeClubId; },
    get userId() { return user?.id || null; },
    saveTournament,
    deleteTournament,
    showError: (text) => { const detail = `Enregistrement impossible : ${text}`; say(detail, true); const status = document.getElementById('tournamentCloudStatus'); if (status) status.textContent = detail; },
    canEdit(tournament) { return canEdit(tournament); },
    canDelete(tournament) { return canEdit(tournament); }
  };

  document.getElementById('signInButton').addEventListener('click', async () => {
    say('Connexion…');
    const { error } = await client.auth.signInWithPassword({
      email: document.getElementById('authEmail').value.trim(),
      password: document.getElementById('authPassword').value
    });
    if (error) fail(error);
  });

  function wirePasswordToggle(inputId, buttonId) {
    document.getElementById(buttonId).addEventListener('click', (event) => {
      const input = document.getElementById(inputId);
      const button = event.currentTarget;
      const visible = input.type === 'password';
      input.type = visible ? 'text' : 'password';
      button.setAttribute('aria-pressed', String(visible));
      button.setAttribute('aria-label', visible ? 'Masquer le mot de passe' : 'Afficher le mot de passe');
      button.title = visible ? 'Masquer le mot de passe' : 'Afficher le mot de passe';
    });
  }
  wirePasswordToggle('authPassword', 'togglePassword');
  wirePasswordToggle('inviteNewPassword', 'toggleInvitePassword');

  document.getElementById('signUpButton').addEventListener('click', async () => {
    const email = document.getElementById('authEmail').value.trim();
    const password = document.getElementById('authPassword').value;
    const displayName = document.getElementById('displayName').value.trim();
    if (!displayName) {
      document.getElementById('displayName').hidden = false;
      document.getElementById('displayNameLabel').hidden = false;
      return say('Ajoute ton nom affiché, puis appuie à nouveau sur « Créer mon compte ».');
    }
    say('Création du compte…');
    const { data, error } = await client.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: `${SITE_URL}/?email_confirmed=1`,
        data: { display_name: displayName }
      }
    });
    if (error) return fail(error);
    if (data.session) await showSession(data.session);
    else say('Compte créé. Vérifie ta boîte e-mail pour confirmer ton adresse, puis connecte-toi.');
  });

  document.getElementById('forgotPasswordButton').addEventListener('click', async () => {
    const email = document.getElementById('authEmail').value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return say('Saisis d’abord l’adresse e-mail du compte.', true);
    const button = document.getElementById('forgotPasswordButton');
    button.disabled = true;
    say('Envoi du lien…');
    const { error } = await client.auth.resetPasswordForEmail(email, {
      redirectTo: `${SITE_URL}/?club_invite=1`
    });
    button.disabled = false;
    if (error) return fail(error);
    say('Si ce compte existe, un e-mail vient d’être envoyé. Ouvre-le pour choisir ton mot de passe.');
  });

  document.getElementById('finishClubInvite').addEventListener('click', async () => {
    const password = document.getElementById('inviteNewPassword').value;
    if (password.length < 8) return say('Choisis un mot de passe d’au moins 8 caractères.', true);
    const button = document.getElementById('finishClubInvite');
    button.disabled = true;
    button.textContent = 'Enregistrement…';
    const { error } = await client.auth.updateUser({ password });
    button.disabled = false;
    button.textContent = 'Terminer mon inscription';
    if (error) return fail(error);
    inviteLanding = false;
    passwordResetLanding = false;
    window.history.replaceState({}, document.title, window.location.pathname);
    document.getElementById('inviteNewPassword').value = '';
    const { data } = await client.auth.getSession();
    say('Mot de passe créé. Ton compte et ton adhésion au club sont activés.');
    await showSession(data.session);
  });

  document.getElementById('signOutButton').addEventListener('click', async () => {
    const { error } = await client.auth.signOut();
    if (error) fail(error);
  });
  clubSelect.addEventListener('change', () => {
    activeClubId = clubSelect.value || null;
    localStorage.setItem('galaxy-rouge-active-club', activeClubId || '');
    updateClubControls();
    window.GalaxyApp?.refresh();
    say(activeClubId ? 'Club organisateur sélectionné.' : 'Aucun club organisateur sélectionné.');
  });
  document.getElementById('addMemberButton').addEventListener('click', addMember);
  document.getElementById('submitClubRequest').addEventListener('click', submitClubRequest);
  document.getElementById('createAdminClub').addEventListener('click', createAdminClub);
  document.getElementById('addGeneralAdmin').addEventListener('click', addGeneralAdmin);
  tournamentScope.addEventListener('change', () => window.GalaxyApp?.refresh());
  rankingScope.addEventListener('change', () => window.GalaxyApp?.refresh());
  client.auth.onAuthStateChange((_event, session) => setTimeout(() => showSession(session), 0));
  client.auth.getSession().then(({ data, error }) => {
    if (error) fail(error);
    else showSession(data.session);
  });
})();
