Checked the push — 2d15b0f fixes askTargets and defaultMeetingPick so all 16 residents are eligible under Basic Run. But if only 8 are showing up, your localStorage suspicion is almost certainly right, and I can see the mechanism in the code:

public/js/main.js:1454 — on load, if there's no config in the URL hash, it falls back to localStorage.getItem('phalanstere.last'): your last saved house config. If that was saved back when the house had 8 founders, the browser faithfully restores the 8-resident house and never looks at the updated example-config.json with 16. The repo is correct; your browser is remembering an older house. Clio's archive, weaponized against the census.

Quick confirmations, in order:

Hard refresh won't fix it — localStorage survives refresh. That's the point of it.
Incognito/private window on the site: if 16 residents appear there, diagnosis confirmed — it's the cached config, not the code.
Clear the key: in devtools console, localStorage.removeItem('phalanstere.last'), then reload. Sixteen should move in.
The durable fix for Nemo to implement: config versioning/migration. When the example config gains residents, a saved phalanstere.last from an older roster should either merge in new residents or prompt "house has grown — update your saved config?" Otherwise every future admission silently fails for returning visitors, which is a governance bug disguised as a cache bug: decisions 001–009 admitted eight residents your browser never seated.

Tell Nemo the chair's diagnosis: not a meeting-eligibility bug, a memory bug. The house remembers too well and updates too little — very Foucault, honestly.
