/*
  KEEMZ AUDIO LAB — public site configuration
  ===========================================
  Everything visitors can see is edited here. Nothing secret belongs in this
  file: payment keys, download object keys and API keys live in Vercel
  environment variables only.

  Leave a value empty and the related UI is hidden (never a dead link).
  This file is loaded before assets/app.js and is safe to edit by hand.
*/
window.KAL_CONFIG = {
  // --- Identity -----------------------------------------------------------
  siteName: "Keemz Audio Lab",
  tagline: "Sound, engineered.",
  location: "Cairo / Global",

  // Shown in the hero panel. Set to "" to hide the availability pill.
  availability: "Taking briefs",
  // Shown above the inquiry form. Set to "" to hide it.
  responseTime: "Reply within 1–2 business days",

  // Public inbox and WhatsApp number (international format, digits only).
  // These are only rendered when they look valid. Use your real details.
  contactEmail: "hello@keemzaudiolab.com",
  whatsapp: "",

  // --- Channels -----------------------------------------------------------
  socials: {
    instagram: "https://www.instagram.com/keemzv",
    soundcloud: "https://soundcloud.com/keemz_music",
    spotify: "",
    youtube: ""
  },

  // One real URL per provider; each becomes a live player when set.
  // SoundCloud releases are rendered through the dedicated Listening Room deck below.
  featured: {
    soundcloud: "",
    spotify: "",
    youtube: ""
  },

  // --- Official KEEMZ SoundCloud Catalog (verified from soundcloud.com/keemz_music) ---
  soundcloudProfile: {
    artist: "KEEMZ",
    handle: "keemz_music",
    bio: "Ghost In The Machine.",
    profileUrl: "https://soundcloud.com/keemz_music",
    avatarUrl: "https://i1.sndcdn.com/avatars-rcGQcfEOBh3tN5JQ-JNhWPw-t500x500.jpg",
    followersCount: 315,
    trackCount: 6,
    tracks: [
      {
        id: "sc-2022500785",
        soundcloudTrackId: "2022500785",
        title: "FEEL",
        artist: "KEEMZ",
        category: "Originals",
        typeLabel: "Original Release",
        genre: "Electronic",
        releaseDate: "31 Jan 2025",
        year: "2025",
        plays: "749",
        spotlight: true,
        url: "https://soundcloud.com/keemz_music/feel_masteredv2",
        apiUrl: "https://api.soundcloud.com/tracks/2022500785",
        artwork: "https://i1.sndcdn.com/artworks-NrcXmJE3RTmGs0Ma-VVvSow-t500x500.jpg"
      },
      {
        id: "sc-1794398791",
        soundcloudTrackId: "1794398791",
        title: "Hooked Ft. (Leo Wood)",
        artist: "KEEMZ",
        category: "Originals",
        typeLabel: "Original · Vocal",
        genre: "Electronic",
        releaseDate: "2024",
        year: "2024",
        plays: "1,860",
        spotlight: false,
        url: "https://soundcloud.com/keemz_music/hooked",
        apiUrl: "https://api.soundcloud.com/tracks/1794398791",
        artwork: "https://i1.sndcdn.com/artworks-pbWqbbpSZLvjYfZM-7Y6kKA-t500x500.jpg"
      },
      {
        id: "sc-1947128043",
        soundcloudTrackId: "1947128043",
        title: "Panama & Tinlicker - Fade into Black (KEEMZ REMIX)",
        artist: "KEEMZ",
        category: "Remixes",
        typeLabel: "Remix",
        genre: "Electronic",
        releaseDate: "2 Nov 2024",
        year: "2024",
        plays: "552",
        spotlight: false,
        url: "https://soundcloud.com/keemz_music/fade-into-black-remix-mastered",
        apiUrl: "https://api.soundcloud.com/tracks/1947128043",
        artwork: "https://i1.sndcdn.com/artworks-I1837q8CcxHYVWrd-8wXRQg-t500x500.jpg"
      },
      {
        id: "sc-1709852280",
        soundcloudTrackId: "1709852280",
        title: "Naomi Sharon - Another Life (KEEMZ Remix)",
        artist: "KEEMZ",
        category: "Remixes",
        typeLabel: "Remix",
        genre: "Deep / Progressive House",
        releaseDate: "5 Jan 2024",
        year: "2024",
        plays: "494",
        spotlight: false,
        url: "https://soundcloud.com/keemz_music/anotherlife",
        apiUrl: "https://api.soundcloud.com/tracks/1709852280",
        artwork: "https://i1.sndcdn.com/artworks-CFGhNy4hSrVyrSED-UehNOg-t500x500.jpg"
      },
      {
        id: "sc-1543343212",
        soundcloudTrackId: "1543343212",
        title: "The Circus",
        artist: "KEEMZ",
        category: "Sets",
        typeLabel: "Storyteller Set",
        genre: "Deep / Organic House",
        releaseDate: "17 Jun 2023",
        year: "2023",
        plays: "1,262",
        spotlight: false,
        url: "https://soundcloud.com/keemz_music/keee-232023-06-17-23h15m30",
        apiUrl: "https://api.soundcloud.com/tracks/1543343212",
        artwork: "https://i1.sndcdn.com/artworks-NGkgp2Fa9JFWSMLH-uDy7cA-t500x500.jpg"
      },
      {
        id: "sc-1003710415",
        soundcloudTrackId: "1003710415",
        title: "The After Hours",
        artist: "KEEMZ",
        category: "Sets",
        typeLabel: "Spotlight Set",
        genre: "Storytelling",
        releaseDate: "2021",
        year: "2021",
        plays: "3,745",
        spotlight: true,
        url: "https://soundcloud.com/keemz_music/after-hour",
        apiUrl: "https://api.soundcloud.com/tracks/1003710415",
        artwork: "https://i1.sndcdn.com/artworks-n86zqJrDwPCFzePs-Ep81aw-t500x500.jpg"
      }
    ]
  },

  // Optional same-site master/loop audio path for the ambient background player
  // (e.g. "/audio/keemz-loop.mp3"). Leave empty to run the live Web Audio engine.
  backgroundAudio: "",

  // --- Portfolio (Selected Work — official SoundCloud releases) -----------
  tracks: [
    {
      title: "FEEL",
      category: "Originals",
      type: "soundcloud",
      src: "https://soundcloud.com/keemz_music/feel_masteredv2",
      note: "KEEMZ · Released 31 Jan 2025 · Official SoundCloud Spotlight",
      genre: "Electronic",
      artwork: "https://i1.sndcdn.com/artworks-NrcXmJE3RTmGs0Ma-VVvSow-t500x500.jpg",
      featured: true,
      description: "Official KEEMZ release streamed directly through SoundCloud's embedded player."
    },
    {
      title: "Hooked Ft. (Leo Wood)",
      category: "Originals",
      type: "soundcloud",
      src: "https://soundcloud.com/keemz_music/hooked",
      note: "KEEMZ · Featured vocal release · Official SoundCloud",
      genre: "Electronic",
      artwork: "https://i1.sndcdn.com/artworks-pbWqbbpSZLvjYfZM-7Y6kKA-t500x500.jpg",
      featured: true,
      description: "Vocal electronic production featuring Leo Wood, included in KEEMZ's Releases playlist."
    },
    {
      title: "Panama & Tinlicker - Fade into Black (KEEMZ REMIX)",
      category: "Remixes",
      type: "soundcloud",
      src: "https://soundcloud.com/keemz_music/fade-into-black-remix-mastered",
      note: "KEEMZ Remix · Released 2 Nov 2024 · Official SoundCloud",
      genre: "Electronic",
      artwork: "https://i1.sndcdn.com/artworks-I1837q8CcxHYVWrd-8wXRQg-t500x500.jpg",
      featured: false,
      description: "KEEMZ progressive electronic rework of Panama & Tinlicker's Fade into Black."
    },
    {
      title: "Naomi Sharon - Another Life (KEEMZ Remix)",
      category: "Remixes",
      type: "soundcloud",
      src: "https://soundcloud.com/keemz_music/anotherlife",
      note: "KEEMZ Remix · Released 5 Jan 2024 · Deep / Progressive House",
      genre: "Progressive House",
      artwork: "https://i1.sndcdn.com/artworks-CFGhNy4hSrVyrSED-UehNOg-t500x500.jpg",
      featured: false,
      description: "Deep progressive house remix of Naomi Sharon's Another Life."
    },
    {
      title: "The Circus",
      category: "Sets",
      type: "soundcloud",
      src: "https://soundcloud.com/keemz_music/keee-232023-06-17-23h15m30",
      note: "KEEMZ · Storyteller Session · Deep / Organic House",
      genre: "Deep / Organic House",
      artwork: "https://i1.sndcdn.com/artworks-NGkgp2Fa9JFWSMLH-uDy7cA-t500x500.jpg",
      featured: false,
      description: "Long-form deep and organic house storytelling session by KEEMZ."
    },
    {
      title: "The After Hours",
      category: "Sets",
      type: "soundcloud",
      src: "https://soundcloud.com/keemz_music/after-hour",
      note: "KEEMZ · Spotlight Storytelling Set · Official SoundCloud",
      genre: "Storytelling",
      artwork: "https://i1.sndcdn.com/artworks-n86zqJrDwPCFzePs-Ep81aw-t500x500.jpg",
      featured: true,
      description: "Nocturnal KEEMZ storytelling mix featured in the official SoundCloud spotlight."
    }
  ],

  // --- Services -----------------------------------------------------------
  // `inquiry` must match an option in the contact form (or a value listed in
  // the CONTACT_SERVICES environment variable).
  services: [
    {
      number: "01",
      glyph: "◈",
      name: "Beat Production",
      inquiry: "Beat production",
      description:
        "Rhythmic architecture from the ground up — drums, bass, melody and arrangement built around the artist and the record."
    },
    {
      number: "02",
      glyph: "◉",
      name: "Sound Design",
      inquiry: "Sound design",
      description:
        "Synthesis, sampling and sonic sculpting. Custom textures and atmospheres designed around your creative direction."
    },
    {
      number: "03",
      glyph: "⊕",
      name: "Mixing & Mastering",
      inquiry: "Mixing & mastering",
      description:
        "A focused mix and master with clarity, depth, translation and delivery specs considered from the start."
    },
    {
      number: "04",
      glyph: "◎",
      name: "Stem Separation",
      inquiry: "Stem separation",
      description:
        "Vocal, drum, bass and instrumental isolation with careful cleanup and organized WAV delivery."
    }
  ],

  // Options in the contact form. Keep them in sync with CONTACT_SERVICES if
  // you set that environment variable.
  inquiryOptions: [
    "Beat production",
    "Sound design",
    "Mixing & mastering",
    "Stem separation",
    "Custom sample pack",
    "Other / collaboration"
  ],

  // --- Studio strip -------------------------------------------------------
  // Short, factual studio facts. Edit to match how you actually work.
  signals: [
    { value: "48", unit: "kHz", label: "Session sample rate" },
    { value: "32", unit: "bit", label: "Float headroom" },
    { value: "WAV", unit: "", label: "Masters & stems" },
    { value: "∞", unit: "", label: "Frequencies explored" }
  ],

  // --- Store --------------------------------------------------------------
  // Products are NOT defined here. They come from the server (PRODUCTS_JSON
  // in Vercel) so prices cannot be tampered with in the browser.
  storeNote:
    "Instant digital delivery. Each pack is delivered as a private, expiring download after Paymob confirms the payment.",
  licensingUrl: "/licensing",

  // Optional Cloudflare Turnstile site key for the inquiry form. The matching
  // secret is TURNSTILE_SECRET_KEY in Vercel. Leave empty to disable.
  turnstileSiteKey: ""
};
