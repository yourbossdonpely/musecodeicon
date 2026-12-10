import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../../state/store';
import { MODES } from '../../lib/modes';

interface BrowserTools {
  present: boolean;
  version: string | null;
  relay: { running: boolean; endpoint: string | null } | null;
  paired: string[];
  mcpWired: boolean | null;
  extensionUrl: string;
  error?: string;
}

export function BrowserPanel() {
  const { client, status, setMode, settings, setDraft, toast } = useApp();
  const [url, setUrl] = useState('');
  const [src, setSrc] = useState('');
  const [tools, setTools] = useState<BrowserTools | null>(null);
  const [toolsErr, setToolsErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refreshTools = useCallback(async () => {
    if (status !== 'open') return;
    try {
      const r = (await client.rpc('browser-status', {}, 60000)) as BrowserTools;
      setTools(r);
      setToolsErr(null);
    } catch (e) {
      setTools(null);
      setToolsErr(e instanceof Error ? e.message : String(e));
    }
  }, [client, status]);
  useEffect(() => {
    void refreshTools();
  }, [refreshTools]);

  async function installTools() {
    setBusy(true);
    try {
      const r = (await client.rpc('browser-install', {}, 90000)) as BrowserTools & { wired?: boolean };
      setTools(r);
      setToolsErr(null);
      toast(r.paired && r.paired.length
        ? 'Browser tools ready — the agent can drive your paired browser in new sessions.'
        : 'Browser tools wired — pair a browser (steps below) so the agent has one to drive.');
    } catch (e) {
      toast('Browser install failed: ' + (e instanceof Error ? e.message : String(e)));
    } finally {
      setBusy(false);
    }
  }

  function normalize(u: string): string {
    const t = u.trim();
    if (!t) return '';
    return /^[a-z]+:\/\//i.test(t) ? t : 'https://' + t;
  }
  function go() {
    const u = normalize(url);
    if (u) {
      setUrl(u);
      setSrc(u);
    }
  }
  function research() {
    const u = normalize(url);
    if (!u) {
      toast('Enter a URL first.');
      return;
    }
    const prev = settings.mode;
    setMode('research');
    setDraft('Research this page thoroughly and summarize the key facts with cited sources: ' + u);
    toast('Research mode on (was ' + (MODES[prev]?.label ?? prev) + '). Review the prompt, then Send.');
  }
  const ready = tools && tools.present && tools.mcpWired === true && tools.paired.length > 0;
  return (
    <div>
      <div data-testid="browser-tools" className="mb-3 rounded-xl border border-edge bg-base2 p-2.5">
        <div className="mb-1 text-[10px] font-bold uppercase tracking-widest text-faint">Agent browser tools</div>
        {status !== 'open' ? (
          <p className="text-[11.5px] text-dim">Connect the bridge to manage browser tools.</p>
        ) : toolsErr ? (
          <div>
            <p className="text-[11.5px] text-dim">{/unknown action/i.test(toolsErr) ? 'This bridge is too old for browser tools — close the bridge window and re-run MuseCLIGUI.exe.' : toolsErr}</p>
            <button onClick={() => void refreshTools()} className="mt-1.5 rounded-lg border border-edge px-3 py-1 text-[11px] font-bold text-dim hover:border-flare hover:text-flare">Retry</button>
          </div>
        ) : !tools ? (
          <p className="text-[11.5px] text-dim">Loading…</p>
        ) : (
          <div>
            <p data-testid="browser-tools-status" className="text-[11.5px] leading-relaxed text-dim">
              {!tools.present
                ? 'Helper missing — re-run MuseCLIGUI.exe (setup downloads browse.exe).'
                : tools.mcpWired === true && tools.paired.length > 0
                  ? 'Ready — the agent drives ' + tools.paired.join(', ') + ' in new sessions (helper v' + (tools.version ?? '?') + ').'
                  : tools.mcpWired === true
                    ? 'Wired to the agent (helper v' + (tools.version ?? '?') + '), but no browser is paired yet.'
                    : tools.mcpWired === false
                      ? 'Helper v' + (tools.version ?? '?') + ' ready — not wired to the agent yet.'
                      : 'Helper v' + (tools.version ?? '?') + ' present — agent wiring unknown.'}
            </p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {!tools.present || tools.mcpWired !== true ? (
                <button data-testid="browser-install-btn" onClick={() => void installTools()} disabled={busy || !tools.present} title="Add the browse MCP server to the Muse CLI" className="rounded-lg bg-accent px-3 py-1.5 text-[11px] font-bold text-white hover:brightness-110 disabled:opacity-40">
                  {busy ? 'Wiring…' : 'Wire browser tools to the agent'}
                </button>
              ) : null}
              <button data-testid="browser-refresh" onClick={() => void refreshTools()} className="rounded-lg border border-edge px-3 py-1.5 text-[11px] font-bold text-dim hover:border-flare hover:text-flare">Refresh</button>
            </div>
            {!ready ? (
              <details className="mt-1.5 rounded-lg border border-edge bg-base1 px-2.5 py-1.5">
                <summary className="cursor-pointer text-[11px] font-bold text-dim">Connect a browser</summary>
                <ol className="mt-1 list-decimal pl-4 text-[11px] leading-relaxed text-dim">
                  <li>Install the <a href={tools.extensionUrl} target="_blank" rel="noreferrer" className="text-flare underline">browse extension</a> in your Chrome-family browser.</li>
                  <li>Run <code className="rounded bg-base2 px-1 font-mono">browse.exe pair</code> next to MuseCLIGUI.exe and approve it in the browser.</li>
                  <li>New agent sessions can then open tabs, drive pages and check their own work.</li>
                </ol>
              </details>
            ) : null}
          </div>
        )}
      </div>
      <div className="mb-2 flex gap-1.5">
        <input data-testid="browser-url" value={url} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') go(); }} placeholder="example.com or https://..." aria-label="Browser URL" className="min-w-0 flex-1 rounded-lg border border-edge bg-base2 px-2.5 py-2 text-[12px] outline-none placeholder:text-faint focus:border-flare" />
        <button onClick={go} className="rounded-lg border border-edge px-3 text-[11px] font-bold text-dim hover:border-flare hover:text-flare">Go</button>
      </div>
      <div className="mb-2 flex gap-1.5">
        <button onClick={() => { const u = normalize(url); if (u) window.open(u, '_blank'); }} className="rounded-lg border border-edge px-3 py-1.5 text-[11px] font-bold text-dim hover:border-flare hover:text-flare">Open externally</button>
        <button onClick={research} className="rounded-lg border border-edge px-3 py-1.5 text-[11px] font-bold text-dim hover:border-flare hover:text-flare">Research this page</button>
      </div>
      <iframe data-testid="browser-frame" src={src || undefined} title="Browser preview" className="h-[380px] min-h-[300px] w-full rounded-xl border border-edge bg-white" />
      <p className="mt-2 text-[10.5px] leading-relaxed text-faint">Some sites block embedding — use Open externally for those. Research this page sends the URL to the agent for a cited summary.</p>
    </div>
  );
}
