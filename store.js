// Where the data lives. GitHubStore talks to the private data repo through the GitHub API with the
// viewer's own token; DemoStore serves an embedded snapshot and keeps edits in memory (preview only).

const b64 = str => { const bytes = new TextEncoder().encode(str); let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); };

export class GitHubStore {
  constructor({ owner, repo, token, branch = 'main' }){ Object.assign(this, { owner, repo, token, branch }); this.mode = 'github'; this._queue = Promise.resolve(); }
  async api(path, opts = {}){
    // no-store everywhere: GitHub API answers are cacheable for 60 s, and a cached branch pointer makes the next save
    // build on an old commit ("Update is not a fast forward")
    const r = await fetch(`https://api.github.com/repos/${this.owner}/${this.repo}${path}`, {
      cache: 'no-store', ...opts, headers: { Authorization: `Bearer ${this.token}`, 'X-GitHub-Api-Version': '2022-11-28', Accept: 'application/vnd.github+json', ...(opts.headers || {}) } });
    if (r.status === 404) return null;
    if (!r.ok){ const t = await r.text(); throw new Error(`GitHub ${r.status}: ${t.slice(0, 200)}`); }
    return r;
  }
  async check(){ const r = await this.api(''); if (!r) throw new Error('Repository not found, or the token cannot see it.'); return r.json(); }
  async readText(path){ const r = await this.api(`/contents/${encodeURI(path)}?ref=${this.branch}`, { headers: { Accept: 'application/vnd.github.raw' }, cache: 'no-store' }); return r ? r.text() : null; }
  async readJSON(path){ const t = await this.readText(path); return t == null ? null : JSON.parse(t); }
  async readBlob(path){ const r = await this.api(`/contents/${encodeURI(path)}?ref=${this.branch}`, { headers: { Accept: 'application/vnd.github.raw' }, cache: 'no-store' }); return r ? r.blob() : null; }
  async list(path){ const r = await this.api(`/contents/${encodeURI(path)}?ref=${this.branch}`, { cache: 'no-store' }); return r ? r.json() : []; }
  // files: [{path, text}] or [{path, base64}] or [{path, merge}] — one commit, all or nothing.
  // A merge file is rebuilt from the copy on GitHub at the moment of saving: merge(textOnGitHub) returns the new text,
  // so a save only changes what this tab changed and never undoes what was saved elsewhere.
  // Saves run one at a time (an autosave and a click never race), and if the branch moved in the meantime
  // (a sync or PDF workflow committed, or another tab saved) the commit is rebuilt on top of the new head.
  commit(files, message){
    const run = this._queue.then(() => this._commit(files, message));
    this._queue = run.catch(() => {});
    return run;
  }
  async _blob(content){ return (await (await this.api('/git/blobs', { method: 'POST', body: JSON.stringify({ content, encoding: 'base64' }) })).json()).sha; }
  async _textAt(path, sha){ const r = await this.api(`/contents/${encodeURI(path)}?ref=${sha}`, { headers: { Accept: 'application/vnd.github.raw' } }); return r ? r.text() : null; }
  async _commit(files, message){
    const fixed = [];
    for (const f of files) if (!f.merge) fixed.push({ path: f.path, mode: '100644', type: 'blob', sha: await this._blob(f.base64 || b64(f.text)) });
    for (let attempt = 1; ; attempt++){
      const ref = await (await this.api(`/git/ref/heads/${this.branch}`)).json(), head = ref.object.sha;
      const base = await (await this.api(`/git/commits/${head}`)).json();
      const tree = fixed.slice();
      for (const f of files) if (f.merge) tree.push({ path: f.path, mode: '100644', type: 'blob', sha: await this._blob(b64(f.merge(await this._textAt(f.path, head)))) });
      const t = await (await this.api('/git/trees', { method: 'POST', body: JSON.stringify({ base_tree: base.tree.sha, tree }) })).json();
      const c = await (await this.api('/git/commits', { method: 'POST', body: JSON.stringify({ message, tree: t.sha, parents: [head] }) })).json();
      try { await this.api(`/git/refs/heads/${this.branch}`, { method: 'PATCH', body: JSON.stringify({ sha: c.sha }) }); return c.sha; }
      catch (e){
        if (attempt >= 6 || !/GitHub 422/.test(e.message)) throw e;
        await new Promise(r => setTimeout(r, 500 * attempt));
      }
    }
  }
  // when the file at path was last committed (null if never)
  async lastCommitAt(path){ const r = await this.api(`/commits?path=${encodeURIComponent(path)}&sha=${this.branch}&per_page=1`); if (!r) return null; const j = await r.json(); return j[0] ? j[0].commit.committer.date : null; }
  async dispatch(workflow, inputs = {}){ await this.api(`/actions/workflows/${workflow}/dispatches`, { method: 'POST', body: JSON.stringify({ ref: this.branch, inputs }) }); }
  async lastRun(workflow){ const r = await this.api(`/actions/workflows/${workflow}/runs?per_page=1`, { cache: 'no-store' }); if (!r) return null; const j = await r.json(); return (j.workflow_runs || [])[0] || null; }
}

export class DemoStore {
  constructor(bundle){ this.files = bundle; this.mode = 'demo'; }
  async check(){ return { full_name: 'demo' }; }
  async readText(p){ const v = this.files[p]; return v == null ? null : (typeof v === 'string' ? v : JSON.stringify(v)); }
  async readJSON(p){ const v = this.files[p]; return v == null ? null : (typeof v === 'string' ? JSON.parse(v) : JSON.parse(JSON.stringify(v))); }
  async readBlob(){ return null; }
  async lastCommitAt(){ return null; }
  async list(p){ const pre = p.replace(/\/?$/, '/'); return Object.keys(this.files).filter(k => k.startsWith(pre)).map(k => ({ name: k.slice(pre.length), path: k, type: 'file' })); }
  async commit(files){ for (const f of files) this.files[f.path] = f.merge ? f.merge(await this.readText(f.path)) : f.text != null ? f.text : '(binary)'; await new Promise(r => setTimeout(r, 450)); return 'demo'; }
  async dispatch(){ await new Promise(r => setTimeout(r, 300)); }
  async lastRun(){ return { status: 'completed', conclusion: 'success', updated_at: new Date().toISOString(), demo: true }; }
}

const KEY = 'roton-stats-connection';
export function savedConnection(){ try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; } }
export function saveConnection(c){ try { c ? localStorage.setItem(KEY, JSON.stringify(c)) : localStorage.removeItem(KEY); } catch {} }
