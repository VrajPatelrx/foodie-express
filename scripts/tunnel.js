const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const port = Number(process.env.PORT) || 3000;
let rawDomain = process.env.NGROK_DOMAIN || process.env.TUNNEL_URL || '';

// Clean domain string (e.g. https://xyz.ngrok-free.dev/ -> xyz.ngrok-free.dev)
const cleanDomain = rawDomain
  ? rawDomain.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '')
  : '';

// Helper to locate authtoken if not present in .env
function findAuthtoken() {
  if (process.env.NGROK_AUTHTOKEN) {
    return process.env.NGROK_AUTHTOKEN.trim();
  }

  const configCandidates = [
    path.join(process.env.LOCALAPPDATA || '', 'ngrok', 'ngrok.yml'),
    path.join(process.env.USERPROFILE || '', '.config', 'ngrok', 'ngrok.yml'),
    path.join(process.env.USERPROFILE || '', 'ngrok.yml')
  ];

  for (const cfgPath of configCandidates) {
    try {
      if (fs.existsSync(cfgPath)) {
        const text = fs.readFileSync(cfgPath, 'utf8');
        const match = text.match(/authtoken:\s*([^\s\r\n]+)/);
        if (match && match[1]) {
          return match[1].replace(/["']/g, '').trim();
        }
      }
    } catch (e) {}
  }
  return null;
}

console.log('========================================================');
console.log('  Foodie Express - Secure HTTPS Tunnel Runner');
console.log('========================================================\n');

async function startTunnel() {
  const authtoken = findAuthtoken();

  // Try 1: Official @ngrok/ngrok Node SDK (Native, immune to Windows Smart App Control / Defender blocks)
  try {
    const ngrok = require('@ngrok/ngrok');

    console.log(`Connecting tunnel to local port ${port}...`);
    if (cleanDomain) {
      console.log(`Using reserved domain: ${cleanDomain}`);
    }

    const forwardOpts = {
      addr: port,
      authtoken: authtoken || undefined
    };

    if (cleanDomain) {
      forwardOpts.domain = cleanDomain;
    }

    const listener = await ngrok.forward(forwardOpts);
    const tunnelUrl = listener.url();

    console.log('\n========================================================');
    console.log(`  ⚡ TUNNEL ONLINE: ${tunnelUrl}`);
    console.log(`  🔗 Local Target: http://localhost:${port}`);
    console.log('========================================================\n');
    console.log('Mobile & External Test Links:');
    console.log(`  • Customer App: ${tunnelUrl}/`);
    console.log(`  • Vendor KDS:   ${tunnelUrl}/vendor.html`);
    console.log(`  • Rider Portal: ${tunnelUrl}/rider.html`);
    console.log(`  • Admin Center: ${tunnelUrl}/admin.html`);
    console.log('\nTunnel is active. Press Ctrl+C in this terminal to stop.\n');

    const handleExit = async () => {
      console.log('\nStopping tunnel...');
      clearInterval(keepAlive);
      try {
        await listener.close();
      } catch (e) {}
      process.exit(0);
    };

    process.on('SIGINT', handleExit);
    process.on('SIGTERM', handleExit);
    process.on('SIGBREAK', handleExit);

    // Keep the Node.js event loop active until interrupted
    const keepAlive = setInterval(() => {}, 1000 * 60 * 60);
    if (process.stdin.isTTY) {
      process.stdin.resume();
    }

    return new Promise(() => {});
  } catch (sdkErr) {
    console.warn(`\n[Notice] @ngrok/ngrok in-process forward reported: ${sdkErr.message}`);
    console.log('Attempting secondary fallback via ngrok CLI binary...\n');
  }

  // Try 2: Standalone ngrok CLI binary (without shell: true to avoid DEP0190 & cmd errors)
  const localNgrok = path.join(__dirname, 'ngrok.exe');
  let ngrokCmd = 'ngrok';
  if (fs.existsSync(localNgrok)) {
    ngrokCmd = localNgrok;
  }

  const args = ['http'];
  if (cleanDomain) {
    args.push(`--domain=${cleanDomain}`);
  }
  if (authtoken) {
    args.push(`--authtoken=${authtoken}`);
  }
  args.push(String(port));

  const child = spawn(ngrokCmd, args, {
    stdio: 'inherit',
    shell: false,
    windowsHide: false
  });

  child.on('error', (err) => {
    console.error('\n[Tunnel Error] Unable to start tunnel process:');
    console.error(`Reason: ${err.message}`);
    console.error('\nTips to fix:');
    console.error('1. Ensure your ngrok authtoken is configured in .env (NGROK_AUTHTOKEN=...)');
    console.error('2. If Windows Defender blocked ngrok.exe, the Node SDK (@ngrok/ngrok) handles tunneling automatically.');
    process.exit(1);
  });

  child.on('close', (code) => {
    console.log(`\nTunnel process ended (exit code ${code})`);
  });
}

startTunnel().catch((err) => {
  console.error('\nFatal tunnel startup error:', err);
  process.exit(1);
});
