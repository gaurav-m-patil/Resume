import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_PATH = path.join(ROOT_DIR, 'resume-data.json');
const INDEX_PATH = path.join(ROOT_DIR, 'index.html');
const RESUME_HTML_PATH = path.join(ROOT_DIR, 'resume.html');
const RESUME_PDF_PATH = path.join(ROOT_DIR, 'resume.pdf');

const CHROME_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
];

/**
 * Escapes HTML special characters to prevent XSS in generated markup.
 * @param {unknown} value
 * @returns {string}
 */
function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/**
 * Highlights award names cleanly in experience bullets.
 * @param {string} text
 * @returns {string}
 */
function formatBulletWithAwards(text) {
  const escaped = escapeHtml(text);
  return escaped.replace(
    /(Star of the (?:Quarter|Month) \(\d{4}\))/g,
    '<strong>$1</strong>'
  );
}

/**
 * Validates required structure of resume-data.json.
 * @param {Record<string, any>} data
 */
function validateData(data) {
  const requiredSections = ['profile', 'summary', 'highlights', 'experience', 'projects', 'skills', 'education', 'languages'];
  for (const key of requiredSections) {
    if (!data[key]) {
      throw new Error(`Missing required section "${key}" in resume-data.json`);
    }
  }
  if (!data.profile.name || !data.profile.email) {
    throw new Error('Profile must include name and email');
  }
  if (!Array.isArray(data.experience) || data.experience.length === 0) {
    throw new Error('Experience must be a non-empty array');
  }
  if (!Array.isArray(data.skills) || data.skills.length === 0) {
    throw new Error('Skills must be a non-empty array');
  }
}

/** Inline crisp SVG icons (eliminates external FontAwesome CDN dependency & SRI risk) */
const ICONS = {
  db: '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/><path d="M3 12c0 1.66 4 3 9 3s9-1.34 9-3"/></svg>',
  phone: '<svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>',
  mail: '<svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/></svg>',
  linkedin: '<svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-2-2 2 2 0 0 0-2 2v7h-4v-7a6 6 0 0 1 6-6z"/><rect width="4" height="12" x="2" y="9"/><circle cx="4" cy="4" r="2"/></svg>',
  pin: '<svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>',
  send: '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/></svg>',
  download: '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/></svg>',
  eye: '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>',
  copy: '<svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>',
  terminal: '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 17 10 11 4 5"/><line x1="12" x2="20" y1="19" y2="19"/></svg>',
  briefcase: '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="20" height="14" x="2" y="7" rx="2" ry="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/></svg>',
  code: '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>',
  rocket: '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z"/><path d="m12 15-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z"/><path d="M9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0"/><path d="M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5"/></svg>',
  cap: '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/></svg>',
  search: '<svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>',
  close: '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>'
};

/**
 * Generates the interactive web portfolio (index.html) from resume-data.json.
 * @param {Record<string, any>} data
 * @returns {string}
 */
function generateIndexHtml(data) {
  const { profile, summary, highlights, experience, projects, skills, education } = data;
  const pageTitle = `${profile.name} | ${profile.title}`;
  const metaDesc = `${profile.name} — ${profile.title}. Over 5 years of enterprise Oracle PL/SQL, SQL, Oracle EBS R12, query optimization (AWR, ADDM, TKPROF, EXPLAIN PLAN), and Control-M automation experience.`;

  const jsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'Person',
    name: profile.name,
    jobTitle: profile.title,
    email: `mailto:${profile.email}`,
    url: profile.siteUrl,
    sameAs: [profile.linkedin],
    address: {
      '@type': 'PostalAddress',
      addressLocality: 'Mumbai',
      addressRegion: 'Maharashtra',
      addressCountry: 'IN'
    },
    knowsAbout: skills.flatMap((s) => s.tags)
  });

  const highlightsHtml = highlights.map((h) => `
                <div class="metric-card">
                    <div class="metric-value">${escapeHtml(h.value)}</div>
                    <div class="metric-label">${escapeHtml(h.label)}</div>
                    <div class="metric-detail">${escapeHtml(h.detail)}</div>
                </div>`).join('');

  const experienceHtml = experience.map((job) => `
                <article class="timeline-item">
                    <div class="job-header">
                        <div>
                            <h3 class="job-title">${escapeHtml(job.role)}</h3>
                            <div class="job-company">${escapeHtml(job.company)}</div>
                        </div>
                        <div class="job-date">${escapeHtml(job.period)}</div>
                    </div>
                    <ul class="job-details">
                        ${job.bullets.map((b) => `<li>${formatBulletWithAwards(b)}</li>`).join('\n                        ')}
                    </ul>
                </article>`).join('\n');

  const filterButtonsHtml = [
    `<button type="button" class="filter-btn active" data-filter="all" aria-pressed="true">All (${skills.length})</button>`,
    ...skills.map((s) => `<button type="button" class="filter-btn" data-filter="${escapeHtml(s.id)}" aria-pressed="false">${escapeHtml(s.category.split('&')[0].trim())}</button>`)
  ].join('\n                ');

  const skillsHtml = skills.map((s) => `
                <div class="skill-category" data-category="${escapeHtml(s.id)}">
                    <h3>${escapeHtml(s.category)}</h3>
                    <div class="skill-tags">
                        ${s.tags.map((t) => `<span class="tag" data-skill="${escapeHtml(t.toLowerCase())}">${escapeHtml(t)}</span>`).join('\n                        ')}
                    </div>
                </div>`).join('\n');

  const projectsHtml = projects.map((p) => `
                    <div class="card-item">
                        <div>
                            <h3>${escapeHtml(p.title)}</h3>
                            <div class="card-subtitle">${escapeHtml(p.subtitle)}</div>
                            <ul>
                                ${p.bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join('\n                                ')}
                            </ul>
                        </div>
                        <span class="meta-tag">Tech: ${escapeHtml(p.tech)}</span>
                    </div>`).join('\n');

  const educationHtml = education
    .filter((e) => !e.pdfOnly)
    .map((e) => `
                    <div class="card-item">
                        <h3>${escapeHtml(e.degree)}</h3>
                        <div class="card-subtitle">${escapeHtml(e.shortInstitution || e.institution)}</div>
                        <p class="edu-meta">${escapeHtml(e.shortPeriod || e.period)} | ${escapeHtml(e.score)}${escapeHtml(e.webScoreNote || '')}</p>
                    </div>`).join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${escapeHtml(pageTitle)}</title>
    <meta name="description" content="${escapeHtml(metaDesc)}">
    <meta name="referrer" content="strict-origin-when-cross-origin">
    <meta http-equiv="Content-Security-Policy" content="default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; script-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-src 'self'; object-src 'self'; base-uri 'self'; form-action 'self';">
    <meta property="og:type" content="website">
    <meta property="og:title" content="${escapeHtml(pageTitle)}">
    <meta property="og:description" content="${escapeHtml(metaDesc)}">
    <meta property="og:url" content="${escapeHtml(profile.siteUrl)}">
    <meta name="twitter:card" content="summary">
    <meta name="twitter:title" content="${escapeHtml(pageTitle)}">
    <meta name="twitter:description" content="${escapeHtml(metaDesc)}">
    <link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='14' fill='%230b0f19'/%3E%3Ctext x='50%25' y='54%25' dominant-baseline='middle' text-anchor='middle' font-family='monospace' font-weight='700' font-size='28' fill='%2338bdf8'%3EGP%3C/text%3E%3C/svg%3E">
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;600;700&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
    <script>document.documentElement.classList.add('js-enabled');</script>
    <script type="application/ld+json">${jsonLd}</script>
    <style>
        :root {
            --bg-color: #0b0f19;
            --card-bg: #131c2e;
            --card-border: #1e293b;
            --accent: #38bdf8;
            --accent-strong: #0ea5e9;
            --accent-glow: rgba(56, 189, 248, 0.15);
            --text-main: #f8fafc;
            --text-muted: #94a3b8;
            --code-bg: #090d16;
            --success: #34d399;
            --transition: all 0.5s cubic-bezier(0.16, 1, 0.3, 1);
        }

        * { box-sizing: border-box; margin: 0; padding: 0; }
        html { scroll-behavior: smooth; }

        body {
            font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif;
            background-color: var(--bg-color);
            color: var(--text-main);
            line-height: 1.6;
            overflow-x: hidden;
            font-size: clamp(0.95rem, 1.15vw, 1.03rem);
        }

        body::before {
            content: "";
            position: fixed;
            inset: 0;
            background-image: linear-gradient(to right, rgba(30, 41, 59, 0.2) 1px, transparent 1px),
                              linear-gradient(to bottom, rgba(30, 41, 59, 0.2) 1px, transparent 1px);
            background-size: 32px 32px;
            z-index: -1;
            pointer-events: none;
        }

        .skip-link {
            position: absolute;
            left: -9999px;
            top: 0;
            background: var(--accent);
            color: var(--bg-color);
            padding: 0.65rem 1rem;
            font-weight: 700;
            z-index: 1000;
            border-radius: 0 0 8px 0;
            text-decoration: none;
        }
        .skip-link:focus { left: 0; }

        :focus-visible {
            outline: 2px solid var(--accent);
            outline-offset: 3px;
        }

        /* Sticky Top Navigation */
        .top-nav {
            position: sticky;
            top: 0;
            z-index: 50;
            background: rgba(11, 15, 25, 0.85);
            backdrop-filter: blur(12px);
            border-bottom: 1px solid var(--card-border);
        }

        .nav-inner {
            max-width: 1100px;
            margin: 0 auto;
            padding: 0.75rem 1.5rem;
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 1rem;
        }

        .nav-brand {
            font-family: 'JetBrains Mono', monospace;
            font-weight: 700;
            font-size: 0.95rem;
            color: var(--text-main);
            text-decoration: none;
            display: inline-flex;
            align-items: center;
            gap: 0.5rem;
        }
        .nav-brand span { color: var(--accent); }

        .nav-links {
            display: flex;
            align-items: center;
            gap: 1.25rem;
            flex-wrap: wrap;
        }

        .nav-links a {
            color: var(--text-muted);
            text-decoration: none;
            font-size: 0.875rem;
            font-weight: 500;
            transition: color 0.2s ease;
        }
        .nav-links a:hover { color: var(--accent); }

        @media (max-width: 720px) {
            .nav-links { display: none; }
        }

        .container {
            max-width: 1100px;
            margin: 0 auto;
            padding: 1.75rem 1.5rem 2.5rem;
        }

        /* Progressive reveal: visible by default when JS is absent or reduced-motion is on */
        @media (prefers-reduced-motion: no-preference) {
            html.js-enabled .reveal {
                opacity: 0;
                transform: translateY(28px);
                transition: var(--transition);
            }
            html.js-enabled .reveal.active {
                opacity: 1;
                transform: translateY(0);
            }
        }

        header.hero-card {
            background: linear-gradient(135deg, rgba(19, 28, 46, 0.92), rgba(11, 15, 25, 0.96));
            border: 1px solid var(--card-border);
            border-radius: 16px;
            padding: clamp(1.75rem, 4.5vw, 3.25rem) clamp(1.5rem, 4vw, 3rem);
            margin-bottom: 1.75rem;
            box-shadow: 0 10px 30px rgba(0, 0, 0, 0.45);
        }

        .badge-title {
            display: inline-flex;
            align-items: center;
            gap: 0.5rem;
            background: var(--accent-glow);
            border: 1px solid rgba(56, 189, 248, 0.3);
            color: var(--accent);
            padding: 0.35rem 0.85rem;
            border-radius: 9999px;
            font-size: 0.85rem;
            font-weight: 600;
            font-family: 'JetBrains Mono', monospace;
            margin-bottom: 1rem;
        }

        h1 {
            font-size: clamp(1.85rem, 4.6vw, 3.5rem);
            font-weight: 700;
            letter-spacing: -0.025em;
            margin-bottom: 0.5rem;
            line-height: 1.15;
            white-space: normal;
        }

        @media (min-width: 640px) {
            h1 { white-space: nowrap; }
        }

        .accent-text { color: var(--accent); }

        .terminal-cursor {
            color: var(--accent);
            font-weight: 400;
            animation: blink 1s step-end infinite;
            margin-left: 2px;
        }

        @keyframes blink {
            0%, 100% { opacity: 1; }
            50% { opacity: 0; }
        }

        @media (prefers-reduced-motion: reduce) {
            .terminal-cursor { animation: none; }
            * { scroll-behavior: auto !important; }
        }

        .hero-tagline {
            color: var(--text-muted);
            margin-bottom: 0.5rem;
            font-size: 1.02rem;
        }

        .contact-grid {
            display: flex;
            flex-wrap: wrap;
            gap: 0.85rem 1.35rem;
            font-size: 0.9rem;
            color: var(--text-muted);
            margin-top: 1.1rem;
        }

        .contact-item {
            display: inline-flex;
            align-items: center;
            gap: 0.45rem;
        }

        .contact-grid a {
            color: var(--text-muted);
            text-decoration: none;
            transition: color 0.2s ease;
            display: inline-flex;
            align-items: center;
            gap: 0.45rem;
        }

        .contact-grid a:hover { color: var(--accent); }

        .copy-chip {
            background: transparent;
            border: 1px solid var(--card-border);
            color: var(--text-muted);
            border-radius: 6px;
            padding: 0.2rem 0.45rem;
            cursor: pointer;
            display: inline-flex;
            align-items: center;
            font-size: 0.75rem;
            transition: all 0.2s ease;
        }
        .copy-chip:hover {
            border-color: var(--accent);
            color: var(--accent);
            background: var(--accent-glow);
        }

        .hero-actions {
            display: flex;
            gap: 0.85rem;
            margin-top: 1.75rem;
            flex-wrap: wrap;
        }

        .btn {
            background: var(--card-bg);
            border: 1px solid var(--card-border);
            color: var(--text-main);
            padding: 0.7rem 1.35rem;
            border-radius: 8px;
            font-weight: 500;
            text-decoration: none;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 0.5rem;
            transition: all 0.25s ease;
            font-size: 0.92rem;
            cursor: pointer;
            font-family: inherit;
        }

        .btn:hover {
            border-color: var(--accent);
            background: var(--accent-glow);
            color: var(--accent);
            transform: translateY(-2px);
        }

        .btn-primary {
            background: var(--accent);
            color: var(--bg-color);
            font-weight: 600;
            border-color: var(--accent);
        }
        .btn-primary:hover {
            background: var(--accent-strong);
            color: var(--bg-color);
            border-color: var(--accent-strong);
        }

        .btn-resume {
            background: rgba(56, 189, 248, 0.08);
            border-color: rgba(56, 189, 248, 0.35);
            color: var(--accent);
            font-weight: 600;
        }
        .btn-resume:hover {
            background: var(--accent);
            color: var(--bg-color);
            border-color: var(--accent);
        }

        @media (max-width: 640px) {
            .hero-actions .btn { flex: 1 1 100%; }
        }

        /* Impact Metrics Strip */
        .metrics-strip {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
            gap: 1rem;
            margin-bottom: 1.75rem;
        }

        .metric-card {
            background: var(--card-bg);
            border: 1px solid var(--card-border);
            border-radius: 12px;
            padding: 1.1rem 1.2rem;
            transition: border-color 0.25s ease, transform 0.25s ease;
        }
        .metric-card:hover {
            border-color: rgba(56, 189, 248, 0.4);
            transform: translateY(-2px);
        }
        .metric-value {
            font-family: 'JetBrains Mono', monospace;
            font-size: 1.55rem;
            font-weight: 700;
            color: var(--accent);
            line-height: 1.2;
        }
        .metric-label {
            font-weight: 600;
            font-size: 0.9rem;
            margin-top: 0.2rem;
        }
        .metric-detail {
            font-size: 0.8rem;
            color: var(--text-muted);
            margin-top: 0.15rem;
        }

        /* Sections */
        section.card-section {
            background: var(--card-bg);
            border: 1px solid var(--card-border);
            border-radius: 16px;
            padding: clamp(1.5rem, 4vw, 2.25rem);
            margin-bottom: 1.75rem;
            box-shadow: 0 4px 20px rgba(0, 0, 0, 0.2);
            transition: border-color 0.3s ease, box-shadow 0.3s ease;
        }
        section.card-section:hover {
            border-color: rgba(56, 189, 248, 0.28);
            box-shadow: 0 10px 30px rgba(56, 189, 248, 0.05);
        }

        .section-title {
            display: flex;
            align-items: center;
            gap: 0.75rem;
            font-size: clamp(1.2rem, 2.8vw, 1.45rem);
            font-weight: 700;
            margin-bottom: 1.35rem;
            padding-bottom: 0.75rem;
            border-bottom: 1px solid var(--card-border);
        }
        .section-title svg { color: var(--accent); flex-shrink: 0; }
        .section-title h2 { font-size: inherit; font-weight: inherit; }

        /* IDE Summary Box */
        .summary-box {
            background: var(--code-bg);
            border: 1px solid var(--card-border);
            border-radius: 8px;
            font-family: 'JetBrains Mono', monospace;
            font-size: 0.875rem;
            color: var(--text-muted);
            line-height: 1.7;
            overflow: hidden;
            box-shadow: inset 0 2px 10px rgba(0, 0, 0, 0.5);
        }
        .mac-header {
            background: #1e293b;
            padding: 0.6rem 1rem;
            display: flex;
            align-items: center;
            border-bottom: 1px solid var(--card-border);
        }
        .mac-dots { display: flex; gap: 6px; }
        .mac-dots span { width: 11px; height: 11px; border-radius: 50%; }
        .mac-dots span:nth-child(1) { background: #ff5f56; }
        .mac-dots span:nth-child(2) { background: #ffbd2e; }
        .mac-dots span:nth-child(3) { background: #27c93f; }
        .mac-title {
            flex-grow: 1;
            text-align: center;
            font-size: 0.82rem;
            color: var(--text-muted);
            margin-left: -36px;
        }
        .code-content { padding: 1.35rem; overflow-x: auto; }
        .sql-keyword { color: #f472b6; }
        .sql-string { color: #34d399; }
        .sql-var { color: var(--accent); }

        /* Timeline */
        .timeline {
            position: relative;
            padding-left: 2rem;
            display: flex;
            flex-direction: column;
            gap: 2.25rem;
        }
        .timeline::before {
            content: "";
            position: absolute;
            left: 5px;
            top: 0;
            width: 2px;
            height: 100%;
            background: var(--card-border);
        }
        .timeline-progress {
            position: absolute;
            left: 5px;
            top: 0;
            width: 2px;
            height: 0%;
            background: var(--accent);
            box-shadow: 0 0 10px var(--accent);
            z-index: 1;
        }
        .timeline-item { position: relative; transition: transform 0.25s ease; }
        .timeline-item:hover { transform: translateX(4px); }
        .timeline-item::before {
            content: "";
            position: absolute;
            left: -2.35rem;
            top: 0.35rem;
            width: 14px;
            height: 14px;
            border-radius: 50%;
            background: var(--bg-color);
            border: 2px solid var(--card-border);
            transition: all 0.35s ease;
            z-index: 2;
        }
        .timeline-item.active-dot::before {
            border-color: var(--accent);
            background: var(--accent);
            box-shadow: 0 0 15px var(--accent);
        }

        .job-header {
            display: flex;
            flex-direction: column;
            justify-content: space-between;
            align-items: flex-start;
            gap: 0.4rem;
            margin-bottom: 0.5rem;
        }
        @media (min-width: 640px) {
            .job-header { flex-direction: row; align-items: center; }
        }
        .job-title { font-size: 1.12rem; font-weight: 600; }
        .job-company { color: var(--accent); font-weight: 500; font-size: 0.94rem; }
        .job-date {
            font-family: 'JetBrains Mono', monospace;
            font-size: 0.8rem;
            background: var(--code-bg);
            padding: 0.25rem 0.55rem;
            border-radius: 4px;
            border: 1px solid var(--card-border);
            color: var(--text-muted);
            white-space: nowrap;
        }

        .job-details {
            list-style: none;
            margin-top: 0.65rem;
            display: flex;
            flex-direction: column;
            gap: 0.5rem;
        }
        .job-details li {
            position: relative;
            padding-left: 1.2rem;
            color: var(--text-muted);
            font-size: 0.925rem;
        }
        .job-details li::before {
            content: "›";
            position: absolute;
            left: 0;
            color: var(--accent);
            font-weight: 700;
        }

        /* Skill Filter Controls */
        .skills-controls {
            display: flex;
            flex-wrap: wrap;
            gap: 0.75rem;
            align-items: center;
            justify-content: space-between;
            margin-bottom: 1.25rem;
        }
        .filter-pills {
            display: flex;
            flex-wrap: wrap;
            gap: 0.45rem;
        }
        .filter-btn {
            background: var(--code-bg);
            border: 1px solid var(--card-border);
            color: var(--text-muted);
            padding: 0.35rem 0.75rem;
            border-radius: 9999px;
            font-size: 0.8rem;
            font-family: 'JetBrains Mono', monospace;
            cursor: pointer;
            transition: all 0.2s ease;
        }
        .filter-btn:hover, .filter-btn.active {
            background: var(--accent-glow);
            border-color: var(--accent);
            color: var(--accent);
        }
        .skill-search-wrap {
            position: relative;
            min-width: 220px;
            flex: 0 1 260px;
        }
        .skill-search-wrap svg {
            position: absolute;
            left: 0.75rem;
            top: 50%;
            transform: translateY(-50%);
            color: var(--text-muted);
            pointer-events: none;
        }
        .skill-search {
            width: 100%;
            background: var(--code-bg);
            border: 1px solid var(--card-border);
            color: var(--text-main);
            padding: 0.45rem 0.75rem 0.45rem 2.2rem;
            border-radius: 8px;
            font-size: 0.85rem;
            font-family: inherit;
        }
        .skill-search:focus { border-color: var(--accent); outline: none; }

        .skills-grid {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
            gap: 1.15rem;
        }
        .skill-category {
            background: var(--code-bg);
            border: 1px solid var(--card-border);
            border-radius: 10px;
            padding: 1.15rem;
            transition: border-color 0.25s ease, transform 0.25s ease;
        }
        .skill-category:hover { border-color: var(--accent); transform: translateY(-3px); }
        .skill-category.is-hidden { display: none; }
        .skill-category h3 {
            font-size: 0.92rem;
            font-weight: 600;
            color: var(--accent);
            margin-bottom: 0.85rem;
            font-family: 'JetBrains Mono', monospace;
        }
        .skill-tags { display: flex; flex-wrap: wrap; gap: 0.45rem; }

        .tag {
            background: var(--card-bg);
            border: 1px solid var(--card-border);
            color: var(--text-main);
            padding: 0.28rem 0.6rem;
            border-radius: 6px;
            font-size: 0.8rem;
            font-family: 'JetBrains Mono', monospace;
            transition: background 0.2s, border-color 0.2s, color 0.2s;
        }
        .tag:hover, .tag.is-match {
            background: var(--accent-glow);
            border-color: var(--accent);
            color: var(--accent);
        }
        .tag.is-dimmed { opacity: 0.3; }

        .empty-skills-msg {
            display: none;
            text-align: center;
            color: var(--text-muted);
            padding: 1.5rem;
            font-size: 0.9rem;
        }
        .empty-skills-msg.visible { display: block; }

        /* Projects & Education Grid */
        .grid-2 {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
            gap: 1.25rem;
            margin-bottom: 1.75rem;
        }
        .grid-2 .card-section {
            margin-bottom: 0;
            display: flex;
            flex-direction: column;
        }
        .stack-cards {
            display: flex;
            flex-direction: column;
            gap: 1rem;
            flex: 1;
        }
        .card-item {
            background: var(--code-bg);
            border: 1px solid var(--card-border);
            border-radius: 10px;
            padding: 1.2rem;
            display: flex;
            flex-direction: column;
            justify-content: space-between;
            flex: 1;
            transition: border-color 0.25s ease, transform 0.25s ease;
        }
        .card-item:hover { border-color: var(--accent); transform: translateY(-3px); }
        .card-item h3 { font-size: 1.02rem; font-weight: 600; margin-bottom: 0.25rem; }
        .card-subtitle {
            color: var(--accent);
            font-size: 0.86rem;
            margin-bottom: 0.65rem;
            font-weight: 500;
        }
        .card-item p, .card-item ul { color: var(--text-muted); font-size: 0.9rem; }
        .edu-meta { font-size: 0.85rem; }
        .card-item ul {
            list-style: none;
            display: flex;
            flex-direction: column;
            gap: 0.35rem;
            margin-top: 0.45rem;
        }
        .card-item ul li::before {
            content: "•";
            color: var(--accent);
            margin-right: 0.5rem;
        }
        .meta-tag {
            font-family: 'JetBrains Mono', monospace;
            font-size: 0.76rem;
            color: var(--text-muted);
            margin-top: 1rem;
            display: block;
        }

        /* Footer */
        footer {
            text-align: center;
            padding: 1.75rem 0 1rem;
            color: var(--text-muted);
            font-size: 0.85rem;
            font-family: 'JetBrains Mono', monospace;
            border-top: 1px solid var(--card-border);
            margin-top: 1rem;
        }
        footer span { color: var(--accent); }

        /* Accessible Toast */
        .toast {
            position: fixed;
            bottom: 1.5rem;
            right: 1.5rem;
            background: var(--card-bg);
            border: 1px solid var(--accent);
            color: var(--text-main);
            padding: 0.65rem 1rem;
            border-radius: 8px;
            font-size: 0.875rem;
            box-shadow: 0 10px 25px rgba(0, 0, 0, 0.5);
            opacity: 0;
            transform: translateY(10px);
            pointer-events: none;
            transition: opacity 0.25s ease, transform 0.25s ease;
            z-index: 200;
        }
        .toast.visible { opacity: 1; transform: translateY(0); }

        /* Accessible PDF Preview Modal */
        dialog.pdf-modal {
            margin: auto;
            width: min(920px, 94vw);
            height: min(86vh, 860px);
            background: var(--card-bg);
            color: var(--text-main);
            border: 1px solid var(--card-border);
            border-radius: 14px;
            padding: 0;
            box-shadow: 0 25px 60px rgba(0, 0, 0, 0.75);
        }
        dialog.pdf-modal::backdrop {
            background: rgba(5, 8, 15, 0.78);
            backdrop-filter: blur(4px);
        }
        .modal-shell {
            display: flex;
            flex-direction: column;
            height: 100%;
        }
        .modal-header {
            display: flex;
            align-items: center;
            justify-content: space-between;
            padding: 0.85rem 1.2rem;
            border-bottom: 1px solid var(--card-border);
        }
        .modal-title {
            font-family: 'JetBrains Mono', monospace;
            font-size: 0.92rem;
            font-weight: 600;
        }
        .modal-actions { display: flex; align-items: center; gap: 0.65rem; }
        .modal-close {
            background: transparent;
            border: 1px solid var(--card-border);
            color: var(--text-muted);
            border-radius: 6px;
            padding: 0.35rem;
            cursor: pointer;
            display: inline-flex;
        }
        .modal-close:hover { border-color: var(--accent); color: var(--accent); }
        .modal-frame {
            flex: 1;
            width: 100%;
            border: 0;
            background: #1e293b;
        }

        @media (max-width: 768px) {
            .container { padding: 1rem; }
            header.hero-card { padding: 1.5rem; }
        }
    </style>
</head>
<body>
    <a href="#main-content" class="skip-link">Skip to main content</a>

    <nav class="top-nav" aria-label="Primary navigation">
        <div class="nav-inner">
            <a href="#top" class="nav-brand"><span>&gt;_</span> gaurav.patil</a>
            <div class="nav-links">
                <a href="#summary">Summary</a>
                <a href="#experience">Experience</a>
                <a href="#skills">Skills</a>
                <a href="#projects">Projects</a>
                <a href="#education">Education</a>
            </div>
            <button type="button" id="nav-preview-btn" class="btn btn-resume" style="padding: 0.42rem 0.9rem; font-size: 0.82rem;">
                ${ICONS.eye} Preview CV
            </button>
        </div>
    </nav>

    <main id="main-content" class="container">
        <header id="top" class="hero-card reveal">
            <div class="hero-content">
                <div class="badge-title">
                    ${ICONS.db} ${escapeHtml(profile.title.split('—')[0].trim())}
                </div>

                <h1><span id="typed-name"><span id="typed-first">${escapeHtml(profile.firstName)} </span><span id="typed-last" class="accent-text">${escapeHtml(profile.lastName)}</span></span><span class="terminal-cursor" aria-hidden="true">_</span></h1>

                <p class="hero-tagline">${escapeHtml(profile.tagline)}</p>

                <div class="contact-grid">
                    <span class="contact-item">
                        <a href="tel:${escapeHtml(profile.phone.replace(/\s+/g, ''))}">${ICONS.phone} ${escapeHtml(profile.phone)}</a>
                        <button type="button" class="copy-chip" data-copy="${escapeHtml(profile.phoneRaw)}" aria-label="Copy phone number">${ICONS.copy}</button>
                    </span>
                    <span class="contact-item">
                        <a href="mailto:${escapeHtml(profile.email)}">${ICONS.mail} ${escapeHtml(profile.email)}</a>
                        <button type="button" class="copy-chip" data-copy="${escapeHtml(profile.email)}" aria-label="Copy email address">${ICONS.copy}</button>
                    </span>
                    <a href="${escapeHtml(profile.linkedin)}" target="_blank" rel="noopener noreferrer">${ICONS.linkedin} ${escapeHtml(profile.linkedinDisplay)}</a>
                    <span class="contact-item">${ICONS.pin} ${escapeHtml(profile.shortLocation)}</span>
                </div>

                <div class="hero-actions">
                    <a href="mailto:${escapeHtml(profile.email)}" class="btn btn-primary">
                        ${ICONS.send} Get in Touch
                    </a>
                    <button type="button" id="hero-preview-btn" class="btn btn-resume">
                        ${ICONS.eye} Preview Resume
                    </button>
                    <a href="${escapeHtml(profile.resumeFile)}" download="${escapeHtml(profile.resumeDownloadName)}" class="btn">
                        ${ICONS.download} Download PDF
                    </a>
                </div>
            </div>
        </header>

        <section class="metrics-strip reveal" aria-label="Key Career Impact Metrics">
            ${highlightsHtml}
        </section>

        <section id="summary" class="card-section reveal" aria-labelledby="heading-summary">
            <div class="section-title">
                ${ICONS.terminal}
                <h2 id="heading-summary">Professional Summary</h2>
            </div>
            <div class="summary-box">
                <div class="mac-header">
                    <div class="mac-dots" aria-hidden="true"><span></span><span></span><span></span></div>
                    <div class="mac-title">profile_summary.sql</div>
                </div>
                <div class="code-content">
                    <span class="sql-keyword">BEGIN</span><br>
                    &nbsp;&nbsp;<span class="sql-var">v_experience_years</span> := <span class="sql-string">'5+'</span>;<br>
                    &nbsp;&nbsp;<span class="sql-var">v_profile</span> := <span class="sql-string">'${escapeHtml(summary)}'</span>;<br>
                    <span class="sql-keyword">END;</span>
                </div>
            </div>
        </section>

        <section id="experience" class="card-section reveal" aria-labelledby="heading-experience">
            <div class="section-title">
                ${ICONS.briefcase}
                <h2 id="heading-experience">Work Experience</h2>
            </div>
            <div class="timeline" id="experience-timeline">
                <div class="timeline-progress" id="timeline-progress" aria-hidden="true"></div>
                ${experienceHtml}
            </div>
        </section>

        <section id="skills" class="card-section reveal" aria-labelledby="heading-skills">
            <div class="section-title">
                ${ICONS.code}
                <h2 id="heading-skills">Technical Stack &amp; Competencies</h2>
            </div>
            <div class="skills-controls">
                <div class="filter-pills" role="group" aria-label="Filter skills by category">
                    ${filterButtonsHtml}
                </div>
                <div class="skill-search-wrap">
                    ${ICONS.search}
                    <input type="search" id="skill-search" class="skill-search" placeholder="Search skill (e.g. Packages, AWR)..." aria-label="Search technical skills">
                </div>
            </div>
            <div class="skills-grid" id="skills-grid">
                ${skillsHtml}
            </div>
            <p id="empty-skills-msg" class="empty-skills-msg" role="status">No matching skills found. Try clearing the search filter.</p>
        </section>

        <div class="grid-2">
            <section id="projects" class="card-section reveal" aria-labelledby="heading-projects">
                <div class="section-title">
                    ${ICONS.rocket}
                    <h2 id="heading-projects">Key Project</h2>
                </div>
                <div class="stack-cards">
                    ${projectsHtml}
                </div>
            </section>

            <section id="education" class="card-section reveal" aria-labelledby="heading-education">
                <div class="section-title">
                    ${ICONS.cap}
                    <h2 id="heading-education">Education</h2>
                </div>
                <div class="stack-cards">
                    ${educationHtml}
                </div>
            </section>
        </div>

        <footer>
            <p>Designed &amp; Engineered for <span>${escapeHtml(profile.name)}</span> &copy; 2026<br>Enterprise-Grade Responsive Portfolio &amp; ATS-Synced CV</p>
        </footer>
    </main>

    <div id="toast" class="toast" role="status" aria-live="polite"></div>

    <dialog id="pdf-modal" class="pdf-modal" aria-labelledby="pdf-modal-title">
        <div class="modal-shell">
            <div class="modal-header">
                <span id="pdf-modal-title" class="modal-title">${escapeHtml(profile.resumeDownloadName)}</span>
                <div class="modal-actions">
                    <a href="${escapeHtml(profile.resumeFile)}" download="${escapeHtml(profile.resumeDownloadName)}" class="btn btn-primary" style="padding: 0.4rem 0.85rem; font-size: 0.82rem;">
                        ${ICONS.download} Download
                    </a>
                    <button type="button" id="close-modal-btn" class="modal-close" aria-label="Close resume preview">
                        ${ICONS.close}
                    </button>
                </div>
            </div>
            <iframe id="pdf-frame" class="modal-frame" title="Resume PDF Preview"></iframe>
        </div>
    </dialog>

    <script>
        document.addEventListener('DOMContentLoaded', () => {
            const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

            // 1. Safe Terminal Typing Effect (uses textContent only, respects reduced motion)
            const firstEl = document.getElementById('typed-first');
            const lastEl = document.getElementById('typed-last');
            if (firstEl && lastEl && !prefersReducedMotion) {
                const firstText = firstEl.textContent ?? '';
                const lastText = lastEl.textContent ?? '';
                firstEl.textContent = '';
                lastEl.textContent = '';
                let index = 0;

                const stepType = () => {
                    if (index < firstText.length) {
                        firstEl.textContent += firstText.charAt(index);
                        index += 1;
                        window.setTimeout(stepType, 55);
                    } else if (index - firstText.length < lastText.length) {
                        lastEl.textContent += lastText.charAt(index - firstText.length);
                        index += 1;
                        window.setTimeout(stepType, 55);
                    }
                };
                window.setTimeout(stepType, 250);
            }

            // 2. Scroll Reveal Observer
            const revealEls = document.querySelectorAll('.reveal');
            if ('IntersectionObserver' in window && !prefersReducedMotion) {
                const observer = new IntersectionObserver((entries, obs) => {
                    for (const entry of entries) {
                        if (entry.isIntersecting) {
                            entry.target.classList.add('active');
                            obs.unobserve(entry.target);
                        }
                    }
                }, { threshold: 0.08 });
                for (const el of revealEls) observer.observe(el);
            } else {
                for (const el of revealEls) el.classList.add('active');
            }

            // 3. rAF-Throttled Timeline Progress
            const timeline = document.getElementById('experience-timeline');
            const progressLine = document.getElementById('timeline-progress');
            const timelineItems = document.querySelectorAll('.timeline-item');
            let rafPending = false;

            const updateTimeline = () => {
                rafPending = false;
                if (!timeline || !progressLine) return;
                const rect = timeline.getBoundingClientRect();
                const triggerPoint = window.innerHeight * 0.62;
                if (rect.top < triggerPoint && rect.height > 0) {
                    const progress = Math.min(Math.max(((triggerPoint - rect.top) / rect.height) * 100, 0), 100);
                    progressLine.style.height = progress + '%';
                } else {
                    progressLine.style.height = '0%';
                }
                for (const item of timelineItems) {
                    const itemRect = item.getBoundingClientRect();
                    item.classList.toggle('active-dot', itemRect.top < triggerPoint + 20);
                }
            };

            const onScroll = () => {
                if (!rafPending) {
                    rafPending = true;
                    window.requestAnimationFrame(updateTimeline);
                }
            };
            window.addEventListener('scroll', onScroll, { passive: true });
            updateTimeline();

            // 4. Interactive Skill Filter & Search
            let activeCategory = 'all';
            const filterButtons = document.querySelectorAll('.filter-btn');
            const skillCategories = document.querySelectorAll('.skill-category');
            const skillSearchInput = document.getElementById('skill-search');
            const emptySkillsMsg = document.getElementById('empty-skills-msg');

            const applySkillFilters = () => {
                const query = (skillSearchInput?.value ?? '').trim().toLowerCase();
                let visibleCategories = 0;

                for (const card of skillCategories) {
                    const catId = card.dataset.category ?? '';
                    const matchesCategory = activeCategory === 'all' || catId === activeCategory;
                    if (!matchesCategory) {
                        card.classList.add('is-hidden');
                        continue;
                    }

                    const tags = card.querySelectorAll('.tag');
                    let cardHasMatch = false;
                    for (const tag of tags) {
                        const skillText = tag.dataset.skill ?? '';
                        const matched = !query || skillText.includes(query);
                        tag.classList.toggle('is-match', Boolean(query) && matched);
                        tag.classList.toggle('is-dimmed', Boolean(query) && !matched);
                        if (matched) cardHasMatch = true;
                    }

                    card.classList.toggle('is-hidden', !cardHasMatch);
                    if (cardHasMatch) visibleCategories += 1;
                }

                if (emptySkillsMsg) {
                    emptySkillsMsg.classList.toggle('visible', visibleCategories === 0);
                }
            };

            for (const btn of filterButtons) {
                btn.addEventListener('click', () => {
                    activeCategory = btn.dataset.filter ?? 'all';
                    for (const other of filterButtons) {
                        const isActive = other === btn;
                        other.classList.toggle('active', isActive);
                        other.setAttribute('aria-pressed', String(isActive));
                    }
                    applySkillFilters();
                });
            }
            skillSearchInput?.addEventListener('input', applySkillFilters);

            // 5. Copy Contact Chips + Toast
            const toastEl = document.getElementById('toast');
            let toastTimer = null;
            const showToast = (message) => {
                if (!toastEl) return;
                toastEl.textContent = message;
                toastEl.classList.add('visible');
                window.clearTimeout(toastTimer);
                toastTimer = window.setTimeout(() => toastEl.classList.remove('visible'), 2200);
            };

            for (const chip of document.querySelectorAll('.copy-chip')) {
                chip.addEventListener('click', async () => {
                    const value = chip.dataset.copy ?? '';
                    if (!value) return;
                    try {
                        await navigator.clipboard.writeText(value);
                        showToast('Copied: ' + value);
                    } catch {
                        showToast('Copy failed — please copy manually: ' + value);
                    }
                });
            }

            // 6. Accessible Resume PDF Preview Modal
            const modal = document.getElementById('pdf-modal');
            const pdfFrame = document.getElementById('pdf-frame');
            const openModal = () => {
                if (!modal || typeof modal.showModal !== 'function') {
                    window.open('${escapeHtml(profile.resumeFile)}', '_blank', 'noopener,noreferrer');
                    return;
                }
                if (pdfFrame && !pdfFrame.getAttribute('src')) {
                    pdfFrame.setAttribute('src', '${escapeHtml(profile.resumeFile)}');
                }
                modal.showModal();
            };

            document.getElementById('nav-preview-btn')?.addEventListener('click', openModal);
            document.getElementById('hero-preview-btn')?.addEventListener('click', openModal);
            document.getElementById('close-modal-btn')?.addEventListener('click', () => modal?.close());
            modal?.addEventListener('click', (event) => {
                if (event.target === modal) modal.close();
            });
        });
    </script>
</body>
</html>
`;
}

/**
 * Generates the print-calibrated 2-page resume HTML (resume.html) from resume-data.json.
 * @param {Record<string, any>} data
 * @returns {string}
 */
function generateResumeHtml(data) {
  const { profile, summary, experience, projects, skills, education, languages } = data;

  const experienceBlocks = experience.map((job) => {
    const breakStyle = job.pageBreakBefore ? ' style="page-break-before: always; break-before: page; margin-top: 2px;"' : '';
    return `  <div class="role-entry"${breakStyle}>
    <div class="role-header">
      <span>${escapeHtml(job.role)}</span>
      <span>${escapeHtml(job.period)}</span>
    </div>
    <div class="role-company">${escapeHtml(job.company)}</div>
    <ul class="bullets">
      ${job.bullets.map((b) => `<li>${formatBulletWithAwards(b)}</li>`).join('\n      ')}
    </ul>
  </div>`;
  }).join('\n\n');

  const projectsBlocks = projects.map((p) => `  <div class="role-entry">
    <div class="role-header">
      <span>${escapeHtml(p.title)}</span>
      <span>${escapeHtml(p.subtitle)}</span>
    </div>
    <ul class="bullets" style="margin-top: 3px;">
      ${p.bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join('\n      ')}
    </ul>
  </div>`).join('\n');

  const skillsBlocks = skills.map((s) => `    <div class="skills-item">
      <span class="skills-category">– ${escapeHtml(s.category)}:</span> ${escapeHtml(s.pdfText)}
    </div>`).join('\n');

  const educationBlocks = education.map((e) => `  <div class="edu-entry">
    <div class="edu-header">
      <span>${escapeHtml(e.degree)}</span>
      <span>${escapeHtml(e.period)}</span>
    </div>
    <div class="edu-sub">${escapeHtml(e.institution)}</div>
    <div class="edu-score">${escapeHtml(e.score)}</div>
  </div>`).join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>${escapeHtml(profile.name)} - Resume</title>
<style>
  @page {
    size: A4;
    margin: 12mm 16mm 12mm 16mm;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: "Latin Modern Roman", "Computer Modern Roman", "Times New Roman", Times, serif;
    color: #111;
    line-height: 1.32;
    font-size: 9.8pt;
    background: #fff;
  }
  .header { text-align: center; margin-bottom: 8px; }
  .header h1 { font-size: 19pt; font-weight: 700; letter-spacing: 0.5px; margin-bottom: 2px; color: #000; }
  .header .subtitle { font-size: 10.5pt; font-style: italic; color: #333; margin-bottom: 4px; }
  .section { margin-bottom: 8px; }
  .section-title {
    font-size: 10.5pt;
    font-weight: 700;
    text-transform: capitalize;
    border-bottom: 1px solid #111;
    padding-bottom: 1.5px;
    margin-bottom: 4px;
    letter-spacing: 0.2px;
    color: #000;
  }
  .contact-grid { display: table; width: 100%; font-size: 9.2pt; line-height: 1.32; margin-bottom: 2px; }
  .contact-row { display: table-row; }
  .contact-label { display: table-cell; font-weight: 700; width: 85px; padding-bottom: 1px; }
  .contact-value { display: table-cell; padding-bottom: 1px; }
  .contact-value a { color: #111; text-decoration: none; }
  .summary-text { font-size: 9.2pt; text-align: justify; line-height: 1.32; }
  .role-entry { margin-bottom: 5px; }
  .role-header { display: flex; justify-content: space-between; font-weight: 700; font-size: 9.6pt; }
  .role-company { font-style: italic; font-size: 9.2pt; color: #222; margin-bottom: 2px; }
  ul.bullets { list-style: none; padding-left: 14px; }
  ul.bullets li { position: relative; font-size: 9pt; line-height: 1.32; margin-bottom: 2px; text-align: justify; }
  ul.bullets li::before { content: "–"; position: absolute; left: -14px; font-weight: 600; }
  .skills-list { font-size: 9pt; line-height: 1.32; }
  .skills-item { margin-bottom: 3px; text-align: justify; }
  .skills-category { font-weight: 700; }
  .edu-entry { margin-bottom: 4px; }
  .edu-header { display: flex; justify-content: space-between; font-weight: 700; font-size: 9.2pt; }
  .edu-sub { font-style: italic; font-size: 8.8pt; }
  .edu-score { font-size: 8.8pt; margin-bottom: 1px; }
</style>
</head>
<body>

<div class="header">
  <h1>${escapeHtml(profile.name)}</h1>
  <div class="subtitle">${escapeHtml(profile.title)}</div>
</div>

<div class="section">
  <div class="section-title">Contact Information</div>
  <div class="contact-grid">
    <div class="contact-row"><div class="contact-label">Address:</div><div class="contact-value">${escapeHtml(profile.address)}</div></div>
    <div class="contact-row"><div class="contact-label">Phone:</div><div class="contact-value">${escapeHtml(profile.phoneRaw)}</div></div>
    <div class="contact-row"><div class="contact-label">Email:</div><div class="contact-value"><a href="mailto:${escapeHtml(profile.email)}">${escapeHtml(profile.email)}</a></div></div>
    <div class="contact-row"><div class="contact-label">LinkedIn:</div><div class="contact-value"><a href="${escapeHtml(profile.linkedin)}">${escapeHtml(profile.linkedinDisplay)}</a></div></div>
  </div>
</div>

<div class="section">
  <div class="section-title">Professional Summary</div>
  <p class="summary-text">${escapeHtml(summary)}</p>
</div>

<div class="section">
  <div class="section-title">Professional Experience</div>
${experienceBlocks}
</div>

<div class="section">
  <div class="section-title">Projects</div>
${projectsBlocks}
</div>

<div class="section">
  <div class="section-title">Technical Skills</div>
  <div class="skills-list">
${skillsBlocks}
  </div>
</div>

<div class="section">
  <div class="section-title">Education</div>
${educationBlocks}
</div>

<div class="section">
  <div class="section-title">Languages</div>
  <p style="font-size: 9.5pt;">${escapeHtml(languages.join(', '))}</p>
</div>

</body>
</html>
`;
}

function renderPdfIfRequested() {
  const browserPath = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
  if (!browserPath) {
    throw new Error('No headless Chromium/Edge binary found to render resume.pdf');
  }
  execFileSync(browserPath, [
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu',
    '--no-pdf-header-footer',
    `--print-to-pdf=${RESUME_PDF_PATH}`,
    RESUME_HTML_PATH
  ]);
  const pdfStr = fs.readFileSync(RESUME_PDF_PATH, 'latin1');
  const pageCount = (pdfStr.match(/\/Type\s*\/Page\b/g) || []).length;
  console.log(`Generated resume.pdf (${pageCount} pages)`);
  if (pageCount !== 2) {
    throw new Error(`Expected resume.pdf to be 2 pages, got ${pageCount}`);
  }
}

function main() {
  const raw = fs.readFileSync(DATA_PATH, 'utf8');
  const data = JSON.parse(raw);
  validateData(data);

  fs.writeFileSync(INDEX_PATH, generateIndexHtml(data), 'utf8');
  fs.writeFileSync(RESUME_HTML_PATH, generateResumeHtml(data), 'utf8');
  console.log('Generated index.html and resume.html from resume-data.json');

  if (process.argv.includes('--pdf')) {
    renderPdfIfRequested();
  }
}

main();
