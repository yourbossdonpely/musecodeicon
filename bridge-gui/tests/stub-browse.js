// stub-browse.js — test double for browse.exe (BROWSE_CMD override in protocol tests).
const args = process.argv.slice(2);
if (args[0] === 'version') { console.log('0.9.9-test'); return; }
if (args[0] === 'status' && args[1] === '--json') {
  console.log(JSON.stringify({
    relay: { running: true, endpoint: 'http://127.0.0.1:19988' },
    setup: { installed: true, version: '0.9.9-test', executable: 'stub-browse', mcp: null, agents: [] },
  }));
  return;
}
if (args[0] === 'pair' && args[1] === '--list') {
  console.log('demo-browser  DEMO\n  profile    abc123\n  paired     just now\n');
  return;
}
console.error('stub-browse: unknown args ' + args.join(' ')); process.exitCode = 2;
