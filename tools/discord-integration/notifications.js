import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { IntegrationError } from './config.js';
import { requestJson, splitReport } from './discord.js';

function plain(value, max = 500) {
  return String(value ?? '').replace(/[\r\n]+/g, ' ').replace(/[`*_~<>]/g, '').slice(0, max);
}

function githubLink(value) {
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && url.hostname === 'github.com' && !url.username && !url.password) return url.href;
  } catch { /* Ignore untrusted links. */ }
  return '';
}

export function formatNotification(eventName, event, { repository = '', actor = '', runUrl = '', branchFilter = '' } = {}) {
  const repo = plain(repository || event.repository?.full_name, 200);
  const author = plain(actor || event.sender?.login || event.pusher?.name || 'Unknown', 100);
  const branch = eventName === 'push' ? (event.ref || '').replace(/^refs\/(heads|tags)\//, '')
    : event.pull_request?.base?.ref || event.workflow_run?.head_branch || event.ref || '';
  if (branchFilter) {
    const branches = branchFilter.split(',').map((value) => value.trim()).filter(Boolean);
    if (branch && !branches.includes(branch)) return null;
  }
  const heading = [`**${repo}**`, `Actor: ${author}`];
  const lines = [];
  if (eventName === 'push') {
    // create/delete are reported by dedicated events, not twice via push.
    if (event.created || event.deleted) return null;
    lines.push(`Push to ${plain(event.ref, 200)}${event.forced ? ' (force push)' : ''}`);
    const commits = Array.isArray(event.commits) ? event.commits : [];
    for (const commit of commits.slice(0, 15)) {
      const subject = plain(commit.message, 500);
      const link = githubLink(commit.url);
      lines.push(`• ${plain(commit.id, 8)} — ${subject}${link ? `\n  ${link}` : ''}`);
    }
    if (commits.length > 15) lines.push(`… ${commits.length - 15} more commits; see comparison.`);
    if (!commits.length) lines.push('Commit details are unavailable in this event; see comparison.');
    if (githubLink(event.compare)) lines.push(githubLink(event.compare));
  } else if (eventName === 'create' || eventName === 'delete') {
    lines.push(`${eventName === 'create' ? 'Created' : 'Deleted'} ${plain(event.ref_type, 30)}: ${plain(event.ref, 200)}`);
  } else if (eventName === 'pull_request_target' || eventName === 'pull_request') {
    const pr = event.pull_request;
    if (!pr) throw new IntegrationError('Pull request event is missing its payload.');
    lines.push(`PR #${plain(pr.number, 20)} ${pr.merged ? 'merged' : plain(event.action, 40)}: ${plain(pr.title, 300)}`);
    lines.push(`${plain(pr.head?.ref, 150)} → ${plain(pr.base?.ref, 150)}`);
    if (pr.body) lines.push(plain(pr.body, 1800));
    if (githubLink(pr.html_url)) lines.push(githubLink(pr.html_url));
  } else if (eventName === 'release') {
    const release = event.release;
    if (!release) throw new IntegrationError('Release event is missing its payload.');
    lines.push(`Release ${plain(release.tag_name, 100)}: ${plain(release.name, 200)}`);
    if (release.body) lines.push(plain(release.body, 3000));
    if (githubLink(release.html_url)) lines.push(githubLink(release.html_url));
  } else if (eventName === 'workflow_run') {
    const run = event.workflow_run;
    if (!run || run.name === 'Discord notifications') return null;
    lines.push(`Checks: ${plain(run.name, 150)} — ${plain(run.conclusion || run.status, 50)}`);
    lines.push(`Branch: ${plain(run.head_branch, 150)}; commit: ${plain(run.head_sha, 8)}`);
    if (githubLink(run.html_url)) lines.push(githubLink(run.html_url));
  } else if (eventName === 'workflow_dispatch') {
    lines.push('Discord notification test: webhook is configured.');
  } else {
    return null;
  }
  if (githubLink(runUrl)) lines.push(`Notification run: ${githubLink(runUrl)}`);
  return [...heading, '', ...lines].join('\n');
}

export function validateWebhook(value) {
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && url.hostname === 'discord.com' && !url.username && !url.password && !url.search && !url.hash && /^\/api\/webhooks\/[1-9]\d*\/[A-Za-z0-9_-]+$/.test(url.pathname)) return url;
  } catch { /* Return a sanitized error without the secret URL. */ }
  throw new IntegrationError('Set a valid discord.com webhook URL in GitHub Actions Secrets.');
}

export async function sendWebhookReport(webhook, text, dependencies = {}) {
  const url = validateWebhook(webhook);
  url.searchParams.set('wait', 'true');
  const chunks = splitReport(text);
  const sent = [];
  for (const content of chunks) {
    // Do not retry an ambiguous POST: a timeout/5xx may already have delivered it.
    const message = await requestJson(url.href, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content, allowed_mentions: { parse: [] } }),
    }, dependencies);
    sent.push(message?.id || null);
  }
  return { messageIds: sent };
}

export async function runNotification(environment = process.env) {
  if (environment.DISCORD_NOTIFICATIONS_ENABLED !== 'true' || !environment.DISCORD_WEBHOOK_URL) {
    process.stdout.write('Discord notifications disabled or webhook not configured; skipping.\n');
    return;
  }
  if (Number(environment.GITHUB_RUN_ATTEMPT || '1') > 1) {
    process.stdout.write('Skipping rerun to avoid duplicate Discord notifications. Inspect the channel before a manual test.\n');
    return;
  }
  const event = JSON.parse(await readFile(environment.GITHUB_EVENT_PATH, 'utf8'));
  const text = formatNotification(environment.GITHUB_EVENT_NAME, event, {
    repository: environment.GITHUB_REPOSITORY, actor: environment.GITHUB_ACTOR,
    branchFilter: environment.DISCORD_BRANCHES || '',
    runUrl: `https://github.com/${environment.GITHUB_REPOSITORY}/actions/runs/${environment.GITHUB_RUN_ID}`,
  });
  if (!text) { process.stdout.write('Event filtered; no Discord notification.\n'); return; }
  await sendWebhookReport(environment.DISCORD_WEBHOOK_URL, text);
  process.stdout.write('Discord notification sent.\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runNotification().catch(() => {
    process.stderr.write('Discord notification failed. Check credentials and permissions; inspect the channel before retrying an ambiguous delivery.\n');
    process.exitCode = 1;
  });
}