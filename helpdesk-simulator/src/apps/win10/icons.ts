/**
 * Icônes vectorielles au style « Windows 10 » (dessinées pour le jeu, plates et colorées).
 * Chaque icône est une chaîne SVG (viewBox 32×32 sauf mention) ; `ico(name, size)` l'insère.
 */
const svg = (body: string, vb = '0 0 32 32') => `<svg viewBox="${vb}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${body}</svg>`;

const ICONS: Record<string, string> = {
  start: svg('<path fill="currentColor" d="M3 6.2 13.6 4.8v10.3H3zM15 4.6 29 2.7v12.4H15zM3 16.5h10.6v10.3L3 25.4zM15 16.5h14v12.8L15 27.4z"/>'),
  search: svg('<circle cx="13" cy="13" r="8" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="m19 19 8 8" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>'),
  taskview: svg('<rect x="4" y="8" width="11" height="16" fill="none" stroke="currentColor" stroke-width="1.8"/><rect x="17" y="8" width="11" height="16" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M2 5h28" stroke="currentColor" stroke-width="1.6"/>'),
  folder: svg('<path fill="#e8a33d" d="M2 7h10l3 3h15v17H2z"/><path fill="#ffca52" d="M2 12h28v15H2z"/><path fill="#ffd97a" d="M2 12h28v2H2z"/>'),
  folderOpen: svg('<path fill="#e8a33d" d="M2 7h10l3 3h13v4H2z"/><path fill="#ffca52" d="M5 13h26l-3 14H2z"/>'),
  quick: svg('<path fill="#1e88e5" d="m16 3 3.9 8.3 9.1 1.1-6.7 6.2 1.8 9L16 23.2 7.9 27.6l1.8-9L3 12.4l9.1-1.1z"/>'),
  desktop: svg('<rect x="3" y="5" width="26" height="17" rx="1" fill="#2b88d8"/><rect x="5" y="7" width="22" height="13" fill="#6fc3ff"/><path fill="#5b5b5b" d="M12 24h8v2h4v2H8v-2h4z"/>'),
  downloads: svg('<path fill="#2b88d8" d="M13 3h6v12h5l-8 9-8-9h5z"/><path fill="#5b5b5b" d="M4 25h24v4H4z"/>'),
  documents: svg('<path fill="#fff" stroke="#7a7a7a" d="M7 3h13l6 6v20H7z"/><path fill="#d7d7d7" d="M20 3v6h6"/><path stroke="#2b88d8" stroke-width="1.6" d="M10 14h12M10 18h12M10 22h8"/>'),
  pictures: svg('<rect x="3" y="6" width="26" height="20" fill="#fff" stroke="#7a7a7a"/><path fill="#43a047" d="m5 24 7-9 5 6 4-4 6 7z"/><circle cx="22" cy="11" r="2.5" fill="#fbc02d"/>'),
  music: svg('<path fill="#2b88d8" d="M12 6 26 3v17a4 4 0 1 1-2-3.4V8l-10 2v13a4 4 0 1 1-2-3.4z"/>'),
  thispc: svg('<rect x="3" y="5" width="26" height="17" rx="1" fill="#1f6fb2"/><rect x="5" y="7" width="22" height="13" fill="#4fb0f5"/><path fill="#9ad6ff" d="M5 7h22l-22 13z" opacity=".35"/><path fill="#6b6b6b" d="M12 24h8v2h4v2H8v-2h4z"/>'),
  recycle: svg('<path fill="#d9e6f2" stroke="#6b8bab" d="M7 9h18l-2 20H9z"/><path fill="#9db7cf" d="M5 6h22v3H5z"/><path fill="#6b8bab" d="M12 4h8v2h-8z"/><path stroke="#6b8bab" stroke-width="1.4" d="M12 13v12M16 13v12M20 13v12"/>'),
  network: svg('<rect x="2" y="5" width="12" height="9" fill="#1f6fb2"/><rect x="3.5" y="6.5" width="9" height="6" fill="#4fb0f5"/><rect x="18" y="5" width="12" height="9" fill="#1f6fb2"/><rect x="19.5" y="6.5" width="9" height="6" fill="#4fb0f5"/><path stroke="#5b5b5b" stroke-width="1.6" fill="none" d="M8 14v6h16v-6M16 20v6"/><rect x="11" y="25" width="10" height="4" fill="#5b5b5b"/>'),
  server: svg('<rect x="6" y="3" width="20" height="26" rx="1" fill="#5b6773"/><rect x="8" y="6" width="16" height="4" fill="#8696a5"/><rect x="8" y="12" width="16" height="4" fill="#8696a5"/><circle cx="21" cy="24" r="1.6" fill="#7cff7c"/>'),
  disk: svg('<rect x="2" y="10" width="28" height="13" rx="2" fill="#c7ccd1"/><rect x="2" y="10" width="28" height="4" rx="2" fill="#e5e8eb"/><rect x="5" y="17" width="3" height="3" fill="#3cb043"/><path fill="#1e88e5" d="M21 15.6 24 15v3h-3zM24.6 15l3.4-.6V18h-3.4zM21 18.6h3v3l-3-.4zM24.6 18.6H28v3.6l-3.4-.5z"/>'),
  netdrive: svg('<rect x="2" y="7" width="28" height="12" rx="2" fill="#c7ccd1"/><rect x="2" y="7" width="28" height="4" rx="2" fill="#e5e8eb"/><rect x="5" y="14" width="3" height="3" fill="#3cb043"/><path stroke="#5b5b5b" stroke-width="2" d="M16 19v5M8 26h16"/><rect x="13" y="23" width="6" height="5" fill="#2b88d8"/>'),
  netdriveKo: svg('<rect x="2" y="7" width="28" height="12" rx="2" fill="#c7ccd1"/><rect x="2" y="7" width="28" height="4" rx="2" fill="#e5e8eb"/><path stroke="#5b5b5b" stroke-width="2" d="M16 19v5M8 26h16"/><circle cx="24" cy="23" r="6" fill="#e81123"/><path stroke="#fff" stroke-width="2" d="m21.3 20.3 5.4 5.4m0-5.4-5.4 5.4"/>'),
  cmd: svg('<rect x="2" y="5" width="28" height="22" fill="#1e1e1e" stroke="#6b6b6b"/><rect x="2" y="5" width="28" height="4" fill="#d6d6d6"/><path stroke="#fff" stroke-width="2" fill="none" d="m6 13 5 4-5 4M13 22h7"/>'),
  settings: svg('<path fill="currentColor" d="M14 2h4l.7 3.6 2.4 1 3-2.1 2.9 2.9-2.1 3 1 2.4L30 14v4l-3.6.7-1 2.4 2.1 3-2.9 2.9-3-2.1-2.4 1L18 30h-4l-.7-3.6-2.4-1-3 2.1-2.9-2.9 2.1-3-1-2.4L2 18v-4l3.6-.7 1-2.4-2.1-3 2.9-2.9 3 2.1 2.4-1zm2 9a5 5 0 1 0 0 10 5 5 0 0 0 0-10z"/>'),
  outlook: svg('<rect x="11" y="6" width="19" height="20" fill="#28a8ea"/><path fill="#0078d4" d="m11 13 9.5 6L30 13v13H11z"/><path fill="#50d9ff" d="M11 6h19v7l-9.5 6L11 13z" opacity=".6"/><rect x="2" y="8" width="16" height="16" rx="1.5" fill="#0a5ea8"/><ellipse cx="10" cy="16" rx="4.2" ry="5" fill="none" stroke="#fff" stroke-width="2.2"/>'),
  notepad: svg('<rect x="6" y="4" width="20" height="25" fill="#fff" stroke="#7a7a7a"/><rect x="6" y="4" width="20" height="4" fill="#4aa3df"/><path stroke="#9a9a9a" stroke-width="1.3" d="M9 12h14M9 16h14M9 20h14M9 24h9"/><path fill="#7a7a7a" d="M9 2h2v4H9zm5 0h2v4h-2zm5 0h2v4h-2z"/>'),
  devmgr: svg('<rect x="3" y="4" width="22" height="15" fill="#1f6fb2"/><rect x="5" y="6" width="18" height="11" fill="#4fb0f5"/><path fill="#6b6b6b" d="M11 19h6v3h3v2H8v-2h3z"/><rect x="18" y="16" width="12" height="13" rx="1" fill="#7a7a7a"/><rect x="20" y="18" width="8" height="2" fill="#cfcfcf"/><circle cx="24" cy="25" r="2" fill="#cfcfcf"/>'),
  printer: svg('<rect x="8" y="3" width="16" height="9" fill="#fff" stroke="#7a7a7a"/><rect x="3" y="11" width="26" height="12" rx="2" fill="#5f6b77"/><rect x="8" y="19" width="16" height="10" fill="#fff" stroke="#7a7a7a"/><circle cx="25" cy="15" r="1.3" fill="#7cff7c"/>'),
  wireshark: svg('<rect x="2" y="2" width="28" height="28" rx="3" fill="#1679a7"/><path fill="#fff" d="M5 23c6-1 11-5 14-14 1 6 3 10 8 14z"/><path stroke="#9fd8f2" stroke-width="1.5" fill="none" d="M4 26c4 0 4-2 8-2s4 2 8 2 4-2 8-2"/>'),
  run: svg('<rect x="3" y="6" width="26" height="20" fill="#fff" stroke="#7a7a7a"/><rect x="3" y="6" width="26" height="4" fill="#2b88d8"/><path stroke="#2b88d8" stroke-width="2" fill="none" d="m10 15 4 3-4 3"/>'),
  power: svg('<path stroke="currentColor" stroke-width="2.2" fill="none" stroke-linecap="round" d="M16 4v11M10 8a10 10 0 1 0 12 0"/>'),
  user: svg('<circle cx="16" cy="11" r="6" fill="none" stroke="currentColor" stroke-width="2"/><path fill="none" stroke="currentColor" stroke-width="2" d="M5 29c1-7 6-10 11-10s10 3 11 10"/>'),
  avatar: svg('<rect width="32" height="32" fill="#c5c9cd"/><circle cx="16" cy="12" r="6.5" fill="#fff"/><path fill="#fff" d="M4 32c1.5-8 6.5-11.5 12-11.5S26.5 24 28 32z"/>'),
  hamburger: svg('<path stroke="currentColor" stroke-width="2" d="M5 9h22M5 16h22M5 23h22"/>'),
  chevronUp: svg('<path stroke="currentColor" stroke-width="2" fill="none" d="m9 19 7-7 7 7"/>'),
  volume: svg('<path fill="currentColor" d="M4 12h5l7-6v20l-7-6H4z"/><path stroke="currentColor" stroke-width="2" fill="none" d="M20 11a7 7 0 0 1 0 10M23 7a12 12 0 0 1 0 18"/>'),
  notif: svg('<path fill="none" stroke="currentColor" stroke-width="2" d="M4 5h24v17H13l-6 5v-5H4z"/>'),
  eth: svg('<rect x="4" y="5" width="24" height="16" fill="none" stroke="currentColor" stroke-width="2"/><path stroke="currentColor" stroke-width="2" d="M12 25h8M16 21v4"/><path fill="currentColor" d="M13 10h6v5h-6z"/>'),
  globe: svg('<circle cx="16" cy="16" r="11" fill="none" stroke="currentColor" stroke-width="2"/><path fill="none" stroke="currentColor" stroke-width="1.6" d="M5 16h22M16 5c-4 4-4 18 0 22M16 5c4 4 4 18 0 22"/>'),
  warnBadge: svg('<path fill="#ffb900" stroke="#1b1b1b" stroke-width="1" d="m16 4 13 23H3z"/><path stroke="#1b1b1b" stroke-width="2.4" d="M16 12v8M16 22v2.4"/>'),
  errBadge: svg('<circle cx="16" cy="16" r="13" fill="#e81123"/><path stroke="#fff" stroke-width="3" d="m10.5 10.5 11 11m0-11-11 11"/>'),
  infoBadge: svg('<circle cx="16" cy="16" r="13" fill="#0078d7"/><path stroke="#fff" stroke-width="3" d="M16 14v9M16 9v2.4"/>'),
  qBadge: svg('<circle cx="16" cy="16" r="13" fill="#0078d7"/><text x="16" y="22" font-size="17" font-family="Segoe UI, Arial" font-weight="700" fill="#fff" text-anchor="middle">?</text>'),
  shield: svg('<path fill="#2b88d8" d="M16 3 27 7v8c0 7-5 12-11 14C10 27 5 22 5 15V7z"/><path fill="#ffb900" d="M16 3v26C10 27 5 22 5 15V7z" opacity=".9"/>'),
  adapter: svg('<rect x="3" y="4" width="20" height="14" fill="#1f6fb2"/><rect x="5" y="6" width="16" height="10" fill="#4fb0f5"/><path fill="#6b6b6b" d="M10 18h6v3h3v2H7v-2h3z"/><path stroke="#3a3a3a" stroke-width="2" fill="none" d="M23 12h4v14H16"/><rect x="13" y="24" width="5" height="4" fill="#3a3a3a"/>'),
  chip: svg('<rect x="8" y="8" width="16" height="16" rx="1" fill="#4b5560"/><rect x="11" y="11" width="10" height="10" fill="#7d8a96"/><path stroke="#9aa5ae" stroke-width="2" d="M11 4v4m5-4v4m5-4v4M11 24v4m5-4v4m5-4v4M4 11h4m-4 5h4m-4 5h4M24 11h4m-4 5h4m-4 5h4"/>'),
  monitor: svg('<rect x="3" y="5" width="26" height="17" rx="1" fill="#3a3a3a"/><rect x="5" y="7" width="22" height="13" fill="#4fb0f5"/><path fill="#6b6b6b" d="M12 22h8v3h4v2H8v-2h4z"/>'),
  keyboard: svg('<rect x="2" y="9" width="28" height="14" rx="2" fill="#5f6b77"/><path fill="#d7dde2" d="M5 12h3v3H5zm5 0h3v3h-3zm5 0h3v3h-3zm5 0h3v3h-3zm5 0h2v3h-2zM8 18h16v2H8z"/>'),
  gpu: svg('<rect x="2" y="9" width="28" height="13" rx="1" fill="#3f6e3f"/><circle cx="11" cy="15.5" r="4" fill="#2b2b2b"/><circle cx="21" cy="15.5" r="4" fill="#2b2b2b"/><path fill="#c8a03a" d="M5 22h14v3H5z"/>'),
  ram: svg('<rect x="2" y="10" width="28" height="11" fill="#2f7d32"/><path fill="#1b1b1b" d="M5 12h4v6H5zm6 0h4v6h-4zm6 0h4v6h-4zm6 0h4v6h-4z"/><path fill="#c8a03a" d="M3 21h26v2H3z"/>'),
  back: svg('<path stroke="currentColor" stroke-width="2" fill="none" d="M27 16H6m8-8-8 8 8 8"/>'),
  forward: svg('<path stroke="currentColor" stroke-width="2" fill="none" d="M5 16h21m-8-8 8 8-8 8"/>'),
  up: svg('<path stroke="currentColor" stroke-width="2" fill="none" d="M16 27V6m-8 8 8-8 8 8"/>'),
  refresh: svg('<path stroke="currentColor" stroke-width="2" fill="none" d="M26 16a10 10 0 1 1-3-7.1M26 5v6h-6"/>'),
  copy: svg('<rect x="10" y="9" width="15" height="19" fill="#fff" stroke="#5b5b5b" stroke-width="1.5"/><path fill="none" stroke="#5b5b5b" stroke-width="1.5" d="M7 23V4h14"/>'),
  paste: svg('<rect x="5" y="5" width="18" height="23" rx="1" fill="#c98a3d"/><rect x="9" y="3" width="10" height="5" rx="1" fill="#5b5b5b"/><rect x="13" y="13" width="15" height="16" fill="#fff" stroke="#5b5b5b" stroke-width="1.3"/>'),
  cut: svg('<circle cx="9" cy="24" r="4" fill="none" stroke="#5b5b5b" stroke-width="2"/><circle cx="23" cy="24" r="4" fill="none" stroke="#5b5b5b" stroke-width="2"/><path stroke="#2b88d8" stroke-width="2" d="m11.5 21 12-17M20.5 21l-12-17"/>'),
  del: svg('<path stroke="#e81123" stroke-width="3.4" stroke-linecap="round" d="m8 8 16 16m0-16L8 24"/>'),
  rename: svg('<rect x="3" y="11" width="26" height="10" fill="#fff" stroke="#5b5b5b" stroke-width="1.5"/><path stroke="#2b88d8" stroke-width="2" d="M7 16h10M20 8v16M18 8h4M18 24h4"/>'),
  newfolder: svg('<path fill="#e8a33d" d="M2 9h9l3 3h12v14H2z"/><path fill="#ffca52" d="M2 13h24v13H2z"/><circle cx="25" cy="9" r="6" fill="#3cb043"/><path stroke="#fff" stroke-width="2.2" d="M25 5.5v7M21.5 9h7"/>'),
  newitem: svg('<path fill="#fff" stroke="#7a7a7a" d="M5 3h12l5 5v20H5z"/><circle cx="24" cy="23" r="6" fill="#3cb043"/><path stroke="#fff" stroke-width="2.2" d="M24 19.5v7M20.5 23h7"/>'),
  props: svg('<rect x="5" y="3" width="22" height="26" fill="#fff" stroke="#7a7a7a"/><path fill="#3cb043" d="M8 8h4v4H8z"/><path stroke="#5b5b5b" stroke-width="1.6" d="M14 10h10M8 16h16M8 20h16M8 24h11"/>'),
  history: svg('<circle cx="16" cy="16" r="11" fill="#fff" stroke="#2b88d8" stroke-width="2.2"/><path stroke="#2b88d8" stroke-width="2.2" fill="none" d="M16 9v7l5 3"/>'),
  open: svg('<path fill="#e8a33d" d="M2 7h10l3 3h13v4H2z"/><path fill="#ffca52" d="M5 13h26l-3 14H2z"/><path stroke="#2b88d8" stroke-width="2.4" d="M16 16v8m-4-4h8"/>'),
  selectAll: svg('<rect x="4" y="5" width="24" height="5" fill="#cce8ff" stroke="#2b88d8"/><rect x="4" y="13" width="24" height="5" fill="#cce8ff" stroke="#2b88d8"/><rect x="4" y="21" width="24" height="5" fill="#cce8ff" stroke="#2b88d8"/>'),
  share: svg('<circle cx="8" cy="16" r="4" fill="#2b88d8"/><circle cx="24" cy="7" r="4" fill="#2b88d8"/><circle cx="24" cy="25" r="4" fill="#2b88d8"/><path stroke="#2b88d8" stroke-width="2" d="m11 14 10-5M11 18l10 5"/>'),
  mapdrive: svg('<rect x="2" y="10" width="22" height="10" rx="2" fill="#c7ccd1"/><path stroke="#5b5b5b" stroke-width="2" d="M13 20v4M6 26h14"/><circle cx="25" cy="10" r="6" fill="#3cb043"/><path stroke="#fff" stroke-width="2.2" d="M25 6.5v7M21.5 10h7"/>'),
  // types de fichiers
  ftxt: svg('<path fill="#fff" stroke="#7a7a7a" d="M7 3h13l6 6v20H7z"/><path fill="#e8e8e8" stroke="#7a7a7a" d="M20 3v6h6"/><path stroke="#8a8a8a" stroke-width="1.3" d="M10 13h13M10 16h13M10 19h13M10 22h9"/>'),
  fxlsx: svg('<path fill="#fff" stroke="#7a7a7a" d="M9 3h13l6 6v20H9z"/><path stroke="#21a366" stroke-width="1.2" d="M14 14h11M14 18h11M14 22h11M19 11v14"/><rect x="2" y="9" width="14" height="14" rx="1.5" fill="#107c41"/><path stroke="#fff" stroke-width="2.2" d="m6 12 6 8m0-8-6 8"/>'),
  fdocx: svg('<path fill="#fff" stroke="#7a7a7a" d="M9 3h13l6 6v20H9z"/><path stroke="#41a5ee" stroke-width="1.4" d="M18 13h7M18 17h7M18 21h7"/><rect x="2" y="9" width="14" height="14" rx="1.5" fill="#185abd"/><path stroke="#fff" stroke-width="1.8" fill="none" d="m4.5 12 2 8 2.5-6 2.5 6 2-8"/>'),
  fpptx: svg('<path fill="#fff" stroke="#7a7a7a" d="M9 3h13l6 6v20H9z"/><circle cx="21" cy="18" r="5" fill="#ff8f6b"/><rect x="2" y="9" width="14" height="14" rx="1.5" fill="#c43e1c"/><path stroke="#fff" stroke-width="2" fill="none" d="M7 20v-8h3a2.5 2.5 0 0 1 0 5H7"/>'),
  fpdf: svg('<path fill="#fff" stroke="#7a7a7a" d="M7 3h13l6 6v20H7z"/><path fill="#e8e8e8" stroke="#7a7a7a" d="M20 3v6h6"/><rect x="4" y="15" width="18" height="9" rx="1" fill="#d62b20"/><text x="13" y="22.3" font-size="7" font-family="Segoe UI, Arial" font-weight="700" fill="#fff" text-anchor="middle">PDF</text>'),
  ffile: svg('<path fill="#fff" stroke="#7a7a7a" d="M7 3h13l6 6v20H7z"/><path fill="#e8e8e8" stroke="#7a7a7a" d="M20 3v6h6"/>'),
  excel: svg('<rect x="2" y="2" width="28" height="28" rx="3" fill="#107c41"/><path stroke="#fff" stroke-width="3" d="m10 9 12 14m0-14L10 23"/>'),
  word: svg('<rect x="2" y="2" width="28" height="28" rx="3" fill="#185abd"/><path stroke="#fff" stroke-width="2.6" fill="none" d="m7 9 3.5 14L16 12l5.5 11L25 9"/>'),
  edge: svg('<circle cx="16" cy="16" r="13" fill="#0c59a4"/><path fill="#3ccbf4" d="M6 19c0-7 6-12 12-12 5 0 9 3 9 7 0 2-2 3-4 3h-9c0 4 4 6 8 6 2 0 4-.5 5-1-2 3-6 5-10 5-6 0-11-4-11-8z"/>'),
  pdfapp: svg('<rect x="2" y="2" width="28" height="28" rx="3" fill="#d62b20"/><text x="16" y="21" font-size="10" font-family="Segoe UI, Arial" font-weight="700" fill="#fff" text-anchor="middle">PDF</text>'),
  ppt: svg('<rect x="2" y="2" width="28" height="28" rx="3" fill="#c43e1c"/><path stroke="#fff" stroke-width="2.6" fill="none" d="M11 24V8h6a4.5 4.5 0 0 1 0 9h-6"/>'),
  lock: svg('<rect x="7" y="14" width="18" height="14" rx="1.5" fill="currentColor"/><path stroke="currentColor" stroke-width="2.4" fill="none" d="M11 14v-4a5 5 0 0 1 10 0v4"/>'),
  signout: svg('<path stroke="currentColor" stroke-width="2" fill="none" d="M18 5H6v22h12M13 16h15m-5-5 5 5-5 5"/>'),
  sleep: svg('<path fill="none" stroke="currentColor" stroke-width="2" d="M24 21A11 11 0 0 1 12 6a11 11 0 1 0 12 15z"/>'),
  restart: svg('<path stroke="currentColor" stroke-width="2.2" fill="none" d="M25 16a9 9 0 1 1-2.7-6.4M24 4v6h-6"/>'),
  access: svg('<circle cx="16" cy="16" r="12" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="16" cy="10" r="2" fill="currentColor"/><path stroke="currentColor" stroke-width="2" d="M9 13h14M16 13v6l-3 6m3-6 3 6"/>'),
  calendar: svg('<rect x="4" y="6" width="24" height="22" fill="none" stroke="currentColor" stroke-width="2"/><path stroke="currentColor" stroke-width="2" d="M4 12h24M10 3v6m12-6v6"/>'),
  rdp: svg('<rect x="3" y="4" width="26" height="18" rx="1" fill="#1f6fb2"/><rect x="5" y="6" width="22" height="14" fill="#4fb0f5"/><path fill="#6b6b6b" d="M12 22h8v3h4v2H8v-2h4z"/><path fill="#fff" d="M9 13h9v-3l5 4-5 4v-3H9z"/>'),
  servermgr: svg('<rect x="4" y="3" width="17" height="26" rx="1" fill="#5b6773"/><rect x="6" y="6" width="13" height="3" fill="#8696a5"/><rect x="6" y="11" width="13" height="3" fill="#8696a5"/><circle cx="17" cy="24" r="1.5" fill="#7cff7c"/><circle cx="24" cy="22" r="7" fill="#0078d7"/><path stroke="#fff" stroke-width="2" d="M24 18v8M20 22h8"/>'),
  aduc: svg('<rect x="3" y="5" width="20" height="23" rx="1" fill="#f3d27a" stroke="#b8902e"/><path stroke="#b8902e" d="M7 5v23"/><circle cx="22" cy="14" r="4" fill="#2b88d8"/><path fill="#2b88d8" d="M15 27c0-5 3-8 7-8s7 3 7 8z"/><circle cx="15" cy="15" r="3" fill="#43a047"/><path fill="#43a047" d="M10 26c0-4 2-6 5-6s5 2 5 6z"/>'),
  dhcp: svg('<rect x="3" y="6" width="26" height="20" rx="2" fill="#3a6ea5"/><text x="16" y="20" font-size="8" font-family="Segoe UI, Arial" font-weight="700" fill="#fff" text-anchor="middle">DHCP</text>'),
  dns: svg('<rect x="3" y="6" width="26" height="20" rx="2" fill="#6a4ca5"/><text x="16" y="20" font-size="9" font-family="Segoe UI, Arial" font-weight="700" fill="#fff" text-anchor="middle">DNS</text>'),
  gpo: svg('<rect x="4" y="4" width="24" height="24" rx="2" fill="#fff" stroke="#7a7a7a"/><path fill="#2b88d8" d="M8 9h16v3H8z"/><path stroke="#7a7a7a" stroke-width="1.4" d="M8 16h16M8 20h12M8 24h9"/><circle cx="24" cy="23" r="5" fill="#43a047"/>'),
  minimize: svg('<path stroke="currentColor" d="M0 5.5h10"/>', '0 0 10 10'),
  maximize: svg('<rect x=".5" y=".5" width="9" height="9" fill="none" stroke="currentColor"/>', '0 0 10 10'),
  restore: svg('<path fill="none" stroke="currentColor" d="M2.5 2.5V.5h7v7h-2M.5 2.5h7v7h-7z"/>', '0 0 10 10'),
  close: svg('<path stroke="currentColor" d="m.5.5 9 9m0-9-9 9"/>', '0 0 10 10'),
  sortArrow: svg('<path fill="currentColor" d="M2 3h6L5 7z"/>', '0 0 10 10'),
  chevron: svg('<path stroke="currentColor" fill="none" d="m3 2 3 3-3 3"/>', '0 0 10 10'),
  chevronDown: svg('<path stroke="currentColor" fill="none" d="m2 3.5 3 3 3-3"/>', '0 0 10 10'),
};

export type IconName = keyof typeof ICONS;

/** Icône SVG (taille en px). */
export function ico(name: string, size = 16, cls = ''): string {
  const s = ICONS[name] ?? ICONS.ffile;
  return `<span class="ico${cls ? ' ' + cls : ''}" style="width:${size}px;height:${size}px">${s}</span>`;
}

/** Icône d'un fichier selon son extension. */
export function fileIcon(name: string, isDir: boolean): string {
  if (isDir) return 'folder';
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? '';
  return ({ txt: 'ftxt', log: 'ftxt', ini: 'ftxt', csv: 'fxlsx', xlsx: 'fxlsx', xls: 'fxlsx', docx: 'fdocx', doc: 'fdocx', pptx: 'fpptx', pdf: 'fpdf' } as Record<string, string>)[ext] ?? 'ffile';
}
