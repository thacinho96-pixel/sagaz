import { execSync } from 'node:child_process';

const REPO = process.argv[2] || 'https://github.com/thacinho96-pixel/sagaz';
const NAME = process.argv[3] || 'sagaz-base-finder';
const BRANCH = process.argv[4] || 'main';

function getKey() {
  if (process.env.RENDER_API_KEY) return process.env.RENDER_API_KEY.trim();
  try {
    const v = execSync(`powershell -NoProfile -Command "[Environment]::GetEnvironmentVariable('RENDER_API_KEY','User')"`, { encoding: 'utf8' }).trim();
    if (v) return v;
  } catch {}
  throw new Error('RENDER_API_KEY not set. Set it in your environment (do not paste in chat).');
}

const key = getKey();
const api = 'https://api.render.com/v1';
const headers = { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Accept: 'application/json' };

async function req(method, path, body) {
  const res = await fetch(api + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status}: ${text.slice(0, 500)}`);
  return data;
}

const owners = await req('GET', '/owners?limit=20');
const owner = Array.isArray(owners) ? (owners[0]?.owner || owners[0]) : owners;
const ownerId = owner?.id;
if (!ownerId) throw new Error('Could not resolve Render owner id.');

const payload = {
  type: 'web_service',
  name: NAME,
  ownerId,
  repo: REPO,
  autoDeploy: 'yes',
  branch: BRANCH,
  rootDir: '',
  serviceDetails: {
    plan: 'free',
    region: 'oregon',
    runtime: 'node',
    envSpecificDetails: {
      buildCommand: 'npm install',
      startCommand: 'npm start'
    },
    healthCheckPath: '/api/User',
    envVars: [
      { key: 'NODE_VERSION', value: '22' },
      { key: 'FTB_DATA_DIR', value: '/tmp/ftb-data' },
      { key: 'FTB_CLAN_MODE', value: 'true' }
    ]
  }
};

console.log('Creating Render service...');
console.log({ repo: REPO, name: NAME, branch: BRANCH, ownerId });
const created = await req('POST', '/services', payload);
const service = created?.service || created;
console.log('SERVICE_ID=' + (service?.id || ''));
console.log('URL=' + (service?.serviceDetails?.url || service?.url || 'pending'));
console.log('DASHBOARD=https://dashboard.render.com/web/' + (service?.id || ''));
console.log(JSON.stringify({ id: service?.id, name: service?.name, url: service?.serviceDetails?.url, suspended: service?.suspended }, null, 2));
